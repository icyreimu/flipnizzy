// Checks flip-scraper.js still makes the same decisions as the original desktop code.
// Run: node --test shared/tests
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const F = require('../runtime/scraper/flip-scraper.js');
const golden = JSON.parse(readFileSync(new URL('./scraper-golden.json', import.meta.url)));
const { input, expected } = golden;

test('eBay sold listings are parsed the same way', () => {
  assert.deepEqual(input.rows.map((r) => F.parseEbaySale(r)), expected.sales);
});

test('eBay listings are filtered the same way', () => {
  let i = 0;
  for (const q of input.items) {
    for (const s of input.settings) {
      const got = input.rows.map((r) => {
        const sale = F.parseEbaySale(r);
        return sale ? F.ebayRejectReason(sale, q, s) : null;
      });
      assert.deepEqual(got, expected.reject[i], `item ${q.title} / settings #${i}`);
      assert.equal(F.ebaySearchUrl(q, s), expected.urls[i]);
      i++;
    }
  }
});

test('CeX cards are read and matched the same way', () => {
  const cards = input.cards.map(F.parseCexCard);
  assert.deepEqual(cards, expected.cards);
  input.queries.forEach((q, i) => {
    const best = F.pickCexBest(cards, q);
    assert.equal(best ? best.name : null, expected.best[i], `query ${JSON.stringify(q)}`);
  });
});

test('title similarity and console names match', () => {
  input.sim.forEach(([a, b], i) => assert.equal(F.similarity(a, b), expected.sim[i]));
  for (const [raw, name] of expected.consoles) assert.equal(F.canonicalConsole(raw), name);
});

test('processEbayRows keeps clean sales, counts the rest and stops at 10', () => {
  const s = input.settings[0];
  const q = input.items[0];
  const r = F.processEbayRows('u', input.rows, q, s);
  const kept = input.rows.map(F.parseEbaySale).filter((x) => x && !F.ebayRejectReason(x, q, s));
  assert.equal(r.sales.length, Math.min(10, kept.length));
  assert.ok(r.skipped >= r.multi);
});

test('plan() gives CeX a retry without the console', () => {
  assert.deepEqual(F.plan('cex', { title: 'FIFA 23', console: 'PlayStation 4' }).urls, [
    'https://uk.webuy.com/sell/search?stext=FIFA%2023%20PlayStation%204',
    'https://uk.webuy.com/sell/search?stext=FIFA%2023',
  ]);
  assert.equal(F.plan('cex', { title: 'FIFA 23', console: '' }).urls.length, 1);
});
