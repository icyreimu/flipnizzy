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
const APP_ID = 'com.icyreimu.flipnizzy'; // never change: Windows, the installer and the updater find the app by it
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

// A second copy just brings the first one forward — check before loading anything else.
if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

const IS_WIN = process.platform === 'win32';
const IS_MAC = process.platform === 'darwin';
if (IS_WIN) app.setAppUserModelId(APP_ID); // before any window, so the taskbar and notifications say Flipnizzy

const store = require('./src/settings');
const history = require('./src/history');
const gemini = require('./src/gemini');
const ebay = require('./src/ebay');
const { lookupCex } = require('./src/cex');
const { BrowserManager } = require('./src/browser');
const { createUpdater } = require('./src/updater');
const { createLimiter, TtlCache, canonicalConsole } = require('./src/util');
const { iconPng, iconIco } = require('./src/icon');
const pricing = require('./renderer/pricing');

const START_HIDDEN = process.argv.includes('--hidden');
const CONDITIONS = new Set(['BOXED', 'LOOSE_CARTRIDGE', 'LOOSE_DISC']);
const PARTS = ['cex', 'ebay'];
const SORTS = ['scan', 'value', 'ebay', 'cash', 'name'];
const ICON_REV = 2; // bump when src/icon.js changes so the cached icon files are redrawn
const LOCKED_KEYS = new Set(['window', 'lastVersion', 'schemaVersion']); // never changed from the window
const MODE_LABEL = { installer: 'installed', portable: 'portable', dev: 'from source' };

let settings;
let win = null;
let tray = null;
let browser = null;
let updater = null;
let icons = {};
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
let whatsNew = null;
let trayNoticeShown = false;
let lastSummary = '';
let lastUpdateKey = '';
const activeScans = new Set();
const logs = [];
const cache = new TtlCache();
const recentNotifications = [];

class Cancelled extends Error {
  constructor() { super('cancelled'); this.cancelled = true; }
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const verParts = (v) => String(v || '').split('.').map((n) => parseInt(n, 10) || 0);
function isNewerVersion(a, b) {
  const x = verParts(a);
  const y = verParts(b);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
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

/** Runs a step; if it fails, log it and carry on. */
function safely(name, fn) {
  try {
    const result = fn();
    if (result && typeof result.catch === 'function') {
      result.catch((e) => log('error', `${name} failed: ${shortError(e)}`));
    }
  } catch (e) {
    log('error', `${name} failed: ${shortError(e)}`);
  }
}

// ─────────────────────────── notifications ───────────────────────────
function showNotification(title, body) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body, icon: icons.png || icons.image });
  n.on('click', showWindow);
  // Keep a reference, or clicking it later from the Action Center does nothing.
  recentNotifications.push(n);
  if (recentNotifications.length > 8) recentNotifications.shift();
  n.show();
}

/** Price/update notifications: only when the window isn't in front of you. */
function notify(title, body) {
  if (!settings.notifications) return;
  if (win && !win.isDestroyed() && win.isVisible() && win.isFocused()) return;
  showNotification(title, body);
}

/** Once per session: closing the window only hides it, so say so. */
function showTrayNotice() {
  if (trayNoticeShown || !settings.trayNotice) return;
  trayNoticeShown = true;
  const where = IS_WIN ? 'in the system tray (the ^ arrow next to the clock)' : 'in the menu bar';
  const watching = settings.autoScan && !paused ? ', still watching your clipboard' : '';
  const hk = settings.hotkeys.toggleWindow ? ` or press ${settings.hotkeys.toggleWindow}` : '';
  showNotification(
    `${APP_NAME} is still running`,
    `It's ${where}${watching}. Click the icon${hk} to open it — right-click it to quit.`,
  );
}

// ─────────────────────────── taskbar progress ───────────────────────────
function updateProgress() {
  if (!win || win.isDestroyed()) return;
  const live = [...activeScans].filter((s) => !s.cancelled);
  if (!live.length) {
    win.setProgressBar(-1);
    return;
  }
  const total = live.reduce((n, s) => n + s.total, 0);
  const done = live.reduce((n, s) => n + s.done, 0);
  if (!total) win.setProgressBar(2); // > 1 = indeterminate while the AI reads the image
  else win.setProgressBar(Math.max(0.03, Math.min(1, done / total)));
}

