'use strict';
const { app, safeStorage } = require('electron');
const fs = require('fs');
const path = require('path');

const DEFAULTS = Object.freeze({
  model: 'gemini-3.5-flash-lite',
  theme: 'dark',
  autoScan: true,
  newScanMode: 'replace',
  minImageSize: 200,
  autoFillPrice: true,
  saveHistory: true,
  concurrency: 3,
  cacheMinutes: 30,
  ebayCount: 5,
  ebayStat: 'median',
  ebayUkOnly: true,
  ebayUsedOnly: false,
  ebayCategoryOnly: true,
  ebayExcludeBundles: true,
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
  notifications: true,
  launchAtLogin: false,
  hotkeys: { scanClipboard: 'Alt+Shift+S', snip: 'Alt+Shift+X', togglePause: 'Alt+Shift+P', toggleWindow: 'Alt+Shift+C' },
  window: null,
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

async function load() {
  let raw = {};
  try { raw = JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch { /* first run */ }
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

module.exports = { DEFAULTS, load, save, setApiKey, toPublic, defaultProfileDir };