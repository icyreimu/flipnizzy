'use strict';
const {
  app, BrowserWindow, ipcMain, clipboard, nativeImage, globalShortcut,
  Tray, Menu, Notification, shell, nativeTheme, screen, dialog,
} = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const APP_NAME = 'Flipnizzy';
const APP_ID = 'com.icyreimu.flipnizzy';
const LEGACY_DATA_DIR = 'CeX & eBay Scanner';

// ── Must run before anything touches the user-data folder ──
app.setName(APP_NAME);
(function useFlipnizzyDataFolder() {
  try {
    const appData = app.getPath('appData');
    const target = path.join(appData, APP_NAME);
    const legacy = path.join(appData, LEGACY_DATA_DIR);
    if (!fs.existsSync(path.join(target, 'settings.json')) && fs.existsSync(path.join(legacy, 'settings.json'))) {
      try {
        fs.renameSync(legacy, target); // carries over your settings, API key and eBay login
      } catch {
        app.setPath('userData', legacy); // couldn't rename — keep using the old folder
        return;
      }
    }
    app.setPath('userData', target);
  } catch { /* keep Electron's default */ }
})();

const store = require('./src/settings');
const history = require('./src/history');
const gemini = require('./src/gemini');
const ebay = require('./src/ebay');
const { lookupCex } = require('./src/cex');
const { BrowserManager } = require('./src/browser');
const { createLimiter, TtlCache, canonicalConsole } = require('./src/util');
const { iconPng } = require('./src/icon');

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

const IS_WIN = process.platform === 'win32';
const IS_MAC = process.platform === 'darwin';
const START_HIDDEN = process.argv.includes('--hidden');
const CONDITIONS = new Set(['BOXED', 'LOOSE_CARTRIDGE', 'LOOSE_DISC']);

let settings;
let win = null;
let tray = null;
let browser = null;
let appIcon = null;
let trayIcon = null;
let logoUrl = '';
let cexLimit;
let ebayLimit;
let paused = false;
let quitting = false;
let cleanedUp = false;
let lastStatus = { text: 'Starting…', kind: 'busy' };
let lastClipSig = null;
let forceClipUntil = 0;
let lastChallengeAt = 0;
let scanSeq = 0;
const activeScans = new Set();
const logs = [];
const cache = new TtlCache();

class Cancelled extends Error {
  constructor() { super('cancelled'); this.cancelled = true; }
}

// ─────────────────────────── messaging ───────────────────────────
function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function log(level, text) {
  const entry = { t: Date.now(), level, text: String(text) };
  logs.push(entry);
  if (logs.length > 600) logs.shift();
  if (!app.isPackaged) console.log(`[${level}] ${entry.text}`);
  send('log', entry);
}

function shortError(e) {
  const msg = String((e && e.message) || e).split('\n')[0];
  return msg.length > 160 ? `${msg.slice(0, 160)}…` : msg;
}

process.on('unhandledRejection', (e) => log('error', `Unexpected error: ${shortError(e)}`));

function setStatus(text, kind = 'idle') {
  lastStatus = { text, kind };
  send('status', lastStatus);
}

function readyText() {
  if (!settings.apiKey) return 'Add your Gemini API key in Settings';
  if (paused) return 'Paused — clipboard ignored';
  return settings.autoScan ? 'Listening to clipboard' : 'Ready — paste or drop an image';
}

function setIdle() {
  setStatus(readyText(), !settings.apiKey ? 'warn' : paused ? 'paused' : 'idle');
}

function pushState() {
  send('state', { paused, browser: browser ? browser.state : 'idle' });
  updateTrayMenu();
}

function notify(title, body) {
  if (!settings.notifications || !Notification.isSupported()) return;
  if (win && win.isVisible() && win.isFocused()) return;
  const n = new Notification({ title, body, icon: appIcon });
  n.on('click', showWindow);
  n.show();
}

