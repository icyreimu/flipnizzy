//! App-wide state, plus the small helpers everything uses: log, status, events, notifications.

use crate::cache::TtlCache;
use crate::history::History;
use crate::scraper::{Kind, LookupError, Scraper};
use crate::settings::{self, Settings};
use crate::updater::UpdateState;
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::VecDeque;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, RwLock};
use std::time::Instant;
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::Semaphore;

pub const APP_NAME: &str = "Flipnizzy";
/// Vinted is quicker to ask for a bot check, so never more than this many lookups at once.
const VINTED_AT_ONCE: usize = 2;

#[derive(Clone, Serialize)]
pub struct LogEntry {
    pub t: u64,
    pub level: String,
    pub text: String,
}

#[derive(Clone, Serialize)]
pub struct Status {
    pub text: String,
    pub kind: String,
}

/// One screenshot being read and priced.
pub struct Scan {
    pub id: u64,
    pub cancelled: AtomicBool,
    pub errors: AtomicU32,
    pub total: AtomicU32,
    pub done: AtomicU32,
}

impl Scan {
    pub fn new(id: u64) -> Self {
        Self { id, cancelled: AtomicBool::new(false), errors: AtomicU32::new(0), total: AtomicU32::new(0), done: AtomicU32::new(0) }
    }
    pub fn alive(&self) -> bool {
        !self.cancelled.load(Ordering::SeqCst)
    }
}

pub struct AppState {
    pub data_dir: PathBuf,
    pub settings: RwLock<Settings>,
    pub api_key: RwLock<String>,
    pub http: reqwest::Client,
    pub history: History,
    pub scraper: Arc<Scraper>,
    pub cex_cache: TtlCache<Value, LookupError>,
    pub ebay_cache: TtlCache<Value, LookupError>,
    pub vinted_cache: TtlCache<Value, LookupError>,
    pub cex_limit: RwLock<Arc<Semaphore>>,
    pub ebay_limit: RwLock<Arc<Semaphore>>,
    pub vinted_limit: RwLock<Arc<Semaphore>>,
    pub scans: Mutex<Vec<Arc<Scan>>>,
    pub scan_seq: AtomicU64,
    pub logs: Mutex<VecDeque<LogEntry>>,
    pub status: Mutex<Status>,
    pub paused: AtomicBool,
    pub quitting: AtomicBool,
    pub clip_force_until: Mutex<Option<Instant>>,
    pub last_challenge: Mutex<Option<Instant>>,
    pub tray_notice_shown: AtomicBool,
    pub tray_summary: Mutex<String>,
    pub whats_new: Mutex<Option<Value>>,
    pub update: UpdateState,
    pub start_hidden: bool,
}

impl AppState {
    pub fn new(data_dir: PathBuf, settings: Settings, api_key: String, start_hidden: bool) -> Self {
        let n = settings.concurrency();
        let show = settings.show_scrapers;
        Self {
            history: History::new(&data_dir),
            data_dir,
            settings: RwLock::new(settings),
            api_key: RwLock::new(api_key),
            http: reqwest::Client::builder()
                .user_agent(concat!("Flipnizzy/", env!("CARGO_PKG_VERSION")))
                .connect_timeout(std::time::Duration::from_secs(20))
                .timeout(std::time::Duration::from_secs(120))
                .build()
                .unwrap_or_default(),
            scraper: Arc::new(Scraper::new(show)),
            cex_cache: TtlCache::new(500),
            ebay_cache: TtlCache::new(500),
            vinted_cache: TtlCache::new(500),
            cex_limit: RwLock::new(Arc::new(Semaphore::new(n))),
            ebay_limit: RwLock::new(Arc::new(Semaphore::new(n))),
            vinted_limit: RwLock::new(Arc::new(Semaphore::new(n.min(VINTED_AT_ONCE)))),
            scans: Mutex::new(Vec::new()),
            scan_seq: AtomicU64::new(0),
            logs: Mutex::new(VecDeque::new()),
            status: Mutex::new(Status { text: "Starting…".into(), kind: "busy".into() }),
            paused: AtomicBool::new(false),
            quitting: AtomicBool::new(false),
            clip_force_until: Mutex::new(None),
            last_challenge: Mutex::new(None),
            tray_notice_shown: AtomicBool::new(false),
            tray_summary: Mutex::new(String::new()),
            whats_new: Mutex::new(None),
            update: UpdateState::default(),
            start_hidden,
        }
    }