// ─────────────────────────── icons & Windows identity ───────────────────────────
/** Draws the icons once and keeps them in %APPDATA%\Flipnizzy\icons — later starts just read the files. */
function loadIcons() {
  const dir = path.join(app.getPath('userData'), 'icons');
  const ico = path.join(dir, `flipnizzy-r${ICON_REV}.ico`);
  const png = path.join(dir, `flipnizzy-r${ICON_REV}.png`);
  const logo = path.join(dir, `logo-r${ICON_REV}.png`);
  try {
    if (![ico, png, logo].every((f) => fs.existsSync(f))) {
      fs.mkdirSync(dir, { recursive: true });
      const write = (file, buf) => {
        fs.writeFileSync(`${file}.tmp`, buf);
        fs.renameSync(`${file}.tmp`, file);
      };
      write(ico, iconIco());
      write(png, iconPng(256));
      write(logo, iconPng(64));
    }
    const image = nativeImage.createFromPath(png);
    if (image.isEmpty()) throw new Error('icon file unreadable');
    icons = { ico, png, image, logoUrl: `data:image/png;base64,${fs.readFileSync(logo).toString('base64')}` };
  } catch {
    icons = {
      ico: '',
      png: '',
      image: nativeImage.createFromBuffer(iconPng(256)),
      logoUrl: `data:image/png;base64,${iconPng(64).toString('base64')}`,
    };
  }
}

/** Notifications show "Flipnizzy" and its icon instead of "Electron". Only touches the registry when needed. */
function registerWindowsIdentity() {
  if (!IS_WIN || !icons.png) return;
  const marker = path.join(path.dirname(icons.png), 'identity.txt');
  const want = `${APP_NAME}|${icons.png}`;
  try {
    if (fs.readFileSync(marker, 'utf8') === want) return;
  } catch { /* not registered yet */ }
  const key = `HKCU\\Software\\Classes\\AppUserModelId\\${APP_ID}`;
  let ok = 0;
  for (const [name, value] of [['DisplayName', APP_NAME], ['IconUri', icons.png]]) {
    spawn('reg', ['add', key, '/v', name, '/t', 'REG_SZ', '/d', value, '/f'], { stdio: 'ignore', windowsHide: true })
      .on('error', () => {})
      .on('exit', (code) => {
        if (code === 0 && ++ok === 2) fs.writeFile(marker, want, () => {});
      });
  }
}

/** Tells the taskbar to use Flipnizzy's icon (and the right .exe when pinned) instead of Electron's. */
function setWindowIdentity() {
  if (!IS_WIN || !icons.ico || typeof win.setAppDetails !== 'function') return;
  const exe = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
  const relaunchCommand = app.isPackaged ? `"${exe}"` : `"${process.execPath}" "${app.getAppPath()}"`;
  try {
    win.setAppDetails({ appId: APP_ID, appIconPath: icons.ico, appIconIndex: 0, relaunchCommand, relaunchDisplayName: APP_NAME });
  } catch { /* cosmetic only */ }
}

function trayImage() {
  if (IS_WIN && icons.ico) return icons.ico; // .ico gives Windows a crisp icon at every scale
  const url = (size) => `data:image/png;base64,${iconPng(size).toString('base64')}`;
  try {
    const img = nativeImage.createEmpty();
    img.addRepresentation({ scaleFactor: 1, dataURL: url(16) });
    img.addRepresentation({ scaleFactor: 1.5, dataURL: url(24) });
    img.addRepresentation({ scaleFactor: 2, dataURL: url(32) });
    return img;
  } catch {
    return nativeImage.createFromBuffer(iconPng(32), { scaleFactor: 2 });
  }
}

// ─────────────────────────── clipboard helpers ───────────────────────────
const sha1 = (buf) => crypto.createHash('sha1').update(buf).digest('hex');