// ─────────────────────────── icons & identity ───────────────────────────
function makeIcons() {
  const url = (size) => `data:image/png;base64,${iconPng(size).toString('base64')}`;
  appIcon = nativeImage.createFromBuffer(iconPng(256));
  try {
    trayIcon = nativeImage.createEmpty();
    trayIcon.addRepresentation({ scaleFactor: 1, dataURL: url(16) });
    trayIcon.addRepresentation({ scaleFactor: 1.5, dataURL: url(24) });
    trayIcon.addRepresentation({ scaleFactor: 2, dataURL: url(32) });
  } catch {
    trayIcon = nativeImage.createFromBuffer(iconPng(32), { scaleFactor: 2 });
  }
  logoUrl = url(64);
}

/** Makes Windows show "Flipnizzy" + our icon on notifications instead of "Electron". */
function registerWindowsIdentity() {
  if (!IS_WIN) return;
  app.setAppUserModelId(APP_ID);
  try {
    const iconPath = path.join(app.getPath('userData'), 'flipnizzy-icon.png');
    fs.writeFileSync(iconPath, iconPng(256));
    const key = `HKCU\\Software\\Classes\\AppUserModelId\\${APP_ID}`;
    const set = (name, value) => spawn('reg', ['add', key, '/v', name, '/t', 'REG_SZ', '/d', value, '/f'], {
      stdio: 'ignore',
      windowsHide: true,
    }).on('error', () => {});
    set('DisplayName', APP_NAME);
    set('IconUri', iconPath);
  } catch { /* notifications still work, just with the default look */ }
}

// ─────────────────────────── clipboard helpers ───────────────────────────
const sha1 = (buf) => crypto.createHash('sha1').update(buf).digest('hex');

/**
 * Reads an image from the clipboard.
 * Electron 44+ uses the async W3C-style clipboard; older Electron has readImage().
 * Returns { sig, image() } or null when there's no image.
 */
async function readClipboardImage() {
  if (typeof clipboard.readImage === 'function') {
    const img = clipboard.readImage();
    if (img.isEmpty()) return null;
    return { sig: sha1(img.toBitmap()), image: () => img };
  }
  const items = await clipboard.read();
  for (const item of items || []) {
    const types = item.types || [];
    const type = types.find((t) => t === 'image/png') || types.find((t) => t.startsWith('image/'));
    if (!type) continue;
    const blob = await item.getType(type);
    if (!blob || typeof blob.arrayBuffer !== 'function') continue;
    const buf = Buffer.from(await blob.arrayBuffer());
    if (!buf.length) continue;
    return { sig: sha1(buf), image: () => nativeImage.createFromBuffer(buf) };
  }
  return null;
}

async function refreshClipSig() {
  try {
    const clip = await readClipboardImage();
    lastClipSig = clip ? clip.sig : null;
  } catch { /* ignore */ }
}

async function writeClipboardText(text) {
  await clipboard.writeText(String(text ?? ''));
}

// ─────────────────────────── window & tray ───────────────────────────
function overlayColors() {
  return nativeTheme.shouldUseDarkColors
    ? { color: '#0d1017', symbolColor: '#c9cfdb', height: 44 }
    : { color: '#eef0f4', symbolColor: '#3b4252', height: 44 };
}

function savedBounds() {
  const b = settings.window;
  if (!b || !b.width || !b.height) return {};
  const onScreen = screen.getAllDisplays().some(({ workArea: a }) =>
    b.x < a.x + a.width - 40 && b.x + b.width > a.x + 40 && b.y >= a.y - 10 && b.y < a.y + a.height - 40);
  return onScreen ? { x: b.x, y: b.y, width: b.width, height: b.height } : { width: b.width, height: b.height };
}

function createWindow() {
  win = new BrowserWindow({
    width: 1180,
    height: 780,
    ...savedBounds(),
    minWidth: 860,
    minHeight: 540,
    show: false,
    title: APP_NAME,
    icon: appIcon,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0b0d12' : '#f6f7fa',
    alwaysOnTop: settings.alwaysOnTop,
    ...(IS_WIN ? { titleBarStyle: 'hidden', titleBarOverlay: overlayColors() } : {}),
    ...(IS_MAC ? { titleBarStyle: 'hiddenInset' } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => { if (!START_HIDDEN) win.show(); });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (url.startsWith('file:')) return;
    e.preventDefault();
    if (/^https?:/i.test(url)) shell.openExternal(url);
  });
  win.on('close', (e) => {
    settings.window = win.getNormalBounds();
    store.save(settings);
    if (!quitting && settings.minimizeToTray) {
      e.preventDefault();
      win.hide();
    }
  });
}

