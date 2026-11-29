'use strict';
/* global api */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const APP_NAME = 'Flipnizzy';
const HANDLE = '@icyreimu';

const ICONS = {
  scissors: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.12 15.88M14.47 14.48 20 20M8.12 8.12 12 12"/>',
  scan: '<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 12h10"/>',
  pause: '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>',
  play: '<path d="M6 4l14 8-14 8z"/>',
  trash: '<path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  edit: '<path d="M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  ext: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
};
const icon = (name) =>
  `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;

const COND_LABEL = { BOXED: 'Boxed', LOOSE_CARTRIDGE: 'Cart only', LOOSE_DISC: 'Disc only' };
const PLAT_SHORT = {
  'Nintendo Switch 2': 'NS2', 'Nintendo Switch': 'NSW', 'PlayStation 5': 'PS5', 'PlayStation 4': 'PS4',
  'PlayStation 3': 'PS3', 'PlayStation 2': 'PS2', PlayStation: 'PS1', 'PS Vita': 'VITA', PSP: 'PSP',
  'Xbox Series X': 'XSX', 'Xbox One': 'XB1', 'Xbox 360': '360', Xbox: 'XBOX', 'Wii U': 'WIIU', Wii: 'WII',
  'Nintendo 3DS': '3DS', 'Nintendo DS': 'DS', GameCube: 'GC', 'Game Boy Advance': 'GBA', 'Game Boy Color': 'GBC',
  'Game Boy': 'GB', 'Nintendo 64': 'N64', SNES: 'SNES', NES: 'NES', 'Sega Mega Drive': 'MD', Dreamcast: 'DC', PC: 'PC',
};
const BROWSER_LABEL = { connected: 'connected', connecting: 'starting…', error: 'failed to start', disconnected: 'closed', idle: 'not running' };

const state = {
  settings: null,
  items: new Map(),
  paused: false,
  cost: null,
  version: '',
  session: null,
  historyEntries: [],
};

// ───────────────────────── helpers ─────────────────────────
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const gbp = (n) => (Number.isFinite(n) ? `£${n.toFixed(2)}` : '—');
const signed = (n) => `${n >= 0 ? '+' : '−'}£${Math.abs(n).toFixed(2)}`;
const median = (a) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const thisYear = String(new Date().getFullYear());
const shortDate = (d) => String(d || '').replace(new RegExp(`\\s+${thisYear}$`), '');
const fmtDate = (ts) => new Date(ts).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const platShort = (p) => PLAT_SHORT[p] || String(p || '?').split(/\s+/).map((w) => w[0] || '').join('').slice(0, 4).toUpperCase();
const cexSearchUrl = (it) => `https://uk.webuy.com/sell/search?stext=${encodeURIComponent([it.title, it.console].filter(Boolean).join(' '))}`;
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

let toastTimer = 0;
function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

// ───────────────────────── header ─────────────────────────
function setStatus({ text, kind }) {
  const el = $('#status');
  el.className = `status ${kind || 'idle'}`;
  el.title = text;
  $('#status-text').textContent = text;
}

function setBrowserState(b) {
  const el = $('#browser-state');
  el.className = `bstate ${b}`;
  el.title = `Scraper browser: ${BROWSER_LABEL[b] || b} — click to show it`;
}

function updatePauseBtn() {
  const b = $('#btn-pause');
  b.innerHTML = `${icon(state.paused ? 'play' : 'pause')}<span>${state.paused ? 'Resume' : 'Pause'}</span>`;
  b.classList.toggle('on', state.paused);
  b.title = state.paused ? 'Resume clipboard scanning' : 'Pause clipboard scanning';
}

function syncModeSeg() {
  for (const b of $$('#mode-seg button')) b.classList.toggle('active', b.dataset.mode === state.settings.newScanMode);
}

