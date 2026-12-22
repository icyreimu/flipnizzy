'use strict';
/* global api, FlipPricing */
// The Flipnizzy window. Talks to the Rust app through window.api (api.js); price maths come from shared/pricing.js.

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const APP_NAME = 'Flipnizzy';
const HANDLE = '@icyreimu';
const RELEASES_URL = 'https://github.com/icyreimu/flipnizzy/releases';
const { gbp, signed } = FlipPricing;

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
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  grip: '<path d="M4 9h16M4 15h16"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  flag: '<path d="M4 22V4"/><path d="M4 4h12l-2 4 2 4H4"/>',
  phone: '<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M11 18h2"/>',
  update: '<circle cx="12" cy="12" r="9"/><path d="m8 12 4-4 4 4M12 16V8"/>',
};
const icon = (name) =>
  `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;

/** Price sources (eBay, CeX, Vinted): their names, and the ones that are switched on, in your order. */
const SOURCE_LABEL = Object.fromEntries(FlipPricing.SOURCES.map((x) => [x.id, x.label]));
const ALL_SOURCES = FlipPricing.SOURCES.map((x) => x.id);
const sourcesOn = () => FlipPricing.sources(state.settings);

const COND_LABEL = { BOXED: 'Boxed', LOOSE_CARTRIDGE: 'Cart only', LOOSE_DISC: 'Disc only' };
const PLAT_SHORT = {
  'Nintendo Switch 2': 'NS2', 'Nintendo Switch': 'NSW', 'PlayStation 5': 'PS5', 'PlayStation 4': 'PS4',
  'PlayStation 3': 'PS3', 'PlayStation 2': 'PS2', PlayStation: 'PS1', 'PS Vita': 'VITA', PSP: 'PSP',
  'Xbox Series X': 'XSX', 'Xbox One': 'XB1', 'Xbox 360': '360', Xbox: 'XBOX', 'Wii U': 'WIIU', Wii: 'WII',
  'Nintendo 3DS': '3DS', 'Nintendo DS': 'DS', GameCube: 'GC', 'Game Boy Advance': 'GBA', 'Game Boy Color': 'GBC',
  'Game Boy': 'GB', 'Nintendo 64': 'N64', SNES: 'SNES', NES: 'NES', 'Sega Mega Drive': 'MD', Dreamcast: 'DC', PC: 'PC',
};
const MODE_TEXT = { installer: 'installed', dev: 'running from source' };

const state = {
  settings: null,
  items: new Map(),
  paused: false,
  cost: null,
  version: '',
  session: null,
  historyEntries: [],
  update: null,
  logs: [], // "12:00:01 [info] text", for bug reports
  lastScanImage: '', // data: URL of the last scanned image, for bug reports
};

// ───────────────────────── helpers ─────────────────────────
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const thisYear = String(new Date().getFullYear());
const shortDate = (d) => String(d || '').replace(new RegExp(`\\s+${thisYear}$`), '');
const fmtDate = (ts) => new Date(ts).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const platShort = (p) => PLAT_SHORT[p] || String(p || '?').split(/\s+/).map((w) => w[0] || '').join('').slice(0, 4).toUpperCase();
const cexSearchUrl = (it) => `https://uk.webuy.com/sell/search?stext=${encodeURIComponent([it.title, it.console].filter(Boolean).join(' '))}`;
const vintedSearchUrl = (it) => `https://www.vinted.co.uk/catalog?${new URLSearchParams({ search_text: [it.title, it.console].filter(Boolean).join(' '), 'catalog[]': '3026' })}`;
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);
// Animation frames pause while the window is hidden in the tray — fall back to a timer so totals and history still update.
const nextFrame = (fn) => (document.hidden ? setTimeout(fn, 16) : requestAnimationFrame(fn));

function timeAgo(ts) {
  const mins = Math.round((Date.now() - ts) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  return hours < 24 ? `${hours} h ago` : fmtDate(ts);
}

let toastTimer = 0;
function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

/** Tiny, safe markdown for release notes: headings, bullet lists, **bold**, `code` and [links](https://…). */
function inlineMd(text) {
  return esc(text)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, label, url) => `<button type="button" class="link" data-open="${url}">${label}</button>`);
}

