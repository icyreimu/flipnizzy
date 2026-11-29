'use strict';

const MONTH = '(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*';
const FULL_DATE = new RegExp(`(\\d{1,2}\\s+${MONTH}\\s+\\d{4})`, 'i');
const SHORT_DATE = new RegExp(`\\b(?:Sold|Ended)\\s+(\\d{1,2}\\s+${MONTH})`, 'i');
const PRICE = /£\s*([\d,]+(?:\.\d{1,2})?)/g;
const POSTAGE = /\+\s*£\s*([\d,]+(?:\.\d{1,2})?)\s*(?:postage|delivery|shipping|p&p)/i;
const BUNDLE = /\b(bundle|job\s?lot|joblot|games?\s+lot)\b|\bx\s?\d+\b|\b\d+\s*games\b/i;
const LOOSE = /\b(?:cart(?:ridge)?|disc|game)\s+only\b|\bno\s+(?:case|box)\b|\bunboxed\b|\bloose\b/i;
const PARTS_ONLY = /\b(?:case|box|cover|artwork|manual|steelbook)\s+only\b|\bempty\s+case\b|\breplacement\s+case\b/i;
const MAX_SALES = 10;
const money = (s) => parseFloat(String(s).replace(/,/g, ''));

function buildUrl(item, s) {
  const words = [item.title, item.console];
  if (item.condition === 'LOOSE_CARTRIDGE') words.push('cartridge only');
  if (item.condition === 'LOOSE_DISC') words.push('disc only');
  if (s.ebayExcludeBundles && !BUNDLE.test(item.title)) words.push('-bundle -joblot');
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
function extractResults() {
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
    if (items.length >= 25) break;
  }
  return { challenge: false, items, empty: !items.length && /no exact matches found|\b0 results/i.test(body) };
}

function parseSale({ text, link, title }) {
  let price = null;
  for (const m of text.matchAll(PRICE)) {
    const before = text.slice(Math.max(0, m.index - 3), m.index);
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 12);
    if (/\+\s*$/.test(before)) continue; // "+£2.99 postage"
    if (/^\s*to\s*£/i.test(after)) continue; // price range
    const v = money(m[1]);
    if (v > 0) { price = v; break; }
  }
  if (price == null) return null;
  let postage = null;
  const pm = text.match(POSTAGE);
  if (pm) postage = money(pm[1]);
  else if (/free (?:postage|delivery|shipping)/i.test(text)) postage = 0;
  const dm = text.match(FULL_DATE) || text.match(SHORT_DATE);
  return { price, postage, date: dm ? dm[1] : '', link, title, bestOffer: /best offer accepted/i.test(text) };
}

function keepSale(sale, item, s) {
  const t = sale.title || '';
  if (!t) return true;
  if (PARTS_ONLY.test(t)) return false;
  if (s.ebayExcludeBundles && BUNDLE.test(t) && !BUNDLE.test(item.title)) return false;
  if (item.condition === 'BOXED' && LOOSE.test(t) && !LOOSE.test(item.title)) return false;
  return true;
}

async function lookupEbay(page, url, item, settings) {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  let data = null;
  const deadline = Date.now() + 8000;
  let challengeUntil = 0;
  for (;;) {
    data = await page.evaluate(extractResults).catch(() => null);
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
  for (const raw of (data && data.items) || []) {
    const sale = parseSale(raw);
    if (sale && keepSale(sale, item, settings)) sales.push(sale);
    if (sales.length >= MAX_SALES) break;
  }
  return { url, sales };
}

module.exports = { buildUrl, lookupEbay };