function showWindow() {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function toggleWindow() {
  if (!win || win.isDestroyed()) return;
  if (win.isVisible() && win.isFocused()) win.hide();
  else showWindow();
}

function createTray() {
  tray = new Tray(trayIcon);
  tray.setToolTip(APP_NAME);
  tray.on('click', showWindow);
  updateTrayMenu();
}

function updateTrayMenu() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: `Show ${APP_NAME}`, click: showWindow },
    { label: paused ? 'Resume scanning' : 'Pause scanning', click: togglePause },
    { label: 'Scan clipboard now', click: () => scanClipboard() },
    { type: 'separator' },
    { label: 'Show scraper browser', click: () => browser.show().catch((e) => log('error', shortError(e))) },
    { type: 'separator' },
    { label: `Quit ${APP_NAME}`, click: () => { quitting = true; app.quit(); } },
  ]));
}

// ─────────────────────────── hotkeys ───────────────────────────
function registerHotkeys() {
  globalShortcut.unregisterAll();
  const actions = {
    scanClipboard: () => scanClipboard(),
    snip: () => snip(),
    togglePause: () => togglePause(),
    toggleWindow: () => toggleWindow(),
  };
  const failed = [];
  for (const [name, fn] of Object.entries(actions)) {
    const accelerator = settings.hotkeys[name];
    if (!accelerator) continue;
    try {
      if (!globalShortcut.register(accelerator, fn)) failed.push(accelerator);
    } catch {
      failed.push(accelerator);
    }
  }
  if (failed.length) log('warn', `Hotkey(s) unavailable — maybe used by another app: ${failed.join(', ')}`);
}

function applyLoginItem() {
  if (!app.isPackaged || process.platform === 'linux') return;
  app.setLoginItemSettings({ openAtLogin: settings.launchAtLogin, args: ['--hidden'] });
}

function togglePause() {
  paused = !paused;
  if (!paused) refreshClipSig(); // don't scan what was copied while paused
  log('info', paused ? 'Scanner paused — clipboard ignored.' : 'Scanner resumed.');
  if (!activeScans.size) setIdle();
  pushState();
  return paused;
}

function snip() {
  forceClipUntil = Date.now() + 60_000; // the next copied image is scanned even if paused
  if (IS_WIN) {
    shell.openExternal('ms-screenclip:').catch((e) => log('error', `Couldn't open the snipping tool: ${e.message}`));
  } else if (IS_MAC) {
    spawn('screencapture', ['-i', '-c'], { stdio: 'ignore' }).on('error', (e) => log('error', e.message));
  } else {
    log('warn', "Snip isn't available on this OS — copy a screenshot with your usual tool instead.");
  }
}

// ─────────────────────────── clipboard watcher ───────────────────────────
async function startClipboardWatcher() {
  await refreshClipSig(); // ignore whatever was copied before launch
  let busy = false;
  let lastError = '';
  setInterval(async () => {
    if (busy) return;
    const forced = Date.now() < forceClipUntil;
    if (!forced && (paused || !settings.autoScan)) return;
    busy = true;
    try {
      const clip = await readClipboardImage();
      if (!clip || clip.sig === lastClipSig) return;
      lastClipSig = clip.sig;
      const img = clip.image();
      if (img.isEmpty()) return;
      const { width, height } = img.getSize();
      if (!forced && Math.max(width, height) < settings.minImageSize) {
        log('info', `Ignored a small clipboard image (${width}×${height}).`);
        return;
      }
      forceClipUntil = 0;
      lastError = '';
      runImageScan(img, 'clipboard');
    } catch (e) {
      const msg = shortError(e);
      if (msg !== lastError) {
        lastError = msg;
        log('error', `Couldn't read the clipboard: ${msg}`);
      }
    } finally {
      busy = false;
    }
  }, 700);
}

