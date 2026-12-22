//! Everything the window can ask the app to do (window.api in ui/api.js).

use crate::scan::{self, Item};
use crate::scraper::Kind;
use crate::settings;
use crate::state::{self, emit, log, AppState};
use crate::updater::{self, UpdateInfo};
use serde::Deserialize;
use serde_json::{json, Map, Value};
use std::sync::atomic::Ordering;
use tauri::ipc::{InvokeBody, Request};
use tauri::{AppHandle, Manager, State};

fn platform() -> &'static str {
    // The window was written against Node's names.
    match std::env::consts::OS {
        "windows" => "win32",
        "macos" => "darwin",
        other => other,
    }
}

#[tauri::command]
pub fn app_init(app: AppHandle, st: State<'_, AppState>) -> Value {
    let consoles: Value = serde_json::from_str(crate::platforms::PLATFORMS_JSON).unwrap_or(Value::Null);
    json!({
        "settings": st.public_settings(),
        "logs": st.logs.lock().unwrap().iter().cloned().collect::<Vec<_>>(),
        "status": st.status.lock().unwrap().clone(),
        "paused": st.paused.load(Ordering::SeqCst),
        "version": app.package_info().version.to_string(),
        "platform": platform(),
        "update": updater::info(&app),
        "whatsNew": st.whats_new.lock().unwrap().take(),
        "platforms": consoles["platforms"],
    })
}

/// The window has painted: show it now (no white flash), unless we started hidden in the tray.
#[tauri::command]
pub fn app_ready(app: AppHandle, st: State<'_, AppState>) {
    if !st.start_hidden {
        state::show_main(&app);
    }
}

#[tauri::command]
pub async fn save_settings(app: AppHandle, patch: Map<String, Value>) -> Value {
    let st = state::state(&app);
    let prev = st.settings();
    let mut next = prev.apply_patch(&patch);
    if let Some(key) = patch.get("apiKey").and_then(Value::as_str).map(str::trim).filter(|k| !k.is_empty()) {
        if key != st.api_key() {
            if !settings::store_api_key(&mut next, key) {
                log(&app, "warn", "Windows' credential store isn't available — the API key is saved unencrypted.");
            }
            *st.api_key.write().unwrap() = key.to_string();
        }
    }
    *st.settings.write().unwrap() = next.clone();
    st.save_settings();

    if let Some(w) = app.get_webview_window("main") {
        let _ = w.set_always_on_top(next.always_on_top);
        let _ = w.set_theme(theme(&next.theme));
    }
    if prev.concurrency != next.concurrency {
        st.set_concurrency(next.concurrency());
    }
    if prev.hotkeys != next.hotkeys {
        crate::actions::register_hotkeys(&app);
    }
    if prev.launch_at_login != next.launch_at_login {
        crate::actions::apply_autostart(&app);
    }
    if prev.show_scrapers != next.show_scrapers {
        st.scraper.set_visible(&app, next.show_scrapers);
    }
    if prev.auto_update != next.auto_update {
        log(
            &app,
            "info",
            if next.auto_update {
                "Automatic updates switched on."
            } else {
                "Automatic updates switched off — check manually in Settings → Updates."
            },
        );
    }
    if !state::busy(&app) {
        state::set_idle(&app);
    }
    st.public_settings()
}

pub fn theme(t: &str) -> Option<tauri::Theme> {
    match t {
        "dark" => Some(tauri::Theme::Dark),
        "light" => Some(tauri::Theme::Light),
        _ => None,
    }
}

#[tauri::command]
pub async fn list_models(app: AppHandle, key: Option<String>) -> Value {
    let st = state::state(&app);
    let key = key.filter(|k| !k.trim().is_empty()).unwrap_or_else(|| st.api_key());
    match crate::gemini::list_models(&st.http, key.trim()).await {
        Ok(models) => json!({ "models": models }),
        Err(e) => json!({ "error": crate::gemini::friendly_error(&e) }),
    }
}

#[tauri::command]
pub async fn scan_clipboard(app: AppHandle) -> bool {
    tauri::async_runtime::spawn_blocking(move || crate::clipboard::scan_now(&app)).await.unwrap_or(false)
}

