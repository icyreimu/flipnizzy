'use strict';
const { platformId, similarity } = require('./util');

const HARDWARE = /\b(controller|console|headset|joy-?con|kinect|nunchuk|steering wheel|charging|charger|memory card|amiibo|power supply)\b/i;
const NON_GAME_CATEGORY = /consoles|accessor|hardware|controller|phones|tablets|electronics|dvd|blu-?ray|film|music|book/i;
const LOOSE_NAME = /\b(unboxed|cart(ridge)? only|disc only|no (case|box))\b/i;
const PRICE = /£\s*([\d,]+(?:\.\d{1,2})?)/;

const searchUrl = (q) => `https://uk.webuy.com/sell/search?stext=${encodeURIComponent(q)}`;
const productUrl = (id) => `https://uk.webuy.com/product-detail?id=${encodeURIComponent(id)}`;

function num(v) {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/[£,\s]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

function pickImage(v) {
  if (!v) return '';
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return pickImage(v[0]);
  return v.large || v.medium || v.small || v.masterUrl || v.url || '';
}

function absolutize(u) {
  if (!u || u.startsWith('data:')) return '';
  if (u.startsWith('//')) return `https:${u}`;
  if (u.startsWith('/')) return `https://uk.webuy.com${u}`;
  return u;
}

/** Walks any JSON the CeX site loads and pulls out product ("box") records. */
function collectBoxes(node, out, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 7 || out.length > 80) return;
  if (Array.isArray(node)) {
    for (const n of node) collectBoxes(n, out, depth + 1);
    return;
  }
  const hasPrice = ['cashPriceCalculated', 'cashPrice', 'exchangePriceCalculated', 'exchangePrice'].some((k) => k in node);
  if (typeof node.boxName === 'string' && hasPrice) {
    out.push({
      id: node.boxId || node.id || '',
      name: node.boxName.replace(/\s+/g, ' ').trim(),
      category: node.categoryFriendlyName || node.categoryName || '',
      cash: num(node.cashPriceCalculated ?? node.cashPrice),
      voucher: num(node.exchangePriceCalculated ?? node.exchangePrice),
      sell: num(node.sellPrice),
      image: absolutize(pickImage(node.imageUrls || node.imageUrl || node.image)),
    });
    return;
  }
  for (const key of Object.keys(node)) collectBoxes(node[key], out, depth + 1);
}

/** Runs inside the CeX page: fallback scrape of the visible product cards. */
function extractCards() {
  const head = `${document.title || ''} ${document.body ? document.body.innerText.slice(0, 400) : ''}`;
  if (/just a moment|attention required|verify you are human|checking your browser/i.test(head)) {
    return { challenge: true, cards: [], empty: false };
  }
  const seen = new Set();
  const cards = [];
  for (const a of document.querySelectorAll('a[href*="product-detail"]')) {
    if (seen.has(a.href)) continue;
    let el = a;
    for (let i = 0; i < 8 && el.parentElement; i++) {
      el = el.parentElement;
      const text = el.innerText || '';
      if (text.includes('£')) {
        seen.add(a.href);
        const img = el.querySelector('img');
        cards.push({ text, href: a.href, image: img ? (img.getAttribute('data-src') || img.getAttribute('src') || '') : '' });
        break;
      }
    }
    if (cards.length >= 30) break;
  }
  const body = document.body ? document.body.innerText.slice(0, 4000) : '';
  return { challenge: false, cards, empty: !cards.length && /no (results|products) found|0 results|couldn.t find any/i.test(body) };
}

