/*
 * Flipnizzy scraper — the one place that knows how CeX, eBay and Vinted work.
 *
 * Both apps load this file:
 *   • Android: evaluated in hidden WebViews (WebScraper.kt)
 *   • Desktop: evaluated in hidden WebView2 windows (src-tauri/src/scraper.rs)
 *   • Tests:   required by Node (shared/tests)
 *
 * The apps only navigate and poll. Everything about the sites — search URLs, reading the page,
 * matching the right CeX product, filtering eBay sold listings — lives here, so a fix here fixes both.
 *
 * Inside a page the apps run:  window.FlipScraper.plan(kind, q, s)  then poll  window.FlipScraper.read(kind, q, s, final)
 *   kind  'cex' | 'ebay' | 'vinted'
 *   q     { title, console, condition }   condition: BOXED | LOOSE_CARTRIDGE | LOOSE_DISC
 *   s     the app's eBay settings (ebayUkOnly, ebayUsedOnly, ebayCategoryOnly, ebayExcludeBundles, ebayExcludeMulti)
 *
 * read() returns { status, ... }:
 *   stale      the old page is still showing — keep polling
 *   loading    page not ready yet — keep polling (unless final)
 *   challenge  Cloudflare / eBay / Vinted bot check — wait a bit, then ask the user to solve it
 *   signin     eBay wants you signed in to show sold prices
 *   blocked    eBay "Something went wrong on our end" page
 *   neterror   the page failed to load
 *   done       { result } — CeX: the best match or null; eBay: { url, sales, skipped, multi };
 *              Vinted: { url, listings, skipped } (listings for sale now: Vinted has no sold prices)
 *              more: true means "found nothing, try the next address in the plan if there is one"
 */
