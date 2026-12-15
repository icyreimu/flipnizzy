//! Things you can trigger from the window, the tray and global hotkeys.

use crate::state::{self, log};
use std::sync::atomic::Ordering;
use tauri::AppHandle;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

pub fn toggle_pause(app: &AppHandle) -> bool {
    let st = state::state(app);
    let paused = !st.paused.load(Ordering::SeqCst);
    st.paused.store(paused, Ordering::SeqCst);
    log(app, "info", if paused { "Scanner paused — clipboard ignored." } else { "Scanner resumed." });
    if !state::busy(app) {
        state::set_idle(app);
    }
    state::push_state(app);
    paused
}

pub fn scan_clipboard(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        if !crate::clipboard::scan_now(&app) {
            state::set_status(&app, "No image on the clipboard", "warn");
            std::thread::sleep(std::time::Duration::from_millis(2500));
            if !state::busy(&app) {
                state::set_idle(&app);
            }
        }
    });
}

/// Opens the system's snipping tool; the next copied image is scanned even when paused.
pub fn snip(app: &AppHandle) {
    crate::clipboard::force_next(app);
    #[cfg(windows)]
    {
        use tauri_plugin_opener::OpenerExt;
        if let Err(e) = app.opener().open_url("ms-screenclip:", None::<&str>) {
            log(app, "error", format!("Couldn't open the snipping tool: {e}"));
        }
    }
    #[cfg(target_os = "macos")]
    {
        if let Err(e) = std::process::Command::new("screencapture").args(["-i", "-c"]).spawn() {
            log(app, "error", format!("Couldn't start a screenshot: {e}"));
        }
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        log(app, "warn", "Snip isn't available here — copy a screenshot with your usual tool instead.");
    }
}

#[derive(Clone, Copy)]
enum Action {
    Scan,
    Snip,
    Pause,
    Window,
}

/// (Re)registers the global hotkeys from settings.
pub fn register_hotkeys(app: &AppHandle) {
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();
    let hk = state::state(app).settings().hotkeys;
    let mut failed = Vec::new();
    for (accel, action) in
        [(hk.scan_clipboard, Action::Scan), (hk.snip, Action::Snip), (hk.toggle_pause, Action::Pause), (hk.toggle_window, Action::Window)]
    {
        if accel.trim().is_empty() {
            continue;
        }
        let res = gs.on_shortcut(accel.as_str(), move |app, _shortcut, event| {
            if event.state == ShortcutState::Pressed {
                match action {
                    Action::Scan => scan_clipboard(app),
                    Action::Snip => snip(app),
                    Action::Pause => {
                        toggle_pause(app);
                    }
                    Action::Window => state::toggle_main(app),
                }
            }
        });
        if res.is_err() {
            failed.push(accel);
        }
    }
    if !failed.is_empty() {
        log(app, "warn", format!("Hotkey(s) unavailable — maybe used by another app: {}", failed.join(", ")));
    }
}

/// Start with Windows (starts hidden in the tray).
pub fn apply_autostart(app: &AppHandle) {
    use tauri_plugin_autostart::ManagerExt;
    if cfg!(debug_assertions) {
        return; // don't register a dev build
    }
    let want = state::state(app).settings().launch_at_login;
    let auto = app.autolaunch();
    let res = if want { auto.enable() } else { auto.disable() };
    if let Err(e) = res {
        if want {
            log(app, "error", format!("Couldn't turn on Start with Windows: {e}"));
        }
    }
}