function applyTheme() {
  const t = state.settings.theme;
  const dark = t === 'dark' || (t === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

function fillHints() {
  const hk = state.settings.hotkeys || {};
  const shot = api.platform === 'win32' ? '<kbd>Win</kbd> <kbd>Shift</kbd> <kbd>S</kbd>'
    : api.platform === 'darwin' ? '<kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>⌘</kbd> <kbd>4</kbd>' : 'your screenshot tool';
  $('#empty-shot').innerHTML = `Screenshot a listing with ${shot} — copied images are scanned automatically. You can also paste with <kbd>Ctrl</kbd> <kbd>V</kbd>, drop an image here, or type a game above.`;
  $('#empty-hotkeys').textContent = [
    hk.snip && `Snip & scan: ${hk.snip}`,
    hk.scanClipboard && `Rescan: ${hk.scanClipboard}`,
    hk.togglePause && `Pause: ${hk.togglePause}`,
    hk.toggleWindow && `Show/hide: ${hk.toggleWindow}`,
  ].filter(Boolean).join('   ·   ');
  $('#btn-snip').title = `Snip part of the screen and scan it${hk.snip ? ` (${hk.snip})` : ''}`;
}

// ───────────────────────── cards ─────────────────────────
function ebayStats(it) {
  if (it.ebay.status !== 'ok' || !it.ebay.data) return null;
  const s = state.settings;
  const sales = (it.ebay.data.sales || []).slice(0, s.ebayCount);
  const prices = sales.map((x) => x.price + (s.ebayIncludePostage ? x.postage || 0 : 0));
  const md = median(prices);
  const mn = mean(prices);
  return { sales, median: md, mean: mn, value: s.ebayStat === 'mean' ? mn : md };
}

const errRow = (msg) =>
  `<span class="err">${icon('alert')}${esc(msg)}<button type="button" class="retry" data-action="retry">Retry</button></span>`;

function cardHTML(it) {
  const cex = it.cex.status === 'ok' ? it.cex.data : null;
  const name = cex ? cex.name : it.title;
  const plat = it.console || (cex && cex.platform) || '';
  const titleTip = cex && cex.name.toLowerCase() !== it.title.toLowerCase() ? `AI read: ${it.title}` : name;

  const chips = [];
  if (plat) chips.push(`<span class="chip plat">${esc(plat)}</span>`);
  if (it.condition !== 'BOXED') chips.push(`<span class="chip cond">${COND_LABEL[it.condition] || it.condition}</span>`);
  if (it.confidence < 0.6) chips.push(`<span class="chip warn" title="The AI wasn't sure about this one — check the title">${icon('alert')}Check</span>`);

  let cexRow;
  if (it.cex.status === 'loading') cexRow = '<span class="skel w1"></span>';
  else if (it.cex.status === 'error') cexRow = errRow(it.cex.error);
  else if (!cex) cexRow = '<span class="muted">Not found on CeX</span>';
  else {
    cexRow = `<span class="pchip cash"><i>Cash</i>${gbp(cex.cash)}</span><span class="pchip voucher"><i>Voucher</i>${gbp(cex.voucher)}</span>`;
    if (cex.sell) cexRow += `<span class="pchip sell"><i>CeX sells</i>${gbp(cex.sell)}</span>`;
  }

  let ebayRow;
  const st = ebayStats(it);
  if (it.ebay.status === 'loading') ebayRow = '<span class="skel w2"></span>';
  else if (it.ebay.status === 'error') ebayRow = errRow(it.ebay.error);
  else if (!st || !st.sales.length) ebayRow = '<span class="muted">No recent sold listings</span>';
  else {
    ebayRow = st.sales.map((sale, i) => {
      const tip = [
        sale.title || 'Open sold listing',
        sale.postage ? `+£${sale.postage.toFixed(2)} postage` : '',
        sale.bestOffer ? 'Best offer accepted — real price may be lower' : '',
      ].filter(Boolean).join(' · ');
      return `<button type="button" class="sale${sale.bestOffer ? ' bo' : ''}" data-action="sale" data-idx="${i}" title="${esc(tip)}">${gbp(sale.price)}${sale.date ? `<em>${esc(shortDate(sale.date))}</em>` : ''}</button>`;
    }).join('');
    ebayRow += `<span class="stat">${state.settings.ebayStat === 'mean' ? 'avg' : 'median'} <b>${gbp(st.value)}</b></span>`;
  }

  const img = cex && cex.image ? `<img src="${esc(cex.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '';
  const ebayUrl = it.ebay.data && it.ebay.data.url;

  return `
    <button type="button" class="thumb" data-action="open-cex" title="Open on CeX"><span class="ph">${esc(platShort(plat))}</span>${img}</button>
    <div class="info">
      <div class="title-row"><span class="title" title="${esc(titleTip)}">${esc(name)}</span>${chips.join('')}</div>
      <div class="row"><span class="src cex">CeX</span>${cexRow}</div>
      <div class="row"><span class="src ebay">eBay</span>${ebayRow}</div>
    </div>
    <div class="actions">
      <label class="mini-switch" title="Include in totals"><input type="checkbox" data-action="include"${it.included ? ' checked' : ''}><span></span></label>
      <button type="button" class="pill cex" data-action="open-cex" title="Open on CeX">CeX ${icon('ext')}</button>
      <button type="button" class="pill ebay" data-action="open-ebay" title="Open eBay sold search"${ebayUrl ? '' : ' disabled'}>eBay ${icon('ext')}</button>
      <button type="button" class="ib" data-action="edit" title="Fix the title and search again">${icon('edit')}</button>
      <button type="button" class="ib" data-action="copy" title="Copy title">${icon('copy')}</button>
      <button type="button" class="ib danger" data-action="remove" title="Remove">${icon('x')}</button>
    </div>`;
}

function editHTML(it) {
  const options = Object.entries(COND_LABEL)
    .map(([value, label]) => `<option value="${value}"${value === it.condition ? ' selected' : ''}>${label}</option>`).join('');
  return `
    <div class="thumb"><span class="ph">${esc(platShort(it.console))}</span></div>
    <div class="edit">
      <input name="title" value="${esc(it.title)}" placeholder="Game title" spellcheck="false">
      <input name="console" value="${esc(it.console)}" list="consoles" placeholder="Console" spellcheck="false">
      <select name="condition">${options}</select>
      <button type="button" class="btn primary" data-action="save-edit">Search again</button>
      <button type="button" class="btn" data-action="cancel-edit">Cancel</button>
    </div>`;
}

function renderItem(it) {
  it.el.classList.toggle('editing', it.editing);
  it.el.classList.toggle('excluded', !it.included);
  it.el.classList.toggle('nomatch', it.cex.status === 'ok' && !it.cex.data);
  it.el.innerHTML = it.editing ? editHTML(it) : cardHTML(it);
}

function renderAll() {
  for (const it of state.items.values()) if (!it.editing) renderItem(it);
  scheduleTotals();
}

function ensureSession() {
  if (!state.session) state.session = { id: uid(), createdAt: Date.now(), thumb: '', notes: '' };
  return state.session;
}

function addItem(raw, preset = {}) {
  if (state.items.has(raw.id)) return;
  const it = {
    id: raw.id,
    title: raw.title,
    console: raw.console || '',
    condition: raw.condition || 'BOXED',
    confidence: raw.confidence ?? 1,
    included: preset.included ?? true,
    editing: false,
    cex: preset.cex || { status: 'loading' },
    ebay: preset.ebay || { status: 'loading' },
    el: document.createElement('article'),
  };
  it.el.className = 'card';
  it.el.dataset.id = it.id;
  state.items.set(it.id, it);
  $('#list').append(it.el);
  renderItem(it);
}

function removeItem(it) {
  state.items.delete(it.id);
  it.el.classList.add('leaving');
  setTimeout(() => it.el.remove(), 200);
  scheduleTotals();
}

function setCost(value, fromListing = false) {
  state.cost = Number.isFinite(value) ? value : null;
  $('#cost').value = state.cost == null ? '' : state.cost.toFixed(2);
  $('#cost-hint').hidden = !fromListing || state.cost == null;
  scheduleTotals();
}

function clearItems({ cancel = false } = {}) {
  if (cancel) api.cancelScan();
  state.items.clear();
  state.session = null;
  $('#list').replaceChildren();
  setCost(null);
}

function research(it) {
  it.confidence = 1;
  it.editing = false;
  it.cex = { status: 'loading' };
  it.ebay = { status: 'loading' };
  renderItem(it);
  scheduleTotals();
  api.research({ id: it.id, title: it.title, console: it.console, condition: it.condition });
}

function saveEdit(it) {
  const title = $('input[name="title"]', it.el).value.trim();
  if (!title) { toast('Enter a title'); return; }
  it.title = title;
  it.console = $('input[name="console"]', it.el).value.trim();
  it.condition = $('select[name="condition"]', it.el).value;
  research(it);
}

function onListClick(e) {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const card = btn.closest('.card');
  const it = card && state.items.get(card.dataset.id);
  if (!it) return;
  switch (btn.dataset.action) {
    case 'sale': {
      const sale = it.ebay.data && it.ebay.data.sales[Number(btn.dataset.idx)];
      if (sale && sale.link) api.openExternal(sale.link);
      break;
    }
    case 'open-cex':
      api.openExternal((it.cex.data && it.cex.data.url) || cexSearchUrl(it));
      break;
    case 'open-ebay':
      if (it.ebay.data && it.ebay.data.url) api.openExternal(it.ebay.data.url);
      break;
    case 'copy':
      api.copyText((it.cex.data && it.cex.data.name) || it.title);
      toast('Title copied');
      break;
    case 'remove':
      removeItem(it);
      break;
    case 'retry':
      research(it);
      break;
    case 'edit': {
      it.editing = true;
      renderItem(it);
      const input = $('input[name="title"]', it.el);
      input.focus();
      input.select();
      break;
    }
    case 'cancel-edit':
      it.editing = false;
      renderItem(it);
      break;
    case 'save-edit':
      saveEdit(it);
      break;
    default:
      break;
  }
}

// ───────────────────────── totals & verdict ─────────────────────────
function computeTotals() {
  const s = state.settings;
  let n = 0;
  let cash = 0;
  let voucher = 0;
  let ebay = 0;
  let ebayCount = 0;
  let pending = 0;
  let pendingAll = 0;
  for (const it of state.items.values()) {
    const loading = it.cex.status === 'loading' || it.ebay.status === 'loading';
    if (loading) pendingAll++;
    if (!it.included) continue;
    n++;
    if (loading) pending++;
    if (it.cex.status === 'ok' && it.cex.data) {
      cash += it.cex.data.cash || 0;
      voucher += it.cex.data.voucher || 0;
    }
    const st = ebayStats(it);
    if (st && st.value != null) {
      ebay += st.value;
      ebayCount++;
    }
  }
  const ebayNet = ebay * (1 - s.ebayFeePct / 100) - s.ebayPostageCost * ebayCount;
  return { n, total: state.items.size, cash, voucher, ebay, ebayNet, pending, pendingAll };
}

function animateNumber(el, to) {
  const from = el._value ?? 0;
  el._value = to;
  cancelAnimationFrame(el._raf);
  if (Math.abs(to - from) < 0.005) { el.textContent = gbp(to); return; }
  const start = performance.now();
  const step = (now) => {
    const p = Math.min(1, (now - start) / 380);
    const eased = 1 - (1 - p) ** 3;
    el.textContent = gbp(from + (to - from) * eased);
    if (p < 1) el._raf = requestAnimationFrame(step);
  };
  el._raf = requestAnimationFrame(step);
}

let totalsQueued = false;
function scheduleTotals() {
  if (totalsQueued) return;
  totalsQueued = true;
  requestAnimationFrame(() => {
    totalsQueued = false;
    renderTotals();
  });
}

function renderVerdict(t) {
  const el = $('#verdict');
  if (state.cost == null || !t.n) { el.hidden = true; return; }
  const routes = [['CeX cash', t.cash], ['CeX voucher', t.voucher], ['eBay', t.ebayNet]];
  const [route, value] = routes.reduce((a, b) => (b[1] > a[1] ? b : a));
  const profit = value - state.cost;
  const pct = state.cost > 0 ? Math.round((profit / state.cost) * 100) : null;
  const target = state.settings.targetProfit;
  const kind = profit > 0 && profit >= target ? 'good' : profit > 0 ? 'thin' : 'bad';
  const title = { good: 'Good flip', thin: 'Thin margin', bad: 'Pass' }[kind];
  el.hidden = false;
  el.className = `verdict ${kind}`;
  el.title = `Target profit ${gbp(target)} — change it in Settings → eBay & profit`;
  el.innerHTML = `<span class="v-title">${title}</span><span class="v-sub">${signed(profit)}${pct != null ? ` (${pct}%)` : ''} via ${route}${t.pending ? ' · pricing…' : ''}</span>`;
}

function renderTotals() {
  const s = state.settings;
  if (!s) return;
  const t = computeTotals();
  animateNumber($('#tot-cash .value'), t.cash);
  animateNumber($('#tot-voucher .value'), t.voucher);
  animateNumber($('#tot-ebay .value'), t.ebay);
  $('#tot-ebay-stat').textContent = s.ebayStat === 'mean' ? 'average' : 'median';
  $('#tot-count').innerHTML = `<b>${t.n}</b> game${t.n === 1 ? '' : 's'}${t.pending ? `<br>${t.pending} pricing…` : ''}`;

  const hasCost = state.cost != null && t.n > 0;
  const routes = [
    ['#tot-cash', t.cash, ''],
    ['#tot-voucher', t.voucher, ''],
    ['#tot-ebay', t.ebayNet, Math.abs(t.ebayNet - t.ebay) > 0.004 ? `net ${gbp(t.ebayNet)}` : ''],
  ];
  let best = null;
  for (const [sel, value, note] of routes) {
    const el = $(sel);
    const parts = note ? [note] : [];
    if (hasCost) {
      const profit = value - state.cost;
      parts.push(`<span class="${profit >= 0 ? 'up' : 'down'}">${signed(profit)}</span>`);
      if (!best || value > best.value) best = { el, value };
    }
    $('.sub', el).innerHTML = parts.join(' · ');
    el.classList.remove('best');
  }
  if (best && best.value > state.cost) best.el.classList.add('best');
  renderVerdict(t);
  $('#btn-clear').disabled = state.items.size === 0;
  $('#empty').hidden = state.items.size > 0;
  scheduleHistorySave(t);
}

// ───────────────────────── history ─────────────────────────
const partSnapshot = (p) => (p.status === 'loading' ? { status: 'error', error: 'Not finished' } : p);

function snapshot(t) {
  const s = state.session;
  return {
    id: s.id,
    createdAt: s.createdAt,
    thumb: s.thumb || '',
    notes: s.notes || '',
    cost: state.cost,
    totals: { n: t.n, cash: t.cash, voucher: t.voucher, ebay: t.ebay },
    items: [...state.items.values()].map((it) => ({
      id: it.id,
      title: it.title,
      console: it.console,
      condition: it.condition,
      confidence: it.confidence,
      included: it.included,
      cex: partSnapshot(it.cex),
      ebay: partSnapshot(it.ebay),
    })),
  };
}

let historyTimer = 0;
function scheduleHistorySave(t) {
  clearTimeout(historyTimer);
  if (!state.settings.saveHistory || !state.session || !t.total || t.pendingAll) return;
  historyTimer = setTimeout(() => api.saveHistory(snapshot(computeTotals())), 900);
}

async function openHistory() {
  state.historyEntries = (await api.listHistory()) || [];
  $('#history-search').value = '';
  renderHistory();
  $('#history').classList.add('open');
  $('#history-search').focus();
}

function closeHistory() {
  $('#history').classList.remove('open');
}

const entryNames = (e) => (e.items || []).map((i) => (i.cex && i.cex.status === 'ok' && i.cex.data ? i.cex.data.name : i.title));

function renderHistory() {
  const q = $('#history-search').value.trim().toLowerCase();
  const list = state.historyEntries.filter((e) => !q || entryNames(e).some((n) => String(n).toLowerCase().includes(q)));
  const box = $('#history-list');
  if (!state.settings.saveHistory) {
    box.innerHTML = '<div class="h-empty">History is turned off in Settings → General.</div>';
    return;
  }
  if (!list.length) {
    box.innerHTML = `<div class="h-empty">${q ? 'No saved scans match that.' : 'Bundles you price will show up here.'}</div>`;
    return;
  }
  box.innerHTML = list.map((e) => {
    const names = entryNames(e);
    const count = names.length;
    const tt = e.totals || {};
    return `
      <div class="h-row" data-id="${esc(e.id)}">
        ${e.thumb ? `<img src="${esc(e.thumb)}" alt="">` : '<div class="h-thumb"></div>'}
        <div class="h-info">
          <div class="h-title">${esc(names.slice(0, 3).join(' · '))}${count > 3 ? ` +${count - 3} more` : ''}</div>
          <div class="h-meta">${esc(fmtDate(e.createdAt || e.savedAt))} · ${count} game${count === 1 ? '' : 's'}${e.cost != null ? ` · price ${gbp(e.cost)}` : ''}</div>
          <div class="h-nums">
            <span class="pchip cash"><i>Cash</i>${gbp(tt.cash)}</span>
            <span class="pchip voucher"><i>Voucher</i>${gbp(tt.voucher)}</span>
            <span class="pchip ebay-t"><i>eBay</i>${gbp(tt.ebay)}</span>
          </div>
        </div>
        <div class="actions">
          <button type="button" class="btn" data-h="open">Open</button>
          <button type="button" class="ib danger" data-h="delete" title="Delete">${icon('x')}</button>
        </div>
      </div>`;
  }).join('');
}

function restoreEntry(entry) {
  api.cancelScan();
  clearItems();
  state.session = { id: entry.id, createdAt: entry.createdAt, thumb: entry.thumb || '', notes: entry.notes || '' };
  for (const raw of entry.items || []) addItem(raw, { cex: raw.cex, ebay: raw.ebay, included: raw.included });
  setCost(entry.cost == null ? null : Number(entry.cost));
  if (entry.thumb) {
    $('#scan-info').hidden = false;
    $('#scan-thumb').src = entry.thumb;
    $('#scan-eyebrow').textContent = `Saved scan · ${fmtDate(entry.createdAt)}`;
    $('#scan-notes').textContent = entry.notes || '';
  } else {
    $('#scan-info').hidden = true;
  }
  closeHistory();
  toast('Scan reopened — use Retry or ✎ to refresh any prices');
}

async function onHistoryClick(e) {
  const row = e.target.closest('.h-row');
  if (!row) return;
  const entry = state.historyEntries.find((x) => x.id === row.dataset.id);
  if (!entry) return;
  const action = e.target.closest('[data-h]');
  if (action && action.dataset.h === 'delete') {
    await api.deleteHistory(entry.id);
    state.historyEntries = state.historyEntries.filter((x) => x.id !== entry.id);
    renderHistory();
    return;
  }
  restoreEntry(entry);
}

// ───────────────────────── summary & CSV ─────────────────────────
function summaryText() {
  const s = state.settings;
  const lines = [`${APP_NAME} — bundle summary`, ''];
  for (const it of state.items.values()) {
    if (!it.included) continue;
    const cex = it.cex.status === 'ok' ? it.cex.data : null;
    const st = ebayStats(it);
    const cond = it.condition !== 'BOXED' ? ` [${COND_LABEL[it.condition]}]` : '';
    lines.push(`• ${cex ? cex.name : it.title}${it.console ? ` (${it.console})` : ''}${cond} — CeX ${cex ? `${gbp(cex.cash)} cash / ${gbp(cex.voucher)} voucher` : 'n/a'} — eBay ${st && st.value != null ? gbp(st.value) : 'n/a'}`);
  }
  const t = computeTotals();
  lines.push('', `TOTAL (${t.n} games) — CeX ${gbp(t.cash)} cash / ${gbp(t.voucher)} voucher — eBay ${gbp(t.ebay)} (${s.ebayStat === 'mean' ? 'average' : 'median'})`);
  if (state.cost != null) {
    lines.push(`Bundle price ${gbp(state.cost)} → cash ${signed(t.cash - state.cost)}, voucher ${signed(t.voucher - state.cost)}, eBay ${signed(t.ebayNet - state.cost)}`);
  }
  return lines.join('\n');
}

const csvCell = (v) => {
  const s = v == null ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const money2 = (n) => (Number.isFinite(n) ? n.toFixed(2) : '');

function toCsv() {
  const rows = [['Game', 'AI read', 'Console', 'Condition', 'In totals', 'CeX cash', 'CeX voucher', 'CeX sells', 'eBay median', 'eBay average', 'eBay sales used', 'CeX link', 'eBay link']];
  for (const it of state.items.values()) {
    const cex = it.cex.status === 'ok' ? it.cex.data : null;
    const st = ebayStats(it);
    rows.push([
      cex ? cex.name : it.title,
      it.title,
      it.console,
      COND_LABEL[it.condition] || it.condition,
      it.included ? 'yes' : 'no',
      cex ? money2(cex.cash) : '',
      cex ? money2(cex.voucher) : '',
      cex && cex.sell ? money2(cex.sell) : '',
      st ? money2(st.median) : '',
      st ? money2(st.mean) : '',
      st ? st.sales.length : 0,
      (cex && cex.url) || cexSearchUrl(it),
      (it.ebay.data && it.ebay.data.url) || '',
    ]);
  }
  const t = computeTotals();
  rows.push([]);
  rows.push(['TOTAL', '', '', '', t.n, money2(t.cash), money2(t.voucher), '', money2(t.ebay)]);
  if (state.cost != null) rows.push(['Bundle price', '', '', '', '', money2(state.cost)]);
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
}

function fileStamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
}

async function exportCsv() {
  if (!state.items.size) { toast('Nothing to export yet'); return; }
  const res = await api.saveFile({ name: `flipnizzy-${fileStamp()}.csv`, content: `\ufeff${toCsv()}` });
  if (res && res.ok) toast(`Saved ${res.path.split(/[\\/]/).pop()}`);
}

// ───────────────────────── log panel ─────────────────────────
function addLog({ t, level, text }) {
  const list = $('#log-list');
  const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
  const line = document.createElement('div');
  line.className = `log-line ${level}`;
  line.innerHTML = `<time>${new Date(t).toLocaleTimeString([], { hour12: false })}</time>${esc(text)}`;
  list.append(line);
  while (list.childElementCount > 400) list.firstElementChild.remove();
  if (nearBottom) list.scrollTop = list.scrollHeight;
}

function toggleLogs(force) {
  const open = force ?? !$('#app').classList.contains('logs-open');
  $('#app').classList.toggle('logs-open', open);
  $('#btn-logs').classList.toggle('active', open);
  if (open) $('#log-list').scrollTop = $('#log-list').scrollHeight;
}

// ───────────────────────── settings ─────────────────────────
const getPath = (obj, key) => key.split('.').reduce((o, k) => (o == null ? o : o[k]), obj);

function showTab(name) {
  for (const b of $$('.modal-nav [data-tab]')) b.classList.toggle('active', b.dataset.tab === name);
  for (const p of $$('.pane')) p.classList.toggle('active', p.dataset.pane === name);
}

function openSettings(tab) {
  const s = state.settings;
  for (const el of $$('#settings-form [data-key]')) {
    const v = getPath(s, el.dataset.key);
    if (el.type === 'checkbox') el.checked = Boolean(v);
    else el.value = v ?? '';
  }
  const key = $('#s-apikey');
  key.value = '';
  key.type = 'password';
  key.placeholder = s.apiKeySet ? `Saved (${s.apiKeyHint}) — paste a new key to replace it` : 'Paste your Gemini API key';
  $('#s-profile').placeholder = s.defaultProfileDir || '';
  $('#ai-welcome').hidden = s.apiKeySet;
  $('#settings-version').innerHTML = `${APP_NAME} v${esc(state.version)} · made by <b>${HANDLE}</b>`;
  showTab(typeof tab === 'string' ? tab : s.apiKeySet ? 'general' : 'ai');
  $('#settings').classList.add('open');
  if (s.apiKeySet && !$('#model-options').children.length) loadModels();
}

function closeSettings() {
  $('#settings').classList.remove('open');
}

async function saveSettingsForm(e) {
  e.preventDefault();
  const patch = { hotkeys: {} };
  for (const el of $$('#settings-form [data-key]')) {
    const key = el.dataset.key;
    let value;
    if (el.type === 'checkbox') value = el.checked;
    else if (el.type === 'number') {
      if (el.value === '') continue;
      value = Number(el.value);
    } else value = el.value.trim();
    if (key.startsWith('hotkeys.')) patch.hotkeys[key.slice(8)] = value;
    else patch[key] = value;
  }
  const apiKey = $('#s-apikey').value.trim();
  if (apiKey) patch.apiKey = apiKey;
  state.settings = await api.saveSettings(patch);
  applyTheme();
  syncModeSeg();
  fillHints();
  renderAll();
  closeSettings();
  toast('Settings saved');
}

async function loadModels() {
  const status = $('#models-status');
  status.textContent = 'Loading models…';
  const res = await api.listModels($('#s-apikey').value.trim() || null);
  if (res.error) { status.textContent = res.error; return; }
  $('#model-options').innerHTML = res.models.map((m) => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('');
  status.textContent = `Key works — ${res.models.length} models available.`;
}

const KEY_NAMES = {
  Space: 'Space', Enter: 'Enter', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
  Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Insert: 'Insert', Backquote: '`',
  Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',',
  Period: '.', Slash: '/', Backslash: '\\',
};

function acceleratorFrom(e) {
  let key = e.code;
  if (/^Key[A-Z]$/.test(key)) key = key.slice(3);
  else if (/^Digit\d$/.test(key)) key = key.slice(5);
  else if (/^Numpad\d$/.test(key)) key = `num${key.slice(6)}`;
  else if (!/^F\d{1,2}$/.test(key)) key = KEY_NAMES[key];
  if (!key) return null;
  const mods = [];
  if (e.ctrlKey) mods.push('Ctrl');
  if (e.metaKey) mods.push(api.platform === 'darwin' ? 'Command' : 'Super');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  return mods.length ? [...mods, key].join('+') : '';
}

async function browserAction(action) {
  const labels = {
    login: 'Opening eBay in the scraper browser…',
    show: 'Showing the scraper browser',
    hide: 'Scraper browser hidden',
    restart: 'Restarting the scraper browser…',
  };
  toast(labels[action] || 'Working…');
  const res = await api.browser(action);
  if (res && res.error) toast(res.error);
}

// ───────────────────────── drag & drop ─────────────────────────
async function imageBytes(file) {
  if (file.type === 'image/png' || file.type === 'image/jpeg') return new Uint8Array(await file.arrayBuffer());
  const bitmap = await createImageBitmap(file); // WebP, GIF, AVIF… → PNG
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  canvas.getContext('2d').drawImage(bitmap, 0, 0);
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  return new Uint8Array(await blob.arrayBuffer());
}

// ───────────────────────── wiring ─────────────────────────
function wire() {
  $('#btn-snip').addEventListener('click', () => api.snip());
  $('#btn-scan').addEventListener('click', async () => {
    if (!(await api.scanClipboard())) toast('No image on the clipboard');
  });
  $('#btn-pause').addEventListener('click', async () => {
    state.paused = await api.togglePause();
    updatePauseBtn();
  });
  $('#btn-clear').addEventListener('click', () => {
    clearItems({ cancel: true });
    $('#scan-info').hidden = true;
  });
  $('#btn-history').addEventListener('click', openHistory);
  $('#btn-logs').addEventListener('click', () => toggleLogs());
  $('#btn-settings').addEventListener('click', () => openSettings());
  $('#browser-state').addEventListener('click', () => browserAction('show'));
  $('#logs-clear').addEventListener('click', () => $('#log-list').replaceChildren());
  for (const b of $$('#mode-seg button')) {
    b.addEventListener('click', async () => {
      state.settings = await api.saveSettings({ newScanMode: b.dataset.mode });
      syncModeSeg();
    });
  }

  $('#manual').addEventListener('submit', (e) => {
    e.preventDefault();
    const title = $('#m-title').value.trim();
    if (!title) return;
    api.addItem({ title, console: $('#m-console').value.trim(), condition: $('#m-cond').value });
    $('#m-title').value = '';
    $('#m-title').focus();
  });

  $('#cost').addEventListener('input', (e) => {
    const v = parseFloat(e.target.value);
    state.cost = Number.isFinite(v) ? v : null;
    $('#cost-hint').hidden = true;
    scheduleTotals();
  });
  $('#btn-copy').addEventListener('click', () => {
    if (!state.items.size) { toast('Nothing to copy yet'); return; }
    api.copyText(summaryText());
    toast('Summary copied');
  });
  $('#btn-export').addEventListener('click', exportCsv);

  const list = $('#list');
  list.addEventListener('click', onListClick);
  list.addEventListener('change', (e) => {
    if (!e.target.matches('[data-action="include"]')) return;
    const it = state.items.get(e.target.closest('.card').dataset.id);
    if (!it) return;
    it.included = e.target.checked;
    it.el.classList.toggle('excluded', !it.included);
    scheduleTotals();
  });
  list.addEventListener('keydown', (e) => {
    if (!e.target.closest('.edit')) return;
    const it = state.items.get(e.target.closest('.card').dataset.id);
    if (!it) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      saveEdit(it);
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      it.editing = false;
      renderItem(it);
    }
  });

  $('#scan-thumb').addEventListener('click', () => {
    $('#lightbox-img').src = $('#scan-thumb').src;
    $('#lightbox').classList.add('open');
  });
  $('#lightbox').addEventListener('click', () => $('#lightbox').classList.remove('open'));

  $('#history-list').addEventListener('click', onHistoryClick);
  $('#history-search').addEventListener('input', renderHistory);
  $('#history-close').addEventListener('click', closeHistory);
  $('#history').addEventListener('mousedown', (e) => { if (e.target.id === 'history') closeHistory(); });
  $('#history-clear').addEventListener('click', async () => {
    if (!state.historyEntries.length) return;
    if (!confirm('Delete all saved scans?')) return;
    await api.clearHistory();
    state.historyEntries = [];
    renderHistory();
  });

  $('#settings-form').addEventListener('submit', saveSettingsForm);
  $('#settings-cancel').addEventListener('click', closeSettings);
  $('#settings').addEventListener('mousedown', (e) => { if (e.target.id === 'settings') closeSettings(); });
  for (const b of $$('.modal-nav [data-tab]')) b.addEventListener('click', () => showTab(b.dataset.tab));
  $('#s-reveal').addEventListener('click', () => {
    const k = $('#s-apikey');
    k.type = k.type === 'password' ? 'text' : 'password';
  });
  $('#s-load-models').addEventListener('click', loadModels);
  $('#s-clear-cache').addEventListener('click', async () => {
    await api.clearCache();
    toast('Price cache cleared');
  });
  for (const b of $$('[data-browser]')) b.addEventListener('click', () => browserAction(b.dataset.browser));
  for (const input of $$('.hotkey')) {
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') return;
      e.preventDefault();
      if (e.key === 'Escape') { e.stopPropagation(); input.blur(); return; }
      if (e.key === 'Backspace' || e.key === 'Delete') { input.value = ''; return; }
      if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
      const acc = acceleratorFrom(e);
      if (acc === '') toast('Add a modifier — Ctrl, Alt or Shift');
      else if (acc) input.value = acc;
    });
  }

  document.addEventListener('click', (e) => {
    const link = e.target.closest && e.target.closest('[data-open]');
    if (link) api.openExternal(link.dataset.open);
  });

  // Broken CeX thumbnails fall back to the platform badge.
  document.addEventListener('error', (e) => {
    if (e.target instanceof HTMLImageElement) e.target.classList.add('broken');
  }, true);

  // Ctrl+V anywhere (outside text boxes) scans the clipboard image.
  document.addEventListener('paste', (e) => {
    if (e.target.closest && e.target.closest('input, select, textarea')) return;
    const items = Array.from((e.clipboardData && e.clipboardData.items) || []);
    if (!items.some((i) => i.type.startsWith('image/'))) return;
    e.preventDefault();
    api.scanClipboard();
  });

  let dragDepth = 0;
  const hasFiles = (e) => Array.from((e.dataTransfer && e.dataTransfer.types) || []).includes('Files');
  window.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth++;
    $('#drop').classList.add('show');
  });
  window.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
  window.addEventListener('dragleave', (e) => {
    if (!hasFiles(e)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) $('#drop').classList.remove('show');
  });
  window.addEventListener('drop', async (e) => {
    e.preventDefault();
    dragDepth = 0;
    $('#drop').classList.remove('show');
    const file = Array.from((e.dataTransfer && e.dataTransfer.files) || []).find((f) => f.type.startsWith('image/'));
    if (!file) { toast('Drop an image file (PNG, JPG, WebP…)'); return; }
    try {
      if (!(await api.scanImage(await imageBytes(file)))) toast("Couldn't read that image");
    } catch {
      toast("Couldn't read that image");
    }
  });

  document.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key === ',') {
      e.preventDefault();
      openSettings();
    } else if (mod && e.key.toLowerCase() === 'l') {
      e.preventDefault();
      toggleLogs();
    } else if (mod && e.key.toLowerCase() === 'h') {
      e.preventDefault();
      openHistory();
    } else if (e.key === 'Escape') {
      if ($('#lightbox').classList.contains('open')) $('#lightbox').classList.remove('open');
      else if ($('#history').classList.contains('open')) closeHistory();
      else if ($('#settings').classList.contains('open')) closeSettings();
    }
  });

  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (state.settings) applyTheme(); });
}