    pub fn cache(&self, kind: Kind) -> &TtlCache<Value, LookupError> {
        match kind {
            Kind::Cex => &self.cex_cache,
            Kind::Ebay => &self.ebay_cache,
            Kind::Vinted => &self.vinted_cache,
        }
    }

    pub fn limiter(&self, kind: Kind) -> Arc<Semaphore> {
        match kind {
            Kind::Cex => self.cex_limit.read().unwrap().clone(),
            Kind::Ebay => self.ebay_limit.read().unwrap().clone(),
            Kind::Vinted => self.vinted_limit.read().unwrap().clone(),
        }
    }

    /// How many games to look up at once on each site.
    pub fn set_concurrency(&self, n: usize) {
        *self.cex_limit.write().unwrap() = Arc::new(Semaphore::new(n));
        *self.ebay_limit.write().unwrap() = Arc::new(Semaphore::new(n));
        *self.vinted_limit.write().unwrap() = Arc::new(Semaphore::new(n.min(VINTED_AT_ONCE)));
    }

    pub fn settings(&self) -> Settings {
        self.settings.read().unwrap().clone()
    }

    pub fn api_key(&self) -> String {
        self.api_key.read().unwrap().clone()
    }

    pub fn save_settings(&self) {
        let s = self.settings();
        let _ = settings::save(&self.data_dir, &s);
    }

    /// Settings as the window sees them: no key, just whether one is set.
    pub fn public_settings(&self) -> Value {
        let mut v = serde_json::to_value(self.settings()).unwrap_or_default();
        let key = self.api_key();
        if let Some(o) = v.as_object_mut() {
            o.remove("apiKeyPlain");
            o.remove("window");
            o.insert("apiKeySet".into(), Value::from(!key.is_empty()));
            let tail: String = key.chars().rev().take(4).collect::<Vec<_>>().into_iter().rev().collect();
            o.insert("apiKeyHint".into(), Value::from(if key.is_empty() { String::new() } else { format!("…{tail}") }));
        }
        v
    }
}

pub fn state(app: &AppHandle) -> tauri::State<'_, AppState> {
    app.state::<AppState>()
}

/// Events only go to the Flipnizzy window (never to the CeX/eBay pages).
pub fn emit<S: Serialize + Clone>(app: &AppHandle, event: &str, payload: S) {
    let _ = app.emit_to("main", event, payload);
}

pub fn log(app: &AppHandle, level: &str, text: impl Into<String>) {
    let entry = LogEntry { t: settings::now_ms(), level: level.into(), text: text.into() };
    if cfg!(debug_assertions) {
        println!("[{}] {}", entry.level, entry.text);
    }
    {
        let st = state(app);
        let mut logs = st.logs.lock().unwrap();
        logs.push_back(entry.clone());
        while logs.len() > 600 {
            logs.pop_front();
        }
    }
    emit(app, "log", entry);
}

pub fn set_status(app: &AppHandle, text: impl Into<String>, kind: &str) {
    let s = Status { text: text.into(), kind: kind.into() };
    *state(app).status.lock().unwrap() = s.clone();
    emit(app, "status", s);
}

pub fn ready_text(app: &AppHandle) -> (String, &'static str) {
    let st = state(app);
    if st.api_key().is_empty() {
        return ("Add your Gemini API key in Settings".into(), "warn");
    }
    if st.paused.load(Ordering::SeqCst) {
        return ("Paused — clipboard ignored".into(), "paused");
    }
    if st.settings().auto_scan {
        ("Listening to clipboard".into(), "idle")
    } else {
        ("Ready — paste or drop an image".into(), "idle")
    }
}

pub fn set_idle(app: &AppHandle) {
    let (text, kind) = ready_text(app);
    set_status(app, text, kind);
}

pub fn busy(app: &AppHandle) -> bool {
    state(app).scans.lock().unwrap().iter().any(|s| s.alive())
}

pub fn push_state(app: &AppHandle) {
    let paused = state(app).paused.load(Ordering::SeqCst);
    emit(app, "state", json!({ "paused": paused }));
    crate::tray::refresh(app);
}

pub fn short_error(msg: &str) -> String {
    let first = msg.lines().next().unwrap_or(msg);
    if first.chars().count() > 160 {
        format!("{}…", first.chars().take(160).collect::<String>())
    } else {
        first.to_string()
    }
}

// ───────────────────────── window ─────────────────────────

pub fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

pub fn toggle_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let shown = w.is_visible().unwrap_or(false) && w.is_focused().unwrap_or(false);
        if shown {
            let _ = w.hide();
        } else {
            show_main(app);
        }
    }
}

