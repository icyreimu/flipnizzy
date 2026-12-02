'use strict';
/**
 * Flipnizzy updater — pulls new versions from GitHub Releases.
 *
 *  • Installed copy (Flipnizzy-Setup-x.y.z.exe): electron-updater downloads the new installer in the
 *    background (only the blocks that changed) and runs it silently on restart or quit.
 *  • Portable copy (Flipnizzy-x.y.z.exe): downloads the new portable .exe next to the current one,
 *    checks it against GitHub's checksum, and swaps it in on restart.
 *
 * Settings, history, the API key and the eBay login live in %APPDATA%\Flipnizzy — updates never touch it.
 * Keep OWNER / REPO in sync with "publish" in package.json.
 */
const { app, net } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { Readable, Transform } = require('stream');
const { pipeline } = require('stream/promises');

const OWNER = 'icyreimu';
const REPO = 'flipnizzy';
const API = `https://api.github.com/repos/${OWNER}/${REPO}`;
const RELEASES = `https://github.com/${OWNER}/${REPO}/releases`;

const FIRST_CHECK_MS = 20_000; // after start-up, so checking never slows the boot
const CHECK_EVERY_MS = 4 * 60 * 60_000;
const VERSIONED_EXE = /^flipnizzy-\d+\.\d+\.\d+[^\\/]*\.exe$/i;

const httpFetch = (url, init) => (net && typeof net.fetch === 'function' ? net.fetch(url, init) : fetch(url, init));
const headers = (accept) => ({ Accept: accept, 'User-Agent': `Flipnizzy/${app.getVersion()}` });

function detectMode() {
  if (!app.isPackaged) return 'dev';
  if (process.platform !== 'win32') return 'unsupported';
  if (process.env.PORTABLE_EXECUTABLE_FILE) return 'portable';
  if (fs.existsSync(path.join(process.resourcesPath, 'app-update.yml'))) return 'installer';
  return 'unsupported';
}

function parseVersion(v) {
  const m = String(v || '').trim().replace(/^v/i, '').match(/^(\d+)\.(\d+)\.(\d+)/);
  return m ? m.slice(1).map(Number) : null;
}