function listen() {
  api.onStatus(setStatus);
  api.onLog(addLog);
  api.onState(({ paused, browser }) => {
    state.paused = paused;
    updatePauseBtn();
    setBrowserState(browser);
  });
  api.onOpenSettings((tab) => openSettings(tab));
  api.onScanStart(({ mode, preview, thumb }) => {
    if (mode === 'replace') clearItems();
    const session = ensureSession();
    if (!session.thumb) session.thumb = thumb || '';
    $('#scan-info').hidden = false;
    if (preview) $('#scan-thumb').src = preview;
    $('#scan-eyebrow').textContent = 'Last scan';
    $('#scan-notes').textContent = 'Reading the image…';
  });
  api.onScanAi(({ notes, count, error, listingPrice }) => {
    if (error) { $('#scan-notes').textContent = `⚠ ${error}`; return; }
    const found = count ? `${count} game${count === 1 ? '' : 's'} spotted.` : 'No games spotted.';
    const price = listingPrice ? ` Listed at ${gbp(listingPrice)}.` : '';
    $('#scan-notes').textContent = `${found}${price} ${notes || ''}`.trim();
    if (state.session && notes) state.session.notes = notes;
    if (listingPrice && state.settings.autoFillPrice && state.cost == null) setCost(listingPrice, true);
  });
  api.onItemsAdd(({ items }) => {
    ensureSession();
    for (const it of items) addItem(it);
    scheduleTotals();
  });
  api.onItemUpdate(({ id, part, data, error }) => {
    const it = state.items.get(id);
    if (!it) return;
    it[part] = error ? { status: 'error', error } : { status: 'ok', data: data || null };
    if (!it.editing) renderItem(it);
    scheduleTotals();
  });
}

// ───────────────────────── boot ─────────────────────────
(async function init() {
  document.body.classList.add(`os-${api.platform}`);
  for (const el of $$('[data-icon]')) el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon));
  wire();

  const boot = await api.init();
  state.settings = boot.settings;
  state.paused = boot.paused;
  state.version = boot.version;
  if (boot.logo) $('#logo').src = boot.logo;

  applyTheme();
  syncModeSeg();
  updatePauseBtn();
  setStatus(boot.status);
  setBrowserState(boot.browser);
  fillHints();
  for (const entry of boot.logs) addLog(entry);
  listen();
  renderTotals();

  if (!state.settings.apiKeySet) openSettings('ai');
})();