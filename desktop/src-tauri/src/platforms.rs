//! Console names, from shared/runtime/platforms.json (the same table the scraper and Android use).

use regex::{Regex, RegexBuilder};
use serde::Deserialize;
use std::sync::OnceLock;

pub const PLATFORMS_JSON: &str = include_str!("../../../shared/runtime/platforms.json");

#[derive(Deserialize)]
struct Entry {
    id: String,
    pattern: String,
    name: String,
}

#[derive(Deserialize)]
struct Table {
    platforms: Vec<Entry>,
}

struct Platform {
    id: String,
    re: Regex,
    name: String,
}

fn table() -> &'static [Platform] {
    static TABLE: OnceLock<Vec<Platform>> = OnceLock::new();
    TABLE.get_or_init(|| {
        let t: Table = serde_json::from_str(PLATFORMS_JSON).expect("shared/runtime/platforms.json is valid");
        t.platforms
            .into_iter()
            .filter_map(|p| {
                let re = RegexBuilder::new(&p.pattern).case_insensitive(true).build().ok()?;
                Some(Platform { id: p.id, re, name: p.name })
            })
            .collect()
    })
}

pub fn platform_id(text: &str) -> Option<&'static str> {
    if text.trim().is_empty() {
        return None;
    }
    table().iter().find(|p| p.re.is_match(text)).map(|p| p.id.as_str())
}

/// "ps4" / "Sony PS4" / "playstation 4" → "PlayStation 4"; unknown names are kept as typed.
pub fn canonical(text: &str) -> String {
    let s = text.split_whitespace().collect::<Vec<_>>().join(" ");
    match platform_id(&s).and_then(|id| table().iter().find(|p| p.id == id)) {
        Some(p) => p.name.clone(),
        None => s,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn same_answers_as_the_shared_table() {
        assert_eq!(canonical("Sony PS4"), "PlayStation 4");
        assert_eq!(canonical("switch 2"), "Nintendo Switch 2");
        assert_eq!(canonical("Nintendo  Switch"), "Nintendo Switch");
        assert_eq!(canonical("Game Boy Colour"), "Game Boy Color");
        assert_eq!(canonical("3DS XL"), "Nintendo 3DS");
        assert_eq!(canonical("Atari Jaguar"), "Atari Jaguar");
        assert_eq!(table().len(), 27);
    }
}
