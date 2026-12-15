//! Watches the clipboard: any screenshot you copy (Win+Shift+S) gets scanned.

use crate::state::{self, log};
use crate::{images, scan};
use image::DynamicImage;
use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::sync::atomic::Ordering;
use std::time::{Duration, Instant};
use tauri::AppHandle;

/// Cheap "has the clipboard changed?" check. Windows keeps a counter; elsewhere we compare image fingerprints.
fn sequence() -> u64 {
    #[cfg(windows)]
    {
        // SAFETY: plain Win32 call with no arguments.
        unsafe { windows_sys::Win32::System::DataExchange::GetClipboardSequenceNumber() as u64 }
    }
    #[cfg(not(windows))]
    {
        0
    }
}

/// Fingerprint of an image: size plus ~256 evenly spaced rows, not every pixel of a 4K screenshot.
fn fingerprint(width: usize, height: usize, bytes: &[u8]) -> u64 {
    let mut h = DefaultHasher::new();
    (width, height).hash(&mut h);
    let row = width * 4;
    if row == 0 || bytes.len() < row * height {
        bytes.hash(&mut h);
    } else {
        let step = (height / 256).max(1);
        for y in (0..height).step_by(step) {
            bytes[y * row..(y + 1) * row].hash(&mut h);
        }
    }
    h.finish()
}

struct Clip {
    sig: u64,
    image: DynamicImage,
}

fn read(cb: &mut arboard::Clipboard) -> Option<Clip> {
    let img = cb.get_image().ok()?;
    let sig = fingerprint(img.width, img.height, &img.bytes);
    let image = images::from_rgba(img.width as u32, img.height as u32, img.bytes.into_owned())?;
    Some(Clip { sig, image })
}

/// Scans whatever image is on the clipboard now. False when there isn't one.
pub fn scan_now(app: &AppHandle) -> bool {
    let Ok(mut cb) = arboard::Clipboard::new() else { return false };
    match read(&mut cb) {
        Some(clip) => {
            scan::start(app, clip.image, "clipboard");
            true
        }
        None => false,
    }
}

/// When Flipnizzy itself last put an image on the clipboard (a bug-report screenshot), so the watcher
/// doesn't scan it as if you'd copied a game listing.
static OWN_IMAGE_AT: std::sync::Mutex<Option<Instant>> = std::sync::Mutex::new(None);

fn own_image_recently() -> bool {
    OWN_IMAGE_AT.lock().unwrap().map(|t| t.elapsed() < Duration::from_secs(3)).unwrap_or(false)
}

/// Puts an image on the clipboard without scanning it.
pub fn write_image(img: &DynamicImage) -> Result<(), String> {
    let rgba = img.to_rgba8();
    let (w, h) = rgba.dimensions();
    *OWN_IMAGE_AT.lock().unwrap() = Some(Instant::now());
    arboard::Clipboard::new()
        .and_then(|mut c| c.set_image(arboard::ImageData { width: w as usize, height: h as usize, bytes: rgba.into_raw().into() }))
        .map_err(|e| e.to_string())
}

pub fn write_text(text: &str) -> Result<(), String> {
    arboard::Clipboard::new().and_then(|mut c| c.set_text(text.to_string())).map_err(|e| e.to_string())
}

/// For the next minute the next copied image is scanned even when paused (used by Snip).
pub fn force_next(app: &AppHandle) {
    *state::state(app).clip_force_until.lock().unwrap() = Some(Instant::now() + Duration::from_secs(60));
}

pub fn start_watcher(app: AppHandle) {
    std::thread::Builder::new()
        .name("clipboard".into())
        .spawn(move || {
            let mut cb: Option<arboard::Clipboard> = None;
            // Ignore whatever was on the clipboard before Flipnizzy started.
            let mut last_seq = sequence();
            let mut last_sig = arboard::Clipboard::new().ok().as_mut().and_then(|c| read(c)).map(|c| c.sig);
            let mut last_error = String::new();
            loop {
                std::thread::sleep(Duration::from_millis(700));
                let st = state::state(&app);
                if st.quitting.load(Ordering::SeqCst) {
                    return;
                }
                let forced = st.clip_force_until.lock().unwrap().map(|t| Instant::now() < t).unwrap_or(false);
                let s = st.settings();
                if !forced && (st.paused.load(Ordering::SeqCst) || !s.auto_scan) {
                    // Keep track anyway, so resuming doesn't scan what was copied while paused.
                    last_seq = sequence();
                    continue;
                }
                let seq = sequence();
                if cfg!(windows) && seq == last_seq {
                    continue;
                }
                last_seq = seq;
                if cb.is_none() {
                    match arboard::Clipboard::new() {
                        Ok(c) => cb = Some(c),
                        Err(e) => {
                            let msg = e.to_string();
                            if msg != last_error {
                                log(&app, "error", format!("Couldn't open the clipboard: {msg}"));
                                last_error = msg;
                            }
                            continue;
                        }
                    }
                }
                let Some(clip) = cb.as_mut().and_then(|c| read(c)) else { continue };
                if Some(clip.sig) == last_sig {
                    continue;
                }
                last_sig = Some(clip.sig);
                if own_image_recently() {
                    continue;
                }
                let (w, h) = (clip.image.width(), clip.image.height());
                if !forced && (w.max(h) as f64) < s.min_image_size {
                    log(&app, "info", format!("Ignored a small clipboard image ({w}×{h})."));
                    continue;
                }
                *st.clip_force_until.lock().unwrap() = None;
                last_error.clear();
                scan::start(&app, clip.image, "clipboard");
            }
        })
        .expect("clipboard thread");
}