/// A dropped image file, sent as raw bytes.
#[tauri::command]
pub async fn scan_image(app: AppHandle, request: Request<'_>) -> Result<bool, String> {
    let InvokeBody::Raw(bytes) = request.body() else { return Ok(false) };
    let bytes = bytes.clone();
    Ok(tauri::async_runtime::spawn_blocking(move || scan::scan_bytes(&app, &bytes, "dropped image")).await.unwrap_or(false))
}

/// Scans the last image again after Gemini failed.
#[tauri::command]
pub fn rescan(app: AppHandle) -> bool {
    scan::rescan(&app)
}

#[tauri::command]
pub fn cancel_scan(app: AppHandle) {
    scan::cancel_all(&app);
    state::set_idle(&app);
}

#[tauri::command]
pub fn add_item(app: AppHandle, item: Item) -> Option<String> {
    let item = Item { id: String::new(), ..item }.sanitize();
    if item.title.is_empty() {
        return None;
    }
    let parts = state::state(&app).settings().sources();
    emit(&app, "items:add", json!({ "scanId": null, "items": [item], "parts": scan::ids(&parts) }));
    let id = item.id.clone();
    scan::research(&app, item, parts);
    Some(id)
}

#[derive(Deserialize)]
pub struct ResearchArgs {
    #[serde(flatten)]
    item: Item,
    #[serde(default)]
    parts: Vec<String>,
}

/// Look a game up again (after an edit or Retry). parts = ["cex"] etc. redoes only that source.
#[tauri::command]
pub fn research(app: AppHandle, item: ResearchArgs) {
    let id = item.item.id.clone();
    let mut it = item.item.sanitize();
    it.id = id;
    if it.title.is_empty() {
        return;
    }
    let mut parts: Vec<Kind> = item.parts.iter().filter_map(|p| Kind::parse(p)).collect();
    if parts.is_empty() {
        parts = state::state(&app).settings().sources();
    }
    scan::research(&app, it, parts);
}

#[tauri::command]
pub fn toggle_pause(app: AppHandle) -> bool {
    crate::actions::toggle_pause(&app)
}

#[tauri::command]
pub fn snip(app: AppHandle) {
    crate::actions::snip(&app);
}

/// Opens the sign-in / bot-check browser at a page (async: creating windows from the main thread can deadlock on Windows).
#[tauri::command]
pub async fn open_browser(app: AppHandle, url: String) -> Result<(), String> {
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return Err("Only web pages can be opened.".into());
    }
    crate::scraper::open_browser(&app, &url)
}

#[tauri::command]
pub async fn browser_action(app: AppHandle, action: String) -> Value {
    let st = state::state(&app);
    let res = match action.as_str() {
        "login" => crate::scraper::open_browser(&app, "https://signin.ebay.co.uk/"),
        "cex" => crate::scraper::open_browser(&app, "https://uk.webuy.com/"),
        "vinted" => crate::scraper::open_browser(&app, "https://www.vinted.co.uk/"),
        "restart" => {
            st.scraper.reset(&app);
            log(&app, "info", "Lookup windows restarted.");
            Ok(())
        }
        _ => Err(format!("Unknown action {action}")),
    };
    match res {
        Ok(()) => json!({ "ok": true }),
        Err(e) => {
            log(&app, "error", format!("Browser: {e}"));
            json!({ "error": e })
        }
    }
}

#[tauri::command]
pub fn open_external(app: AppHandle, url: String) {
    use tauri_plugin_opener::OpenerExt;
    if url.starts_with("https://") || url.starts_with("http://") {
        let _ = app.opener().open_url(url, None::<&str>);
    }
}

#[tauri::command]
pub async fn copy_text(text: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || crate::clipboard::write_text(&text)).await.map_err(|e| e.to_string())?
}

