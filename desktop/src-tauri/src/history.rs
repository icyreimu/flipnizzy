//! The last 60 priced bundles, in history.json. Entries are whatever the window saves (a JSON snapshot).

use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

const MAX_ENTRIES: usize = 60;
const MAX_ENTRY_BYTES: usize = 1_500_000;

pub struct History {
    path: PathBuf,
    entries: Mutex<Option<Vec<Value>>>,
}

impl History {
    pub fn new(dir: &Path) -> Self {
        Self { path: dir.join("history.json"), entries: Mutex::new(None) }
    }

    fn with<R>(&self, f: impl FnOnce(&mut Vec<Value>) -> R) -> R {
        let mut g = self.entries.lock().unwrap();
        if g.is_none() {
            let loaded = fs::read_to_string(&self.path)
                .ok()
                .and_then(|t| serde_json::from_str::<Value>(&t).ok())
                .and_then(|v| v.as_array().cloned())
                .unwrap_or_default();
            *g = Some(loaded);
        }
        f(g.as_mut().unwrap())
    }

    pub fn list(&self) -> Vec<Value> {
        self.with(|e| e.clone())
    }

    pub fn save(&self, mut entry: Value, now_ms: u64) {
        let Some(id) = entry.get("id").and_then(Value::as_str).map(str::to_string) else { return };
        if serde_json::to_string(&entry).map(|s| s.len()).unwrap_or(0) > MAX_ENTRY_BYTES {
            if let Some(o) = entry.as_object_mut() {
                o.remove("thumb"); // keep the file small
            }
        }
        if let Some(o) = entry.as_object_mut() {
            o.insert("savedAt".into(), Value::from(now_ms));
        }
        self.with(|e| {
            e.retain(|x| x.get("id").and_then(Value::as_str) != Some(id.as_str()));
            e.insert(0, entry);
            e.truncate(MAX_ENTRIES);
        });
        self.flush();
    }

    pub fn remove(&self, id: &str) {
        self.with(|e| e.retain(|x| x.get("id").and_then(Value::as_str) != Some(id)));
        self.flush();
    }

    pub fn clear(&self) {
        self.with(Vec::clear);
        self.flush();
    }

    pub fn flush(&self) {
        let data = self.with(|e| serde_json::to_vec(e).unwrap_or_default());
        let tmp = self.path.with_extension("json.tmp");
        if let Some(dir) = self.path.parent() {
            let _ = fs::create_dir_all(dir);
        }
        if fs::write(&tmp, data).is_ok() {
            let _ = fs::rename(tmp, &self.path);
        }
    }
}
