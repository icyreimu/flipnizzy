'use strict';
const { app, safeStorage } = require('electron');
const fs = require('fs');
const path = require('path');

// Bump this when a release needs to reshape saved settings, and add a step to migrate().
const SCHEMA_VERSION = 2;

const DEFAULTS = Object.freeze({
  model: 'gemini-3.5-flash-lite',
  theme: 'dark',
  autoScan: true,
  newScanMode: 'replace',
  minImageSize: 200,
  autoFillPrice: true,
  saveHistory: true,
  listSort: 'scan',
  concurrency: 3,
  cacheMinutes: 30,
  ebayCount: 5,
  ebayStat: 'median',
  ebayUkOnly: true,
  ebayUsedOnly: false,
  ebayCategoryOnly: true,
  ebayExcludeBundles: true,
  ebayExcludeMulti: true,
  ebayIncludePostage: false,
  ebayFeePct: 0,
  ebayPostageCost: 0,
  ebayFastMode: false,
  targetProfit: 5,
  browser: 'chrome',
  browserPath: '',
  profileDir: '',
  browserHidden: true,
  closeBrowserOnExit: true,
  debugPort: 9222,
  alwaysOnTop: false,
  minimizeToTray: true,
  trayNotice: true,
  notifications: true,
  launchAtLogin: false,
  autoUpdate: true,
  hotkeys: { scanClipboard: 'Alt+Shift+S', snip: 'Alt+Shift+X', togglePause: 'Alt+Shift+P', toggleWindow: 'Alt+Shift+C' },
  window: null,
  lastVersion: '',
  schemaVersion: SCHEMA_VERSION,
});

const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');

// The encrypted form of the current key, so save() can stay synchronous.
let keyCache = { plain: '', stored: null };

function defaultProfileDir() {
  // Re-use the old Python scanner's profile so your eBay login carries over.
  if (process.platform === 'win32' && fs.existsSync('C:/cex_chrome_data')) return 'C:/cex_chrome_data';
  return path.join(app.getPath('userData'), 'scraper-profile');
}

async function asyncCryptoAvailable() {
  try {
    return typeof safeStorage.isAsyncEncryptionAvailable === 'function' && (await safeStorage.isAsyncEncryptionAvailable());
  } catch {
    return false;
  }
}

function syncCryptoAvailable() {
  try {
    return typeof safeStorage.isEncryptionAvailable === 'function' && safeStorage.isEncryptionAvailable();
  } catch {
    return false;
  }
}

async function encryptKey(text) {
  if (await asyncCryptoAvailable()) {
    const buf = await safeStorage.encryptStringAsync(text);
    return { apiKeyEnc: Buffer.from(buf).toString('base64') };
  }
  if (syncCryptoAvailable()) return { apiKeyEnc: safeStorage.encryptString(text).toString('base64') };
  return { apiKeyPlain: text }; // no OS key store available (rare)
}

async function decryptKey(b64) {
  const buf = Buffer.from(b64, 'base64');
  if (await asyncCryptoAvailable()) {
    const res = await safeStorage.decryptStringAsync(buf);
    return typeof res === 'string' ? res : (res && res.result) || '';
  }
  if (syncCryptoAvailable()) return safeStorage.decryptString(buf);
  return '';
}

const isObject = (v) => v && typeof v === 'object' && !Array.isArray(v);

/** Reads settings.json; if it's damaged, keeps a copy of it and falls back to the last good backup. */
function readSettingsFile() {
  const file = settingsFile();
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (isObject(raw)) return { raw, fromFile: true };
    throw new Error('settings.json is not an object');
  } catch (e) {
    if (e.code !== 'ENOENT') {
      try { fs.copyFileSync(file, `${file}.broken-${Date.now()}`); } catch { /* ignore */ }
    }
  }
  try {
    const raw = JSON.parse(fs.readFileSync(`${file}.bak`, 'utf8'));
    if (isObject(raw)) return { raw, fromFile: false };
  } catch { /* no backup yet */ }
  return { raw: {}, fromFile: false };
}

/** Upgrades settings saved by older versions. New options simply pick up their defaults. */
function migrate(raw) {
  const from = Number(raw.schemaVersion) || 1;
  // 1 → 2 (v2.2.0): auto-update, tray notice, "choose your game" filter and list sort — defaults are fine.
  if (from < SCHEMA_VERSION) raw.schemaVersion = SCHEMA_VERSION;
  return raw;
}

async function load() {
  const { raw: loaded, fromFile } = readSettingsFile();
  const raw = migrate(loaded);
  const s = { ...DEFAULTS, ...raw, hotkeys: { ...DEFAULTS.hotkeys, ...(raw.hotkeys || {}) } };
  s.apiKey = '';
  try {
    if (raw.apiKeyEnc) s.apiKey = await decryptKey(raw.apiKeyEnc);
    else if (raw.apiKeyPlain) s.apiKey = raw.apiKeyPlain;
  } catch {
    s.apiKey = ''; // couldn't decrypt — you'll be asked for the key again
  }
  keyCache = {
    plain: s.apiKey,
    stored: !s.apiKey ? null : raw.apiKeyEnc ? { apiKeyEnc: raw.apiKeyEnc } : { apiKeyPlain: raw.apiKeyPlain },
  };
  delete s.apiKeyEnc;
  delete s.apiKeyPlain;
  // Keep a known-good copy to recover from if settings.json ever gets damaged.
  if (fromFile) fs.copyFile(settingsFile(), `${settingsFile()}.bak`, () => {});
  return s;
}

async function setApiKey(s, key) {
  s.apiKey = key;
  keyCache = { plain: key, stored: key ? await encryptKey(key) : null };
}

function save(s) {
  const out = { ...s };
  delete out.apiKey;
  if (s.apiKey && keyCache.plain === s.apiKey && keyCache.stored) Object.assign(out, keyCache.stored);
  const file = settingsFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(out, null, 2));
  fs.renameSync(`${file}.tmp`, file);
}

function toPublic(s) {
  const { apiKey, ...rest } = s;
  return {
    ...rest,
    apiKeySet: Boolean(apiKey),
    apiKeyHint: apiKey ? `…${apiKey.slice(-4)}` : '',
    defaultProfileDir: defaultProfileDir(),
  };
}

module.exports = { DEFAULTS, SCHEMA_VERSION, load, save, setApiKey, toPublic, defaultProfileDir };