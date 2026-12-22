//! A scan: picture → Gemini → games → prices from eBay, CeX and Vinted, streamed to the window as they arrive.

use crate::scraper::{Kind, LookupError};
use crate::state::{self, emit, log, set_status, Scan};
use crate::{gemini, images, platforms};
use futures::FutureExt;
use image::DynamicImage;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

const CONDITIONS: &[&str] = &["BOXED", "LOOSE_CARTRIDGE", "LOOSE_DISC"];

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Item {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub console: String,
    #[serde(default)]
    pub condition: String,
    #[serde(default = "one")]
    pub confidence: f64,
}

fn one() -> f64 {
    1.0
}

impl Item {
    /// Cleans up a game typed or edited in the window.
    pub fn sanitize(mut self) -> Item {
        self.title = self.title.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(140).collect();
        self.console = platforms::canonical(&self.console).chars().take(60).collect();
        if !CONDITIONS.contains(&self.condition.as_str()) {
            self.condition = "BOXED".into();
        }
        if self.id.is_empty() {
            self.id = uuid::Uuid::new_v4().to_string();
        }
        self.confidence = 1.0;
        self
    }

    fn query(&self) -> Value {
        json!({ "title": self.title, "console": self.console, "condition": self.condition })
    }

    fn label(&self) -> String {
        if self.console.is_empty() {
            self.title.clone()
        } else {
            format!("{} ({})", self.title, self.console)
        }
    }
}

fn plural(n: usize, word: &str) -> String {
    format!("{n} {word}{}", if n == 1 { "" } else { "s" })
}

pub fn cancel_all(app: &AppHandle) {
    let st = state::state(app);
    for s in st.scans.lock().unwrap().iter() {
        s.cancelled.store(true, Ordering::SeqCst);
    }
    st.scans.lock().unwrap().clear();
    state::update_progress(app);
}

/// Starts a scan in the background.
/// The last image scanned, so a failed scan can be retried without taking it again.
static LAST_IMAGE: std::sync::Mutex<Option<DynamicImage>> = std::sync::Mutex::new(None);

/// Scans the last image again (the "Retry scan" button). False if there's nothing to retry.
pub fn rescan(app: &AppHandle) -> bool {
    let img = LAST_IMAGE.lock().unwrap().clone();
    match img {
        Some(img) => {
            start(app, img, "retry");
            true
        }
        None => false,
    }
}

pub fn start(app: &AppHandle, img: DynamicImage, source: &'static str) {
    if source != "retry" {
        *LAST_IMAGE.lock().unwrap() = Some(img.clone());
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move { run(app, img, source).await });
}

async fn run(app: AppHandle, img: DynamicImage, source: &'static str) {
    let st = state::state(&app);
    let key = st.api_key();
    if key.is_empty() {
        set_status(&app, "Add your Gemini API key in Settings", "warn");
        state::show_main(&app);
        emit(&app, "open-settings", "ai");
        return;
    }
    let settings = st.settings();
    let mode = settings.new_scan_mode.clone();
    if mode == "replace" {
        cancel_all(&app);
    }
    let scan = Arc::new(Scan::new(st.scan_seq.fetch_add(1, Ordering::SeqCst) + 1));
    st.scans.lock().unwrap().push(scan.clone());
    state::update_progress(&app);

    let (w, h) = (img.width(), img.height());
    let prepared = tauri::async_runtime::spawn_blocking(move || {
        let for_ai = images::base64(&images::jpeg(&images::fit(&img, 1600), 88));
        (for_ai, images::data_url(&img, 640, 78), images::data_url(&img, 220, 65))
    })
    .await;
    let Ok((for_ai, preview, thumb)) = prepared else {
        log(&app, "error", "Couldn't read that image.");
        finish(&app, &scan);
        return;
    };

    emit(&app, "scan:start", json!({ "scanId": scan.id, "mode": mode, "source": source, "preview": preview, "thumb": thumb }));
    log(&app, "info", format!("New scan #{} from {source} ({w}×{h})", scan.id));
    set_status(&app, "Identifying games…", "busy");
    let t0 = Instant::now();

    let retry_app = app.clone();
    let retry_scan = scan.clone();
    let on_retry = move |attempt: u32| {
        if !retry_scan.alive() {
            return false;
        }
        set_status(&retry_app, format!("Gemini is busy, trying again ({attempt}/4)…"), "busy");
        log(&retry_app, "warn", format!("Gemini was busy; retrying (attempt {attempt} of 4)"));
        true
    };
    let result = gemini::identify_games(&st.http, &key, &settings.model, &settings.image_detail, &for_ai, &on_retry).await;
    if !scan.alive() {
        return finish(&app, &scan);
    }
    let result = match result {
        Ok(r) => r,
        Err(e) => {
            let msg = gemini::friendly_error(&e);
            log(&app, "error", format!("Gemini: {}", state::short_error(&e)));
            emit(&app, "scan:ai", json!({ "scanId": scan.id, "error": msg, "canRetry": true }));
            set_status(&app, msg, "error");
            return finish(&app, &scan);
        }
    };

    let price_note = result.listing_price.map(|p| format!(" Listing price £{p:.2}.")).unwrap_or_default();
    log(
        &app,
        "ai",
        format!(
            "{} ({} detail) found {} in {} ms.{price_note} {}",
            settings.model,
            settings.image_detail,
            plural(result.games.len(), "game"),
            t0.elapsed().as_millis(),
            result.notes
        ),
    );
    emit(
        &app,
        "scan:ai",
        json!({ "scanId": scan.id, "notes": result.notes, "count": result.games.len(), "listingPrice": result.listing_price }),
    );
    if result.games.is_empty() {
        set_status(&app, "No games spotted in that image", "warn");
        return finish(&app, &scan);
    }

    let items: Vec<Item> = result
        .games
        .iter()
        .map(|g| Item {
            id: uuid::Uuid::new_v4().to_string(),
            title: g.title.clone(),
            console: g.console.clone(),
            condition: g.condition.clone(),
            confidence: g.confidence,
        })
        .collect();
    let parts = st.settings().sources();
    scan.total.store((items.len() * parts.len()) as u32, Ordering::SeqCst);
    state::update_progress(&app);
    emit(&app, "items:add", json!({ "scanId": scan.id, "items": items, "parts": ids(&parts) }));
    set_status(&app, format!("Pricing {}…", plural(items.len(), "game")), "busy");

    futures::future::join_all(items.iter().map(|it| price_item(app.clone(), it.clone(), Some(scan.clone()), false, parts.clone()))).await;
    if !scan.alive() {
        return finish(&app, &scan);
    }

    let secs = t0.elapsed().as_secs_f64();
    let errors = scan.errors.load(Ordering::SeqCst) as usize;
    if errors > 0 {
        set_status(
            &app,
            format!("Done in {secs:.1}s — {} need{} a retry", plural(errors, "lookup"), if errors == 1 { "s" } else { "" }),
            "warn",
        );
    } else {
        set_status(&app, format!("Done — {} priced in {secs:.1}s", plural(items.len(), "game")), "ok");
    }
    // The window works out the totals and verdict (same maths as the list) and sends the notification text back.
    emit(
        &app,
        "scan:done",
        json!({ "scanId": scan.id, "ids": items.iter().map(|i| i.id.clone()).collect::<Vec<_>>(), "listingPrice": result.listing_price, "errors": errors }),
    );
    finish(&app, &scan);
}

