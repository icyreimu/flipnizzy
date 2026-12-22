//! Reads CeX, eBay and Vinted with hidden WebView2 windows ("tabs") — a real Edge engine, so the sites see a
//! normal browser. All site knowledge is in shared/runtime/scraper (the same files Android uses):
//! this module only opens pages, runs `FlipScraper.read()` and waits.

use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

/// Must be identical to `additionalBrowserArgs` in tauri.conf.json: every WebView2 in the app shares one
/// browser process, and Edge refuses windows that ask for different arguments. The throttling switches
/// keep hidden lookup windows running at full speed.
pub const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --disable-background-timer-throttling --disable-backgrounding-occluded-windows --disable-renderer-backgrounding";

const SCRAPER_JS: &str = include_str!("../../../shared/runtime/scraper/flip-scraper.js");
const CEX_HOOK_JS: &str = include_str!("../../../shared/runtime/scraper/cex-hook.js");

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Kind {
    Cex,
    Ebay,
    Vinted,
}

impl Kind {
    pub const ALL: [Kind; 3] = [Kind::Ebay, Kind::Cex, Kind::Vinted];

    pub fn parse(id: &str) -> Option<Kind> {
        Kind::ALL.into_iter().find(|k| k.id() == id)
    }
    pub fn id(self) -> &'static str {
        match self {
            Kind::Cex => "cex",
            Kind::Ebay => "ebay",
            Kind::Vinted => "vinted",
        }
    }
    pub fn site(self) -> &'static str {
        match self {
            Kind::Cex => "CeX",
            Kind::Ebay => "eBay",
            Kind::Vinted => "Vinted",
        }
    }
    /// How long a page may keep "loading" once it has appeared, and how long a bot check may take to clear itself.
    fn waits(self) -> (Duration, Duration) {
        match self {
            // A real check rarely clears in a hidden window, so show it to the person quickly.
            Kind::Cex | Kind::Vinted => (Duration::from_secs(9), Duration::from_secs(6)),
            Kind::Ebay => (Duration::from_secs(8), Duration::from_secs(6)),
        }
    }
}

#[derive(Clone, Debug)]
pub enum LookupError {
    /// The site wants you: a bot check, eBay sign-in, or eBay's "something went wrong" block.
    Human {
        url: String,
        reason: &'static str,
        message: String,
    },
    Failed(String),
    Cancelled,
}

impl LookupError {
    pub fn message(&self) -> String {
        match self {
            LookupError::Human { message, .. } => message.clone(),
            LookupError::Failed(m) => m.clone(),
            LookupError::Cancelled => "cancelled".into(),
        }
    }
}

struct Tab {
    label: String,
    busy: bool,
    epoch: u32,
}

pub struct Scraper {
    tabs: Mutex<HashMap<Kind, Vec<Tab>>>,
    seq: AtomicU32,
    epoch: AtomicU32,
    show: AtomicBool,
    script: String,
    /// Sites showing a bot check, with the page to solve it on. While one is waiting, other lookups for
    /// that site fail straight away instead of each opening it and waiting. Cleared when the browser closes.
    waiting: Mutex<HashMap<Kind, String>>,
}

fn check_message(kind: Kind) -> String {
    match kind {
        Kind::Cex => "CeX is checking you're not a bot — it usually clears by itself in the window that opened.".into(),
        Kind::Ebay | Kind::Vinted => format!("{} is showing a bot check — complete it in the window that opened.", kind.site()),
    }
}

/// Marks a tab free again when a lookup ends, however it ends.
struct TabGuard<'a> {
    scraper: &'a Scraper,
    kind: Kind,
    label: String,
    win: WebviewWindow,
}

impl Drop for TabGuard<'_> {
    fn drop(&mut self) {
        let current = self.scraper.epoch.load(Ordering::SeqCst);
        let mut retire = false;
        if let Some(pool) = self.scraper.tabs.lock().unwrap().get_mut(&self.kind) {
            if let Some(t) = pool.iter_mut().find(|t| t.label == self.label) {
                t.busy = false;
                retire = t.epoch != current;
            }
            if retire {
                pool.retain(|t| t.label != self.label);
            }
        }
        if retire {
            let _ = self.win.close();
        }
    }
}