async function scanClipboard() {
  let clip = null;
  try {
    clip = await readClipboardImage();
  } catch (e) {
    log('error', `Couldn't read the clipboard: ${shortError(e)}`);
  }
  const img = clip ? clip.image() : null;
  if (!img || img.isEmpty()) {
    setStatus('No image on the clipboard', 'warn');
    setTimeout(() => { if (!activeScans.size) setIdle(); }, 2500);
    return false;
  }
  lastClipSig = clip.sig;
  runImageScan(img, 'clipboard');
  return true;
}

// ─────────────────────────── scanning ───────────────────────────
const jpegUrl = (img, quality) => `data:image/jpeg;base64,${img.toJPEG(quality).toString('base64')}`;

async function runImageScan(img, source) {
  if (!settings.apiKey) {
    setStatus('Add your Gemini API key in Settings', 'warn');
    showWindow();
    send('open-settings', 'ai');
    return;
  }
  const mode = settings.newScanMode;
  if (mode === 'replace') for (const s of activeScans) s.cancelled = true;
  const scan = { id: ++scanSeq, cancelled: false, errors: 0 };
  activeScans.add(scan);

  try {
    const { width, height } = img.getSize();
    const landscape = width >= height;
    const fit = (max) => (landscape ? { width: Math.min(width, max) } : { height: Math.min(height, max) });
    const forAi = Math.max(width, height) > 1600 ? img.resize(fit(1600)) : img;

    send('scan:start', {
      scanId: scan.id,
      mode,
      source,
      preview: jpegUrl(img.resize(fit(480)), 75),
      thumb: jpegUrl(img.resize(fit(220)), 65),
    });
    log('info', `New scan #${scan.id} from ${source} (${width}×${height})`);
    setStatus('Identifying games…', 'busy');
    const t0 = Date.now();

    let result;
    try {
      result = await gemini.identifyGames({
        apiKey: settings.apiKey,
        model: settings.model,
        base64: forAi.toJPEG(88).toString('base64'),
        mimeType: 'image/jpeg',
      });
    } catch (e) {
      if (scan.cancelled) return;
      const msg = gemini.friendlyError(e);
      log('error', `Gemini: ${shortError(e)}`);
      send('scan:ai', { scanId: scan.id, error: msg });
      setStatus(msg, 'error');
      return;
    }
    if (scan.cancelled) return;

    const priceNote = result.listingPrice ? ` Listing price £${result.listingPrice.toFixed(2)}.` : '';
    log('ai', `${settings.model} found ${result.games.length} game(s) in ${Date.now() - t0} ms.${priceNote} ${result.notes}`);
    send('scan:ai', { scanId: scan.id, notes: result.notes, count: result.games.length, listingPrice: result.listingPrice });
    if (!result.games.length) {
      setStatus('No games spotted in that image', 'warn');
      return;
    }

    const items = result.games.map((g) => ({ id: crypto.randomUUID(), ...g }));
    send('items:add', { scanId: scan.id, items });
    setStatus(`Pricing ${items.length} game${items.length === 1 ? '' : 's'}…`, 'busy');
    await Promise.all(items.map((it) => priceItem(it, scan)));
    if (scan.cancelled) return;

    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    const games = `${items.length} game${items.length === 1 ? '' : 's'}`;
    if (scan.errors) setStatus(`Done in ${secs}s — ${scan.errors} lookup${scan.errors === 1 ? '' : 's'} need a retry`, 'warn');
    else setStatus(`Done — ${games} priced in ${secs}s`, 'ok');
    notify(`${games} priced`, scan.errors ? 'Some lookups failed — open Flipnizzy to retry them.' : 'Click to see CeX and eBay prices.');
  } catch (e) {
    if (!scan.cancelled) {
      log('error', `Scan failed: ${shortError(e)}`);
      setStatus('Scan failed — see the log', 'error');
    }
  } finally {
    activeScans.delete(scan);
  }
}

