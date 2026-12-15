/* Flipnizzy price maths — the reference implementation. The desktop window loads this file; Android mirrors it
   in Pricing.kt, and shared/tests checks both give the same answers (golden file: shared/tests/pricing-golden.json). */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FlipPricing = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  'use strict';

  const median = (a) => {
    if (!a.length) return null;
    const s = [...a].sort((x, y) => x - y);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);

  /** eBay figures for one game from its sold listings, using the user's settings. */
  function ebayStats(sales, s) {
    const used = (Array.isArray(sales) ? sales : []).slice(0, s.ebayCount);
    const prices = used.map((x) => x.price + (s.ebayIncludePostage ? x.postage || 0 : 0));
    const md = median(prices);
    const mn = mean(prices);
    return { sales: used, median: md, mean: mn, value: s.ebayStat === 'mean' ? mn : md };
  }

  /** games: [{ cex: { cash, voucher } | null, sales: [...] | null }] — only the ones counted in the totals. */
  function totals(games, s) {
    let cash = 0;
    let voucher = 0;
    let ebay = 0;
    let ebayCount = 0;
    for (const g of games) {
      if (g.cex) {
        cash += g.cex.cash || 0;
        voucher += g.cex.voucher || 0;
      }
      if (g.sales) {
        const st = ebayStats(g.sales, s);
        if (st.value != null) {
          ebay += st.value;
          ebayCount++;
        }
      }
    }
    const ebayNet = ebay * (1 - s.ebayFeePct / 100) - s.ebayPostageCost * ebayCount;
    return { n: games.length, cash, voucher, ebay, ebayNet, ebayCount };
  }

  const TITLES = { good: 'Good flip', thin: 'Thin margin', bad: 'Pass' };

  /** Best selling route, the most you can pay for the target profit, and (with a price) the verdict. */
  function verdict(t, cost, target) {
    const routes = [['CeX cash', t.cash], ['CeX voucher', t.voucher], ['eBay', t.ebayNet]];
    const [route, value] = routes.reduce((a, b) => (b[1] > a[1] ? b : a));
    const maxOffer = value - target;
    if (cost == null || !Number.isFinite(cost)) return { route, value, maxOffer };
    const profit = value - cost;
    const pct = cost > 0 ? Math.round((profit / cost) * 100) : null;
    const kind = profit > 0 && profit >= target ? 'good' : profit > 0 ? 'thin' : 'bad';
    return { route, value, maxOffer, profit, pct, kind, title: TITLES[kind] };
  }

  const gbp = (n) => (Number.isFinite(n) ? `£${n.toFixed(2)}` : '—');
  const signed = (n) => `${n >= 0 ? '+' : '−'}£${Math.abs(n).toFixed(2)}`;

  return { median, mean, ebayStats, totals, verdict, gbp, signed };
}));