pub fn remember_bounds(app: &AppHandle) {
    let Some(w) = app.get_webview_window("main") else { return };
    let maximized = w.is_maximized().unwrap_or(false);
    if w.is_minimized().unwrap_or(false) {
        return;
    }
    let st = state(app);
    let mut s = st.settings.write().unwrap();
    let prev = s.window;
    if maximized {
        if let Some(mut b) = prev {
            b.maximized = true;
            s.window = Some(b);
        }
    } else if let (Ok(p), Ok(size)) = (w.outer_position(), w.inner_size()) {
        s.window = Some(settings::WindowBounds { x: p.x, y: p.y, width: size.width, height: size.height, maximized: false });
    }
}

/// Puts the window back where you left it, if that spot is still on a screen.
pub fn restore_bounds(app: &AppHandle) {
    let Some(w) = app.get_webview_window("main") else { return };
    let Some(b) = state(app).settings().window else { return };
    if b.width < 400 || b.height < 300 {
        return;
    }
    let on_screen = w.available_monitors().unwrap_or_default().iter().any(|m| {
        let (p, s) = (m.position(), m.size());
        b.x < p.x + s.width as i32 - 40 && b.x + b.width as i32 > p.x + 40 && b.y >= p.y - 10 && b.y < p.y + s.height as i32 - 40
    });
    let _ = w.set_size(tauri::PhysicalSize::new(b.width, b.height));
    if on_screen {
        let _ = w.set_position(tauri::PhysicalPosition::new(b.x, b.y));
    }
    if b.maximized {
        let _ = w.maximize();
    }
}

// ───────────────────────── notifications ─────────────────────────

pub fn show_notification(app: &AppHandle, title: &str, body: &str) {
    use tauri_plugin_notification::NotificationExt;
    let _ = app.notification().builder().title(title).body(body).show();
}

/// Price and update notifications: only when the window isn't in front of you.
pub fn notify(app: &AppHandle, title: &str, body: &str) {
    if !state(app).settings().notifications {
        return;
    }
    if let Some(w) = app.get_webview_window("main") {
        if w.is_visible().unwrap_or(false) && w.is_focused().unwrap_or(false) {
            return;
        }
    }
    show_notification(app, title, body);
}

/// Once per session: closing the window only hides it, so say so.
pub fn tray_notice(app: &AppHandle) {
    let st = state(app);
    let s = st.settings();
    if !s.tray_notice || st.tray_notice_shown.swap(true, Ordering::SeqCst) {
        return;
    }
    let watching = if s.auto_scan && !st.paused.load(Ordering::SeqCst) { ", still watching your clipboard" } else { "" };
    let hk = if s.hotkeys.toggle_window.is_empty() { String::new() } else { format!(" or press {}", s.hotkeys.toggle_window) };
    show_notification(
        app,
        &format!("{APP_NAME} is still running"),
        &format!(
            "It's in the system tray (the ^ arrow next to the clock){watching}. Click the icon{hk} to open it — right-click it to quit."
        ),
    );
}

// ───────────────────────── taskbar progress ─────────────────────────

pub fn update_progress(app: &AppHandle) {
    use tauri::window::{ProgressBarState, ProgressBarStatus};
    let Some(w) = app.get_webview_window("main") else { return };
    let (total, done, live) = {
        let st = state(app);
        let scans = st.scans.lock().unwrap();
        let live: Vec<_> = scans.iter().filter(|s| s.alive()).collect();
        (
            live.iter().map(|s| s.total.load(Ordering::SeqCst)).sum::<u32>(),
            live.iter().map(|s| s.done.load(Ordering::SeqCst)).sum::<u32>(),
            live.len(),
        )
    };
    let state = if live == 0 {
        ProgressBarState { status: Some(ProgressBarStatus::None), progress: None }
    } else if total == 0 {
        ProgressBarState { status: Some(ProgressBarStatus::Indeterminate), progress: None }
    } else {
        let pct = ((done as f64 / total as f64) * 100.0).clamp(3.0, 100.0) as u64;
        ProgressBarState { status: Some(ProgressBarStatus::Normal), progress: Some(pct) }
    };
    let _ = w.set_progress_bar(state);
}

/// Quits for real (the X button only hides when "close to tray" is on). Installs a downloaded update first.
pub fn quit(app: &AppHandle) {
    let st = state(app);
    st.quitting.store(true, Ordering::SeqCst);
    remember_bounds(app);
    st.save_settings();
    st.history.flush();
    if crate::updater::install_pending(app) {
        return; // the installer closes the app
    }
    app.exit(0);
}