function onChallenge(site) {
  if (Date.now() - lastChallengeAt < 60_000) return;
  lastChallengeAt = Date.now();
  const label = site === 'cex' ? 'CeX' : 'eBay';
  log('warn', `${label} wants a human check — showing the scraper browser so you can solve it, then press Retry.`);
  browser.show().catch(() => {});
}

async function lookupCached(key, scan, limiter, kind, run, force) {
  const alive = () => !scan || !scan.cancelled;
  const ttl = settings.cacheMinutes * 60_000;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await cache.get(key, ttl, () => limiter(() => {
        if (!alive()) throw new Cancelled();
        return browser.withPage(kind, run);
      }), force);
    } catch (e) {
      if (e && e.cancelled && alive()) continue; // shared a cancelled scan's request — run our own
      throw e;
    }
  }
  throw new Cancelled();
}

async function priceItem(item, scan, force = false) {
  const alive = () => !scan || !scan.cancelled;
  const label = `${item.title}${item.console ? ` (${item.console})` : ''}`;
  const ebayUrl = ebay.buildUrl(item, settings);

  const part = async (name, key, limiter, run, describe) => {
    const t0 = Date.now();
    try {
      const { value, cached } = await lookupCached(key, scan, limiter, name, run, force);
      if (!alive()) return;
      send('item:update', { id: item.id, part: name, data: value });
      log(name, `${label} → ${describe(value)}${cached ? ' (cached)' : ` · ${Date.now() - t0} ms`}`);
    } catch (e) {
      if (!alive() || (e && e.cancelled)) return;
      if (scan) scan.errors++;
      if (e && e.challenge) onChallenge(name);
      send('item:update', { id: item.id, part: name, error: shortError(e) });
      log('error', `${name === 'cex' ? 'CeX' : 'eBay'} lookup failed for ${label}: ${shortError(e)}`);
    }
  };

  await Promise.all([
    part('cex', `cex|${item.title}|${item.console}|${item.condition}`.toLowerCase(), cexLimit,
      (page) => lookupCex(page, item),
      (v) => (v ? `${v.name} · £${v.cash.toFixed(2)} cash / £${v.voucher.toFixed(2)} voucher` : 'no match')),
    part('ebay', `ebay|${item.condition}|${ebayUrl}`, ebayLimit,
      (page) => ebay.lookupEbay(page, ebayUrl, item, settings),
      (v) => `${v.sales.length} sold listing${v.sales.length === 1 ? '' : 's'}`),
  ]);
}

function sanitizeItem(raw = {}) {
  return {
    id: crypto.randomUUID(),
    title: String(raw.title || '').replace(/\s+/g, ' ').trim().slice(0, 140),
    console: canonicalConsole(String(raw.console || '')).slice(0, 60),
    condition: CONDITIONS.has(raw.condition) ? raw.condition : 'BOXED',
    confidence: 1,
  };
}

// ─────────────────────────── settings ───────────────────────────
function sanitizeSettings() {
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, Number(v) || 0));
  const pick = (v, allowed, fallback) => (allowed.includes(v) ? v : fallback);
  settings.concurrency = Math.round(clamp(settings.concurrency, 1, 6));
  settings.ebayCount = Math.round(clamp(settings.ebayCount, 1, 10));
  settings.cacheMinutes = clamp(settings.cacheMinutes, 0, 1440);
  settings.minImageSize = clamp(settings.minImageSize, 0, 4000);
  settings.ebayFeePct = clamp(settings.ebayFeePct, 0, 60);
  settings.ebayPostageCost = clamp(settings.ebayPostageCost, 0, 50);
  settings.targetProfit = clamp(settings.targetProfit, 0, 10000);
  settings.debugPort = Math.round(clamp(settings.debugPort, 1024, 65535));
  settings.newScanMode = pick(settings.newScanMode, ['replace', 'append'], 'replace');
  settings.theme = pick(settings.theme, ['dark', 'light', 'system'], 'dark');
  settings.ebayStat = pick(settings.ebayStat, ['median', 'mean'], 'median');
  settings.browser = pick(settings.browser, ['chrome', 'edge', 'brave', 'custom'], 'chrome');
  if (!settings.model) settings.model = store.DEFAULTS.model;
}