/** Cheap check before touching pixels — most of the time the clipboard just holds text. */
function clipboardMayHaveImage() {
  if (typeof clipboard.availableFormats !== 'function') return true;
  try {
    return clipboard.availableFormats().some((f) => f.startsWith('image/'));
  } catch {
    return true;
  }
}

/** Fingerprint of a clipboard image: hashes ~256 evenly spaced rows instead of every pixel of a 4K screenshot. */
function bitmapSig(img) {
  const { width, height } = img.getSize();
  const buf = img.toBitmap();
  const row = width * 4;
  const hash = crypto.createHash('sha1').update(`${width}x${height}|`);
  if (!row || buf.length < row * height) return hash.update(buf).digest('hex');
  const step = Math.max(1, Math.floor(height / 256));
  for (let y = 0; y < height; y += step) hash.update(buf.subarray(y * row, (y + 1) * row));
  return hash.digest('hex');
}

/**
 * Reads an image from the clipboard.
 * Electron 44+ uses the async W3C-style clipboard; older Electron has readImage().
 * Returns { sig, image() } or null when there's no image.
 */
async function readClipboardImage({ quick = true } = {}) {
  if (typeof clipboard.readImage === 'function') {
    if (quick && !clipboardMayHaveImage()) return null;
    const img = clipboard.readImage();
    if (img.isEmpty()) return null;
    return { sig: bitmapSig(img), image: () => img };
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
    const clipImg = await readClipboardImage();
    lastClipSig = clipImg ? clipImg.sig : null;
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
    icon: IS_WIN && icons.ico ? icons.ico : icons.image,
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
  setWindowIdentity();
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
  win.webContents.on('render-process-gone', (_e, details) => {
    if (quitting || details.reason === 'clean-exit') return;
    log('error', `The window crashed (${details.reason}) — reloading it.`);
    setTimeout(() => { if (win && !win.isDestroyed()) win.reload(); }, 500);
  });
  win.on('close', (e) => {
    settings.window = win.getNormalBounds();
    store.save(settings);
    if (!quitting && settings.minimizeToTray && tray) {
      e.preventDefault();
      win.hide();
      showTrayNotice();
    }
  });
}

/** Runs fn once the window has painted (or after 4 s, whichever comes first). */
function afterFirstPaint(fn) {
  let done = false;
  const run = () => {
    if (done) return;
    done = true;
    setTimeout(fn, 250);
  };
  win.once('ready-to-show', run);
  setTimeout(run, 4000);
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
  tray = new Tray(trayImage());
  tray.on('click', showWindow);
  updateTrayMenu();
}

function openUpdates() {
  showWindow();
  send('open-settings', 'updates');
  updater.check({ manual: true });
}

function updateTrayMenu() {
  if (!tray) return;
  const u = updater ? updater.state : null;
  const template = [];
  if (lastSummary) template.push({ label: lastSummary, enabled: false }, { type: 'separator' });
  template.push(
    { label: `Show ${APP_NAME}`, click: showWindow },
    { label: paused ? 'Resume scanning' : 'Pause scanning', click: togglePause },
    { label: 'Scan clipboard now', click: () => scanClipboard() },
    { type: 'separator' },
    { label: 'Show scraper browser', click: () => browser.show().catch((e) => log('error', shortError(e))) },
  );
  if (u && u.status === 'ready') {
    template.push({ type: 'separator' }, { label: `Restart to update (v${u.version})`, click: () => updater.install() });
  } else if (u && u.supported) {
    template.push({ label: 'Check for updates…', click: openUpdates });
  }
  template.push({ type: 'separator' }, { label: `Quit ${APP_NAME}`, click: () => { quitting = true; app.quit(); } });
  tray.setContextMenu(Menu.buildFromTemplate(template));
  const tip = `${APP_NAME}${u && u.status === 'ready' ? ' — update ready' : ''}${lastSummary ? `\n${lastSummary}` : ''}`;
  tray.setToolTip(clip(tip, 120));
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

/** Portable builds must register the real .exe, not the temp copy that's deleted on exit. */
function applyLoginItem() {
  if (!app.isPackaged || process.platform === 'linux') return;
  const exe = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
  app.setLoginItemSettings({ openAtLogin: settings.launchAtLogin, path: exe, args: ['--hidden'] });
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
      const clipImg = await readClipboardImage();
      if (!clipImg || clipImg.sig === lastClipSig) return;
      lastClipSig = clipImg.sig;
      const img = clipImg.image();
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
  let clipImg = null;
  try {
    clipImg = await readClipboardImage({ quick: false });
  } catch (e) {
    log('error', `Couldn't read the clipboard: ${shortError(e)}`);
  }
  const img = clipImg ? clipImg.image() : null;
  if (!img || img.isEmpty()) {
    setStatus('No image on the clipboard', 'warn');
    setTimeout(() => { if (!activeScans.size) setIdle(); }, 2500);
    return false;
  }
  lastClipSig = clipImg.sig;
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
  const scan = { id: ++scanSeq, cancelled: false, errors: 0, total: 0, done: 0, results: new Map() };
  activeScans.add(scan);
  updateProgress();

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
    log('ai', `${settings.model} found ${plural(result.games.length, 'game')} in ${Date.now() - t0} ms.${priceNote} ${result.notes}`);
    send('scan:ai', { scanId: scan.id, notes: result.notes, count: result.games.length, listingPrice: result.listingPrice });
    if (!result.games.length) {
      setStatus('No games spotted in that image', 'warn');
      return;
    }

    const items = result.games.map((g) => ({ id: crypto.randomUUID(), ...g }));
    for (const it of items) scan.results.set(it.id, {});
    scan.total = items.length * PARTS.length;
    updateProgress();
    send('items:add', { scanId: scan.id, items });
    setStatus(`Pricing ${plural(items.length, 'game')}…`, 'busy');
    await Promise.all(items.map((it) => priceItem(it, scan)));
    if (scan.cancelled) return;

    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    if (scan.errors) setStatus(`Done in ${secs}s — ${plural(scan.errors, 'lookup')} need${scan.errors === 1 ? 's' : ''} a retry`, 'warn');
    else setStatus(`Done — ${plural(items.length, 'game')} priced in ${secs}s`, 'ok');
    notifyScanDone(scan, items, result.listingPrice);
  } catch (e) {
    if (!scan.cancelled) {
      log('error', `Scan failed: ${shortError(e)}`);
      setStatus('Scan failed — see the log', 'error');
    }
  } finally {
    activeScans.delete(scan);
    updateProgress();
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

/** Prices one game. parts = ['cex'] or ['ebay'] redoes only that half (used by Retry). */
async function priceItem(item, scan, force = false, parts = null) {
  const alive = () => !scan || !scan.cancelled;
  const label = `${item.title}${item.console ? ` (${item.console})` : ''}`;
  const ebayUrl = ebay.buildUrl(item, settings);
  const want = new Set(parts && parts.length ? parts : PARTS);

  const part = async (name, key, limiter, run, describe) => {
    const t0 = Date.now();
    try {
      const { value, cached } = await lookupCached(key, scan, limiter, name, run, force);
      if (!alive()) return;
      const rec = scan && scan.results.get(item.id);
      if (rec) rec[name] = value;
      send('item:update', { id: item.id, part: name, data: value });
      log(name, `${label} → ${describe(value)}${cached ? ' (cached)' : ` · ${Date.now() - t0} ms`}`);
    } catch (e) {
      if (!alive() || (e && e.cancelled)) return;
      if (scan) scan.errors++;
      if (e && e.challenge) onChallenge(name);
      send('item:update', { id: item.id, part: name, error: shortError(e) });
      log('error', `${name === 'cex' ? 'CeX' : 'eBay'} lookup failed for ${label}: ${shortError(e)}`);
    } finally {
      if (scan && alive()) {
        scan.done++;
        updateProgress();
      }
    }
  };

  const jobs = [];
  if (want.has('cex')) {
    jobs.push(part('cex', `cex|${item.title}|${item.console}|${item.condition}`.toLowerCase(), cexLimit,
      (page) => lookupCex(page, item),
      (v) => (v ? `${v.name} · £${v.cash.toFixed(2)} cash / £${v.voucher.toFixed(2)} voucher` : 'no match')));
  }
  if (want.has('ebay')) {
    jobs.push(part('ebay', `ebay|${item.condition}|${ebayUrl}`, ebayLimit,
      (page) => ebay.lookupEbay(page, ebayUrl, item, settings),
      (v) => {
        const skipped = v.skipped ? ` (skipped ${v.skipped}${v.multi ? `, ${v.multi} "choose your game"` : ''})` : '';
        return `${plural(v.sales.length, 'sold listing')}${skipped}`;
      }));
  }
  await Promise.all(jobs);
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

// ─────────────────────────── scan summary (notifications & tray) ───────────────────────────
function summarizeScan(scan, items, listingPrice) {
  const games = items.map((it) => {
    const r = scan.results.get(it.id) || {};
    return { name: (r.cex && r.cex.name) || it.title, cex: r.cex || null, sales: r.ebay ? r.ebay.sales : null };
  });
  const t = pricing.totals(games, settings);
  const v = pricing.verdict(t, listingPrice, settings.targetProfit);
  const best = games
    .map((g) => {
      const st = g.sales ? pricing.ebayStats(g.sales, settings) : null;
      const value = Math.max(g.cex ? g.cex.cash || 0 : 0, g.cex ? g.cex.voucher || 0 : 0, st && st.value != null ? st.value : 0);
      return { name: g.name, value };
    })
    .filter((g) => g.value > 0)
    .sort((a, b) => b.value - a.value);
  return { t, v, best };
}

function notifyScanDone(scan, items, listingPrice) {
  const { t, v, best } = summarizeScan(scan, items, listingPrice);
  const { gbp, signed } = pricing;
  const games = plural(items.length, 'game');
  const priced = v.value > 0;

  lastSummary = clip(`Last: ${games} · ${priced ? `up to ${gbp(v.value)} via ${v.route}` : 'no prices found'}`, 100);
  updateTrayMenu();

  let title;
  if (!priced) title = `${games} — no prices found`;
  else if (v.kind) title = `${v.title} ${signed(v.profit)} · ${games}`;
  else title = `${games} priced — worth up to ${gbp(v.value)}`;

  const offer = gbp(Math.max(0, v.maxOffer));
  const net = Math.abs(t.ebayNet - t.ebay) > 0.004 ? ` (${gbp(t.ebayNet)} net)` : '';
  const lines = [];
  if (priced) {
    lines.push(`CeX ${gbp(t.cash)} cash · ${gbp(t.voucher)} voucher · eBay ${gbp(t.ebay)}${net}`);
    lines.push(v.kind
      ? `Listed ${gbp(listingPrice)} · best via ${v.route} · max offer ${offer}`
      : `Pay up to ${offer} for ${gbp(settings.targetProfit)} profit via ${v.route}`);
  }
  if (scan.errors) {
    lines.push(`${plural(scan.errors, 'lookup')} failed — open Flipnizzy to retry.`);
  } else if (best.length) {
    const top = best.slice(0, 3).map((g) => `${clip(g.name, 26)} ${gbp(g.value)}`).join(' · ');
    lines.push(`Top: ${top}${best.length > 3 ? ` +${best.length - 3} more` : ''}`);
  }
  notify(title, lines.join('\n'));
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
  settings.listSort = pick(settings.listSort, SORTS, 'scan');
  if (!settings.model) settings.model = store.DEFAULTS.model;
}

/** Remembers the running version; returns { version, from } when this start is right after an upgrade. */
function checkVersionChange(hadSettings) {
  const version = app.getVersion();
  const prev = settings.lastVersion || '';
  if (prev === version) return null;
  settings.lastVersion = version;
  store.save(settings);
  const upgraded = prev ? isNewerVersion(version, prev) : hadSettings;
  if (!upgraded) return null;
  log('info', `Updated to v${version}${prev ? ` from v${prev}` : ''} — your settings carried over.`);
  return { version, from: prev };
}

async function applySettings(patch) {
  const prev = { ...settings, hotkeys: { ...settings.hotkeys } };
  for (const [key, def] of Object.entries(store.DEFAULTS)) {
    if (!(key in patch) || LOCKED_KEYS.has(key)) continue;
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
  if (prev.launchAtLogin !== settings.launchAtLogin) safely('Start with Windows', applyLoginItem);
  if (!prev.autoScan && settings.autoScan) refreshClipSig();
  if (prev.autoUpdate !== settings.autoUpdate) {
    updater.setAuto();
    log('info', settings.autoUpdate ? 'Automatic updates switched on.' : 'Automatic updates switched off — check manually in Settings → Updates.');
  }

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

// ─────────────────────────── updates ───────────────────────────
function onUpdateState(state) {
  send('update', state);
  const key = `${state.status}|${state.version}`;
  if (key !== lastUpdateKey) {
    lastUpdateKey = key;
    updateTrayMenu();
  }
}

function onUpdateReady(version) {
  notify(`${APP_NAME} ${version} is ready`, 'It installs next time Flipnizzy restarts — or open Flipnizzy and click "Restart to update".');
}

// ─────────────────────────── IPC ───────────────────────────
ipcMain.handle('app:init', () => {
  const news = whatsNew;
  whatsNew = null; // show it once, even if the window reloads
  return {
    settings: store.toPublic(settings),
    logs,
    status: lastStatus,
    paused,
    browser: browser ? browser.state : 'idle',
    version: app.getVersion(),
    logo: icons.logoUrl,
    update: updater.state,
    whatsNew: news,
  };
});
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
  updateProgress();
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
  const parts = Array.isArray(raw && raw.parts) ? raw.parts.filter((p) => PARTS.includes(p)) : null;
  if (item.title) priceItem(item, null, true, parts);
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
ipcMain.handle('update:check', () => updater.check({ manual: true }));
ipcMain.handle('update:install', () => updater.install());
ipcMain.handle('update:notes', (_e, version) => updater.fetchNotes(String(version || '')));

// ─────────────────────────── lifecycle ───────────────────────────
app.whenReady().then(async () => {
  const hadSettings = fs.existsSync(path.join(app.getPath('userData'), 'settings.json'));
  settings = await store.load();
  sanitizeSettings();
  whatsNew = checkVersionChange(hadSettings);
  nativeTheme.themeSource = settings.theme;
  nativeTheme.on('updated', () => {
    if (IS_WIN && win && !win.isDestroyed()) win.setTitleBarOverlay(overlayColors());
  });
  loadIcons();
  cexLimit = createLimiter(settings.concurrency);
  ebayLimit = createLimiter(settings.concurrency);
  browser = new BrowserManager({ getSettings: () => settings, log, onState: pushState });
  updater = createUpdater({
    getSettings: () => settings,
    log,
    onState: onUpdateState,
    onReady: onUpdateReady,
    beforeInstall: () => { quitting = true; },
  });

  createWindow();
  safely('Tray icon', createTray);
  safely('Hotkeys', registerHotkeys);
  if (settings.launchAtLogin) safely('Start with Windows', applyLoginItem); // keeps the path right after updates
  safely('Clipboard watcher', startClipboardWatcher);
  setIdle();

  // Everything below can wait until the window is on screen.
  afterFirstPaint(() => {
    const mode = MODE_LABEL[updater.state.mode];
    log('info', `${APP_NAME} v${app.getVersion()}${mode ? ` (${mode})` : ''} ready in ${process.uptime().toFixed(1)} s.`);
    safely('Windows identity', registerWindowsIdentity);
    // Warm the scraper browser and the AI library so the first scan is quick.
    browser.ensure().catch((e) => {
      log('error', shortError(e));
      setStatus('Scraper browser failed to start — see the log', 'error');
    });
    setTimeout(() => gemini.warm().catch(() => {}), 1500);
  });
  updater.start(); // first check ~20 s after launch, then every few hours
});

app.on('second-instance', showWindow);
app.on('activate', showWindow);
app.on('window-all-closed', () => {
  if (!settings || !settings.minimizeToTray || !tray) app.quit();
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