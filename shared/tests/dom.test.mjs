// Runs the page readers in a real Chromium against mock CeX/eBay/Vinted pages served at the real addresses,
// injected exactly the way the apps do it. Needs Playwright:  npm i -D playwright && npx playwright install chromium
// Skipped automatically when Playwright isn't installed (CI runs the plain-Node tests only).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

let chromium = null;
try {
  ({ chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright'));
} catch { /* not installed */ }

const here = (p) => new URL(p, import.meta.url);
const fixture = (name) => readFileSync(here(`./fixtures/${name}`), 'utf8');
const platforms = JSON.parse(readFileSync(here('../runtime/platforms.json'))).platforms;
const scraper = readFileSync(here('../runtime/scraper/flip-scraper.js'), 'utf8');
const hook = readFileSync(here('../runtime/scraper/cex-hook.js'), 'utf8');

/** The exact wrapper both apps build (WebScraper.kt / scraper.rs). */
const call = (expr) => `(function(){try{if(!window.FlipScraper){window.FZ_PLATFORMS=${JSON.stringify(platforms)};${scraper}\n}`
  + `return JSON.stringify(window.FlipScraper.${expr});}catch(e){return JSON.stringify({status:'error',error:String(e&&e.message||e)});}})()`;

const S = { ebayUkOnly: true, ebayUsedOnly: false, ebayCategoryOnly: true, ebayExcludeBundles: true, ebayExcludeMulti: true };
const MK8 = { title: 'Mario Kart 8 Deluxe', console: 'Nintendo Switch', condition: 'BOXED' };

const ROUTES = {
  'https://uk.webuy.com/sell/search?stext=Mario%20Kart%208%20Deluxe%20Nintendo%20Switch': ['cex-search.html'],
  'https://uk.webuy.com/api/search.json': ['cex-search.json', 'application/json'],
  'https://uk.webuy.com/api/related.json': ['cex-related.json', 'application/json'],
  'https://uk.webuy.com/sell/search?stext=Splatoon%203': ['cex-cards-only.html'],
  'https://uk.webuy.com/sell/search?stext=Nothing': ['cex-empty.html'],
  'https://uk.webuy.com/sell/search?stext=Blocked': ['cex-challenge.html'],
  'https://uk.webuy.com/sell/search?stext=Quiet': ['cex-challenge-quiet.html'],
  'https://www.ebay.co.uk/sch/desktop': ['ebay-desktop.html'],
  'https://www.ebay.co.uk/sch/mobile': ['ebay-mobile.html'],
  'https://signin.ebay.co.uk/ws/eBayISAPI.dll?SignIn': ['ebay-signin.html'],
  'https://www.ebay.co.uk/sch/error': ['ebay-error.html'],
  'https://www.ebay.co.uk/sch/challenge': ['ebay-challenge.html'],
  'https://www.ebay.co.uk/sch/empty': ['ebay-empty.html'],
  'https://www.vinted.co.uk/catalog?search_text=Mario+Kart+8+Deluxe+Nintendo+Switch&catalog%5B%5D=3026': ['vinted-search.html'],
  'https://www.vinted.co.uk/catalog?search_text=Nothing': ['vinted-empty.html'],
  'https://www.vinted.co.uk/catalog?search_text=Blocked': ['vinted-challenge.html'],
  'https://www.vinted.co.uk/catalog?search_text=Captcha': ['vinted-datadome.html'],
};

/** Navigate, then poll read() like the apps do. */
async function lookup(page, url, kind, q) {
  await page.evaluate('window.__fzStale = true');
  await page.goto(url);
  for (let i = 0; i < 40; i++) {
    const r = JSON.parse(await page.evaluate(call(`read(${JSON.stringify(kind)}, ${JSON.stringify(q)}, ${JSON.stringify(S)}, false)`)));
    if (r.status !== 'loading' && r.status !== 'stale') return r;
    await page.waitForTimeout(100);
  }
  return JSON.parse(await page.evaluate(call(`read(${JSON.stringify(kind)}, ${JSON.stringify(q)}, ${JSON.stringify(S)}, true)`)));
}

test('page readers on mock CeX, eBay and Vinted pages', { skip: !chromium && 'Playwright not installed' }, async (t) => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.addInitScript({ content: hook });
  await page.route('**/*', (route) => {
    const hit = ROUTES[route.request().url()];
    if (!hit) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ status: 200, contentType: `${hit[1] || 'text/html'}; charset=utf-8`, body: fixture(hit[0]) });
  });
  await page.goto('https://uk.webuy.com/sell/search?stext=Nothing');

  await t.test('plan() works on any page', async () => {
    const plan = JSON.parse(await page.evaluate(call(`plan('cex', ${JSON.stringify(MK8)}, {})`)));
    assert.equal(plan.urls[0], 'https://uk.webuy.com/sell/search?stext=Mario%20Kart%208%20Deluxe%20Nintendo%20Switch');
  });

  await t.test('CeX: product JSON captured by the hook (fetch + XHR)', async () => {
    const r = await lookup(page, 'https://uk.webuy.com/sell/search?stext=Mario%20Kart%208%20Deluxe%20Nintendo%20Switch', 'cex', MK8);
    assert.equal(r.status, 'done');
    assert.equal(r.via, 'api');
    assert.ok(r.count >= 3, 'search results captured');
    assert.equal(r.result.name, 'Mario Kart 8 Deluxe');
    assert.equal(r.result.cash, 18);
    assert.equal(r.result.url, 'https://uk.webuy.com/product-detail?id=045496420277');
    assert.equal(r.result.image, 'https://uk.webuy.com/img/mk8.jpg');
  });

  await t.test('CeX: loose copies prefer the unboxed listing', async () => {
    const r = await lookup(page, 'https://uk.webuy.com/sell/search?stext=Mario%20Kart%208%20Deluxe%20Nintendo%20Switch', 'cex',
      { ...MK8, condition: 'LOOSE_CARTRIDGE' });
    assert.equal(r.result.name, 'Mario Kart 8 Deluxe (Unboxed)');
  });

  await t.test('CeX: falls back to the visible cards', async () => {
    const r = await lookup(page, 'https://uk.webuy.com/sell/search?stext=Splatoon%203', 'cex', { title: 'Splatoon 3', console: 'Nintendo Switch', condition: 'BOXED' });
    assert.equal(r.via, 'page');
    assert.equal(r.result.name, 'Splatoon 3');
    assert.equal(r.result.cash, 12);
    assert.equal(r.result.image, 'https://img.webuy.com/spl3.jpg');
  });

  await t.test('CeX: no results and Cloudflare', async () => {
    const none = await lookup(page, 'https://uk.webuy.com/sell/search?stext=Nothing', 'cex', MK8);
    assert.equal(none.status, 'done');
    assert.equal(none.result, null);
    const cf = await lookup(page, 'https://uk.webuy.com/sell/search?stext=Blocked', 'cex', MK8);
    assert.equal(cf.status, 'challenge');
    // Newer Cloudflare pages without the usual wording are spotted by their markers.
    const quiet = await lookup(page, 'https://uk.webuy.com/sell/search?stext=Quiet', 'cex', MK8);
    assert.equal(quiet.status, 'challenge');
  });

  await t.test('pageCheck: tells the visible browser when the check has cleared', async () => {
    await page.goto('https://uk.webuy.com/sell/search?stext=Quiet');
    assert.equal(JSON.parse(await page.evaluate(call('pageCheck()'))).status, 'challenge');
    await page.goto('https://uk.webuy.com/sell/search?stext=Splatoon%203');
    await page.waitForLoadState('load');
    assert.equal(JSON.parse(await page.evaluate(call('pageCheck()'))).status, 'clear');
  });

  await t.test('eBay: desktop layout, filters and the "fewer words" divider', async () => {
    const r = await lookup(page, 'https://www.ebay.co.uk/sch/desktop', 'ebay', MK8);
    assert.equal(r.status, 'done');
    assert.deepEqual(r.result.sales.map((s) => s.price), [32, 27.5]);
    assert.equal(r.result.sales[0].postage, 2.99);
    assert.equal(r.result.sales[0].link, 'https://www.ebay.co.uk/itm/111');
    assert.equal(r.result.sales[1].bestOffer, true);
    assert.equal(r.result.skipped, 2);
    assert.equal(r.result.multi, 1);
  });

  await t.test('eBay: phone layout', async () => {
    const r = await lookup(page, 'https://www.ebay.co.uk/sch/mobile', 'ebay', { title: 'Super Mario Maker 2', console: 'Nintendo Switch', condition: 'BOXED' });
    assert.deepEqual(r.result.sales.map((s) => [s.title, s.price, s.postage]), [
      ['Super Mario Maker 2 Nintendo Switch', 24.99, 2.7],
      ['Super Mario Maker 2 Switch', 22.95, 0],
    ]);
  });

  await t.test('eBay: sign-in, error page, bot check and no results', async () => {
    assert.equal((await lookup(page, 'https://signin.ebay.co.uk/ws/eBayISAPI.dll?SignIn', 'ebay', MK8)).status, 'signin');
    assert.equal((await lookup(page, 'https://www.ebay.co.uk/sch/error', 'ebay', MK8)).status, 'blocked');
    assert.equal((await lookup(page, 'https://www.ebay.co.uk/sch/challenge', 'ebay', MK8)).status, 'challenge');
    const empty = await lookup(page, 'https://www.ebay.co.uk/sch/empty', 'ebay', MK8);
    assert.equal(empty.status, 'done');
    assert.equal(empty.result.sales.length, 0);
    assert.equal(empty.debug, undefined);
  });

  await t.test('Vinted: listings for sale, at the seller\'s price', async () => {
    const url = 'https://www.vinted.co.uk/catalog?search_text=Mario+Kart+8+Deluxe+Nintendo+Switch&catalog%5B%5D=3026';
    const r = await lookup(page, url, 'vinted', MK8);
    assert.equal(r.status, 'done');
    assert.equal(r.more, false);
    assert.deepEqual(r.result.listings.map((l) => [l.price, l.condition]), [[28, 'Very good'], [25, 'Good'], [1020, 'Satisfactory']]);
    assert.equal(r.result.listings[0].link, 'https://www.vinted.co.uk/items/1001-listing');
    assert.equal(r.result.skipped, 3, 'case only, Switch 2 and the bundle');
    assert.equal(r.result.url, url);
  });

  await t.test('Vinted: no results and bot check', async () => {
    const empty = await lookup(page, 'https://www.vinted.co.uk/catalog?search_text=Nothing', 'vinted', MK8);
    assert.equal(empty.status, 'done');
    assert.equal(empty.more, true, 'try the title alone next');
    assert.deepEqual(empty.result.listings, []);
    assert.equal(empty.debug, undefined);
    assert.equal((await lookup(page, 'https://www.vinted.co.uk/catalog?search_text=Blocked', 'vinted', MK8)).status, 'challenge');
    assert.equal(JSON.parse(await page.evaluate(call('pageCheck()'))).status, 'challenge');
    assert.equal((await lookup(page, 'https://www.vinted.co.uk/catalog?search_text=Captcha', 'vinted', MK8)).status, 'challenge');
  });

  await t.test('pages that define their own require/module still work', async () => {
    await page.goto('https://www.ebay.co.uk/sch/desktop');
    await page.evaluate('window.require = function(){ throw new Error("amd") }; window.module = { exports: {} };');
    const r = JSON.parse(await page.evaluate(call(`read('ebay', ${JSON.stringify(MK8)}, ${JSON.stringify(S)}, false)`)));
    assert.equal(r.status, 'done');
  });

  await browser.close();
});
