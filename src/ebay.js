'use strict';

const MONTH = '(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*';
const FULL_DATE = new RegExp(`(\\d{1,2}\\s+${MONTH}\\s+\\d{4})`, 'i');
const SHORT_DATE = new RegExp(`\\b(?:Sold|Ended)\\s+(\\d{1,2}\\s+${MONTH})`, 'i');
const PRICE = /£\s*([\d,]+(?:\.\d{1,2})?)/g;
const POSTAGE = /\+\s*£\s*([\d,]+(?:\.\d{1,2})?)\s*(?:postage|delivery|shipping|p&p)/i;
const BUNDLE = /\b(bundle|job\s?lot|joblot|games?\s+lot)\b|\bx\s?\d+\b|\b\d+\s*games\b/i;
const LOOSE = /\b(?:cart(?:ridge)?|disc|game)\s+only\b|\bno\s+(?:case|box)\b|\bunboxed\b|\bloose\b/i;
const PARTS_ONLY = /\b(?:case|box|cover|artwork|manual|steelbook)\s+only\b|\bempty\s+case\b|\breplacement\s+case\b/i;

// "Choose your game" listings: one listing, lots of games, the buyer picks one from a drop-down.
// Their sold price is whatever variation sold, so it says nothing about the game we're pricing.
const MULTI_CHOICE = new RegExp([
  String.raw`\bchoos(?:e|ing)\b`,
  String.raw`\bpick[\s-]*(?:&|and|n|['’]n['’]?)[\s-]*(?:mix|choose)\b`,
  String.raw`\b(?:pick|select)[\s-]+(?:your|ur|yr|a|any|from|the|one|game|games|title|titles)\b`,
  String.raw`\byou\s+(?:pick|choose|select)\b`,
  String.raw`\bmix\s*(?:&|and|n)\s*match\b`,
  String.raw`\b(?:build|make|create)[\s-]+(?:your|ur)[\s-]+(?:own[\s-]+)?bundle\b`,
  String.raw`\b(?:your|ur)\s+choice\b`,
  String.raw`\bchoice\s+of\b`,
  String.raw`\bmulti[\s-]*(?:listing|choice|variation)s?\b`,
  String.raw`\bmultiple\s+(?:titles|games|listings)\b`,
  String.raw`\b(?:titles|games)\s+(?:available|to\s+choose)\b`,
  String.raw`\b(?:various|many|huge\s+selection\s+of)\s+(?:titles|games)\b`,
  String.raw`\b(?:from|on)\s+(?:the\s+)?(?:list|menu|drop[\s-]?down)\b`,
  String.raw`\bdrop[\s-]?down\b`,
  String.raw`\bupdated\s+(?:daily|weekly|regularly)\b`,
  String.raw`\bper\s+(?:game|title)\b`,
  String.raw`\ba\s?-\s?z\b`,
  String.raw`\bfrom\s+£\s?\d`,
].join('|'), 'i');

const MAX_SALES = 10;
const MAX_ROWS = 40;
const money = (s) => parseFloat(String(s).replace(/,/g, ''));

function buildUrl(item, s) {
  const words = [item.title, item.console];
  if (item.condition === 'LOOSE_CARTRIDGE') words.push('cartridge only');
  if (item.condition === 'LOOSE_DISC') words.push('disc only');
  if (s.ebayExcludeBundles && !BUNDLE.test(item.title)) words.push('-bundle -joblot');
  if (s.ebayExcludeMulti && !/\bchoos/i.test(item.title)) words.push('-choose');
  const params = new URLSearchParams({
    _nkw: words.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim(),
    LH_Sold: '1',
    LH_Complete: '1',
    _sop: '13', // most recently ended first
    _ipg: '60',
  });
  if (s.ebayUkOnly) params.set('LH_PrefLoc', '1');
  if (s.ebayUsedOnly) params.set('LH_ItemCondition', '3000');
  if (s.ebayCategoryOnly) params.set('_sacat', '139973'); // Video Games
  return `https://www.ebay.co.uk/sch/i.html?${params}`;
}