fn finish(app: &AppHandle, scan: &Arc<Scan>) {
    let st = state::state(app);
    st.scans.lock().unwrap().retain(|s| !Arc::ptr_eq(s, scan));
    state::update_progress(app);
    if !state::busy(app) && st.status.lock().unwrap().kind == "busy" {
        state::set_idle(app);
    }
}

/// The sources' names as the window knows them.
pub fn ids(parts: &[Kind]) -> Vec<&'static str> {
    parts.iter().map(|k| k.id()).collect()
}

/// Prices one game on every site in `parts`; Retry redoes only the ones that failed.
pub async fn price_item(app: AppHandle, item: Item, scan: Option<Arc<Scan>>, force: bool, parts: Vec<Kind>) {
    futures::future::join_all(parts.into_iter().map(|kind| part(&app, kind, &item, scan.clone(), force))).await;
}

fn alive(scan: &Option<Arc<Scan>>) -> bool {
    scan.as_ref().map(|s| s.alive()).unwrap_or(true)
}

async fn part(app: &AppHandle, kind: Kind, item: &Item, scan: Option<Arc<Scan>>, force: bool) {
    let st = state::state(app);
    let settings = st.settings();
    let q = item.query();
    let s = settings.scraper_settings();
    let ttl = Duration::from_secs_f64(settings.cache_minutes * 60.0);
    let key = match kind {
        Kind::Cex | Kind::Vinted => format!("{}|{}|{}|{}", kind.id(), item.title, item.console, item.condition).to_lowercase(),
        Kind::Ebay => format!("ebay|{}|{}", q, s).to_lowercase(),
    };
    let t0 = Instant::now();

    let mut outcome = Err(LookupError::Cancelled);
    for _attempt in 0..2 {
        let make = {
            let (app, q, s, scan) = (app.clone(), q.clone(), s.clone(), scan.clone());
            move || {
                async move {
                    let st = state::state(&app);
                    let limiter = st.limiter(kind);
                    if !alive(&scan) {
                        return Err(LookupError::Cancelled);
                    }
                    let _permit = limiter.acquire_owned().await.map_err(|e| LookupError::Failed(e.to_string()))?;
                    if !alive(&scan) {
                        return Err(LookupError::Cancelled); // the scan was replaced while this waited its turn
                    }
                    let scraper = st.scraper.clone();
                    scraper.lookup(&app, kind, &q, &s).await
                }
                .boxed()
            }
        };
        outcome = st.cache(kind).get(&key, ttl, force, make).await;
        // We shared a lookup that belonged to a cancelled scan — run our own.
        if matches!(outcome, Err(LookupError::Cancelled)) && alive(&scan) {
            continue;
        }
        break;
    }

    if !alive(&scan) {
        return;
    }
    let label = item.label();
    let took = t0.elapsed().as_millis();
    match outcome {
        Ok((r, cached)) => {
            let data = r["result"].clone();
            let how = if cached { " (cached)".to_string() } else { format!(" · {took} ms") };
            match kind {
                Kind::Cex => {
                    let what = if data.is_null() {
                        "no match".to_string()
                    } else {
                        format!(
                            "{} · £{:.2} cash / £{:.2} voucher",
                            data["name"].as_str().unwrap_or("?"),
                            data["cash"].as_f64().unwrap_or(0.0),
                            data["voucher"].as_f64().unwrap_or(0.0)
                        )
                    };
                    log(app, "cex", format!("{label} → {what}{how}"));
                }
                Kind::Ebay => {
                    let sales = data["sales"].as_array().map(Vec::len).unwrap_or(0);
                    let skipped = data["skipped"].as_u64().unwrap_or(0);
                    let multi = data["multi"].as_u64().unwrap_or(0);
                    let skip = match (skipped, multi) {
                        (0, _) => String::new(),
                        (n, 0) => format!(" (skipped {n})"),
                        (n, m) => format!(" (skipped {n}, {m} \"choose your game\")"),
                    };
                    log(app, "ebay", format!("{label} → {}{skip}{how}", plural(sales, "sold listing")));
                }
                Kind::Vinted => {
                    let listings = data["listings"].as_array().map(Vec::len).unwrap_or(0);
                    let skipped = data["skipped"].as_u64().unwrap_or(0);
                    let skip = if skipped > 0 { format!(" (skipped {skipped})") } else { String::new() };
                    log(app, "vinted", format!("{label} → {} for sale{skip}{how}", plural(listings, "listing")));
                }
            }
            if let Some(d) = r.get("debug").filter(|d| !d.is_null()) {
                log(
                    app,
                    "warn",
                    format!(
                        "{} page for \"{}\" had no readable listings — page \"{}\", {} listing links, layout {}, {}",
                        kind.site(),
                        item.title,
                        d["title"].as_str().unwrap_or(""),
                        d["links"].as_u64().unwrap_or(0),
                        d["mode"].as_str().filter(|m| !m.is_empty()).unwrap_or("unknown"),
                        d["url"].as_str().unwrap_or("")
                    ),
                );
            }
            emit(app, "item:update", json!({ "id": item.id, "part": kind.id(), "data": data }));
        }
        Err(LookupError::Cancelled) => return,
        Err(e) => {
            if let Some(s) = &scan {
                s.errors.fetch_add(1, Ordering::SeqCst);
            }
            let msg = state::short_error(&e.message());
            log(app, "error", format!("{} lookup failed for {label}: {msg}", kind.site()));
            let mut payload = json!({ "id": item.id, "part": kind.id(), "error": msg });
            if let LookupError::Human { url, reason, .. } = &e {
                payload["humanUrl"] = json!(url);
                payload["humanReason"] = json!(reason);
                on_human_check(app, kind, url, reason);
            }
            emit(app, "item:update", payload);
        }
    }
    if let Some(s) = &scan {
        s.done.fetch_add(1, Ordering::SeqCst);
        state::update_progress(app);
    }
}