function renderMarkdown(md) {
  const out = [];
  let inList = false;
  const closeList = () => {
    if (inList) out.push('</ul>');
    inList = false;
  };
  for (const raw of String(md || '').replace(/\r/g, '').split('\n')) {
    const line = raw.trimEnd();
    let m;
    if (!line.trim() || /^<!--.*-->$/.test(line.trim())) {
      closeList();
    } else if ((m = /^#{1,6}\s+(.*)$/.exec(line))) {
      closeList();
      out.push(`<h4>${inlineMd(m[1])}</h4>`);
    } else if ((m = /^\s*[-*+]\s+(.*)$/.exec(line))) {
      if (!inList) out.push('<ul>');
      inList = true;
      out.push(`<li>${inlineMd(m[1])}</li>`);
    } else {
      closeList();
      out.push(`<p>${inlineMd(line)}</p>`);
    }
  }
  closeList();
  return out.join('');
}

// ───────────────────────── header ─────────────────────────
function setStatus({ text, kind }) {
  const el = $('#status');
  el.className = `status ${kind || 'idle'}`;
  el.title = text;
  $('#status-text').textContent = text;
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

// ───────────────────────── updates ─────────────────────────
function renderUpdate() {
  const u = state.update;
  const pill = $('#btn-update');
  if (u && u.status === 'downloading') {
    const pct = u.progress || 0;
    pill.hidden = false;
    pill.className = 'upd';
    pill.title = `Downloading Flipnizzy ${u.version} in the background`;
    pill.innerHTML = `${icon('update')}<span>Updating ${pct}%</span><span class="bar" style="width:${pct}%"></span>`;
  } else if (u && u.status === 'ready') {
    pill.hidden = false;
    pill.className = 'upd ready';
    pill.title = `Flipnizzy ${u.version} is downloaded — click to restart and install it`;
    pill.innerHTML = `${icon('update')}<span>Restart to update</span>`;
  } else {
    pill.hidden = true;
  }
  renderUpdatePane();
}

function renderUpdatePane() {
  const u = state.update;
  if (!u || !state.settings) return;
  const mode = MODE_TEXT[u.mode];
  $('#u-title').textContent = `Flipnizzy v${u.current}${mode ? ` · ${mode}` : ''}`;
  let text = '';
  let kind = '';
  switch (u.status) {
    case 'unsupported':
      text = u.mode === 'dev' ? 'Updates work in the installed app (npm run build).' : "This copy can't update itself — get the latest version from GitHub.";
      break;
    case 'idle':
      text = state.settings.autoUpdate ? 'Checks for updates automatically.' : 'Automatic updates are off.';
      break;
    case 'checking':
      text = 'Checking GitHub…';
      break;
    case 'downloading':
      text = `Downloading v${u.version}… ${u.progress || 0}%`;
      break;
    case 'ready':
      text = `v${u.version} is ready — restart Flipnizzy to install it.`;
      kind = 'ok';
      break;
    case 'none':
      text = `You're up to date${u.checkedAt ? ` · checked ${timeAgo(u.checkedAt)}` : ''}.`;
      kind = 'ok';
      break;
    case 'error':
      text = u.error || 'The update check failed.';
      kind = 'error';
      break;
    default:
      break;
  }
  const sub = $('#u-sub');
  sub.className = `u-sub ${kind}`.trim();
  sub.textContent = text;

  const check = $('#u-check');
  check.hidden = !u.supported || u.status === 'ready' || u.status === 'downloading';
  check.disabled = u.status === 'checking';
  $('#u-install').hidden = u.status !== 'ready';

  const bar = $('#u-bar');
  bar.hidden = u.status !== 'downloading';
  $('span', bar).style.width = `${u.progress || 0}%`;

  const notes = $('#u-notes');
  const showNotes = (u.status === 'downloading' || u.status === 'ready') && Boolean(u.notes);
  notes.hidden = !showNotes;
  const sig = `${u.version}|${(u.notes || '').length}`;
  if (showNotes && notes.dataset.sig !== sig) {
    notes.dataset.sig = sig;
    notes.innerHTML = renderMarkdown(u.notes);
  }
  const base = u.releasesUrl || RELEASES_URL;
  $('#u-github').dataset.open = u.version && showNotes ? `${base}/tag/v${u.version}` : base;
}

async function installUpdate() {
  toast('Restarting to update…');
  const ok = await api.installUpdate();
  if (ok === false) toast("Couldn't start the update — see the log");
}

async function showWhatsNew({ version, from }) {
  const base = (state.update && state.update.releasesUrl) || RELEASES_URL;
  $('#wn-title').textContent = `Updated to v${version}`;
  $('#wn-sub').textContent = `${from ? `From v${from} — y` : 'Y'}our settings, history and eBay login carried over.`;
  $('#wn-github').dataset.open = `${base}/tag/v${version}`;
  $('#wn-notes').innerHTML = '<p class="muted">Loading release notes…</p>';
  $('#whatsnew').classList.add('open');
  let notes = '';
  try {
    notes = await api.releaseNotes(version);
  } catch { /* offline */ }
  $('#wn-notes').innerHTML = notes
    ? renderMarkdown(notes)
    : '<p class="muted">Couldn\'t load the release notes right now — they\'re on GitHub.</p>';
}

function closeWhatsNew() {
  $('#whatsnew').classList.remove('open');
}

// ───────────────────────── cards ─────────────────────────
/** What a source found for a game, or null (nothing found, still loading, failed or switched off). */
const found = (it, id) => (it[id].status === 'ok' && it[id].data ? it[id].data : null);

function ebayStats(it) {
  const d = found(it, 'ebay');
  return d && FlipPricing.ebayStats(d.sales, state.settings);
}

function vintedStats(it) {
  const d = found(it, 'vinted');
  return d && FlipPricing.vintedStats(d.listings, state.settings);
}

/** One game in the shape pricing.js wants. */
const forPricing = (it) => ({
  cex: found(it, 'cex'),
  sales: (found(it, 'ebay') || {}).sales || null,
  vinted: (found(it, 'vinted') || {}).listings || null,
});

const displayName = (it) => (found(it, 'cex') || {}).name || it.title;

/** The page to open for a game on one site ('' if there isn't one yet). */
function sourceUrl(it, id) {
  const url = (it[id].data && it[id].data.url) || '';
  if (id === 'cex') return url || cexSearchUrl(it);
  if (id === 'vinted') return url || vintedSearchUrl(it);
  return url;
}

const HUMAN_LABEL = { signin: 'Sign in', challenge: 'Solve', blocked: 'Open eBay' };
function errRow(p, part) {
  const human = p.humanUrl
    ? `<button type="button" class="retry human" data-action="human" data-part="${part}">${HUMAN_LABEL[p.humanReason] || 'Open'}</button>`
    : '';
  return `<span class="err">${icon('alert')}<span class="err-text">${esc(p.error)}</span>${human}<button type="button" class="retry" data-action="retry" data-part="${part}">Retry</button></span>`;
}

function cexRow(it) {
  const cex = found(it, 'cex');
  if (!cex) return '<span class="muted">Not found on CeX</span>';
  return `<span class="pchip cash"><i>Cash</i>${gbp(cex.cash)}</span><span class="pchip voucher"><i>Voucher</i>${gbp(cex.voucher)}</span>`
    + (cex.sell ? `<span class="pchip sell"><i>CeX sells</i>${gbp(cex.sell)}</span>` : '');
}

function ebayRow(it) {
  const st = ebayStats(it);
  const ed = found(it, 'ebay');
  const skipped = (ed && ed.skipped) || 0;
  const skipTip = skipped
    ? `Ignored ${plural(skipped, 'sold listing')} that weren't a clean sale of this game${ed.multi ? ` — ${ed.multi} were "choose your game" listings` : ''}`
    : '';
  if (!st || !st.sales.length) {
    return `<span class="muted"${skipTip ? ` title="${esc(skipTip)}"` : ''}>No recent sold listings${skipped ? ` · ${skipped} skipped` : ''}</span>`;
  }
  const sales = st.sales.map((sale, i) => {
    const tip = [
      sale.title || 'Open sold listing',
      sale.postage ? `+£${sale.postage.toFixed(2)} postage` : '',
      sale.bestOffer ? 'Best offer accepted — real price may be lower' : '',
    ].filter(Boolean).join(' · ');
    return `<button type="button" class="sale${sale.bestOffer ? ' bo' : ''}" data-action="sale" data-idx="${i}" title="${esc(tip)}">${gbp(sale.price)}${sale.date ? `<em>${esc(shortDate(sale.date))}</em>` : ''}</button>`;
  }).join('');
  const skipNote = skipped ? `<span class="skip" title="${esc(skipTip)}">${skipped} skipped</span>` : '';
  return `${sales}<span class="stat">${state.settings.ebayStat === 'mean' ? 'avg' : 'median'} <b>${gbp(st.value)}</b>${skipNote}</span>`;
}

function vintedRow(it) {
  const st = vintedStats(it);
  if (!st || !st.count) return '<span class="muted">None for sale right now</span>';
  const cheapest = st.listings.map((l, i) => `<button type="button" class="sale" data-action="listing" data-idx="${i}" title="${esc([l.title, l.condition].filter(Boolean).join(' · '))}">${gbp(l.price)}</button>`).join('');
  return `${cheapest}<span class="stat vinted" title="The middle asking price of the ${plural(st.count, 'matching listing')} for sale now. Vinted doesn't show what things sold for.">asking <b>${gbp(st.value)}</b><span class="skip">${st.count} for sale</span></span>`;
}

const SOURCE_ROW = { ebay: ebayRow, cex: cexRow, vinted: vintedRow };
const SKELETON = { ebay: 'w2', cex: 'w1', vinted: 'w2' };

function sourceRow(it, id) {
  const p = it[id];
  let html;
  if (p.status === 'loading') html = `<span class="skel ${SKELETON[id]}"></span>`;
  else if (p.status === 'error') html = errRow(p, id);
  else if (p.status === 'off') html = `<span class="muted">Not looked up</span><button type="button" class="btn small" data-action="retry" data-part="${id}">Look up</button>`;
  else html = SOURCE_ROW[id](it);
  return `<div class="row"><span class="src ${id}">${SOURCE_LABEL[id]}</span>${html}</div>`;
}

function cardHTML(it) {
  const on = sourcesOn();
  const cex = found(it, 'cex');
  const name = cex ? cex.name : it.title;
  const plat = it.console || (cex && cex.platform) || '';
  const titleTip = cex && cex.name.toLowerCase() !== it.title.toLowerCase() ? `AI read: ${it.title}` : name;

  const chips = [];
  if (plat) chips.push(`<span class="chip plat">${esc(plat)}</span>`);
  if (it.condition !== 'BOXED') chips.push(`<span class="chip cond">${COND_LABEL[it.condition] || it.condition}</span>`);
  if (it.confidence < 0.6) chips.push(`<span class="chip warn" title="The AI wasn't sure about this one — check the title">${icon('alert')}Check</span>`);

  const img = cex && cex.image ? `<img src="${esc(cex.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '';
  const first = on.includes('cex') ? 'cex' : on[0]; // the picture is CeX's
  const links = on.map((id) => `<button type="button" class="pill ${id}" data-action="open" data-part="${id}" title="${id === 'ebay' ? 'Open eBay sold search' : `Open on ${SOURCE_LABEL[id]}`}"${sourceUrl(it, id) ? '' : ' disabled'}>${SOURCE_LABEL[id]} ${icon('ext')}</button>`);

  return `
    <button type="button" class="thumb" data-action="open" data-part="${first}" title="Open on ${SOURCE_LABEL[first]}"><span class="ph">${esc(platShort(plat))}</span>${img}</button>
    <div class="info">
      <div class="title-row"><span class="title" title="${esc(titleTip)}">${esc(name)}</span>${chips.join('')}</div>
      ${on.map((id) => sourceRow(it, id)).join('')}
    </div>
    <div class="actions">
      <label class="mini-switch" title="Include in totals"><input type="checkbox" data-action="include"${it.included ? ' checked' : ''}><span></span></label>
      ${links.join('')}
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
  it.el.classList.toggle('nomatch', sourcesOn().includes('cex') && it.cex.status === 'ok' && !it.cex.data);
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

/** Adds a game. Its prices come from preset (a saved scan), or load for the sources in parts. */
function addItem(raw, preset = {}, parts = []) {
  if (state.items.has(raw.id)) return;
  const it = {
    id: raw.id,
    title: raw.title,
    console: raw.console || '',
    condition: raw.condition || 'BOXED',
    confidence: raw.confidence ?? 1,
    included: preset.included ?? true,
    editing: false,
    el: document.createElement('article'),
  };
  for (const id of ALL_SOURCES) it[id] = preset[id] || { status: parts.includes(id) ? 'loading' : 'off' };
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

/** Looks a game up again. parts = ['cex'] etc. redoes only that source. */
function research(it, parts = null) {
  const which = parts && parts.length ? parts : sourcesOn();
  if (!parts) {
    it.confidence = 1;
    for (const id of ALL_SOURCES) it[id] = { status: 'off' }; // the title changed, so old prices don't apply
  }
  it.editing = false;
  for (const p of which) it[p] = { status: 'loading' };
  renderItem(it);
  scheduleTotals();
  api.research({ id: it.id, title: it.title, console: it.console, condition: it.condition, parts: which });
}

/** The browser closed (check passed, or you signed in / solved it): retry what was waiting on it. */
function retryWaitingOnBrowser({ cleared } = {}) {
  let n = 0;
  for (const it of state.items.values()) {
    const parts = sourcesOn().filter((p) => it[p].status === 'error' && it[p].humanUrl);
    if (!parts.length) continue;
    research(it, parts);
    n++;
  }
  if (n) toast(`${cleared ? 'Check passed' : 'Browser closed'} — retrying ${n} game${n === 1 ? '' : 's'}`);
}

function retryFailed() {
  let n = 0;
  for (const it of state.items.values()) {
    const parts = sourcesOn().filter((p) => it[p].status === 'error');
    if (!parts.length) continue;
    research(it, parts);
    n++;
  }
  if (n) toast(`Retrying ${plural(n, 'game')}…`);
}

/** Prices the games on screen from a source that was just switched on. */
function lookUpNew(before) {
  const added = sourcesOn().filter((id) => !before.includes(id));
  for (const it of state.items.values()) {
    const parts = added.filter((id) => it[id].status === 'off');
    if (parts.length && !it.editing) research(it, parts);
  }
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
    case 'listing': {
      const st = vintedStats(it);
      const listing = st && st.listings[Number(btn.dataset.idx)];
      if (listing && listing.link) api.openExternal(listing.link);
      break;
    }
    case 'open': {
      const url = sourceUrl(it, btn.dataset.part);
      if (url) api.openExternal(url);
      break;
    }
    case 'copy':
      api.copyText(displayName(it));
      toast('Title copied');
      break;
    case 'remove':
      removeItem(it);
      break;
    case 'retry':
      research(it, btn.dataset.part ? [btn.dataset.part] : null);
      break;
    case 'human': {
      const p = it[btn.dataset.part];
      if (p && p.humanUrl) {
        api.openBrowser(p.humanUrl);
        toast('Sign in or solve the check, close that window, then press Retry');
      }
      break;
    }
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

// ───────────────────────── sorting ─────────────────────────
function sortValue(it, key) {
  const on = sourcesOn();
  const cex = on.includes('cex') ? found(it, 'cex') : null;
  const st = on.includes('ebay') ? ebayStats(it) : null;
  const ebay = st && st.value != null ? st.value : -1;
  const cash = cex ? cex.cash || 0 : -1;
  if (key === 'ebay') return ebay;
  if (key === 'cash') return cash;
  if (key === 'vinted') {
    const v = on.includes('vinted') ? vintedStats(it) : null;
    return v && v.value != null ? v.value : -1;
  }
  return Math.max(ebay, cash, cex ? cex.voucher || 0 : -1); // best value
}

function applySort() {
  const items = [...state.items.values()];
  if (!items.length || items.some((it) => it.editing)) return; // don't move cards while you're typing
  const key = state.settings.listSort || 'scan';
  if (key === 'name') {
    items.sort((a, b) => displayName(a).localeCompare(displayName(b), undefined, { sensitivity: 'base', numeric: true }));
  } else if (key !== 'scan') {
    items.sort((a, b) => sortValue(b, key) - sortValue(a, key)); // stable: ties keep scan order
  }
  const list = $('#list');
  items.forEach((it, i) => {
    if (list.children[i] === it.el) return;
    it.el.style.animation = 'none'; // moving a card shouldn't replay its entrance animation
    list.insertBefore(it.el, list.children[i] || null);
  });
}

// ───────────────────────── totals & verdict ─────────────────────────
/** Puts the footer totals and the sort choices in line with the sources you use. */
function applySources() {
  const on = sourcesOn();
  const box = $('#tot-list');
  for (const id of FlipPricing.sourceOrder(state.settings)) {
    for (const el of $$(`[data-source="${id}"]`, box)) {
      el.hidden = !on.includes(id);
      box.append(el);
    }
  }
  for (const o of $$('#list-sort option[data-source]')) o.hidden = !on.includes(o.dataset.source);
}

function computeTotals() {
  const games = [];
  let pending = 0;
  let pendingAll = 0;
  let failed = 0;
  const on = sourcesOn();
  for (const it of state.items.values()) {
    const loading = on.some((id) => it[id].status === 'loading');
    if (loading) pendingAll++;
    if (on.some((id) => it[id].status === 'error')) failed++;
    if (!it.included) continue;
    if (loading) pending++;
    games.push(forPricing(it));
  }
  const t = FlipPricing.totals(games, state.settings);
  return { ...t, total: state.items.size, pending, pendingAll, failed };
}

function animateNumber(el, to) {
  const from = el._value ?? 0;
  el._value = to;
  cancelAnimationFrame(el._raf);
  if (document.hidden || Math.abs(to - from) < 0.005) { el.textContent = gbp(to); return; }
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
  nextFrame(() => {
    totalsQueued = false;
    renderTotals();
  });
}

function renderVerdict(t) {
  const el = $('#verdict');
  const s = state.settings;
  if (!t.n || !(t.cash > 0 || t.voucher > 0 || t.ebayNet > 0)) { el.hidden = true; return; }
  const v = FlipPricing.verdict(t, state.cost, s.targetProfit);
  const offer = Math.max(0, v.maxOffer);
  const busy = t.pending ? ' · pricing…' : '';
  el.hidden = false;
  el.title = `Max offer = best route (${v.route}, ${gbp(v.value)}) minus your ${gbp(s.targetProfit)} target profit. Change the target in Settings → Prices & profit.`;
  if (state.cost == null) {
    el.className = 'verdict offer';
    el.innerHTML = `<span class="v-title">${offer > 0 ? `Pay up to ${gbp(offer)}` : 'No profit at your target'}</span>`
      + `<span class="v-sub">for ${gbp(s.targetProfit)} profit via ${v.route}${busy}</span>`;
    return;
  }
  el.className = `verdict ${v.kind}`;
  el.innerHTML = `<span class="v-title">${v.title}</span>`
    + `<span class="v-sub">${signed(v.profit)}${v.pct != null ? ` (${v.pct}%)` : ''} via ${v.route}${busy}</span>`
    + `<span class="v-offer">Max offer <b>${gbp(offer)}</b></span>`;
}

function renderListBar(t) {
  const bar = $('#list-bar');
  bar.hidden = state.items.size === 0;
  if (bar.hidden) return;
  const parts = [plural(state.items.size, 'game')];
  if (t.pendingAll) parts.push(`${t.pendingAll} pricing…`);
  if (t.failed) parts.push(`${t.failed} need${t.failed === 1 ? 's' : ''} a retry`);
  const excluded = state.items.size - t.n;
  if (excluded > 0) parts.push(`${excluded} left out of totals`);
  $('#list-summary').textContent = parts.join(' · ');
  $('#btn-retry-failed').hidden = !t.failed;
  $('#retry-failed-label').textContent = `Retry failed (${t.failed})`;
}

function renderTotals() {
  const s = state.settings;
  if (!s) return;
  const t = computeTotals();
  animateNumber($('#tot-cash .value'), t.cash);
  animateNumber($('#tot-voucher .value'), t.voucher);
  animateNumber($('#tot-ebay .value'), t.ebay);
  animateNumber($('#tot-vinted .value'), t.vinted);
  $('#tot-ebay-stat').textContent = s.ebayStat === 'mean' ? 'average' : 'median';
  $('#tot-count').innerHTML = `<b>${t.n}</b> game${t.n === 1 ? '' : 's'}${t.pending ? `<br>${t.pending} pricing…` : ''}`;

  const hasCost = state.cost != null && t.n > 0;
  const routes = {
    ebay: [['#tot-ebay', t.ebayNet, Math.abs(t.ebayNet - t.ebay) > 0.004 ? `net ${gbp(t.ebayNet)}` : '']],
    cex: [['#tot-cash', t.cash, ''], ['#tot-voucher', t.voucher, '']],
    vinted: [], // asking prices, so never a profit or the best route
  };
  let best = null;
  for (const [sel, value, note] of sourcesOn().flatMap((id) => routes[id])) {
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
  renderListBar(t);
  applySort();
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
    totals: { n: t.n, cash: t.cash, voucher: t.voucher, ebay: t.ebay, vinted: t.vinted, sources: sourcesOn() },
    items: [...state.items.values()].map((it) => ({
      id: it.id,
      title: it.title,
      console: it.console,
      condition: it.condition,
      confidence: it.confidence,
      included: it.included,
      ...Object.fromEntries(ALL_SOURCES.map((id) => [id, partSnapshot(it[id])])),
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
    const saved = tt.sources || ['ebay', 'cex']; // which sources that scan used
    const nums = {
      ebay: `<span class="pchip ebay-t"><i>eBay</i>${gbp(tt.ebay)}</span>`,
      cex: `<span class="pchip cash"><i>Cash</i>${gbp(tt.cash)}</span><span class="pchip voucher"><i>Voucher</i>${gbp(tt.voucher)}</span>`,
      vinted: `<span class="pchip vinted-t"><i>Vinted asking</i>${gbp(tt.vinted)}</span>`,
    };
    return `
      <div class="h-row" data-id="${esc(e.id)}">
        ${e.thumb ? `<img src="${esc(e.thumb)}" alt="">` : '<div class="h-thumb"></div>'}
        <div class="h-info">
          <div class="h-title">${esc(names.slice(0, 3).join(' · '))}${count > 3 ? ` +${count - 3} more` : ''}</div>
          <div class="h-meta">${esc(fmtDate(e.createdAt || e.savedAt))} · ${count} game${count === 1 ? '' : 's'}${e.cost != null ? ` · price ${gbp(e.cost)}` : ''}</div>
          <div class="h-nums">${FlipPricing.sourceOrder(state.settings).filter((id) => saved.includes(id)).map((id) => nums[id]).join('')}</div>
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
  for (const raw of entry.items || []) addItem(raw, raw);
  setCost(entry.cost == null ? null : Number(entry.cost));
  if (entry.thumb) {
    $('#scan-info').hidden = false;
    $('#scan-thumb').src = entry.thumb;
    $('#scan-eyebrow').textContent = `Saved scan · ${fmtDate(entry.createdAt)}`;
    $('#scan-retry').hidden = true;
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
const gbpOrNa = (st) => (st && st.value != null ? gbp(st.value) : 'n/a');

function summaryText() {
  const s = state.settings;
  const lines = [`${APP_NAME} — bundle summary`, ''];
  for (const it of state.items.values()) {
    if (!it.included) continue;
    const cond = it.condition !== 'BOXED' ? ` [${COND_LABEL[it.condition]}]` : '';
    const price = {
      ebay: () => gbpOrNa(ebayStats(it)),
      cex: () => { const c = found(it, 'cex'); return c ? `${gbp(c.cash)} cash / ${gbp(c.voucher)} voucher` : 'n/a'; },
      vinted: () => `asking ${gbpOrNa(vintedStats(it))}`,
    };
    lines.push([`• ${displayName(it)}${it.console ? ` (${it.console})` : ''}${cond}`, ...sourcesOn().map((id) => `${SOURCE_LABEL[id]} ${price[id]()}`)].join(' — '));
  }
  const t = computeTotals();
  const total = {
    ebay: `eBay ${gbp(t.ebay)} (${s.ebayStat === 'mean' ? 'average' : 'median'})`,
    cex: `CeX ${gbp(t.cash)} cash / ${gbp(t.voucher)} voucher`,
    vinted: `Vinted asking ${gbp(t.vinted)}`,
  };
  lines.push('', [`TOTAL (${t.n} games)`, ...sourcesOn().map((id) => total[id])].join(' — '));
  const v = FlipPricing.verdict(t, state.cost, s.targetProfit);
  if (t.n && v.value > 0) lines.push(`Max offer for ${gbp(s.targetProfit)} profit: ${gbp(Math.max(0, v.maxOffer))} (via ${v.route})`);
  if (state.cost != null) {
    const profit = {
      ebay: [`eBay ${signed(t.ebayNet - state.cost)}`],
      cex: [`cash ${signed(t.cash - state.cost)}`, `voucher ${signed(t.voucher - state.cost)}`],
      vinted: [],
    };
    const parts = sourcesOn().flatMap((id) => profit[id]);
    lines.push(`Bundle price ${gbp(state.cost)}${parts.length ? ` → ${parts.join(', ')}` : ''}`);
  }
  return lines.join('\n');
}

const csvCell = (v) => {
  const s = v == null ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const money2 = (n) => (Number.isFinite(n) ? n.toFixed(2) : '');

/** The CSV's price columns for each source: heading, value for a game, and the total for the bottom row. */
const CSV_COLUMNS = {
  ebay: [
    ['eBay median', (it) => money2((ebayStats(it) || {}).median), (t) => money2(t.ebay)],
    ['eBay average', (it) => money2((ebayStats(it) || {}).mean)],
    ['eBay sales used', (it) => (ebayStats(it) || { sales: [] }).sales.length],
  ],
  cex: [
    ['CeX cash', (it) => money2((found(it, 'cex') || {}).cash), (t) => money2(t.cash)],
    ['CeX voucher', (it) => money2((found(it, 'cex') || {}).voucher), (t) => money2(t.voucher)],
    ['CeX sells', (it) => money2((found(it, 'cex') || {}).sell || null)],
  ],
  vinted: [
    ['Vinted asking (median)', (it) => money2((vintedStats(it) || {}).value), (t) => money2(t.vinted)],
    ['Vinted cheapest', (it) => money2((vintedStats(it) || {}).low)],
    ['Vinted listings', (it) => (vintedStats(it) || { count: 0 }).count],
  ],
};

function toCsv() {
  const on = sourcesOn();
  const columns = on.flatMap((id) => CSV_COLUMNS[id]);
  const rows = [['Game', 'AI read', 'Console', 'Condition', 'In totals', ...columns.map((c) => c[0]), ...on.map((id) => `${SOURCE_LABEL[id]} link`)]];
  for (const it of state.items.values()) {
    rows.push([
      displayName(it),
      it.title,
      it.console,
      COND_LABEL[it.condition] || it.condition,
      it.included ? 'yes' : 'no',
      ...columns.map((c) => c[1](it)),
      ...on.map((id) => sourceUrl(it, id)),
    ]);
  }
  const t = computeTotals();
  const v = FlipPricing.verdict(t, state.cost, state.settings.targetProfit);
  rows.push([]);
  rows.push(['TOTAL', '', '', '', t.n, ...columns.map((c) => (c[2] ? c[2](t) : ''))]);
  if (state.cost != null) rows.push(['Bundle price', '', '', '', '', money2(state.cost)]);
  if (t.n && v.value > 0) rows.push([`Max offer (for ${gbp(state.settings.targetProfit)} profit via ${v.route})`, '', '', '', '', money2(Math.max(0, v.maxOffer))]);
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

// ───────────────────────── notifications & tray ─────────────────────────
const clip = (str, n) => (str.length > n ? `${str.slice(0, n - 1)}…` : str);

/** When a scan finishes: the tray summary, and a notification if the window isn't in front of you. */
function notifyScanDone({ ids, listingPrice, errors }) {
  const s = state.settings;
  const items = (ids || []).map((id) => state.items.get(id)).filter(Boolean);
  if (!items.length) return;
  const on = sourcesOn();
  const games = items.map((it) => ({ name: displayName(it), value: sortValue(it, 'value'), ...forPricing(it) }));
  const t = FlipPricing.totals(games, s);
  const v = FlipPricing.verdict(t, listingPrice ?? null, s.targetProfit);
  const best = games
    .filter((g) => g.value > 0)
    .sort((a, b) => b.value - a.value);
  const count = plural(items.length, 'game');
  const priced = v.value > 0;
  const asking = !priced && t.vinted > 0; // only Vinted had anything
  const none = asking ? `asking ${gbp(t.vinted)} on Vinted` : 'no prices found';
  api.setTraySummary(clip(`Last: ${count} · ${priced ? `up to ${gbp(v.value)} via ${v.route}` : none}`, 100));

  let title;
  if (!priced) title = `${count} — ${none}`;
  else if (v.kind) title = `${v.title} ${signed(v.profit)} · ${count}`;
  else title = `${count} priced — worth up to ${gbp(v.value)}`;
  const offer = gbp(Math.max(0, v.maxOffer));
  const net = Math.abs(t.ebayNet - t.ebay) > 0.004 ? ` (${gbp(t.ebayNet)} net)` : '';
  const lines = [];
  if (priced) {
    const sums = {
      ebay: `eBay ${gbp(t.ebay)}${net}`,
      cex: `CeX ${gbp(t.cash)} cash · ${gbp(t.voucher)} voucher`,
      vinted: `Vinted asking ${gbp(t.vinted)}`,
    };
    lines.push(on.map((id) => sums[id]).join(' · '));
    lines.push(v.kind
      ? `Listed ${gbp(listingPrice)} · best via ${v.route} · max offer ${offer}`
      : `Pay up to ${offer} for ${gbp(s.targetProfit)} profit via ${v.route}`);
  }
  if (errors) lines.push(`${plural(errors, 'lookup')} failed — open Flipnizzy to retry.`);
  else if (best.length) {
    const top = best.slice(0, 3).map((g) => `${clip(g.name, 26)} ${gbp(g.value)}`).join(' · ');
    lines.push(`Top: ${top}${best.length > 3 ? ` +${best.length - 3} more` : ''}`);
  }
  api.notify(title, lines.join('\n'));
}

// ───────────────────────── log panel ─────────────────────────
function addLog({ t, level, text }) {
  const list = $('#log-list');
  const nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
  const line = document.createElement('div');
  line.className = `log-line ${level}`;
  const time = new Date(t).toLocaleTimeString([], { hour12: false });
  line.innerHTML = `<time>${time}</time>${esc(text)}`;
  state.logs.push(`${time} [${level}] ${text}`);
  if (state.logs.length > 400) state.logs.splice(0, state.logs.length - 400);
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

// ───────────────────────── bug reports (shared/runtime/report.js builds the GitHub link) ─────────────────────────
const ANDROID_DOWNLOAD = 'https://github.com/icyreimu/flipnizzy/releases/latest';
const report = { type: 'bug', shot: '' };

async function deviceText() {
  let os = 'Windows';
  try {
    const hints = navigator.userAgentData && (await navigator.userAgentData.getHighEntropyValues(['platformVersion']));
    if (hints && hints.platformVersion) os = Number(hints.platformVersion.split('.')[0]) >= 13 ? 'Windows 11' : 'Windows 10';
  } catch { /* older WebView2 */ }
  const engine = (navigator.userAgent.match(/Edg\/([\d.]+)/) || [])[1];
  return `${os}${engine ? ` · WebView2 ${engine}` : ''} · ${screen.width}×${screen.height} @${devicePixelRatio}x`;
}

function gameLine(it) {
  const say = {
    ebay: () => { const st = ebayStats(it); return st && st.value != null ? `eBay ${gbp(st.value)} from ${st.sales.length} sold` : 'no eBay sales'; },
    cex: () => { const c = found(it, 'cex'); return c ? `CeX ${gbp(c.cash)} cash / ${gbp(c.voucher)} voucher (${c.name})` : 'no CeX match'; },
    vinted: () => { const st = vintedStats(it); return st && st.count ? `Vinted asking ${gbp(st.value)} from ${st.count} for sale` : 'none on Vinted'; },
  };
  const line = (id) => {
    const p = it[id];
    if (p.status === 'ok') return say[id]();
    if (p.status === 'error') return `${SOURCE_LABEL[id]} error: ${p.error}`;
    return `${SOURCE_LABEL[id]} ${p.status === 'off' ? 'not looked up' : 'pending'}`;
  };
  return `${it.title} · ${it.console || '?'} · ${COND_LABEL[it.condition] || it.condition} — ${sourcesOn().map(line).join('; ')}`;
}

function setReportShot(dataUrl) {
  report.shot = dataUrl || '';
  $('#report-shot-img').hidden = !report.shot;
  if (report.shot) $('#report-shot-img').src = report.shot;
  $('#report-shot-empty').hidden = Boolean(report.shot);
  $('#report-shot-remove').hidden = !report.shot;
  $('#report-shot-last').hidden = Boolean(report.shot) || !state.lastScanImage;
  $('#report-shot-file').hidden = Boolean(report.shot);
}

const readAsDataUrl = (file) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = reject;
  r.readAsDataURL(file);
});

function setReportType(type) {
  report.type = type;
  for (const b of $$('#report-type button')) b.classList.toggle('active', b.dataset.type === type);
  $('#report-games').checked = type !== 'idea';
}

function openReport(type = 'bug') {
  closeSettings();
  setReportType(type);
  $('#report-what').value = '';
  $('#report-steps').value = '';
  setReportShot('');
  const n = state.items.size;
  $('#report-games').disabled = !n;
  if (!n) $('#report-games').checked = false;
  $('#report-games-label').textContent = n ? `The ${plural(n, 'game')} in this scan, with their prices` : 'The games in this scan (none yet)';
  $('#report').classList.add('open');
  setTimeout(() => $('#report-what').focus(), 50);
}

const closeReport = () => $('#report').classList.remove('open');
const reportOpen = () => $('#report').classList.contains('open');

async function buildReport() {
  return {
    type: report.type,
    app: 'Windows',
    version: state.version,
    device: $('#report-device').checked ? await deviceText() : '',
    what: $('#report-what').value,
    steps: $('#report-steps').value,
    games: $('#report-games').checked ? [...state.items.values()].map(gameLine) : [],
    log: $('#report-log').checked ? state.logs.slice() : [],
    screenshot: Boolean(report.shot),
  };
}

async function sendReport() {
  if (!$('#report-what').value.trim()) {
    toast('Say what happened first');
    $('#report-what').focus();
    return;
  }
  const r = await buildReport();
  const { url, logLines } = FlipReport.issueUrl(r);
  if (report.shot) {
    try {
      await api.copyImage(report.shot);
      toast('Screenshot copied: click in the GitHub box and press Ctrl+V to add it');
    } catch (e) {
      toast(`Couldn't copy the screenshot (${e}); drag it into GitHub instead`);
    }
  } else if (r.log.length && logLines < Math.min(r.log.length, 80)) {
    toast(`Opening GitHub (only the last ${logLines} log lines fit; use Copy report for all of it)`);
  }
  api.openExternal(url);
  closeReport();
}

async function copyReport() {
  await api.copyText(FlipReport.text(await buildReport()));
  toast(report.shot ? 'Report copied (attach the screenshot separately)' : 'Report copied');
}

function initReport() {
  $('#report-type').innerHTML = FlipReport.TYPES.map((t) => `<button type="button" data-type="${t.id}">${esc(t.label)}</button>`).join('');
  $('#report-type').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-type]');
    if (b) setReportType(b.dataset.type);
  });
  for (const id of ['#btn-report', '#logs-report', '#about-report']) $(id).addEventListener('click', () => openReport('bug'));
  $('#about-idea').addEventListener('click', () => openReport('idea'));
  $('#report-close').addEventListener('click', closeReport);
  $('#report-cancel').addEventListener('click', closeReport);
  $('#report').addEventListener('mousedown', (e) => { if (e.target.id === 'report') closeReport(); });
  $('#report-send').addEventListener('click', sendReport);
  $('#report-copy').addEventListener('click', copyReport);
  $('#report-shot-last').addEventListener('click', () => setReportShot(state.lastScanImage));
  $('#report-shot-remove').addEventListener('click', () => setReportShot(''));
  $('#report-shot-file').addEventListener('click', () => $('#report-shot-input').click());
  $('#report-shot-input').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) setReportShot(await readAsDataUrl(file));
    e.target.value = '';
  });
  // "On Android too": the About tab has the QR code.
  $('#empty-android').addEventListener('click', () => openSettings('about'));
  $('#android-copy').addEventListener('click', async () => {
    await api.copyText(ANDROID_DOWNLOAD);
    toast('Link copied: open it on your phone');
  });
}

/** Image pasted or dropped while the report is open: it's the screenshot, not something to scan. */
async function reportTakeImage(file) {
  if (!reportOpen() || !file) return false;
  setReportShot(await readAsDataUrl(file));
  return true;
}

let qrDrawn = false;
async function drawAndroidQr() {
  if (qrDrawn) return;
  try {
    $('#android-qr').innerHTML = await api.qrSvg(ANDROID_DOWNLOAD);
    qrDrawn = true;
  } catch {
    $('#android-qr').textContent = 'Couldn\'t draw the code: use "Open download page"';
  }
}

function showTab(name) {
  if (name === 'about') drawAndroidQr();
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
  fillSourceList();
  const key = $('#s-apikey');
  key.value = '';
  key.type = 'password';
  key.placeholder = s.apiKeySet ? `Saved (${s.apiKeyHint}) — paste a new key to replace it` : 'Paste your Gemini API key';
  $('#ai-welcome').hidden = s.apiKeySet;
  $('#settings-version').innerHTML = `${APP_NAME} v${esc(state.version)} · made by <b>${HANDLE}</b>`;
  renderUpdatePane();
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
  const before = sourcesOn();
  state.settings = await api.saveSettings(patch);
  applyTheme();
  syncModeSeg();
  fillHints();
  applySources();
  renderAll();
  lookUpNew(before);
  renderUpdatePane();
  closeSettings();
  toast('Settings saved');
}

// ── price sources: switch them on or off, drag to choose what comes first ──
const sourceRows = () => $$('#source-list [data-source]');

/** Puts the rows in the saved order; the switches fill in like every other setting. */
function fillSourceList() {
  const list = $('#source-list');
  for (const id of FlipPricing.sourceOrder(state.settings)) list.append($(`[data-source="${id}"]`, list));
  sourceOrderChanged();
  for (const el of $$('[data-for-source]')) el.hidden = !sourcesOn().includes(el.dataset.forSource);
}

function sourceOrderChanged() {
  $('#s-source-order').value = sourceRows().map((r) => r.dataset.source).join(',');
}

function moveSource(row, by) {
  const rows = sourceRows();
  const to = rows.indexOf(row) + by;
  if (to < 0 || to >= rows.length) return;
  // Move the neighbour, not the row: a row that leaves the page loses the mouse and the keyboard focus.
  if (by < 0) row.after(rows[to]);
  else row.before(rows[to]);
  sourceOrderChanged();
}

function wireSourceList() {
  const list = $('#source-list');
  list.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('.toggle')) return; // the switch isn't a handle
    const row = e.target.closest('[data-source]');
    if (!row) return;
    e.preventDefault();
    $('.grip', row).focus();
    let startY = e.clientY;
    row.classList.add('dragging');
    row.setPointerCapture(e.pointerId);
    const move = (ev) => {
      // Once it's past the middle of its neighbour, swap places and carry on from there.
      for (const [near, by] of [[row.previousElementSibling, -1], [row.nextElementSibling, 1]]) {
        if (!near || by * (ev.clientY - startY) <= near.offsetHeight / 2) continue;
        const was = row.offsetTop;
        moveSource(row, by);
        startY += row.offsetTop - was;
        break;
      }
      row.style.transform = `translateY(${ev.clientY - startY}px)`;
    };
    const end = () => {
      row.removeEventListener('pointermove', move);
      row.classList.remove('dragging');
      row.style.transform = '';
    };
    row.addEventListener('pointermove', move);
    row.addEventListener('lostpointercapture', end, { once: true });
  });
  list.addEventListener('keydown', (e) => {
    const by = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (!by || !e.target.closest('.grip')) return;
    e.preventDefault();
    moveSource(e.target.closest('[data-source]'), by);
  });
  list.addEventListener('change', (e) => {
    if ($$('input[type="checkbox"]', list).some((c) => c.checked)) return;
    e.target.checked = true;
    toast('Keep at least one price source on');
  });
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
    login: 'Opening eBay sign-in…',
    cex: 'Opening CeX…',
    vinted: 'Opening Vinted…',
    restart: 'Lookup windows restarted',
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
  initReport();
  $('#scan-retry').addEventListener('click', async () => {
    $('#scan-retry').hidden = true;
    if (!(await api.rescan())) toast('Nothing to retry — take the screenshot again');
  });
  $('#logs-clear').addEventListener('click', () => $('#log-list').replaceChildren());
  for (const b of $$('[data-wc]')) b.addEventListener('click', () => api.windowAction(b.dataset.wc));
  for (const b of $$('#mode-seg button')) {
    b.addEventListener('click', async () => {
      state.settings = await api.saveSettings({ newScanMode: b.dataset.mode });
      syncModeSeg();
    });
  }

  // Updates
  $('#btn-update').addEventListener('click', () => {
    if (state.update && state.update.status === 'ready') installUpdate();
    else openSettings('updates');
  });
  $('#u-check').addEventListener('click', async () => {
    const u = await api.checkForUpdates();
    if (u) {
      state.update = u;
      renderUpdate();
    }
  });
  $('#u-install').addEventListener('click', installUpdate);
  $('#wn-close').addEventListener('click', closeWhatsNew);
  $('#wn-ok').addEventListener('click', closeWhatsNew);
  $('#whatsnew').addEventListener('mousedown', (e) => { if (e.target.id === 'whatsnew') closeWhatsNew(); });

  // List bar
  $('#btn-retry-failed').addEventListener('click', retryFailed);
  $('#list-sort').addEventListener('change', async (e) => {
    state.settings = await api.saveSettings({ listSort: e.target.value });
    applySort();
  });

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
      scheduleTotals();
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
  wireSourceList();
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
  document.addEventListener('paste', async (e) => {
    const items = Array.from((e.clipboardData && e.clipboardData.items) || []);
    const image = items.find((i) => i.type.startsWith('image/'));
    if (reportOpen()) {
      if (image) {
        e.preventDefault();
        await reportTakeImage(image.getAsFile());
      }
      return;
    }
    if (e.target.closest && e.target.closest('input, select, textarea')) return;
    if (!image) return;
    e.preventDefault();
    api.scanClipboard();
  });

  let dragDepth = 0;
  const hasFiles = (e) => Array.from((e.dataTransfer && e.dataTransfer.types) || []).includes('Files');
  window.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth++;
    $('#drop').textContent = reportOpen() ? 'Drop to attach the screenshot' : 'Drop an image to scan it';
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
    if (await reportTakeImage(file)) return;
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
      else if (reportOpen()) closeReport();
      else if ($('#whatsnew').classList.contains('open')) closeWhatsNew();
      else if ($('#history').classList.contains('open')) closeHistory();
      else if ($('#settings').classList.contains('open')) closeSettings();
    }
  });

  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (state.settings) applyTheme(); });
}