/** Runs inside the eBay page. Stops at the "results matching fewer words" divider. */
function extractResults(maxRows) {
  const head = `${document.title || ''} ${document.body ? document.body.innerText.slice(0, 800) : ''}`;
  if (/pardon our interruption|checking your browser|verify (that )?you('|’)?re (a )?human/i.test(head) || location.pathname.includes('/splashui/')) {
    return { challenge: true, items: [], empty: false };
  }
  const root = document.querySelector('#srp-river-results') || document.querySelector('.srp-river-results') || document.querySelector('.srp-results');
  const body = document.body ? document.body.innerText.slice(0, 3000) : '';
  if (!root) return { challenge: false, items: [], empty: /no exact matches found|\b0 results/i.test(body) };

  let rows = Array.from(root.querySelectorAll('ul.srp-results > li, ul.srp-list > li'));
  if (!rows.length) rows = Array.from(root.querySelectorAll('li.s-item, li.s-card, div.s-card'));
  const items = [];
  for (const li of rows) {
    const text = (li.innerText || '').trim();
    if (!text) continue;
    if (/matching fewer words/i.test(text) && text.length < 400) break;
    if (!text.includes('£')) continue;
    if (/shop on ebay/i.test(text) && text.length < 160) continue;
    const link = li.querySelector('a[href*="/itm/"]');
    if (!link) continue;
    const titleEl = li.querySelector('.s-card__title, .s-item__title, [role="heading"]');
    const title = ((titleEl && titleEl.innerText) || link.innerText || '')
      .replace(/opens in a new window or tab/gi, '')
      .replace(/^new listing\s*/i, '')
      .trim()
      .split('\n')[0];
    items.push({ text, link: link.href.split('?')[0], title });
    if (items.length >= maxRows) break;
  }
  return { challenge: false, items, empty: !items.length && /no exact matches found|\b0 results/i.test(body) };
}

function parseSale({ text, link, title }) {
  let price = null;
  let range = false;
  for (const m of text.matchAll(PRICE)) {
    const before = text.slice(Math.max(0, m.index - 3), m.index);
    if (/\+\s*$/.test(before)) continue; // "+£2.99 postage"
    const v = money(m[1]);
    if (!(v > 0)) continue;
    price = v;
    // "£1.99 to £24.99" = a multi-variation listing, not one game's price.
    range = /^\s*to\s*£/i.test(text.slice(m.index + m[0].length, m.index + m[0].length + 12));
    break;
  }
  if (price == null) return null;
  let postage = null;
  const pm = text.match(POSTAGE);
  if (pm) postage = money(pm[1]);
  else if (/free (?:postage|delivery|shipping)/i.test(text)) postage = 0;
  const dm = text.match(FULL_DATE) || text.match(SHORT_DATE);
  return { price, postage, range, date: dm ? dm[1] : '', link, title, bestOffer: /best offer accepted/i.test(text) };
}

/** Why a sold listing shouldn't count for this game ('' = keep it). */
function rejectReason(sale, item, s) {
  if (s.ebayExcludeMulti && sale.range) return 'multi';
  const t = sale.title || '';
  if (!t) return '';
  if (s.ebayExcludeMulti && MULTI_CHOICE.test(t) && !MULTI_CHOICE.test(item.title)) return 'multi';
  if (PARTS_ONLY.test(t)) return 'parts';
  if (s.ebayExcludeBundles && BUNDLE.test(t) && !BUNDLE.test(item.title)) return 'bundle';
  if (item.condition === 'BOXED' && LOOSE.test(t) && !LOOSE.test(item.title)) return 'loose';
  return '';
}

async function lookupEbay(page, url, item, settings) {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  let data = null;
  const deadline = Date.now() + 8000;
  let challengeUntil = 0;
  for (;;) {
    data = await page.evaluate(extractResults, MAX_ROWS).catch(() => null);
    if (data && data.challenge) {
      if (!challengeUntil) challengeUntil = Date.now() + 12000;
      if (Date.now() > challengeUntil) {
        throw Object.assign(
          new Error('eBay is showing a bot check — solve it in the scraper browser window, then press Retry.'),
          { challenge: true },
        );
      }
      await page.waitForTimeout(500);
      continue;
    }
    if (data && (data.items.length || data.empty)) break;
    if (Date.now() > deadline) break;
    await page.waitForTimeout(150);
  }
  const sales = [];
  const seen = new Set();
  let skipped = 0;
  let multi = 0;
  for (const raw of (data && data.items) || []) {
    const sale = parseSale(raw);
    if (!sale) continue;
    if (sale.link) {
      if (seen.has(sale.link)) continue; // same listing twice
      seen.add(sale.link);
    }
    const reason = rejectReason(sale, item, settings);
    if (reason) {
      skipped++;
      if (reason === 'multi') multi++;
      continue;
    }
    sales.push(sale);
    if (sales.length >= MAX_SALES) break;
  }
  return { url, sales, skipped, multi };
}

module.exports = { buildUrl, lookupEbay };