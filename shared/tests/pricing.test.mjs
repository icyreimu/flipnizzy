// The desktop price maths must keep giving the golden answers (Android checks the same file).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const P = require('../runtime/pricing.js');
const g = JSON.parse(readFileSync(new URL('./pricing-golden.json', import.meta.url)));
const close = (a, b, msg) => {
  if (a == null || b == null) return assert.equal(a, b, msg);
  return assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} != ${b}`);
};

test('formatting', () => {
  for (const [n, s] of g.gbp) assert.equal(P.gbp(n == null ? NaN : n), s);
  for (const [n, s] of g.signed) assert.equal(P.signed(n), s);
});

test('source order and which are on', () => {
  for (const c of g.sources) {
    assert.deepEqual(P.sourceOrder(c.settings), c.order);
    assert.deepEqual(P.sources(c.settings), c.on);
  }
  assert.deepEqual(P.sources({}), ['ebay', 'cex'], 'eBay first, Vinted off until switched on');
  assert.deepEqual(P.sources({ useEbay: false, useCex: false, useVinted: false }), ['ebay'], 'never nothing');
});

test('eBay stats, totals and verdicts', () => {
  for (const c of g.cases) {
    const s = g.settings[c.settings];
    const b = g.bundles[c.bundle];
    b.forEach((game, i) => {
      const want = c.stats[i];
      if (!game.sales) return assert.equal(want, null);
      const st = P.ebayStats(game.sales, s);
      assert.equal(st.sales.length, want.used);
      close(st.median, want.median, 'median');
      close(st.mean, want.mean, 'mean');
      close(st.value, want.value, 'value');
    });
    b.forEach((game, i) => {
      const want = c.vinted[i];
      if (!game.vinted) return assert.equal(want, null);
      const st = P.vintedStats(game.vinted, s);
      assert.deepEqual(st.listings.map((l) => l.price), want.shown);
      assert.equal(st.count, want.count);
      close(st.low, want.low, 'low');
      return close(st.value, want.value, 'vinted value');
    });
    const t = P.totals(b, s);
    for (const k of ['n', 'cash', 'voucher', 'ebay', 'ebayNet', 'ebayCount', 'vinted', 'vintedCount']) close(t[k], c.totals[k], k);
    for (const v of c.verdicts) {
      const got = P.verdict(t, v.cost, v.target);
      assert.equal(got.route, v.route);
      close(got.value, v.value, 'value');
      close(got.maxOffer, v.maxOffer, 'maxOffer');
      close(got.profit ?? null, v.profit, 'profit');
      assert.equal(got.pct ?? null, v.pct);
      assert.equal(got.kind ?? null, v.kind);
    }
  }
});