/** true when version a is newer than version b */
function isNewer(a, b) {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

function friendly(e) {
  const msg = String((e && e.message) || e || '');
  if (/ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ERR_NETWORK|ERR_CONNECTION|ERR_TIMED_OUT|ENOTFOUND|EAI_AGAIN|ECONNRESET|ETIMEDOUT|fetch failed|aborted|timeout/i.test(msg)) {
    return "Couldn't reach GitHub — check your internet connection.";
  }
  if (/rate limit|\b403\b|\b429\b/i.test(msg)) return 'GitHub is limiting update checks — try again in an hour.';
  if (/latest\.yml|\b404\b/i.test(msg)) return "The newest GitHub release doesn't have its installer files yet.";
  if (/EACCES|EPERM|EROFS|read-only/i.test(msg)) return "Can't save the update next to Flipnizzy (folder is read-only) — download it from GitHub instead.";
  const first = msg.split('\n')[0];
  return first.length > 160 ? `${first.slice(0, 160)}…` : first || 'Update failed.';
}

async function getJson(url) {
  const res = await httpFetch(url, { headers: headers('application/vnd.github+json'), signal: AbortSignal.timeout(15000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(res.status === 403 || res.status === 429 ? 'GitHub rate limit' : `GitHub returned ${res.status}`);
  return res.json();
}

// ── portable helpers ──
function pickPortableAsset(assets, version) {
  const exes = assets.filter((a) => /\.exe$/i.test(a.name) && !/setup|install/i.test(a.name));
  return exes.find((a) => a.name.toLowerCase() === `flipnizzy-${version}.exe`) || exes[0] || null;
}

function sha256Of(asset) {
  const m = /^sha256:([a-f0-9]{64})$/i.exec(String(asset.digest || ''));
  return m ? m[1].toLowerCase() : '';
}

function portableTarget(version) {
  const old = process.env.PORTABLE_EXECUTABLE_FILE;
  const dir = path.dirname(old);
  const base = path.basename(old);
  // A file named like the GitHub download moves to the new version's name; a renamed copy keeps its name.
  const name = VERSIONED_EXE.test(base) ? `Flipnizzy-${version}.exe` : base;
  const dest = path.join(dir, name);
  return { old, dir, dest, file: `${dest}.download` };
}

/** Removes half-finished or outdated update downloads we left in the exe's folder. */
async function cleanLeftovers(dir, keep) {
  let names = [];
  try { names = await fs.promises.readdir(dir); } catch { return; }
  const ours = (n) => /\.exe\.download(\.part)?$/i.test(n) && /^flipnizzy/i.test(n);
  await Promise.all(names
    .filter((n) => ours(n) && path.join(dir, n) !== keep)
    .map((n) => fs.promises.rm(path.join(dir, n), { force: true }).catch(() => {})));
}

async function fileMatches(file, asset) {
  try {
    const st = await fs.promises.stat(file);
    if (asset.size && st.size !== asset.size) return false;
    const want = sha256Of(asset);
    if (!want) return true;
    const hash = crypto.createHash('sha256');
    for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
    return hash.digest('hex') === want;
  } catch {
    return false;
  }
}

async function download(asset, file, onProgress) {
  const part = `${file}.part`;
  const res = await httpFetch(asset.browser_download_url, { headers: headers('application/octet-stream') });
  if (!res.ok || !res.body) throw new Error(`Download failed (HTTP ${res.status})`);
  const total = Number(res.headers.get('content-length')) || asset.size || 0;
  const hash = crypto.createHash('sha256');
  let got = 0;
  const meter = new Transform({
    transform(chunk, _enc, done) {
      got += chunk.length;
      hash.update(chunk);
      if (total) onProgress(Math.min(99, Math.floor((got / total) * 100)));
      done(null, chunk);
    },
  });
  try {
    await pipeline(Readable.fromWeb(res.body), meter, fs.createWriteStream(part));
    if (asset.size && got !== asset.size) throw new Error('The download was incomplete — it will try again later.');
    const want = sha256Of(asset);
    if (want && hash.digest('hex') !== want) throw new Error("The download didn't match GitHub's checksum — it will try again later.");
    await fs.promises.rename(part, file);
  } catch (e) {
    await fs.promises.rm(part, { force: true }).catch(() => {});
    throw e;
  }
}

/** Waits for Flipnizzy to close, puts the new .exe in place, starts it, then removes the old one. */
function runSwapScript({ file, dest, old }) {
  const q = (p) => String(p).replace(/%/g, '%%');
  const sys = '%SystemRoot%\\System32';
  const sleep = `"${sys}\\PING.EXE" -n 2 127.0.0.1 >nul`;
  const script = [
    '@echo off',
    'chcp 65001 >nul',
    `set "SRC=${q(file)}"`,
    `set "DEST=${q(dest)}"`,
    `set "OLD=${q(old)}"`,
    `set "APPPID=${process.pid}"`,
    'rem Wait (up to a minute) for Flipnizzy to close.',
    'for /l %%i in (1,1,60) do (',
    `  "${sys}\\tasklist.exe" /fi "PID eq %APPPID%" /nh 2>nul | "${sys}\\find.exe" "%APPPID%" >nul || goto closed`,
    `  ${sleep}`,
    ')',
    ':closed',
    'rem Move the new version into place, retrying while Windows still has the old file open.',
    'for /l %%i in (1,1,40) do (',
    '  move /y "%SRC%" "%DEST%" >nul 2>&1 && goto moved',
    `  ${sleep}`,
    ')',
    'start "" "%OLD%"',
    'goto end',
    ':moved',
    'start "" "%DEST%"',
    'if /i "%OLD%"=="%DEST%" goto end',
    'for /l %%i in (1,1,30) do (',
    '  del /f /q "%OLD%" >nul 2>&1',
    '  if not exist "%OLD%" goto end',
    `  ${sleep}`,
    ')',
    ':end',
    '(goto) 2>nul & del "%~f0"',
  ].join('\r\n');
  const bat = path.join(os.tmpdir(), `flipnizzy-update-${Date.now()}.cmd`);
  fs.writeFileSync(bat, script, 'utf8');
  const child = spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/c', bat], { detached: true, stdio: 'ignore', windowsHide: true });
  child.on('error', () => {});
  child.unref();
}

/**
 * state = { mode, supported, current, status, version, progress, notes, error, checkedAt, releasesUrl }
 * status: unsupported | idle | checking | downloading | ready | none (up to date) | error
 */
function createUpdater({ getSettings, log, onState, onReady, beforeInstall }) {
  const current = app.getVersion();
  const mode = detectMode();
  const supported = mode === 'installer' || mode === 'portable';
  const notesCache = new Map();
  let state = {
    mode,
    supported,
    current,
    status: supported ? 'idle' : 'unsupported',
    version: '',
    progress: 0,
    notes: '',
    error: '',
    checkedAt: 0,
    releasesUrl: RELEASES,
  };
  let firstTimer = null;
  let repeatTimer = null;
  let running = null;
  let au = null; // electron-updater, loaded on the first check
  let staged = null; // portable: the downloaded file waiting to be swapped in

  const set = (patch) => {
    state = { ...state, ...patch };
    onState(state);
  };
  const setProgress = (progress) => {
    if (progress !== state.progress) set({ progress });
  };

  function fail(e) {
    const error = friendly(e);
    if (state.status === 'error' && state.error === error) return;
    set({ status: 'error', error, progress: 0 });
    log('warn', `Update: ${error}`);
  }

  async function fetchNotes(version) {
    const v = String(version || '').replace(/^v/i, '');
    if (!v) return '';
    if (notesCache.has(v)) return notesCache.get(v);
    for (const tag of [`v${v}`, v]) {
      try {
        const rel = await getJson(`${API}/releases/tags/${encodeURIComponent(tag)}`);
        if (rel) {
          const notes = String(rel.body || '').trim();
          notesCache.set(v, notes);
          return notes;
        }
      } catch {
        return '';
      }
    }
    return '';
  }

  function ready(version) {
    const already = state.status === 'ready' && state.version === version;
    set({ status: 'ready', version, progress: 100, error: '', checkedAt: Date.now() });
    if (already) return;
    log('info', `Flipnizzy ${version} is ready — it installs when you restart Flipnizzy.`);
    if (!state.notes) fetchNotes(version).then((notes) => { if (notes) set({ notes }); });
    onReady(version);
  }

  // ── installed copy ──
  function electronUpdater() {
    if (au) return au;
    ({ autoUpdater: au } = require('electron-updater'));
    au.logger = null; // we log the important bits ourselves
    au.autoDownload = false;
    au.autoInstallOnAppQuit = true;
    au.allowPrerelease = false;
    au.allowDowngrade = false;
    au.on('update-available', (info) => {
      set({ status: 'downloading', version: info.version, progress: 0, error: '', notes: notesCache.get(info.version) || '' });
      log('info', `Downloading Flipnizzy ${info.version} in the background…`);
      fetchNotes(info.version).then((notes) => { if (notes) set({ notes }); });
      au.downloadUpdate().catch(fail);
    });
    au.on('update-not-available', () => set({ status: 'none', error: '', checkedAt: Date.now() }));
    au.on('download-progress', (p) => setProgress(Math.min(99, Math.floor(p.percent || 0))));
    au.on('update-downloaded', (info) => ready(info.version));
    au.on('error', fail);
    return au;
  }

  async function checkInstaller() {
    const u = electronUpdater();
    set({ status: 'checking', error: '' });
    const result = await u.checkForUpdates();
    if (!result && state.status === 'checking') set({ status: 'none', checkedAt: Date.now() });
  }

  // ── portable copy ──
  async function checkPortable() {
    set({ status: 'checking', error: '' });
    const rel = await getJson(`${API}/releases/latest`);
    const version = rel ? String(rel.tag_name || '').replace(/^v/i, '') : '';
    if (!rel || !isNewer(version, current)) {
      cleanLeftovers(path.dirname(process.env.PORTABLE_EXECUTABLE_FILE), null);
      set({ status: 'none', checkedAt: Date.now() });
      return;
    }
    if (rel.body) notesCache.set(version, String(rel.body).trim());
    set({ version, notes: notesCache.get(version) || '' });
    const asset = pickPortableAsset(rel.assets || [], version);
    if (!asset) throw new Error(`Version ${version} has no portable .exe on GitHub.`);
    const target = portableTarget(version);
    await cleanLeftovers(target.dir, target.file);
    if (!(await fileMatches(target.file, asset))) {
      set({ status: 'downloading', progress: 0 });
      log('info', `Downloading Flipnizzy ${version} in the background…`);
      await download(asset, target.file, setProgress);
    }
    staged = target;
    ready(version);
  }

  function check({ manual = false } = {}) {
    if (!supported || state.status === 'downloading' || state.status === 'ready') return Promise.resolve(state);
    if (!running) {
      running = (mode === 'installer' ? checkInstaller() : checkPortable())
        .then(() => {
          if (manual && state.status === 'none') log('info', `Flipnizzy is up to date (v${current}).`);
        })
        .catch(fail)
        .then(() => {
          running = null;
          return state;
        });
    }
    return running;
  }

  function schedule(delay) {
    clearTimeout(firstTimer);
    clearInterval(repeatTimer);
    firstTimer = null;
    repeatTimer = null;
    if (!supported || !getSettings().autoUpdate) return;
    firstTimer = setTimeout(() => check(), delay);
    repeatTimer = setInterval(() => check(), CHECK_EVERY_MS);
  }

  function install() {
    if (state.status !== 'ready') return false;
    if (mode === 'installer' && au) {
      beforeInstall();
      setImmediate(() => au.quitAndInstall(true, true)); // silent, then reopen Flipnizzy
      return true;
    }
    if (mode === 'portable' && staged) {
      try {
        runSwapScript(staged);
      } catch (e) {
        fail(e);
        return false;
      }
      beforeInstall();
      setImmediate(() => app.quit());
      return true;
    }
    return false;
  }

  return {
    get state() { return state; },
    start: () => schedule(FIRST_CHECK_MS),
    setAuto: () => schedule(3000), // re-reads settings.autoUpdate: on → check shortly, off → stop
    check,
    install,
    fetchNotes,
    releaseUrl: (version) => (version ? `${RELEASES}/tag/v${String(version).replace(/^v/i, '')}` : RELEASES),
  };
}

module.exports = { createUpdater };