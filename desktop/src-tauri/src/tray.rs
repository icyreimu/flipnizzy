//! The system-tray icon and its menu.

use crate::state::{self, show_main};
use std::sync::atomic::Ordering;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, Wry};

const TRAY_ID: &str = "main";

fn item(app: &AppHandle, id: &str, text: &str, enabled: bool) -> tauri::Result<MenuItem<Wry>> {
    MenuItem::with_id(app, id, text, enabled, None::<&str>)
}

fn build_menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let st = state::state(app);
    let paused = st.paused.load(Ordering::SeqCst);
    let summary = st.tray_summary.lock().unwrap().clone();
    let update = crate::updater::info(app);
    let menu = Menu::new(app)?;
    if !summary.is_empty() {
        menu.append(&item(app, "summary", &summary, false)?)?;
        menu.append(&PredefinedMenuItem::separator(app)?)?;
    }
    menu.append(&item(app, "show", "Show Flipnizzy", true)?)?;
    menu.append(&item(app, "pause", if paused { "Resume scanning" } else { "Pause scanning" }, true)?)?;
    menu.append(&item(app, "scan", "Scan clipboard now", true)?)?;
    menu.append(&item(app, "snip", "Snip & scan", true)?)?;
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&item(app, "ebay", "Sign in to eBay…", true)?)?;
    if update.status == "ready" {
        menu.append(&PredefinedMenuItem::separator(app)?)?;
        menu.append(&item(app, "install", &format!("Restart to update (v{})", update.version), true)?)?;
    } else if update.supported {
        menu.append(&item(app, "check", "Check for updates…", true)?)?;
    }
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&item(app, "quit", "Quit Flipnizzy", true)?)?;
    Ok(menu)
}

fn on_menu(app: &AppHandle, id: &str) {
    match id {
        "show" => show_main(app),
        "pause" => {
            crate::actions::toggle_pause(app);
        }
        "scan" => crate::actions::scan_clipboard(app),
        "snip" => crate::actions::snip(app),
        "ebay" => {
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                let _ = crate::scraper::open_browser(&app, "https://signin.ebay.co.uk/");
            });
        }
        "install" => {
            crate::updater::install_pending(app);
        }
        "check" => {
            show_main(app);
            state::emit(app, "open-settings", "updates");
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                crate::updater::check(&app, true).await;
            });
        }
        "quit" => state::quit(app),
        _ => {}
    }
}

pub fn create(app: &AppHandle) -> tauri::Result<()> {
    let menu = build_menu(app)?;
    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("Flipnizzy")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| on_menu(app, event.id().as_ref()))
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}

/// Rebuilds the menu and tooltip (pause state, last bundle, update ready).
pub fn refresh(app: &AppHandle) {
    let Some(tray) = app.tray_by_id(TRAY_ID) else { return };
    if let Ok(menu) = build_menu(app) {
        let _ = tray.set_menu(Some(menu));
    }
    let summary = state::state(app).tray_summary.lock().unwrap().clone();
    let ready = crate::updater::info(app).status == "ready";
    let mut tip = String::from("Flipnizzy");
    if ready {
        tip.push_str(" — update ready");
    }
    if !summary.is_empty() {
        tip.push('\n');
        tip.push_str(&summary);
    }
    let tip: String = tip.chars().take(120).collect();
    let _ = tray.set_tooltip(Some(tip));
}