/// Runs a script in the page and returns what it returned (as JSON). None if the page didn't answer in time
/// (it's navigating, or crashed).
async fn eval(win: &WebviewWindow, js: String, timeout: Duration) -> Option<Value> {
    let (tx, rx) = tokio::sync::oneshot::channel::<String>();
    let tx = Mutex::new(Some(tx));
    let sent = win.eval_with_callback(js, move |result: String| {
        if let Some(tx) = tx.lock().unwrap().take() {
            let _ = tx.send(result);
        }
    });
    if sent.is_err() {
        return None;
    }
    let raw = tokio::time::timeout(timeout, rx).await.ok()?.ok()?;
    match serde_json::from_str::<Value>(&raw).ok()? {
        // Our wrapper returns JSON.stringify(...), which arrives as a JSON string.
        Value::String(inner) => serde_json::from_str(&inner).ok(),
        other => Some(other),
    }
}

impl Scraper {
    pub fn new(show: bool) -> Self {
        let platforms: Value = serde_json::from_str(crate::platforms::PLATFORMS_JSON).unwrap_or(Value::Null);
        let script = format!("window.FZ_PLATFORMS={};\n{}", platforms["platforms"], SCRAPER_JS);
        Self {
            tabs: Mutex::new(HashMap::new()),
            seq: AtomicU32::new(1),
            epoch: AtomicU32::new(0),
            show: AtomicBool::new(show),
            script,
            waiting: Mutex::new(HashMap::new()),
        }
    }

    /// The exact wrapper Android uses too: defines FlipScraper once per page, then calls it.
    fn call(&self, expr: &str) -> String {
        format!(
            "(function(){{try{{if(!window.FlipScraper){{{}\n}}return JSON.stringify(window.FlipScraper.{});}}catch(e){{return JSON.stringify({{status:'error',error:String(e&&e.message||e)}});}}}})()",
            self.script, expr
        )
    }

    fn create(&self, app: &AppHandle, kind: Kind, label: &str) -> Result<(), String> {
        let blank: url::Url = "about:blank".parse().map_err(|e: url::ParseError| e.to_string())?;
        let show = self.show.load(Ordering::SeqCst);
        let mut b = WebviewWindowBuilder::new(app, label, WebviewUrl::External(blank))
            .title(format!("Flipnizzy · {} lookups", kind.site()))
            .inner_size(1280.0, 900.0)
            .visible(show)
            .focused(false)
            .skip_taskbar(!show);
        #[cfg(windows)]
        {
            b = b.additional_browser_args(BROWSER_ARGS);
        }
        if kind == Kind::Cex {
            b = b.initialization_script(CEX_HOOK_JS);
        }
        b.build().map(|_| ()).map_err(|e| format!("Couldn't open a {} lookup window: {e}", kind.site()))
    }