function parseDomCard(card) {
  const lines = card.text.split('\n').map((l) => l.trim()).filter(Boolean);
  const category = lines.find((l) => /\b(games|consoles|accessories)\b/i.test(l) && !l.includes('£')) || '';
  const name = (lines.find((l) => l.length > 2 && !l.includes('£') && l !== category
    && !/★|^(cash|voucher|trade|sell|we (buy|sell)|in stock|out of stock|add to|exchange|rating)/i.test(l)) || '')
    .replace(/\s+/g, ' ');
  const lineValue = (re) => {
    const line = lines.find((l) => re.test(l) && l.includes('£'));
    const m = line && line.match(PRICE);
    return m ? num(m[1]) : null;
  };
  const all = [...card.text.matchAll(/£\s*([\d,]+(?:\.\d{1,2})?)/g)].map((m) => num(m[1]));
  const cash = lineValue(/cash/i) ?? all[0] ?? 0;
  const voucher = lineValue(/voucher|exchange/i) ?? all[1] ?? 0;
  let id = '';
  try { id = new URL(card.href).searchParams.get('id') || ''; } catch { /* ignore */ }
  return { id, name, category, cash, voucher, sell: 0, image: absolutize(card.image) };
}

function pickBest(candidates, item) {
  const want = platformId(item.console);
  const loose = /LOOSE/.test(item.condition || '');
  let best = null;
  for (const c of candidates) {
    if (!c.name) continue;
    const category = c.category || '';
    if (NON_GAME_CATEGORY.test(category) || HARDWARE.test(c.name)) continue;
    const got = category ? platformId(category) : '';
    if (want && got && got !== want) continue; // wrong console version
    const sim = similarity(item.title, c.name);
    if (sim < 0.34) continue;
    let score = sim * 100 + (want && got === want ? 25 : 0);
    if (LOOSE_NAME.test(c.name)) score += loose ? 12 : -20;
    if (!best || score > best.score) best = { ...c, score };
  }
  return best;
}

async function searchOnce(page, query) {
  const boxes = [];
  const onResponse = async (resp) => {
    try {
      const type = resp.request().resourceType();
      if (type !== 'xhr' && type !== 'fetch') return;
      if (!(resp.headers()['content-type'] || '').includes('json')) return;
      collectBoxes(await resp.json(), boxes);
    } catch { /* not JSON we care about */ }
  };
  page.on('response', onResponse);
  try {
    await page.goto(searchUrl(query), { waitUntil: 'domcontentloaded' });
    const deadline = Date.now() + 9000;
    let challengeUntil = 0;
    let dom = null;
    for (;;) {
      if (boxes.length) break;
      dom = await page.evaluate(extractCards).catch(() => null);
      if (dom && dom.challenge) {
        // Cloudflare usually clears itself within a few seconds in a real browser.
        if (!challengeUntil) challengeUntil = Date.now() + 15000;
        if (Date.now() > challengeUntil) {
          throw Object.assign(
            new Error('CeX is showing a Cloudflare check — tick the box in the scraper browser window, then press Retry.'),
            { challenge: true },
          );
        }
        await page.waitForTimeout(500);
        continue;
      }
      if (dom && (dom.cards.length || dom.empty)) {
        await page.waitForTimeout(250); // give the JSON listener a moment; its data is cleaner
        break;
      }
      if (Date.now() > deadline) break;
      await page.waitForTimeout(150);
    }
    if (boxes.length) return { candidates: boxes, via: 'api' };
    return { candidates: (dom ? dom.cards : []).map(parseDomCard), via: 'page' };
  } finally {
    page.off('response', onResponse);
  }
}

async function lookupCex(page, item) {
  const queries = [[item.title, item.console].filter(Boolean).join(' ')];
  if (item.console) queries.push(item.title); // retry without the console if CeX finds nothing
  for (const q of queries) {
    const { candidates, via } = await searchOnce(page, q);
    const best = pickBest(candidates, item);
    if (best) {
      return {
        name: best.name,
        platform: best.category,
        cash: best.cash,
        voucher: best.voucher,
        sell: best.sell,
        image: best.image,
        url: best.id ? productUrl(best.id) : searchUrl(q),
        via,
      };
    }
  }
  return null;
}

module.exports = { lookupCex };