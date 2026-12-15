//! Self-updates from GitHub Releases (latest.json, signed). Downloads in the background; installs when you
//! click "Restart to update" or quit Flipnizzy.

use crate::state::{self, emit, log};
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::AppHandle;
use tauri_plugin_updater::{Update, UpdaterExt};

pub const OWNER: &str = "icyreimu";
pub const REPO: &str = "flipnizzy";
const FIRST_CHECK: Duration = Duration::from_secs(20);
const CHECK_EVERY: Duration = Duration::from_secs(4 * 60 * 60);

/// status: unsupported | idle | checking | downloading | ready | none (up to date) | error
#[derive(Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub mode: String,
    pub supported: bool,
    pub current: String,
    pub status: String,
    pub version: String,
    pub progress: u32,
    pub notes: String,
    pub error: String,
    pub checked_at: u64,
    pub releases_url: String,
}

#[derive(Default)]
pub struct UpdateState {
    pub info: Mutex<UpdateInfo>,
    pending: Mutex<Option<(Update, Vec<u8>)>>,
    running: AtomicBool,
}

pub fn releases_url() -> String {
    format!("https://github.com/{OWNER}/{REPO}/releases")
}

fn set(app: &AppHandle, f: impl FnOnce(&mut UpdateInfo)) {
    let (info, changed) = {
        let st = state::state(app);
        let mut g = st.update.info.lock().unwrap();
        let before = (g.status.clone(), g.version.clone());
        f(&mut g);
        let changed = before != (g.status.clone(), g.version.clone());
        (g.clone(), changed)
    };
    emit(app, "update", info);
    if changed {
        crate::tray::refresh(app); // not on every download percent
    }
}

pub fn info(app: &AppHandle) -> UpdateInfo {
    state::state(app).update.info.lock().unwrap().clone()
}

pub fn init(app: &AppHandle) {
    let dev = cfg!(debug_assertions);
    let current = app.package_info().version.to_string();
    let st = state::state(app);
    *st.update.info.lock().unwrap() = UpdateInfo {
        mode: if dev { "dev" } else { "installer" }.into(),
        supported: !dev,
        current,
        status: if dev { "unsupported" } else { "idle" }.into(),
        releases_url: releases_url(),
        ..Default::default()
    };
}

/// First check ~20 s after start-up, then every 4 hours (when automatic updates are on).
pub fn schedule(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(FIRST_CHECK).await;
        loop {
            if state::state(&app).settings().auto_update {
                check(&app, false).await;
            }
            tokio::time::sleep(CHECK_EVERY).await;
        }
    });
}

fn friendly(e: &str) -> String {
    let m = e.to_lowercase();
    if m.contains("pubkey") || m.contains("public key") || m.contains("signature") {
        "This build can't verify updates (missing or wrong signing key) — download the latest from GitHub.".into()
    } else if m.contains("404") || m.contains("not found") {
        "No release found on GitHub yet.".into()
    } else if m.contains("dns") || m.contains("connect") || m.contains("timed out") || m.contains("network") {
        "Couldn't reach GitHub — check your internet connection.".into()
    } else {
        state::short_error(e)
    }
}

pub async fn check(app: &AppHandle, manual: bool) -> UpdateInfo {
    let current = info(app);
    if !current.supported || current.status == "downloading" || current.status == "ready" {
        return current;
    }
    let st = state::state(app);
    if st.update.running.swap(true, Ordering::SeqCst) {
        return current;
    }
    set(app, |i| {
        i.status = "checking".into();
        i.error.clear();
    });
    let found = match app.updater() {
        Ok(u) => u.check().await.map_err(|e| e.to_string()),
        Err(e) => Err(e.to_string()),
    };
    match found {
        Ok(Some(update)) => download(app, update).await,
        Ok(None) => {
            set(app, |i| {
                i.status = "none".into();
                i.checked_at = crate::settings::now_ms();
            });
            if manual {
                log(app, "info", format!("Flipnizzy is up to date (v{}).", current.current));
            }
        }
        Err(e) => {
            let msg = friendly(&e);
            log(app, "warn", format!("Update check failed: {}", state::short_error(&e)));
            set(app, |i| {
                i.status = "error".into();
                i.error = msg;
            });
        }
    }
    st.update.running.store(false, Ordering::SeqCst);
    info(app)
}

async fn download(app: &AppHandle, update: Update) {
    let version = update.version.clone();
    let notes = update.body.clone().unwrap_or_default();
    log(app, "info", format!("Downloading Flipnizzy {version}…"));
    set(app, |i| {
        i.status = "downloading".into();
        i.version = version.clone();
        i.notes = notes.clone();
        i.progress = 0;
    });
    let mut got: u64 = 0;
    let mut shown: u32 = 0;
    let progress_app = app.clone();
    let result = update
        .download(
            move |chunk, total| {
                got += chunk as u64;
                if let Some(t) = total.filter(|t| *t > 0) {
                    let pct = ((got as f64 / t as f64) * 100.0).min(100.0) as u32;
                    if pct != shown {
                        shown = pct;
                        set(&progress_app, |i| i.progress = pct);
                    }
                }
            },
            || {},
        )
        .await;
    match result {
        Ok(bytes) => {
            *state::state(app).update.pending.lock().unwrap() = Some((update, bytes));
            set(app, |i| {
                i.status = "ready".into();
                i.progress = 100;
                i.checked_at = crate::settings::now_ms();
            });
            log(app, "info", format!("Flipnizzy {version} is ready — it installs when you restart."));
            state::notify(
                app,
                &format!("Flipnizzy {version} is ready"),
                "It installs when Flipnizzy restarts — or open it and click \"Restart to update\".",
            );
        }
        Err(e) => {
            let msg = friendly(&e.to_string());
            log(app, "error", format!("Update download failed: {e}"));
            set(app, |i| {
                i.status = "error".into();
                i.error = msg;
            });
        }
    }
}

/// Runs the downloaded installer. Returns false when no update is waiting.
pub fn install_pending(app: &AppHandle) -> bool {
    let pending = state::state(app).update.pending.lock().unwrap().take();
    let Some((update, bytes)) = pending else { return false };
    log(app, "info", format!("Installing Flipnizzy {}…", update.version));
    match update.install(bytes) {
        Ok(()) => {
            // Windows closes the app when the installer starts; elsewhere restart into the new version.
            app.restart();
        }
        Err(e) => {
            log(app, "error", format!("Couldn't install the update: {e}"));
            set(app, |i| {
                i.status = "error".into();
                i.error = "The update couldn't be installed — download it from GitHub.".into();
            });
            false
        }
    }
}

/// Release notes for a version (for "What's new" after an update).
pub async fn notes(app: &AppHandle, version: &str) -> String {
    let url = format!("https://api.github.com/repos/{OWNER}/{REPO}/releases/tags/v{}", version.trim_start_matches('v'));
    let st = state::state(app);
    let res = st.http.get(url).header("Accept", "application/vnd.github+json").send().await;
    match res {
        Ok(r) if r.status().is_success() => {
            r.json::<serde_json::Value>().await.ok().and_then(|v| v["body"].as_str().map(str::to_string)).unwrap_or_default()
        }
        _ => String::new(),
    }
}