/// Copies a bug-report screenshot (a data: URL from the window) to the clipboard, for pasting into GitHub.
#[tauri::command]
pub async fn copy_image(data_url: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let b64 = data_url.split_once(',').map(|(_, d)| d).ok_or("Not an image")?;
        let bytes = base64::Engine::decode(&base64::engine::general_purpose::STANDARD, b64).map_err(|e| e.to_string())?;
        let img = crate::images::decode(&bytes).ok_or("Couldn't read that image")?;
        crate::clipboard::write_image(&img)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// A QR code (SVG) for a link, e.g. the Android download page.
#[tauri::command]
pub fn qr_svg(text: String) -> Result<String, String> {
    use qrcode::render::svg;
    let code = qrcode::QrCode::new(text.as_bytes()).map_err(|e| e.to_string())?;
    Ok(code
        .render::<svg::Color>()
        .min_dimensions(176, 176)
        .quiet_zone(true)
        .dark_color(svg::Color("#000000"))
        .light_color(svg::Color("#ffffff"))
        .build())
}

#[tauri::command]
pub fn clear_cache(app: AppHandle, st: State<'_, AppState>) {
    for kind in Kind::ALL {
        st.cache(kind).clear();
    }
    log(&app, "info", "Price cache cleared.");
}

/// History is a file of up to a few MB, so it's read and written off the main thread (sync commands
/// run on it and would freeze the window for a moment).
async fn with_history<T: Send + 'static>(app: AppHandle, f: impl FnOnce(&AppState) -> T + Send + 'static) -> Option<T> {
    tauri::async_runtime::spawn_blocking(move || f(&state::state(&app))).await.ok()
}

#[tauri::command]
pub async fn list_history(app: AppHandle) -> Vec<Value> {
    with_history(app, |st| if st.settings().save_history { st.history.list() } else { Vec::new() }).await.unwrap_or_default()
}

#[tauri::command]
pub async fn save_history(app: AppHandle, entry: Value) {
    with_history(app, move |st| {
        if st.settings().save_history && entry.is_object() {
            st.history.save(entry, settings::now_ms());
        }
    })
    .await;
}

#[tauri::command]
pub async fn delete_history(app: AppHandle, id: String) {
    with_history(app, move |st| st.history.remove(&id)).await;
}

#[tauri::command]
pub async fn clear_history(app: AppHandle) {
    with_history(app, |st| st.history.clear()).await;
}

#[tauri::command]
pub async fn save_file(app: AppHandle, name: String, content: String) -> Value {
    use tauri_plugin_dialog::DialogExt;
    let dir = app.path().download_dir().ok();
    let picker = app.clone();
    let chosen = tauri::async_runtime::spawn_blocking(move || {
        let mut d = picker.dialog().file().set_title("Export to CSV").set_file_name(&name).add_filter("CSV spreadsheet", &["csv"]);
        if let Some(dir) = dir {
            d = d.set_directory(dir);
        }
        if let Some(w) = picker.get_webview_window("main") {
            d = d.set_parent(&w);
        }
        d.blocking_save_file()
    })
    .await
    .ok()
    .flatten();
    let Some(path) = chosen.and_then(|p| p.into_path().ok()) else { return json!({ "canceled": true }) };
    match std::fs::write(&path, content.as_bytes()) {
        Ok(()) => json!({ "ok": true, "path": path.to_string_lossy() }),
        Err(e) => json!({ "error": e.to_string() }),
    }
}

#[tauri::command]
pub async fn check_updates(app: AppHandle) -> UpdateInfo {
    updater::check(&app, true).await
}

#[tauri::command]
pub fn install_update(app: AppHandle) -> bool {
    let st = state::state(&app);
    state::remember_bounds(&app);
    st.save_settings();
    st.history.flush();
    updater::install_pending(&app)
}

#[tauri::command]
pub async fn release_notes(app: AppHandle, version: String) -> String {
    updater::notes(&app, &version).await
}

/// The window works out the bundle summary (same maths as the list) and asks for a notification.
#[tauri::command]
pub fn notify(app: AppHandle, title: String, body: String) {
    state::notify(&app, &title, &body);
}

#[tauri::command]
pub fn set_tray_summary(app: AppHandle, text: String) {
    *state::state(&app).tray_summary.lock().unwrap() = text.chars().take(100).collect();
    crate::tray::refresh(&app);
}

/// Title-bar buttons (the window has its own title bar).
#[tauri::command]
pub fn window_action(window: tauri::Window, action: String) {
    let _ = match action.as_str() {
        "minimize" => window.minimize(),
        "maximize" => {
            if window.is_maximized().unwrap_or(false) {
                window.unmaximize()
            } else {
                window.maximize()
            }
        }
        "close" => window.close(),
        _ => Ok(()),
    };
}
