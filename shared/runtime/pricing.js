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

  /** Where prices come from, in the default order. Vinted only shows asking prices, so it's off until you want it. */
  const SOURCES = [
    { id: 'ebay', label: 'eBay', key: 'useEbay', on: true },
    { id: 'cex', label: 'CeX', key: 'useCex', on: true },
    { id: 'vinted', label: 'Vinted', key: 'useVinted', on: false },
  ];

  /** Every source in the user's order ("ebay,cex,vinted"): unknown names dropped, missing ones added at the end. */
  function sourceOrder(s) {
    const known = SOURCES.map((x) => x.id);
    const asked = String((s && s.sourceOrder) || '').split(',').map((x) => x.trim()).filter((x) => known.includes(x));
    return [...new Set([...asked, ...known])];
  }

  /** The sources that are switched on, in the user's order. Never empty: with everything off, eBay counts as on. */
  function sources(s) {
    const isOn = (id) => {
      const src = SOURCES.find((x) => x.id === id);
      const v = s && s[src.key];
      return typeof v === 'boolean' ? v : src.on;
    };
    const on = sourceOrder(s).filter(isOn);
    return on.length ? on : ['ebay'];
  }

  /** eBay figures for one game from its sold listings, using the user's settings. */
  function ebayStats(sales, s) {
    const used = (Array.isArray(sales) ? sales : []).slice(0, s.ebayCount);
    const prices = used.map((x) => x.price + (s.ebayIncludePostage ? x.postage || 0 : 0));
    const md = median(prices);
    const mn = mean(prices);
    return { sales: used, median: md, mean: mn, value: s.ebayStat === 'mean' ? mn : md };
  }

  /**
   * Vinted figures for one game from the listings that are up now. These are asking prices, not sales:
   * value is the median of every match, and listings are the cheapest few (what you'd be up against).
   */
  function vintedStats(listings, s) {
    const all = Array.isArray(listings) ? listings : [];
    const cheapest = [...all].sort((a, b) => a.price - b.price); // stable: ties keep Vinted's order
    return { listings: cheapest.slice(0, s.ebayCount), count: all.length, low: cheapest.length ? cheapest[0].price : null, value: median(all.map((x) => x.price)) };
  }

  /**
   * games: [{ cex: { cash, voucher } | null, sales: [...] | null, vinted: [...] | null }] — only the ones counted
   * in the totals. Sources that are switched off count for nothing.
   */
  function totals(games, s) {
    const on = sources(s);
    let vinted = 0;
    let vintedCount = 0;
    let cash = 0;
    let voucher = 0;
    let ebay = 0;
    let ebayCount = 0;
    for (const g of games) {
      if (g.cex && on.includes('cex')) {
        cash += g.cex.cash || 0;
        voucher += g.cex.voucher || 0;
      }
      if (g.sales && on.includes('ebay')) {
        const st = ebayStats(g.sales, s);
        if (st.value != null) {
          ebay += st.value;
          ebayCount++;
        }
      }
      if (g.vinted && on.includes('vinted')) {
        const { value } = vintedStats(g.vinted, s);
        if (value != null) {
          vinted += value;
          vintedCount++;
        }
      }
    }
    const ebayNet = ebay * (1 - s.ebayFeePct / 100) - s.ebayPostageCost * ebayCount;
    return { n: games.length, cash, voucher, ebay, ebayNet, ebayCount, vinted, vintedCount };
  }

  const TITLES = { good: 'Good flip', thin: 'Thin margin', bad: 'Pass' };

  /** Best selling route (Vinted isn't one: asking prices aren't sales), the most you can pay for the target profit, and (with a price) the verdict. */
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

  return { SOURCES, sourceOrder, sources, median, mean, ebayStats, vintedStats, totals, verdict, gbp, signed };
}));