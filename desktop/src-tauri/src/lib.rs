//! Flipnizzy desktop. Copy a screenshot of a game listing (or a photo of a pile of games); Gemini reads
//! every title and Flipnizzy fetches CeX trade-in and recent eBay sold prices.
//!
//! Layout:
//!   scan.rs      picture → Gemini → games → prices
//!   scraper.rs   hidden WebView2 windows that read CeX/eBay with shared/runtime/scraper (same as Android)
//!   gemini.rs    the AI call (prompt + schema shared with Android)
//!   clipboard.rs, actions.rs, tray.rs, updater.rs, settings.rs, history.rs, commands.rs

mod actions;
mod cache;
mod clipboard;
mod commands;
mod gemini;
mod history;
mod images;
mod platforms;
mod scan;
mod scraper;
mod settings;
mod state;
mod tray;
mod updater;

use serde_json::json;
use state::{log, AppState};
use std::sync::atomic::Ordering;
use tauri::{AppHandle, Manager, RunEvent, WindowEvent};

fn version_parts(v: &str) -> [u64; 3] {
    let mut out = [0; 3];
    for (i, p) in v.split('.').take(3).enumerate() {
        out[i] = p.chars().take_while(|c| c.is_ascii_digit()).collect::<String>().parse().unwrap_or(0);
    }
    out
}

fn setup(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let data_dir = app.path().app_data_dir()?;
    std::fs::create_dir_all(&data_dir)?;
    // Flipnizzy 2.x (Electron) lived in %APPDATA%\Flipnizzy — bring its settings and history across once.
    let imported = app.path().data_dir().map(|d| settings::import_from_v2(&d.join("Flipnizzy"), &data_dir)).unwrap_or(false);

    let (mut s, existed) = settings::load(&data_dir);
    let key = settings::load_api_key(&s);
    let version = app.package_info().version.to_string();
    let prev = s.last_version.clone();
    let upgraded = prev != version && if prev.is_empty() { existed } else { version_parts(&version) > version_parts(&prev) };
    s.last_version = version.clone();
    let start_hidden = std::env::args().any(|a| a == "--hidden");
    app.manage(AppState::new(data_dir, s, key, start_hidden));

    let st = state::state(app);
    st.save_settings();
    if upgraded {
        *st.whats_new.lock().unwrap() = Some(json!({ "version": version, "from": prev }));
        log(
            app,
            "info",
            format!(
                "Updated to v{version}{} — your settings carried over.",
                if prev.is_empty() { String::new() } else { format!(" from v{prev}") }
            ),
        );
    }
    if imported {
        log(app, "info", "Brought your settings and scan history over from Flipnizzy 2. Paste your Gemini API key again, and sign in to eBay once (Settings → Lookups).");
    }

    updater::init(app);
    let settings = st.settings();
    if let Some(w) = app.get_webview_window("main") {
        state::restore_bounds(app);
        let _ = w.set_always_on_top(settings.always_on_top);
        let _ = w.set_theme(commands::theme(&settings.theme));
    }
    if let Err(e) = tray::create(app) {
        log(app, "error", format!("Tray icon failed: {e}"));
    }
    actions::register_hotkeys(app);
    if settings.launch_at_login {
        actions::apply_autostart(app); // keeps the path right after updates
    }
    clipboard::start_watcher(app.clone());
    updater::schedule(app);
    state::set_idle(app);
    log(app, "info", format!("Flipnizzy v{version} ready."));
    Ok(())
}

fn on_window_event(window: &tauri::Window, event: &WindowEvent) {
    if window.label() == "browser" {
        if let WindowEvent::Destroyed = event {
            scraper::browser_closed(window.app_handle());
        }
        return;
    }
    if window.label() != "main" {
        return;
    }
    if let WindowEvent::CloseRequested { api, .. } = event {
        let app = window.app_handle();
        let st = state::state(app);
        state::remember_bounds(app);
        st.save_settings();
        api.prevent_close();
        if !st.quitting.load(Ordering::SeqCst) && st.settings().minimize_to_tray && app.tray_by_id("main").is_some() {
            let _ = window.hide();
            state::tray_notice(app);
        } else {
            // The hidden lookup windows would keep the app alive, so quit explicitly.
            state::quit(app);
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Must be first: a second copy just brings this one forward.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| state::show_main(app)))
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec!["--hidden"])))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| setup(app.handle()))
        .on_window_event(on_window_event)
        .invoke_handler(tauri::generate_handler![
            commands::app_init,
            commands::app_ready,
            commands::save_settings,
            commands::list_models,
            commands::scan_clipboard,
            commands::scan_image,
            commands::cancel_scan,
            commands::rescan,
            commands::copy_image,
            commands::qr_svg,
            commands::add_item,
            commands::research,
            commands::toggle_pause,
            commands::snip,
            commands::open_browser,
            commands::browser_action,
            commands::open_external,
            commands::copy_text,
            commands::clear_cache,
            commands::list_history,
            commands::save_history,
            commands::delete_history,
            commands::clear_history,
            commands::save_file,
            commands::check_updates,
            commands::install_update,
            commands::release_notes,
            commands::notify,
            commands::set_tray_summary,
            commands::window_action,
        ])
        .build(tauri::generate_context!())
        .expect("error while starting Flipnizzy")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                if let Some(st) = app.try_state::<AppState>() {
                    st.quitting.store(true, Ordering::SeqCst);
                    st.history.flush();
                }
            }
        });
}
