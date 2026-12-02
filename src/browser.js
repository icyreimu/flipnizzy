'use strict';
// Loaded on first use, not at start-up — it's a big module and the window shouldn't wait for it.
let chromium = null;
const getChromium = () => chromium || (chromium = require('playwright-core').chromium);
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { sleep } = require('./util');
const { defaultProfileDir } = require('./settings');

const roots = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean);
const winPaths = (...parts) => roots.map((root) => path.join(root, ...parts));

const EXECUTABLES = {
  chrome: {
    win32: winPaths('Google', 'Chrome', 'Application', 'chrome.exe'),
    darwin: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'],
    linux: ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium'],
  },
  edge: {
    win32: winPaths('Microsoft', 'Edge', 'Application', 'msedge.exe'),
    darwin: ['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'],
    linux: ['/usr/bin/microsoft-edge', '/usr/bin/microsoft-edge-stable'],
  },
  brave: {
    win32: winPaths('BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
    darwin: ['/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'],
    linux: ['/usr/bin/brave-browser', '/usr/bin/brave'],
  },
};
const BROWSER_NAMES = { chrome: 'Chrome', edge: 'Edge', brave: 'Brave' };

// eBay "fast mode" skips these. Never applied to CeX — Cloudflare flags it.
const FAST_MODE_BLOCKED = new Set(['image', 'media', 'font']);

/** Stops Chrome showing "Restore pages?" after it was force-closed. */
function clearCrashFlag(profileDir) {
  const file = path.join(profileDir, 'Default', 'Preferences');
  try {
    const text = fs.readFileSync(file, 'utf8');
    const fixed = text
      .replace(/"exit_type"\s*:\s*"Crashed"/g, '"exit_type":"Normal"')
      .replace(/"exited_cleanly"\s*:\s*false/g, '"exited_cleanly":true');
    if (fixed !== text) fs.writeFileSync(file, fixed);
  } catch { /* no profile yet */ }
}

/**
 * Runs a real Chrome/Edge/Brave with its own profile (separate from your everyday browser),
 * connects over the DevTools protocol, and hands out reusable tabs.
 */
class BrowserManager {
  constructor({ getSettings, log, onState }) {
    this.getSettings = getSettings;
    this.log = log;
    this.onState = onState;
    this.browser = null;
    this.context = null;
    this.connecting = null;
    this.pools = { cex: [], ebay: [] };
    this.busy = new Set();
    this.state = 'idle';
  }

  setState(state) {
    this.state = state;
    this.onState(state);
  }

  /** Finds the chosen browser, falling back to Chrome → Edge → Brave. */
  executable() {
    const s = this.getSettings();
    if (s.browserPath) return fs.existsSync(s.browserPath) ? { exe: s.browserPath, name: 'custom' } : null;
    const order = [s.browser, 'chrome', 'edge', 'brave'].filter((b, i, all) => EXECUTABLES[b] && all.indexOf(b) === i);
    for (const name of order) {
      const exe = (EXECUTABLES[name][process.platform] || []).find((p) => fs.existsSync(p));
      if (exe) {
        if (name !== s.browser && EXECUTABLES[s.browser]) {
          this.log('info', `${BROWSER_NAMES[s.browser]} isn't installed — using ${BROWSER_NAMES[name]} instead.`);
        }
        return { exe, name };
      }
    }
    return null;
  }

  profileDir() {
    return this.getSettings().profileDir || defaultProfileDir();
  }

  endpoint() {
    return `http://127.0.0.1:${this.getSettings().debugPort}`;
  }

  async ensure() {
    if (this.browser && this.browser.isConnected()) return this.context;
    if (!this.connecting) this.connecting = this._connect().finally(() => { this.connecting = null; });
    return this.connecting;
  }

  async _portOpen() {
    try {
      const res = await fetch(`${this.endpoint()}/json/version`, { signal: AbortSignal.timeout(800) });
      return res.ok;
    } catch {
      return false;
    }
  }

  async _connect() {
    this.setState('connecting');
    try {
      if (!(await this._portOpen())) {
        this._launch();
        const deadline = Date.now() + 20000;
        while (!(await this._portOpen())) {
          if (Date.now() > deadline) throw new Error("The scraper browser didn't start. Check Settings → Browser.");
          await sleep(300);
        }
      }
      const browser = await getChromium().connectOverCDP(this.endpoint(), { timeout: 15000 });
      this.browser = browser;
      this.context = browser.contexts()[0] || (await browser.newContext());
      this.pools = { cex: [], ebay: [] };
      this.busy.clear();
      browser.on('disconnected', () => {
        if (this.browser !== browser) return;
        this.browser = null;
        this.context = null;
        this.pools = { cex: [], ebay: [] };
        this.busy.clear();
        this.setState('disconnected');
        this.log('warn', "Scraper browser closed — it'll relaunch on the next lookup.");
      });
      this.setState('connected');
      this.log('info', 'Scraper browser connected.');
      if (this.getSettings().browserHidden) this.hide().catch(() => {});
      return this.context;
    } catch (e) {
      this.setState('error');
      throw e;
    }
  }

  _launch() {
    const s = this.getSettings();
    const found = this.executable();
    if (!found) {
      throw new Error(s.browserPath
        ? `No browser found at ${s.browserPath}`
        : "Couldn't find Chrome, Edge or Brave. Install one, or set the browser path in Settings → Browser.");
    }
    const dir = this.profileDir();
    fs.mkdirSync(dir, { recursive: true });
    clearCrashFlag(dir);
    const args = [
      `--remote-debugging-port=${s.debugPort}`,
      `--user-data-dir=${dir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--hide-crash-restore-bubble',
      '--disable-background-timer-throttling',
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
      '--window-size=1280,900',
      ...(s.browserHidden ? ['--window-position=-32000,-32000'] : []),
      'about:blank',
    ];
    const label = BROWSER_NAMES[found.name] || path.basename(found.exe);
    this.log('info', `Launching ${label} (${s.browserHidden ? 'off-screen' : 'visible'})…`);
    const child = spawn(found.exe, args, { detached: true, stdio: 'ignore' });
    child.on('error', (e) => this.log('error', `Browser launch failed: ${e.message}`));
    child.unref();
  }

  async _prepPage(page, kind) {
    page.setDefaultTimeout(20000);
    page.setDefaultNavigationTimeout(25000);
    if (kind === 'ebay' && this.getSettings().ebayFastMode) {
      await page.route('**/*', (route) => {
        const action = FAST_MODE_BLOCKED.has(route.request().resourceType()) ? route.abort() : route.continue();
        return action.catch(() => {});
      });
    }
  }

  /** Borrow a tab of the given kind ('cex' | 'ebay') for the duration of fn. */
  async withPage(kind, fn) {
    const ctx = await this.ensure();
    if (!this.pools[kind]) this.pools[kind] = [];
    const pool = this.pools[kind];
    for (let i = pool.length - 1; i >= 0; i--) if (pool[i].isClosed()) pool.splice(i, 1);

    let page = pool.find((p) => !this.busy.has(p));
    if (page) {
      this.busy.add(page);
    } else {
      page = await ctx.newPage();
      this.busy.add(page);
      pool.push(page);
      try { await this._prepPage(page, kind); } catch { /* still usable */ }
    }

    try {
      return await fn(page);
    } finally {
      this.busy.delete(page);
      const current = this.pools[kind] || [];
      if (!current.includes(page)) page.close().catch(() => {}); // retired by resetPages()
    }
  }

  async resetPages() {
    const all = [...this.pools.cex, ...this.pools.ebay];
    this.pools = { cex: [], ebay: [] };
    await Promise.all(all.filter((p) => !this.busy.has(p)).map((p) => p.close().catch(() => {})));
  }

  async _windowSession() {
    const ctx = await this.ensure();
    const page = ctx.pages()[0] || (await ctx.newPage());
    const session = await ctx.newCDPSession(page);
    const { windowId } = await session.send('Browser.getWindowForTarget');
    return { session, windowId };
  }

  async show(url) {
    const { session, windowId } = await this._windowSession();
    await session.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } }).catch(() => {});
    await session.send('Browser.setWindowBounds', { windowId, bounds: { left: 120, top: 80, width: 1280, height: 860 } });
    await session.detach().catch(() => {});
    if (url) {
      const tab = await this.context.newPage();
      await tab.goto(url).catch(() => {});
      await tab.bringToFront().catch(() => {});
    }
  }

  async hide() {
    const { session, windowId } = await this._windowSession();
    await session.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } }).catch(() => {});
    await session.send('Browser.setWindowBounds', { windowId, bounds: { left: -32000, top: -32000 } });
    await session.detach().catch(() => {});
  }

  async shutdown({ kill = false } = {}) {
    const browser = this.browser;
    if (!browser) return;
    this.browser = null;
    this.context = null;
    const pages = [...this.pools.cex, ...this.pools.ebay];
    this.pools = { cex: [], ebay: [] };
    this.busy.clear();
    try {
      if (kill) {
        const session = await browser.newBrowserCDPSession();
        await session.send('Browser.close');
      } else {
        await Promise.all(pages.map((p) => p.close().catch(() => {})));
        await browser.close().catch(() => {});
      }
    } catch { /* already gone */ }
    this.setState('idle');
  }

  async restart() {
    await this.shutdown({ kill: true });
    await sleep(800);
    return this.ensure();
  }
}

module.exports = { BrowserManager };