function listen() {
  api.onStatus(setStatus);
  api.onLog(addLog);
  api.onState(({ paused }) => {
    state.paused = paused;
    updatePauseBtn();
  });
  api.onOpenSettings((tab) => openSettings(tab));
  api.onUpdate((u) => {
    const was = state.update && state.update.status;
    state.update = u;
    renderUpdate();
    if (u.status === 'ready' && was !== 'ready') toast(`Flipnizzy ${u.version} is ready — click "Restart to update" when you're free`);
  });
  api.onScanStart(({ mode, preview, thumb }) => {
    if (mode === 'replace') clearItems();
    const session = ensureSession();
    if (!session.thumb) session.thumb = thumb || '';
    $('#scan-info').hidden = false;
    if (preview) {
      $('#scan-thumb').src = preview;
      state.lastScanImage = preview;
    }
    $('#scan-eyebrow').textContent = 'Last scan';
    $('#scan-notes').textContent = 'Reading the image…';
    $('#scan-retry').hidden = true;
  });
  api.onScanAi(({ notes, count, error, listingPrice, canRetry }) => {
    $('#scan-retry').hidden = !(error && canRetry);
    if (error) { $('#scan-notes').textContent = `⚠ ${error}`; return; }
    const found = count ? `${count} game${count === 1 ? '' : 's'} spotted.` : 'No games spotted.';
    const price = listingPrice ? ` Listed at ${gbp(listingPrice)}.` : '';
    $('#scan-notes').textContent = `${found}${price} ${notes || ''}`.trim();
    if (state.session && notes) state.session.notes = notes;
    if (listingPrice && state.settings.autoFillPrice && state.cost == null) setCost(listingPrice, true);
  });
  api.onScanDone(notifyScanDone);
  api.onBrowserClosed(retryWaitingOnBrowser);
  api.onItemsAdd(({ items, parts }) => {
    ensureSession();
    for (const it of items) addItem(it, {}, parts);
    scheduleTotals();
  });
  api.onItemUpdate(({ id, part, data, error, humanUrl, humanReason }) => {
    const it = state.items.get(id);
    if (!it) return;
    it[part] = error ? { status: 'error', error, humanUrl, humanReason } : { status: 'ok', data: data || null };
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
  state.update = boot.update || null;
  for (const p of boot.platforms || []) PLAT_SHORT[p.name] = p.short;
  $('#consoles').innerHTML = (boot.platforms || []).map((p) => `<option value="${esc(p.name)}"></option>`).join('');

  applyTheme();
  syncModeSeg();
  updatePauseBtn();
  setStatus(boot.status);
  fillHints();
  $('#list-sort').value = state.settings.listSort || 'scan';
  for (const entry of boot.logs) addLog(entry);
  listen();
  renderUpdate();
  applySources();
  renderTotals();

  if (!state.settings.apiKeySet) openSettings('ai');
  if (boot.whatsNew) showWhatsNew(boot.whatsNew);
  // Painted — now let the app show the window (it starts hidden so there's no white flash).
  requestAnimationFrame(() => requestAnimationFrame(() => api.ready()));
})();