async function applySettings(patch) {
  const prev = { ...settings, hotkeys: { ...settings.hotkeys } };
  for (const [key, def] of Object.entries(store.DEFAULTS)) {
    if (!(key in patch) || key === 'window') continue;
    const v = patch[key];
    if (key === 'hotkeys') {
      if (v && typeof v === 'object') {
        for (const [k, acc] of Object.entries(v)) if (k in settings.hotkeys) settings.hotkeys[k] = String(acc || '');
      }
    } else if (typeof def === 'number') {
      const n = Number(v);
      if (Number.isFinite(n)) settings[key] = n;
    } else if (typeof def === 'boolean') {
      settings[key] = Boolean(v);
    } else if (typeof def === 'string') {
      settings[key] = String(v ?? '').trim();
    }
  }
  const newKey = typeof patch.apiKey === 'string' ? patch.apiKey.trim() : '';
  if (newKey && newKey !== settings.apiKey) await store.setApiKey(settings, newKey);
  sanitizeSettings();
  store.save(settings);

  nativeTheme.themeSource = settings.theme;
  if (win && !win.isDestroyed()) {
    win.setAlwaysOnTop(settings.alwaysOnTop);
    if (IS_WIN) win.setTitleBarOverlay(overlayColors());
  }
  cexLimit.setLimit(settings.concurrency);
  ebayLimit.setLimit(settings.concurrency);
  if (JSON.stringify(prev.hotkeys) !== JSON.stringify(settings.hotkeys)) registerHotkeys();
  if (prev.launchAtLogin !== settings.launchAtLogin) applyLoginItem();
  if (!prev.autoScan && settings.autoScan) refreshClipSig();

  if (['browser', 'browserPath', 'profileDir', 'debugPort'].some((k) => prev[k] !== settings[k])) {
    log('info', 'Browser settings changed — restarting the scraper browser.');
    browser.restart().catch((e) => log('error', shortError(e)));
  } else {
    if (prev.ebayFastMode !== settings.ebayFastMode) browser.resetPages();
    if (prev.browserHidden !== settings.browserHidden && browser.state === 'connected') {
      (settings.browserHidden ? browser.hide() : browser.show()).catch(() => {});
    }
  }
  if (!activeScans.size) setIdle();
  return store.toPublic(settings);
}