    fn acquire(&self, app: &AppHandle, kind: Kind) -> Result<TabGuard<'_>, String> {
        let epoch = self.epoch.load(Ordering::SeqCst);
        let free = {
            let mut g = self.tabs.lock().unwrap();
            let pool = g.entry(kind).or_default();
            pool.retain(|t| app.get_webview_window(&t.label).is_some()); // closed or crashed windows
            pool.iter_mut().find(|t| !t.busy && t.epoch == epoch).map(|t| {
                t.busy = true;
                t.label.clone()
            })
        };
        let label = match free {
            Some(l) => l,
            None => {
                let label = format!("scraper-{}-{}", kind.id(), self.seq.fetch_add(1, Ordering::SeqCst));
                self.create(app, kind, &label)?;
                self.tabs.lock().unwrap().entry(kind).or_default().push(Tab { label: label.clone(), busy: true, epoch });
                label
            }
        };
        let win = app.get_webview_window(&label).ok_or_else(|| "The lookup window closed — press Retry.".to_string())?;
        Ok(TabGuard { scraper: self, kind, label, win })
    }

    /// Looks a game up. CeX → { result: match | null, via }, eBay → { result: { url, sales, skipped, multi }, debug? },
    /// Vinted → { result: { url, listings, skipped }, debug? }.
    pub async fn lookup(&self, app: &AppHandle, kind: Kind, q: &Value, s: &Value) -> Result<Value, LookupError> {
        if let Some(url) = self.waiting.lock().unwrap().get(&kind).cloned() {
            return Err(LookupError::Human { url, reason: "challenge", message: check_message(kind) });
        }
        let tab = self.acquire(app, kind).map_err(LookupError::Failed)?;
        let plan = eval(&tab.win, self.call(&format!("plan('{}',{},{})", kind.id(), q, s)), Duration::from_secs(8))
            .await
            .ok_or_else(|| LookupError::Failed(format!("The {} lookup window didn't respond — press Retry.", kind.site())))?;
        let urls: Vec<String> =
            plan["urls"].as_array().map(|a| a.iter().filter_map(|u| u.as_str().map(String::from)).collect()).unwrap_or_default();
        let mut last = json!({ "status": "done", "result": null });
        for (i, url) in urls.iter().enumerate() {
            let r = self.visit(&tab.win, kind, url, q, s).await?;
            // CeX says "no match" with null, Vinted with more: true (eBay only has one page to try).
            let found = !r["result"].is_null() && r["more"] != true;
            if !found && i + 1 < urls.len() {
                last = r; // nothing for "title console" — try the title alone
                continue;
            }
            return Ok(r);
        }
        Ok(last)
    }

    async fn visit(&self, win: &WebviewWindow, kind: Kind, url: &str, q: &Value, s: &Value) -> Result<Value, LookupError> {
        let site = kind.site();
        let target: url::Url = url.parse().map_err(|_| LookupError::Failed(format!("Bad {site} address: {url}")))?;
        // Mark the old page so we can tell when the new one has replaced it.
        let _ = eval(win, "(function(){window.__fzStale=true;return 1})()".into(), Duration::from_secs(2)).await;
        win.navigate(target).map_err(|e| LookupError::Failed(format!("Couldn't open {site}: {e}")))?;

        let read = |final_: bool| self.call(&format!("read('{}',{},{},{})", kind.id(), q, s, final_));
        let (ready_wait, human_wait) = kind.waits();
        let load_deadline = Instant::now() + Duration::from_secs(25);
        let mut ready_deadline: Option<Instant> = None;
        let mut human_deadline: Option<Instant> = None;
        loop {
            let r = eval(win, read(false), Duration::from_secs(5)).await.unwrap_or_else(|| json!({ "status": "stale" }));
            let now = Instant::now();
            let here = r["href"].as_str().unwrap_or(url).to_string();
            match r["status"].as_str().unwrap_or("stale") {
                "done" => return Ok(r),
                "stale" => {
                    if now > load_deadline {
                        return Err(LookupError::Failed(format!("{site} took too long to load.")));
                    }
                }
                "loading" => {
                    let deadline = *ready_deadline.get_or_insert(now + ready_wait);
                    if now > deadline {
                        return match eval(win, read(true), Duration::from_secs(5)).await {
                            Some(r) if r["status"] == "done" => Ok(r),
                            _ => Err(LookupError::Failed(format!("{site} took too long to load."))),
                        };
                    }
                }
                "challenge" => {
                    // Cloudflare and eBay's check usually clear themselves within a few seconds in a real browser.
                    let deadline = *human_deadline.get_or_insert(now + human_wait);
                    if now > deadline {
                        self.waiting.lock().unwrap().insert(kind, here.clone());
                        return Err(LookupError::Human { url: here, reason: "challenge", message: check_message(kind) });
                    }
                    tokio::time::sleep(Duration::from_millis(500)).await;
                    continue;
                }
                "signin" => {
                    return Err(LookupError::Human {
                        url: here,
                        reason: "signin",
                        message: "eBay only shows sold prices when you're signed in — sign in (tick \"Stay signed in\"), then press Retry."
                            .into(),
                    })
                }
                "blocked" => {
                    return Err(LookupError::Human {
                        url: here,
                        reason: "blocked",
                        message: "eBay showed \"Something went wrong\" (usually a short block) — wait a minute and press Retry.".into(),
                    })
                }
                "neterror" => return Err(LookupError::Failed(format!("Couldn't load {site} — check your internet connection."))),
                "error" => {
                    return Err(LookupError::Failed(format!(
                        "{site} page script failed: {}",
                        r["error"].as_str().unwrap_or("unknown error")
                    )))
                }
                _ => {}
            }
            tokio::time::sleep(Duration::from_millis(150)).await;
        }
    }

    /// Shows or hides the lookup windows (for watching what the lookups do).
    pub fn set_visible(&self, app: &AppHandle, show: bool) {
        self.show.store(show, Ordering::SeqCst);
        for label in self.labels() {
            if let Some(w) = app.get_webview_window(&label) {
                let _ = w.set_skip_taskbar(!show);
                let _ = if show { w.show() } else { w.hide() };
            }
        }
    }

    /// Closes every lookup window; busy ones close as soon as their lookup ends.
    pub fn reset(&self, app: &AppHandle) {
        self.epoch.fetch_add(1, Ordering::SeqCst);
        let idle: Vec<String> = {
            let mut g = self.tabs.lock().unwrap();
            let mut idle = Vec::new();
            for pool in g.values_mut() {
                idle.extend(pool.iter().filter(|t| !t.busy).map(|t| t.label.clone()));
                pool.retain(|t| t.busy);
            }
            idle
        };
        for label in idle {
            if let Some(w) = app.get_webview_window(&label) {
                let _ = w.close();
            }
        }
    }

    fn labels(&self) -> Vec<String> {
        self.tabs.lock().unwrap().values().flatten().map(|t| t.label.clone()).collect()
    }
}

