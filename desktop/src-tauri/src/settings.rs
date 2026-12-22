//! Settings: settings.json in the app's data folder; the Gemini key lives in the OS credential store.

use crate::scraper::Kind;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::fs;
use std::path::{Path, PathBuf};

pub const DEFAULT_MODEL: &str = "gemini-3.5-flash-lite";
/// Bump when a release reshapes saved settings, and convert old values in `migrate`.
pub const SCHEMA_VERSION: u32 = 3;

const KEYRING_SERVICE: &str = "Flipnizzy";
const KEYRING_USER: &str = "gemini-api-key";

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Hotkeys {
    pub scan_clipboard: String,
    pub snip: String,
    pub toggle_pause: String,
    pub toggle_window: String,
}

impl Default for Hotkeys {
    fn default() -> Self {
        Self {
            scan_clipboard: "Alt+Shift+S".into(),
            snip: "Alt+Shift+X".into(),
            toggle_pause: "Alt+Shift+P".into(),
            toggle_window: "Alt+Shift+C".into(),
        }
    }
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq)]
pub struct WindowBounds {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    #[serde(default)]
    pub maximized: bool,
}

/// Everything you can change in Settings. Numbers are f64 so files written by older versions always load.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub model: String,
    /// How much detail Gemini sees in each photo: high | medium | low. Lower uses fewer tokens.
    pub image_detail: String,
    pub theme: String,
    pub auto_scan: bool,
    pub new_scan_mode: String,
    pub min_image_size: f64,
    pub auto_fill_price: bool,
    pub save_history: bool,
    pub list_sort: String,
    pub concurrency: f64,
    pub cache_minutes: f64,
    /// Which order prices are shown in ("ebay,cex,vinted"), and which sites are looked up at all.
    pub source_order: String,
    pub use_ebay: bool,
    pub use_cex: bool,
    /// Off until you want it: Vinted only has asking prices.
    pub use_vinted: bool,
    pub ebay_count: f64,
    pub ebay_stat: String,
    pub ebay_uk_only: bool,
    pub ebay_used_only: bool,
    pub ebay_category_only: bool,
    pub ebay_exclude_bundles: bool,
    pub ebay_exclude_multi: bool,
    pub ebay_include_postage: bool,
    pub ebay_fee_pct: f64,
    pub ebay_postage_cost: f64,
    pub target_profit: f64,
    pub show_scrapers: bool,
    pub always_on_top: bool,
    pub minimize_to_tray: bool,
    pub tray_notice: bool,
    pub notifications: bool,
    pub launch_at_login: bool,
    pub auto_update: bool,
    pub hotkeys: Hotkeys,
    pub window: Option<WindowBounds>,
    pub last_version: String,
    pub schema_version: u32,
    /// Only used when the OS credential store isn't available (rare).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub api_key_plain: Option<String>,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            model: DEFAULT_MODEL.into(),
            image_detail: "low".into(),
            theme: "dark".into(),
            auto_scan: true,
            new_scan_mode: "replace".into(),
            min_image_size: 200.0,
            auto_fill_price: true,
            save_history: true,
            list_sort: "scan".into(),
            concurrency: 3.0,
            cache_minutes: 30.0,
            source_order: "ebay,cex,vinted".into(),
            use_ebay: true,
            use_cex: true,
            use_vinted: false,
            ebay_count: 5.0,
            ebay_stat: "median".into(),
            ebay_uk_only: true,
            ebay_used_only: false,
            ebay_category_only: true,
            ebay_exclude_bundles: true,
            ebay_exclude_multi: true,
            ebay_include_postage: false,
            ebay_fee_pct: 0.0,
            ebay_postage_cost: 0.0,
            target_profit: 5.0,
            show_scrapers: false,
            always_on_top: false,
            minimize_to_tray: true,
            tray_notice: true,
            notifications: true,
            launch_at_login: false,
            auto_update: true,
            hotkeys: Hotkeys::default(),
            window: None,
            last_version: String::new(),
            schema_version: SCHEMA_VERSION,
            api_key_plain: None,
        }
    }
}

/// Keys the window may never change.
const LOCKED: &[&str] = &["window", "lastVersion", "schemaVersion", "apiKeyPlain"];

fn pick(v: &str, allowed: &[&str], fallback: &str) -> String {
    if allowed.contains(&v) {
        v.to_string()
    } else {
        fallback.to_string()
    }
}

fn clamp(v: f64, lo: f64, hi: f64) -> f64 {
    if v.is_finite() {
        v.max(lo).min(hi)
    } else {
        lo
    }
}

