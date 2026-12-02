'use strict';
const { canonicalConsole } = require('./util');

let sdk = null;
let client = null;
let clientKey = '';

async function getClient(apiKey) {
  if (!apiKey) throw new Error('No Gemini API key set. Add one in Settings → AI.');
  if (!sdk) sdk = await import('@google/genai');
  if (!client || clientKey !== apiKey) {
    client = new sdk.GoogleGenAI({ apiKey });
    clientKey = apiKey;
  }
  return client;
}

const PROMPT = `You are pricing second-hand video games for a reseller. The image is usually a screenshot of a Vinted, eBay or Facebook Marketplace listing, or a photo of a pile of games.

List every distinct video game you can see: case spines, front covers, loose discs and loose cartridges.

- title: the official UK retail title, the way a shop like CeX would list it (e.g. "Mario Kart 8 Deluxe", "FIFA 23", "The Legend of Zelda: Tears of the Kingdom"). Only include an edition when it is clearly a special one (e.g. "Game of the Year Edition").
- console: read it from the case branding and colour. Use one of: Nintendo Switch 2, Nintendo Switch, PlayStation 5, PlayStation 4, PlayStation 3, PlayStation 2, PlayStation, PS Vita, PSP, Xbox Series X, Xbox One, Xbox 360, Xbox, Wii U, Wii, Nintendo 3DS, Nintendo DS, GameCube, Game Boy Advance, Game Boy Color, Game Boy, Nintendo 64, SNES, NES, Sega Mega Drive, Dreamcast, PC. If none fit, use the platform's usual name.
- condition: BOXED if it is in its case or box, LOOSE_CARTRIDGE for a bare cartridge, LOOSE_DISC for a bare disc.
- confidence: 0 to 1, how sure you are of the title and console together.
- If the same game appears more than once, list it once per copy.
- Ignore consoles, controllers, accessories, amiibo, strategy guides, films and anything that isn't a game.
- If a title is only partly readable, give your best guess with a low confidence rather than skipping it.

listingPrice: if the image shows the listing's asking price, give it in pounds as a number. If both a base price and a total including buyer protection or fees are shown, use the total. Use null if no price is visible.

notes: one short sentence describing what's in the image.`;

function buildSchema() {
  const T = (sdk && sdk.Type) || {};
  const t = (name) => T[name] || name;
  return {
    type: t('OBJECT'),
    properties: {
      notes: { type: t('STRING') },
      listingPrice: { type: t('NUMBER'), nullable: true },
      games: {
        type: t('ARRAY'),
        items: {
          type: t('OBJECT'),
          properties: {
            title: { type: t('STRING') },
            console: { type: t('STRING') },
            condition: { type: t('STRING'), enum: ['BOXED', 'LOOSE_CARTRIDGE', 'LOOSE_DISC'] },
            confidence: { type: t('NUMBER') },
          },
          required: ['title', 'console', 'condition', 'confidence'],
          propertyOrdering: ['title', 'console', 'condition', 'confidence'],
        },
      },
    },
    required: ['notes', 'listingPrice', 'games'],
    propertyOrdering: ['notes', 'listingPrice', 'games'],
  };
}

/** Keep the model fast: this is a simple extraction task, not a reasoning one. */
function thinkingFor(model) {
  const m = String(model).toLowerCase();
  const level = (sdk && sdk.ThinkingLevel) || {};
  if (/gemini-([3-9]|\d{2})/.test(m)) {
    return { thinkingLevel: m.includes('pro') ? (level.LOW || 'LOW') : (level.MINIMAL || 'MINIMAL') };
  }
  if (/gemini-2\.5-flash/.test(m)) return { thinkingBudget: 0 };
  return null;
}

async function identifyGames({ apiKey, model, base64, mimeType }) {
  const ai = await getClient(apiKey);
  const config = { responseMimeType: 'application/json', responseSchema: buildSchema() };
  const thinking = thinkingFor(model);
  if (thinking) config.thinkingConfig = thinking;
  if (/gemini-(1|2)\./i.test(model)) config.temperature = 0; // Gemini 3+ is tuned for the default temperature

  const call = (cfg) => ai.models.generateContent({
    model,
    contents: [{ role: 'user', parts: [{ inlineData: { mimeType, data: base64 } }, { text: PROMPT }] }],
    config: cfg,
  });

  let res;
  try {
    res = await call(config);
  } catch (e) {
    if (!config.thinkingConfig || !/thinking/i.test(String(e && e.message))) throw e;
    delete config.thinkingConfig; // model doesn't accept that thinking setting — retry without it
    res = await call(config);
  }

  const text = String(res.text || '').trim();
  if (!text) throw new Error('Gemini returned an empty answer (the image may have been blocked).');
  let parsed;
  try {
    parsed = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ''));
  } catch {
    throw new Error("Gemini's answer wasn't valid JSON.");
  }

  const games = (Array.isArray(parsed.games) ? parsed.games : [])
    .map((g) => {
      const conf = Number(g.confidence);
      return {
        title: String(g.title || '').replace(/\s+/g, ' ').trim(),
        console: canonicalConsole(g.console),
        condition: ['BOXED', 'LOOSE_CARTRIDGE', 'LOOSE_DISC'].includes(g.condition) ? g.condition : 'BOXED',
        confidence: Number.isFinite(conf) ? Math.max(0, Math.min(1, conf)) : 0.8,
      };
    })
    .filter((g) => g.title && !/^none$/i.test(g.title));

  const price = Number(parsed.listingPrice);
  const listingPrice = Number.isFinite(price) && price > 0 && price < 100000 ? Math.round(price * 100) / 100 : null;

  return { games, listingPrice, notes: String(parsed.notes || '').trim() };
}

async function listModels(apiKey) {
  const ai = await getClient(apiKey);
  const pager = await ai.models.list({ config: { pageSize: 100 } });
  const out = [];
  for await (const m of pager) {
    const id = String(m.name || '').replace(/^models\//, '');
    const actions = m.supportedActions || [];
    if (!/^gemini/i.test(id)) continue;
    if (actions.length && !actions.includes('generateContent')) continue;
    if (/embed|tts|image|audio|live|native|robotics|computer-use/i.test(id)) continue;
    out.push({ id, name: m.displayName || id });
  }
  out.sort((a, b) => b.id.localeCompare(a.id, undefined, { numeric: true }));
  return out;
}

function friendlyError(e) {
  const msg = String((e && e.message) || e);
  if (/api key not valid|api_key_invalid|unauthenticated|permission_denied|\b401\b|\b403\b/i.test(msg)) return 'Gemini rejected the API key — check it in Settings.';
  if (/\b404\b|not found/i.test(msg)) return "That Gemini model isn't available — pick another in Settings.";
  if (/\b429\b|quota|resource_exhausted|rate/i.test(msg)) return 'Gemini rate limit or quota hit — wait a moment or switch model.';
  if (/fetch failed|enotfound|econn|network|timed? ?out/i.test(msg)) return "Couldn't reach Gemini — check your internet connection.";
  const first = msg.split('\n')[0];
  return first.length > 160 ? `${first.slice(0, 160)}…` : first;
}

/** Loads the Gemini SDK in the background so the first scan doesn't wait for it. */
async function warm() {
  if (!sdk) sdk = await import('@google/genai');
}

module.exports = { identifyGames, listModels, friendlyError, warm };