/// A normal, visible browser window for signing in to eBay or solving a bot check. It shares cookies with
/// the lookup windows, so once you're through here, lookups work again.
/// Set by the watcher just before it closes the browser because the check passed.
static CHECK_PASSED: AtomicBool = AtomicBool::new(false);

/// Watches the browser while a bot check shows: these usually pass by themselves once they're on
/// screen. When the page is clear twice in a row, the window closes and the lookups retry.
pub fn watch_browser(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(1500)).await;
        let js = crate::state::state(&app).scraper.call("pageCheck()");
        let mut clear = 0;
        for _ in 0..600 {
            let Some(win) = app.get_webview_window("browser") else { return };
            let status = eval(&win, js.clone(), Duration::from_secs(3)).await;
            let status = status.as_ref().and_then(|v| v["status"].as_str()).unwrap_or("loading");
            clear = if status == "clear" { clear + 1 } else { 0 };
            if clear >= 2 {
                CHECK_PASSED.store(true, Ordering::SeqCst);
                let _ = win.close();
                return;
            }
            tokio::time::sleep(Duration::from_secs(1)).await;
        }
    });
}

/// The browser window closed: the check passed, or the person signed in / solved it and closed it.
/// Lookups that were waiting on it retry by themselves (the window does that on "browser:closed").
pub fn browser_closed(app: &AppHandle) {
    let st = crate::state::state(app);
    st.scraper.waiting.lock().unwrap().clear();
    *st.last_challenge.lock().unwrap() = None;
    let cleared = CHECK_PASSED.swap(false, Ordering::SeqCst);
    crate::state::log(
        app,
        "info",
        if cleared {
            "Check passed — retrying the lookups that were waiting."
        } else {
            "Browser closed — retrying the lookups that were waiting."
        },
    );
    crate::state::emit(app, "browser:closed", json!({ "cleared": cleared }));
}

pub fn open_browser(app: &AppHandle, url: &str) -> Result<(), String> {
    let target: url::Url = url.parse().map_err(|_| format!("Bad address: {url}"))?;
    if let Some(w) = app.get_webview_window("browser") {
        w.navigate(target).map_err(|e| e.to_string())?;
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        return Ok(());
    }
    let mut b = WebviewWindowBuilder::new(app, "browser", WebviewUrl::External(target))
        .title("Flipnizzy browser — sign in or solve the check, then close this window; lookups retry by themselves")
        .inner_size(1100.0, 820.0)
        .center();
    #[cfg(windows)]
    {
        b = b.additional_browser_args(BROWSER_ARGS);
    }
    b.build().map(|_| ()).map_err(|e| e.to_string())
}