impl Settings {
    pub fn sanitize(&mut self) {
        self.concurrency = clamp(self.concurrency, 1.0, 6.0).round();
        self.ebay_count = clamp(self.ebay_count, 1.0, 10.0).round();
        self.cache_minutes = clamp(self.cache_minutes, 0.0, 1440.0);
        self.min_image_size = clamp(self.min_image_size, 0.0, 4000.0);
        self.ebay_fee_pct = clamp(self.ebay_fee_pct, 0.0, 60.0);
        self.ebay_postage_cost = clamp(self.ebay_postage_cost, 0.0, 50.0);
        self.target_profit = clamp(self.target_profit, 0.0, 10_000.0);
        self.new_scan_mode = pick(&self.new_scan_mode, &["replace", "append"], "replace");
        self.image_detail = pick(&self.image_detail, &["high", "medium", "low"], "low");
        self.theme = pick(&self.theme, &["dark", "light", "system"], "dark");
        self.ebay_stat = pick(&self.ebay_stat, &["median", "mean"], "median");
        self.list_sort = pick(&self.list_sort, &["scan", "value", "ebay", "cash", "vinted", "name"], "scan");
        self.source_order = self.all_sources().iter().map(|k| k.id()).collect::<Vec<_>>().join(",");
        if !(self.use_ebay || self.use_cex || self.use_vinted) {
            self.use_ebay = true;
        }
        self.model = self.model.trim().to_string();
        if self.model.is_empty() {
            self.model = DEFAULT_MODEL.into();
        }
    }

    pub fn concurrency(&self) -> usize {
        self.concurrency as usize
    }

    /// Every price source in your order (same rules as sourceOrder() in pricing.js).
    fn all_sources(&self) -> Vec<Kind> {
        let mut order: Vec<Kind> = Vec::new();
        for k in self.source_order.split(',').filter_map(|id| Kind::parse(id.trim())).chain(Kind::ALL) {
            if !order.contains(&k) {
                order.push(k);
            }
        }
        order
    }

    /// The price sources that are switched on, in your order.
    pub fn sources(&self) -> Vec<Kind> {
        let on = |k: &Kind| match k {
            Kind::Ebay => self.use_ebay,
            Kind::Cex => self.use_cex,
            Kind::Vinted => self.use_vinted,
        };
        self.all_sources().into_iter().filter(on).collect()
    }

    /// The eBay filters, in the shape flip-scraper.js expects.
    pub fn scraper_settings(&self) -> Value {
        serde_json::json!({
            "ebayUkOnly": self.ebay_uk_only,
            "ebayUsedOnly": self.ebay_used_only,
            "ebayCategoryOnly": self.ebay_category_only,
            "ebayExcludeBundles": self.ebay_exclude_bundles,
            "ebayExcludeMulti": self.ebay_exclude_multi,
        })
    }

    /// Applies a partial update from the window (only known, unlocked keys; hotkeys merge).
    pub fn apply_patch(&self, patch: &Map<String, Value>) -> Settings {
        let mut current = serde_json::to_value(self).unwrap_or_default();
        if let Some(obj) = current.as_object_mut() {
            for (k, v) in patch {
                if LOCKED.contains(&k.as_str()) || !obj.contains_key(k) {
                    continue;
                }
                if k == "hotkeys" {
                    if let (Some(dst), Some(src)) = (obj.get_mut("hotkeys").and_then(Value::as_object_mut), v.as_object()) {
                        for (hk, hv) in src {
                            if dst.contains_key(hk) {
                                dst.insert(hk.clone(), Value::String(hv.as_str().unwrap_or("").to_string()));
                            }
                        }
                    }
                } else if v.is_null() {
                    continue;
                } else {
                    obj.insert(k.clone(), v.clone());
                }
            }
        }
        let mut next: Settings = serde_json::from_value(current).unwrap_or_else(|_| self.clone());
        next.api_key_plain = self.api_key_plain.clone();
        next.window = self.window;
        next.last_version = self.last_version.clone();
        next.sanitize();
        next
    }
}

fn file(dir: &Path) -> PathBuf {
    dir.join("settings.json")
}

fn migrate(mut raw: Value) -> Value {
    let from = raw.get("schemaVersion").and_then(Value::as_u64).unwrap_or(1);
    if let Some(obj) = raw.as_object_mut() {
        if from < 3 {
            // 3.0: no more Chrome/Playwright — drop the browser options from 2.x.
            for k in
                ["browser", "browserPath", "profileDir", "browserHidden", "closeBrowserOnExit", "debugPort", "ebayFastMode", "apiKeyEnc"]
            {
                obj.remove(k);
            }
        }
        obj.insert("schemaVersion".into(), Value::from(SCHEMA_VERSION));
    }
    raw
}