(function (root, factory) {
  // In a web page the app sets FZ_PLATFORMS first. Pages can define their own `require`/`module`
  // (eBay uses AMD), so only fall back to Node's when FZ_PLATFORMS is missing.
  const inPage = Boolean(root.FZ_PLATFORMS);
  const platforms = inPage ? root.FZ_PLATFORMS : require('../platforms.json').platforms;
  const api = factory(platforms);
  if (!inPage && typeof module === 'object' && module.exports) module.exports = api;
  else root.FlipScraper = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, (PLATFORM_TABLE) => {
  'use strict';

  // ───────────────────────── consoles & title matching ─────────────────────────
  const PLATFORMS = PLATFORM_TABLE.map((p) => ({ ...p, re: new RegExp(p.pattern, 'i') }));

  function platformId(text) {
    const s = String(text || '');
    if (!s.trim()) return '';
    const hit = PLATFORMS.find((p) => p.re.test(s));
    return hit ? hit.id : '';
  }

  /** "ps4" / "Sony PS4" / "playstation 4" → "PlayStation 4"; unknown names are kept as typed. */
  function canonicalConsole(text) {
    const s = String(text || '').replace(/\s+/g, ' ').trim();
    const id = platformId(s);
    const hit = PLATFORMS.find((p) => p.id === id);
    return hit ? hit.name : s;
  }

  const ROMAN = { ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8', ix: '9', x: '10', xi: '11', xii: '12', xiii: '13', xv: '15' };
  const STOP = new Set(['the', 'a', 'an', 'of', 'and', 'edition', 'game', 'games', 'for', 'nintendo', 'playstation', 'sony', 'xbox', 'microsoft', 'sega', 'switch']);

  function tokens(s) {
    return new Set(
      String(s || '')
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/&/g, ' and ')
        .replace(/['’]/g, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .split(' ')
        .filter(Boolean)
        .map((w) => ROMAN[w] || w)
        .filter((w) => !STOP.has(w)),
    );
  }

  /** 0..1 — how well a shop's product name matches the title we searched for. */
  function similarity(query, candidate) {
    const a = tokens(query);
    const b = tokens(candidate);
    if (!a.size || !b.size) return 0;
    let hit = 0;
    for (const w of a) if (b.has(w)) hit++;
    return (hit / a.size) * 0.7 + (hit / b.size) * 0.3;
  }

  // ───────────────────────── CeX ─────────────────────────
  const CEX_HARDWARE = /\b(controller|console|headset|joy-?con|kinect|nunchuk|steering wheel|charging|charger|memory card|amiibo|power supply)\b/i;
  const CEX_NON_GAME = /consoles|accessor|hardware|controller|phones|tablets|electronics|dvd|blu-?ray|film|music|book/i;
  const CEX_LOOSE_NAME = /\b(unboxed|cart(ridge)? only|disc only|no (case|box))\b/i;
  const ONE_PRICE = /£\s*([\d,]+(?:\.\d{1,2})?)/;
  const ALL_PRICES = /£\s*([\d,]+(?:\.\d{1,2})?)/g;

  const cexSearchUrl = (query) => `https://uk.webuy.com/sell/search?stext=${encodeURIComponent(query)}`;
  const cexProductUrl = (id) => `https://uk.webuy.com/product-detail?id=${encodeURIComponent(id)}`;

  /** Search with the console first, then the title alone. */
  function cexQueries(q) {
    const first = [q.title, q.console].filter((x) => x && String(x).trim()).join(' ');
    return q.console && String(q.console).trim() ? [first, q.title] : [first];
  }

  function num(v) {
    const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/[£,\s]/g, ''));
    return Number.isFinite(n) ? n : 0;
  }

  function absolutize(u) {
    if (!u || u.startsWith('data:')) return '';
    if (u.startsWith('//')) return `https:${u}`;
    if (u.startsWith('/')) return `https://uk.webuy.com${u}`;
    return u;
  }

  /** Fallback when the site's JSON wasn't captured: reads a product card's visible text. */
  function parseCexCard(card) {
    const text = String(card.text || '');
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
    const category = lines.find((l) => /\b(games|consoles|accessories)\b/i.test(l) && !l.includes('£')) || '';
    const name = (lines.find((l) => l.length > 2 && !l.includes('£') && l !== category
      && !/★|^(cash|voucher|trade|sell|we (buy|sell)|in stock|out of stock|add to|exchange|rating)/i.test(l)) || '')
      .replace(/\s+/g, ' ');
    const lineValue = (re) => {
      const line = lines.find((l) => re.test(l) && l.includes('£'));
      const m = line && line.match(ONE_PRICE);
      return m ? num(m[1]) : null;
    };
    const all = [...text.matchAll(ALL_PRICES)].map((m) => num(m[1]));
    const cash = lineValue(/cash/i) ?? all[0] ?? 0;
    const voucher = lineValue(/voucher|exchange/i) ?? all[1] ?? 0;
    let id = '';
    try { id = new URL(card.href).searchParams.get('id') || ''; } catch { /* ignore */ }
    return { id, name, category, cash, voucher, sell: 0, image: absolutize(card.image) };
  }

  /** The candidate that is really this game on this console (or null). */
  function pickCexBest(candidates, q) {
    const want = platformId(q.console);
    const loose = /LOOSE/.test(q.condition || '');
    let best = null;
    for (const c of candidates) {
      if (!c.name) continue;
      const category = c.category || '';
      if (CEX_NON_GAME.test(category) || CEX_HARDWARE.test(c.name)) continue;
      const got = category ? platformId(category) : '';
      if (want && got && got !== want) continue; // wrong console version
      const sim = similarity(q.title, c.name);
      if (sim < 0.34) continue;
      let score = sim * 100 + (want && got === want ? 25 : 0);
      if (CEX_LOOSE_NAME.test(c.name)) score += loose ? 12 : -20;
      if (!best || score > best.score) best = { ...c, score };
    }
    return best;
  }

  function cexResult(best, via, searchUrl) {
    if (!best) return null;
    return {
      name: best.name,
      platform: best.category || '',
      cash: best.cash,
      voucher: best.voucher,
      sell: best.sell || 0,
      image: best.image || '',
      url: best.id ? cexProductUrl(best.id) : searchUrl,
      via,
    };
  }

  // ───────────────────────── eBay ─────────────────────────
  const MONTH = '(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*';
  const FULL_DATE = new RegExp(`(\\d{1,2}\\s+${MONTH}\\s+\\d{4})`, 'i');
  const SHORT_DATE = new RegExp(`\\b(?:Sold|Ended)\\s+(\\d{1,2}\\s+${MONTH})`, 'i');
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

  function ebaySearchUrl(q, s) {
    const words = [q.title, q.console];
    if (q.condition === 'LOOSE_CARTRIDGE') words.push('cartridge only');
    if (q.condition === 'LOOSE_DISC') words.push('disc only');
    if (s.ebayExcludeBundles && !BUNDLE.test(q.title)) words.push('-bundle -joblot');
    if (s.ebayExcludeMulti && !/\bchoos/i.test(q.title)) words.push('-choose');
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

  function parseEbaySale({ text, link, title }) {
    text = String(text || '');
    let price = null;
    let range = false;
    for (const m of text.matchAll(ALL_PRICES)) {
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
    return { price, postage, range, date: dm ? dm[1] : '', link: link || '', title: title || '', bestOffer: /best offer accepted/i.test(text) };
  }

  /** Why a sold listing shouldn't count for this game ('' = keep it). */
  function ebayRejectReason(sale, q, s) {
    if (s.ebayExcludeMulti && sale.range) return 'multi';
    const t = sale.title || '';
    if (!t) return '';
    if (s.ebayExcludeMulti && MULTI_CHOICE.test(t) && !MULTI_CHOICE.test(q.title)) return 'multi';
    if (PARTS_ONLY.test(t)) return 'parts';
    if (s.ebayExcludeBundles && BUNDLE.test(t) && !BUNDLE.test(q.title)) return 'bundle';
    if (q.condition === 'BOXED' && LOOSE.test(t) && !LOOSE.test(q.title)) return 'loose';
    return '';
  }

  function processEbayRows(url, rows, q, s) {
    const sales = [];
    const seen = new Set();
    let skipped = 0;
    let multi = 0;
    for (const raw of rows) {
      const sale = parseEbaySale(raw);
      if (!sale) continue;
      if (sale.link && seen.has(sale.link)) continue; // same listing twice
      if (sale.link) seen.add(sale.link);
      const reason = ebayRejectReason(sale, q, s);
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

  // ───────────────────────── Vinted ─────────────────────────
  // Vinted never shows what something sold for, and sold items drop out of its search. So this reads the
  // listings that are up now: asking prices, not sales.
  const MAX_LISTINGS = 20;
  const NOT_THE_GAME = /\b(controllers?|headset|joy-?cons?|amiibo|poster|figures?|figurine|plush|key\s?ring|strategy guide|soundtrack|t-?shirt|no (?:game|disc|cartridge))\b/i;
  /** Words sellers often leave out ("Mario Odyssey"), so a title doesn't have to have them. */
  const OPTIONAL_WORDS = new Set(['super', 'legend', 'marvel', 'marvels', 'tom', 'clancys', 'ea', 'sports', 'hd', 'remastered', 'remaster', 'new']);
  const FAMILY = { ps1: 'ps', ps2: 'ps', ps3: 'ps', ps4: 'ps', ps5: 'ps', psp: 'ps', vita: 'ps', xbox: 'xbox', xone: 'xbox', x360: 'xbox', xseries: 'xbox' };

  /** Search the Games category with the console first, then the title alone. */
  function vintedSearchUrl(query) {
    return `https://www.vinted.co.uk/catalog?${new URLSearchParams({ search_text: query, 'catalog[]': '3026' })}`;
  }

  /** The consoles a listing's title names, and the title without them. */
  function splitConsoles(title) {
    let rest = String(title || '');
    const ids = [];
    for (const p of PLATFORMS) { // most specific first, so "Wii U" isn't also "Wii"
      if (!p.re.test(rest)) continue;
      ids.push(p.id);
      rest = rest.replace(new RegExp(p.pattern, 'gi'), ' ');
    }
    // Just "PlayStation" or "Xbox" says the make, not which one.
    const vague = (id) => (id === 'ps1' && !/\bps\s?(?:1|one|x)\b|playstation\s*(?:1|one)\b/i.test(title))
      || (id === 'xbox' && !/\boriginal\b/i.test(title));
    return { ids: ids.filter((id) => !vague(id)), makes: ids.filter(vague).map((id) => FAMILY[id]), rest };
  }

  /** "Mario Kart 8, brand: Nintendo, condition: Very good, £20.00, £21.70 includes Buyer Protection" → its parts. */
  function parseVintedCard({ label, price, link }) {
    const text = String(label || '').replace(/\s+/g, ' ').trim();
    const cut = text.search(/,\s*(?:brand|condition|size|model|platform|colou?r):|,\s*£\s*[\d,.]+(?:,|\s|$)/i);
    const title = (cut >= 0 ? text.slice(0, cut) : text).trim();
    const details = cut >= 0 ? text.slice(cut) : '';
    // The seller's price comes first; the second one adds Vinted's buyer fee.
    const m = String(price || '').match(ONE_PRICE) || details.match(ONE_PRICE);
    const amount = m ? money(m[1]) : 0;
    if (!title || !(amount > 0)) return null;
    const cond = details.match(/condition:\s*([^,]+)/i);
    return { price: amount, title, condition: cond ? cond[1].trim() : '', link: link || '' };
  }

  /** Why a Vinted listing isn't this game ('' = keep it). Its search is loose, so the title has to match properly. */
  function vintedRejectReason(listing, q, searched) {
    const t = splitConsoles(listing.title);
    const want = platformId(q.console);
    if (want) {
      const other = !t.ids.includes(want) && (t.ids.length > 0 || t.makes.some((make) => make !== FAMILY[want]));
      if (other) return 'console';
      // We searched for the title alone, so a listing that doesn't say which console could be for any of them.
      if (!t.ids.length && searched && !platformId(searched)) return 'console';
    }
    const mine = tokens(splitConsoles(q.title).rest);
    const theirs = tokens(t.rest.replace(/\b(?:pegi|aged?|ages|rated|cert)\s*\d+\+?|\b\d+\s*\+|£\s*[\d.]+/gi, ' '));
    // Sequel numbers have to agree both ways: FIFA 22 isn't FIFA 23, and Spider-Man isn't Spider-Man 2.
    const sequel = (set) => [...set].filter((w) => /^\d+$/.test(w) && w !== '1');
    if (sequel(mine).some((n) => !theirs.has(n)) || sequel(theirs).some((n) => Number(n) <= 40 && !mine.has(n))) return 'title';
    let need = [...mine].filter((w) => !OPTIONAL_WORDS.has(w));
    if (!need.length) need = [...mine];
    if (!need.length || need.filter((w) => theirs.has(w)).length / need.length < 0.75) return 'title';
    if (NOT_THE_GAME.test(listing.title) && !NOT_THE_GAME.test(q.title)) return 'parts';
    return ebayRejectReason(listing, q, { ebayExcludeBundles: true, ebayExcludeMulti: true });
  }

  function processVintedCards(url, cards, q, searched) {
    let listings = [];
    let skipped = 0;
    for (const raw of cards) {
      const listing = parseVintedCard(raw);
      if (!listing) continue;
      if (vintedRejectReason(listing, q, searched)) skipped++;
      else if (listings.length < MAX_LISTINGS) listings.push(listing);
    }
    // Pricing a loose copy: loose listings are the fair comparison, if there are any.
    if (/LOOSE/.test(q.condition || '')) {
      const loose = listings.filter((l) => LOOSE.test(l.title));
      if (loose.length) listings = loose;
    }
    return { url, listings, skipped };
  }

  // ───────────────────────── page readers (need a DOM) ─────────────────────────
  const txt = (el) => ((el && (el.innerText || el.textContent)) || '').replace(/[ \t ]+/g, ' ').trim();

  /** Common checks before reading a page. Returns a status object, or null to carry on. */
  function pageState() {
    if (window.__fzStale) return { status: 'stale' };
    if (!/^https?:$/.test(location.protocol)) {
      return location.href === 'about:blank' ? { status: 'stale' } : { status: 'neterror', href: location.href };
    }
    return null;
  }

  /**
   * Is this a bot check? Cloudflare's newer pages don't always say "Just a moment", so look for its
   * markers too (challenge form, Turnstile widget, the challenge script's settings object).
   */
  const CHECK_WORDS = /just a moment|attention required|verify(ing)? (that )?you('|’)?re (a )?human|verify you are human|checking your browser|performing security verification|pardon our interruption/i;
  function isBotCheck(getBodyText = () => txt(document.body)) {
    // Cheap checks first; the page text (layout work on a big page) only if they don't decide it.
    if (window._cf_chl_opt) return true;
    if (location.pathname.includes('/splashui/') || location.pathname.includes('/cdn-cgi/challenge-platform/')) return true;
    if (document.querySelector('iframe[src*="captcha-delivery.com"], script[src*="captcha-delivery.com"]')) return true; // Vinted's (DataDome)
    if (document.querySelector(
      '#challenge-form, #challenge-running, #challenge-stage, #challenge-success-text, [name="cf-turnstile-response"], '
      + 'iframe[src*="challenges.cloudflare.com"], script[src*="/cdn-cgi/challenge-platform/"]',
    )) return true;
    if (CHECK_WORDS.test(document.title || '')) return true;
    return CHECK_WORDS.test(getBodyText().slice(0, 800));
  }

  /** The page's visible text, read at most once per call (it's the slow part on a big page). */
  function lazyBodyText() {
    let text = null;
    return () => {
      if (text === null) text = txt(document.body);
      return text;
    };
  }

  /**
   * For the browser window the person sees: is the bot check still showing? Returns
   * { status: 'challenge' | 'clear' | 'loading', href }. The apps close the window and retry once it's clear.
   */
  function pageCheck() {
    if (!/^https?:$/.test(location.protocol)) return { status: 'loading', href: location.href };
    if (isBotCheck()) return { status: 'challenge', href: location.href };
    if (document.readyState !== 'complete') return { status: 'loading', href: location.href };
    return { status: 'clear', href: location.href };
  }

  function readCex(q, final) {
    const early = pageState();
    if (early) return early;
    const searchUrl = location.href;
    const bodyText = lazyBodyText();
    if (isBotCheck(bodyText)) {
      return { status: 'challenge', href: location.href };
    }

    // The visible product cards (also tells us the search results have rendered).
    const seen = new Set();
    const cards = [];
    for (const a of document.querySelectorAll('a[href*="product-detail"]')) {
      if (seen.has(a.href)) continue;
      let el = a;
      for (let i = 0; i < 8 && el.parentElement; i++) {
        el = el.parentElement;
        const text = el.innerText || el.textContent || '';
        if (text.includes('£')) {
          seen.add(a.href);
          const img = el.querySelector('img');
          cards.push({ text, href: a.href, image: img ? (img.getAttribute('data-src') || img.getAttribute('src') || '') : '' });
          break;
        }
      }
      if (cards.length >= 30) break;
    }
    const empty = !cards.length && /no (results|products) found|0 results|couldn.t find any/i.test(bodyText().slice(0, 4000));

    // 1) The product JSON captured by cex-hook.js — cleanest data. The site loads it in several responses
    //    (search results, recommendations…), so wait until the results are on screen or the data has settled.
    const boxes = (window.__fzBoxes || []).slice(0, 80);
    if (boxes.length && (final || cards.length || empty || Date.now() - (window.__fzBoxesAt || 0) > 400)) {
      return { status: 'done', via: 'api', count: boxes.length, result: cexResult(pickCexBest(boxes, q), 'api', searchUrl) };
    }
    if (boxes.length) return { status: 'loading' };

    // 2) No JSON: read the cards themselves.
    if (cards.length || empty) {
      // Give the JSON hook a moment to catch up; its data is cleaner than the page text.
      if (!final) {
        if (!window.__fzCardsAt) window.__fzCardsAt = Date.now();
        if (Date.now() - window.__fzCardsAt < 300) return { status: 'loading' };
      }
      const parsed = cards.map(parseCexCard);
      return { status: 'done', via: 'page', count: parsed.length, result: cexResult(pickCexBest(parsed, q), 'page', searchUrl) };
    }
    if (final) return { status: 'done', via: 'page', count: 0, result: null };
    return { status: 'loading' };
  }

  function readEbay(q, s, final) {
    const early = pageState();
    if (early) return early;
    const url = ebaySearchUrl(q, s);
    const bodyText = txt(document.body); // eBay needs it every time (sign-in, block and empty checks)
    const head = `${document.title || ''} ${bodyText.slice(0, 800)}`;
    const allLinks = document.querySelectorAll('a[href*="/itm/"]');
    const debug = { title: document.title || '', url: location.href, links: allLinks.length, mode: '', body: bodyText.slice(0, 300) };

    if (isBotCheck(() => bodyText)) {
      return { status: 'challenge', href: location.href };
    }
    // eBay only shows sold listings to signed-in users; otherwise it bounces to signin.ebay.co.uk.
    if (/^signin\./i.test(location.hostname) || /\/signin(\/|$)/i.test(location.pathname)) {
      return { status: 'signin', href: location.href };
    }
    // Soft block / outage page: "Error Page | eBay" — "Something went wrong on our end".
    if (/^error page/i.test(document.title || '') || /something went wrong on our end/i.test(head)) {
      return { status: 'blocked', href: location.href };
    }
    const noMatches = /no exact matches found|\b0 results/i.test(bodyText.slice(0, 3000));

    // The "Results matching fewer words" divider: anything after it isn't a match for our search.
    let divider = null;
    for (const el of document.querySelectorAll('li, div, h2, h3, span')) {
      const t = el.textContent || '';
      if (t.length < 200 && /matching fewer words/i.test(t) && (!divider || t.length < divider.textContent.length)) divider = el;
    }
    const afterDivider = (el) => divider && !divider.contains(el)
      && (divider.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);

    const titleOf = (card, link) => {
      let titleEl = card.querySelector('.s-card__title, .s-item__title, [role="heading"], h3');
      if (!titleEl) {
        for (const a of card.querySelectorAll('a[href*="/itm/"]')) if (txt(a)) { titleEl = a; break; }
      }
      return txt(titleEl || link)
        .replace(/opens in a new window or tab/gi, '')
        .replace(/^new listing\s*/i, '')
        .trim()
        .split('\n')[0];
    };

    const rows = [];
    const seen = new Set();
    const add = (card, link) => {
      const text = txt(card);
      if (!text || !text.includes('£')) return;
      if (/shop on ebay/i.test(text) && text.length < 160) return;
      const href = link.href.split('?')[0];
      if (seen.has(href)) return;
      seen.add(href);
      rows.push({ text, link: href, title: titleOf(card, link) });
    };

    // 1) Desktop results layout.
    const resultsRoot = document.querySelector('#srp-river-results') || document.querySelector('.srp-river-results')
      || document.querySelector('.srp-results');
    if (resultsRoot) {
      debug.mode = 'desktop';
      let lis = Array.from(resultsRoot.querySelectorAll('ul.srp-results > li, ul.srp-list > li'));
      if (!lis.length) lis = Array.from(resultsRoot.querySelectorAll('li.s-item, li.s-card, div.s-card'));
      for (const li of lis) {
        if (rows.length >= MAX_ROWS) break;
        const t = txt(li);
        if (/matching fewer words/i.test(t) && t.length < 400) break;
        if (afterDivider(li)) break;
        const link = li.querySelector('a[href*="/itm/"]');
        if (link) add(li, link);
      }
    }
    // 2) Any other layout (mobile, new designs): start from each listing link and climb to its card.
    if (!rows.length && allLinks.length) {
      debug.mode = 'fallback';
      for (const a of allLinks) {
        if (rows.length >= MAX_ROWS) break;
        if (afterDivider(a)) break;
        let el = a;
        for (let up = 0; up < 8 && el.parentElement; up++) {
          el = el.parentElement;
          const t = el.textContent || '';
          if (t.includes('£')) {
            if (t.length < 1500 && el.querySelectorAll('a[href*="/itm/"]').length <= 3) add(el, a);
            break;
          }
        }
      }
    }

    if (rows.length || noMatches || final) {
      const out = { status: 'done', result: processEbayRows(url, rows, q, s) };
      if (!rows.length && !noMatches) out.debug = debug; // loaded, but nothing we could read
      return out;
    }
    return { status: 'loading' };
  }

  function readVinted(q, final) {
    const early = pageState();
    if (early) return early;
    const searched = new URLSearchParams(location.search).get('search_text') || '';
    const url = location.href;

    // One card per listing link; the link's title (or the photo's description) has the name, condition and prices.
    const cards = [];
    const seen = new Set();
    for (const a of document.querySelectorAll('a[href*="/items/"]')) {
      const id = (a.pathname.match(/\/items\/(\d+)/) || [])[1];
      if (!id || seen.has(id)) continue;
      const card = a.closest(`[data-testid="grid-item"], [data-testid="product-item-id-${id}"]`) || a.parentElement;
      if (/\bsold\b/i.test(txt(card.querySelector('[data-testid$="--status"]')))) continue;
      const img = card.querySelector('img[alt]');
      const label = a.title || a.getAttribute('aria-label') || (img && img.alt) || '';
      const price = txt(card.querySelector('[data-testid$="--price-text"]'));
      if (!label || !(price || label).includes('£')) continue;
      seen.add(id);
      cards.push({ label, price, link: `https://www.vinted.co.uk${a.pathname}` });
    }
    if (cards.length) {
      const result = processVintedCards(url, cards, q, searched);
      return { status: 'done', result, more: !result.listings.length };
    }

    const bodyText = lazyBodyText();
    if (isBotCheck(bodyText)) return { status: 'challenge', href: location.href };
    const none = /no items (?:found|match)|couldn.t find any|nothing (?:found|here)|\b0 results/i.test(bodyText().slice(0, 4000));
    if (!none && !final) return { status: 'loading' };
    const out = { status: 'done', result: { url, listings: [], skipped: 0 }, more: true };
    if (!none) {
      out.debug = { title: document.title || '', url, links: document.querySelectorAll('a[href*="/items/"]').length, mode: '', body: bodyText().slice(0, 300) };
    }
    return out;
  }

  // ───────────────────────── entry points used by the apps ─────────────────────────
  /** The pages to open for a lookup, in order. CeX and Vinted try the next URL when one finds no match. */
  function plan(kind, q, s) {
    if (kind === 'cex') return { urls: cexQueries(q).map(cexSearchUrl) };
    if (kind === 'vinted') return { urls: cexQueries(q).map(vintedSearchUrl) };
    return { urls: [ebaySearchUrl(q, s || {})] };
  }

  function read(kind, q, s, final) {
    try {
      if (kind === 'cex') return readCex(q, Boolean(final));
      if (kind === 'vinted') return readVinted(q, Boolean(final));
      return readEbay(q, s || {}, Boolean(final));
    } catch (e) {
      return { status: 'error', error: String((e && e.message) || e) };
    }
  }

  return {
    VERSION: 1,
    plan,
    read,
    pageCheck,
    platformId,
    canonicalConsole,
    tokens,
    similarity,
    cexQueries,
    cexSearchUrl,
    cexProductUrl,
    parseCexCard,
    pickCexBest,
    ebaySearchUrl,
    parseEbaySale,
    ebayRejectReason,
    processEbayRows,
    vintedSearchUrl,
    parseVintedCard,
    vintedRejectReason,
    processVintedCards,
  };
}));
