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
    const t = P.totals(b, s);
    for (const k of ['n', 'cash', 'voucher', 'ebay', 'ebayNet', 'ebayCount']) close(t[k], c.totals[k], k);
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