/// Loads settings; a damaged file is kept aside and the last good backup is used.
pub fn load(dir: &Path) -> (Settings, bool) {
    let path = file(dir);
    let read = |p: &Path| -> Option<Value> {
        let text = fs::read_to_string(p).ok()?;
        serde_json::from_str::<Value>(&text).ok().filter(Value::is_object)
    };
    let existed = path.exists();
    let raw = match read(&path) {
        Some(v) => {
            let _ = fs::copy(&path, dir.join("settings.json.bak"));
            v
        }
        None => {
            if existed {
                let _ = fs::copy(&path, dir.join(format!("settings.json.broken-{}", now_ms())));
            }
            read(&dir.join("settings.json.bak")).unwrap_or_else(|| Value::Object(Map::new()))
        }
    };
    let mut s: Settings = serde_json::from_value(migrate(raw)).unwrap_or_default();
    s.sanitize();
    (s, existed)
}

pub fn save(dir: &Path, s: &Settings) -> std::io::Result<()> {
    fs::create_dir_all(dir)?;
    let tmp = dir.join("settings.json.tmp");
    fs::write(&tmp, serde_json::to_vec_pretty(s).unwrap_or_default())?;
    fs::rename(tmp, file(dir))
}

/// Flipnizzy 2.x (Electron) kept its files in %APPDATA%\Flipnizzy. Copy settings and history across once.
pub fn import_from_v2(old_dir: &Path, new_dir: &Path) -> bool {
    let old = old_dir.join("settings.json");
    if file(new_dir).exists() || !old.exists() {
        return false;
    }
    let _ = fs::create_dir_all(new_dir);
    let ok = fs::copy(&old, file(new_dir)).is_ok();
    let old_history = old_dir.join("history.json");
    if old_history.exists() && !new_dir.join("history.json").exists() {
        let _ = fs::copy(old_history, new_dir.join("history.json"));
    }
    ok
}

pub fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

// ───────────────────────── API key ─────────────────────────

fn keyring_entry() -> Option<keyring::Entry> {
    keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER).ok()
}

/// Reads the key from the credential store, falling back to the plain copy if the store isn't available.
pub fn load_api_key(s: &Settings) -> String {
    if let Some(Ok(k)) = keyring_entry().map(|e| e.get_password()) {
        return k;
    }
    s.api_key_plain.clone().unwrap_or_default()
}

/// Stores the key. Returns true when it went into the credential store (encrypted by the OS).
pub fn store_api_key(s: &mut Settings, key: &str) -> bool {
    let entry = keyring_entry();
    if key.is_empty() {
        if let Some(e) = entry {
            let _ = e.delete_credential();
        }
        s.api_key_plain = None;
        return true;
    }
    match entry.map(|e| e.set_password(key)) {
        Some(Ok(())) => {
            s.api_key_plain = None;
            true
        }
        _ => {
            s.api_key_plain = Some(key.to_string());
            false
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn old_files_load_and_unknown_or_locked_keys_are_ignored() {
        let raw = serde_json::json!({ "concurrency": 3, "cacheMinutes": 12.5, "browser": "edge", "theme": "nope", "schemaVersion": 2 });
        let s: Settings = serde_json::from_value(migrate(raw)).unwrap();
        assert_eq!(s.cache_minutes, 12.5);
        let mut s2 = s.clone();
        s2.sanitize();
        assert_eq!(s2.theme, "dark");
        let patch = serde_json::json!({ "lastVersion": "9.9.9", "ebayCount": 99, "hotkeys": { "snip": "Ctrl+Alt+S", "bogus": "x" } });
        let next = s2.apply_patch(patch.as_object().unwrap());
        assert_eq!(next.last_version, "");
        assert_eq!(next.ebay_count, 10.0);
        assert_eq!(next.hotkeys.snip, "Ctrl+Alt+S");
        assert_eq!(next.hotkeys.toggle_pause, "Alt+Shift+P");
    }

    /// The same cases as the window (pricing.js) and Android: shared/tests/pricing-golden.json.
    #[test]
    fn price_sources_match_the_shared_rules() {
        let golden: Value = serde_json::from_str(include_str!("../../../shared/tests/pricing-golden.json")).unwrap();
        for case in golden["sources"].as_array().unwrap() {
            let next = Settings::default().apply_patch(case["settings"].as_object().unwrap());
            let on: Vec<&str> = next.sources().iter().map(|k| k.id()).collect();
            assert_eq!(serde_json::json!(on), case["on"], "{case}");
            let order: Vec<&str> = next.source_order.split(',').collect();
            assert_eq!(serde_json::json!(order), case["order"], "{case}");
        }
        assert_eq!(Settings::default().sources(), vec![Kind::Ebay, Kind::Cex]);
    }
}