/// Opens the browser so a bot check can finish (it usually passes by itself once it's on screen, and
/// the window then closes) or so you can sign in. Only one at a time, and at most once a minute.
fn on_human_check(app: &AppHandle, kind: Kind, url: &str, reason: &str) {
    let st = state::state(app);
    if app.get_webview_window("browser").is_some() {
        return;
    }
    {
        let mut last = st.last_challenge.lock().unwrap();
        if last.map(|t| t.elapsed() < Duration::from_secs(60)).unwrap_or(false) {
            return;
        }
        *last = Some(Instant::now());
    }
    let watch = reason == "challenge";
    log(
        app,
        "warn",
        if watch {
            format!("{} is checking you're not a bot — opening it so the check can finish.", kind.site())
        } else {
            format!("{} needs you — opening the browser. Close it when you're done and lookups retry.", kind.site())
        },
    );
    let (app, url) = (app.clone(), url.to_string());
    tauri::async_runtime::spawn(async move {
        match crate::scraper::open_browser(&app, &url) {
            Ok(()) if watch => crate::scraper::watch_browser(&app),
            Ok(()) => {}
            Err(e) => log(&app, "error", format!("Couldn't open the browser: {e}")),
        }
    });
}

/// Scans a clipboard image or dropped file. Returns false when it isn't a picture.
pub fn scan_bytes(app: &AppHandle, bytes: &[u8], source: &'static str) -> bool {
    match images::decode(bytes) {
        Some(img) => {
            start(app, img, source);
            true
        }
        None => false,
    }
}

/// Re-prices a game from the window (manual add, edit, or Retry).
pub fn research(app: &AppHandle, item: Item, parts: Vec<Kind>) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move { price_item(app, item, None, true, parts).await });
}