// ─────────────────────────── IPC ───────────────────────────
ipcMain.handle('app:init', () => ({
  settings: store.toPublic(settings),
  logs,
  status: lastStatus,
  paused,
  browser: browser ? browser.state : 'idle',
  version: app.getVersion(),
  logo: logoUrl,
}));
ipcMain.handle('settings:save', (_e, patch) => applySettings(patch || {}));
ipcMain.handle('models:list', async (_e, key) => {
  try {
    return { models: await gemini.listModels(key || settings.apiKey) };
  } catch (e) {
    return { error: gemini.friendlyError(e) };
  }
});
ipcMain.handle('scan:clipboard', () => scanClipboard());
ipcMain.handle('scan:image', (_e, bytes) => {
  const img = nativeImage.createFromBuffer(Buffer.from(bytes || []));
  if (img.isEmpty()) return false;
  runImageScan(img, 'dropped image');
  return true;
});
ipcMain.handle('scan:cancel', () => {
  for (const s of activeScans) s.cancelled = true;
  activeScans.clear();
  setIdle();
});
ipcMain.handle('item:add', (_e, raw) => {
  const item = sanitizeItem(raw);
  if (!item.title) return null;
  send('items:add', { scanId: null, items: [item] });
  priceItem(item, null);
  return item.id;
});
ipcMain.handle('item:research', (_e, raw) => {
  const item = { ...sanitizeItem(raw), id: String(raw && raw.id) };
  if (item.title) priceItem(item, null, true);
});
ipcMain.handle('pause:toggle', () => togglePause());
ipcMain.handle('snip', () => snip());
ipcMain.handle('browser:action', async (_e, action) => {
  try {
    if (action === 'login') await browser.show('https://www.ebay.co.uk/');
    else if (action === 'show') await browser.show();
    else if (action === 'hide') await browser.hide();
    else if (action === 'restart') await browser.restart();
    return { ok: true };
  } catch (e) {
    log('error', `Browser: ${shortError(e)}`);
    return { error: shortError(e) };
  }
});
ipcMain.handle('open:external', (_e, url) => {
  if (/^https?:\/\//i.test(String(url))) shell.openExternal(String(url));
});
ipcMain.handle('copy:text', (_e, text) => writeClipboardText(text));
ipcMain.handle('cache:clear', () => {
  cache.clear();
  log('info', 'Price cache cleared.');
});
ipcMain.handle('history:list', () => (settings.saveHistory ? history.list() : []));
ipcMain.handle('history:save', (_e, entry) => {
  if (!settings.saveHistory || !entry || typeof entry !== 'object') return;
  if (JSON.stringify(entry).length > 1_500_000) delete entry.thumb; // keep the file small
  history.save(entry);
});
ipcMain.handle('history:delete', (_e, id) => history.remove(String(id)));
ipcMain.handle('history:clear', () => history.clear());
ipcMain.handle('file:save', async (_e, { name, content } = {}) => {
  const res = await dialog.showSaveDialog(win, {
    title: 'Export to CSV',
    defaultPath: path.join(app.getPath('downloads'), String(name || 'flipnizzy.csv')),
    filters: [{ name: 'CSV spreadsheet', extensions: ['csv'] }],
  });
  if (res.canceled || !res.filePath) return { canceled: true };
  await fs.promises.writeFile(res.filePath, String(content ?? ''), 'utf8');
  return { ok: true, path: res.filePath };
});

// ─────────────────────────── lifecycle ───────────────────────────
/** Runs one startup step; if it fails, log it and carry on with the rest. */
function startupStep(name, fn) {
  try {
    const result = fn();
    if (result && typeof result.catch === 'function') {
      result.catch((e) => log('error', `${name} failed: ${shortError(e)}`));
    }
  } catch (e) {
    log('error', `${name} failed: ${shortError(e)}`);
  }
}

app.whenReady().then(async () => {
  registerWindowsIdentity();
  settings = await store.load();
  sanitizeSettings();
  nativeTheme.themeSource = settings.theme;
  nativeTheme.on('updated', () => {
    if (IS_WIN && win && !win.isDestroyed()) win.setTitleBarOverlay(overlayColors());
  });
  makeIcons();
  cexLimit = createLimiter(settings.concurrency);
  ebayLimit = createLimiter(settings.concurrency);
  browser = new BrowserManager({ getSettings: () => settings, log, onState: pushState });

  createWindow();
  startupStep('Tray icon', createTray);
  startupStep('Hotkeys', registerHotkeys);
  startupStep('Start with Windows', applyLoginItem);
  startupStep('Clipboard watcher', startClipboardWatcher);
  setIdle();
  log('info', `${APP_NAME} v${app.getVersion()} ready.`);

  // Warm the scraper browser up now so the first scan is instant.
  browser.ensure().catch((e) => {
    log('error', shortError(e));
    setStatus('Scraper browser failed to start — see the log', 'error');
  });
});

app.on('second-instance', showWindow);
app.on('activate', showWindow);
app.on('window-all-closed', () => {
  if (!settings || !settings.minimizeToTray) app.quit();
});
app.on('before-quit', (e) => {
  quitting = true;
  if (cleanedUp) return;
  e.preventDefault();
  cleanedUp = true;
  globalShortcut.unregisterAll();
  history.flush();
  const shutdown = browser ? browser.shutdown({ kill: settings.closeBrowserOnExit }) : Promise.resolve();
  Promise.race([shutdown, new Promise((r) => setTimeout(r, 2500))]).finally(() => app.quit());
});