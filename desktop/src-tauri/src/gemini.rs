//! Gemini over plain REST. The prompt and answer schema are shared with Android (shared/runtime/gemini).

use crate::platforms;
use serde::Serialize;
use serde_json::{json, Value};

const BASE: &str = "https://generativelanguage.googleapis.com/v1beta";
const PROMPT: &str = include_str!("../../../shared/runtime/gemini/prompt.txt");
const SCHEMA: &str = include_str!("../../../shared/runtime/gemini/response-schema.json");

#[derive(Clone, Debug, Serialize)]
pub struct Game {
    pub title: String,
    pub console: String,
    pub condition: String,
    pub confidence: f64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanResult {
    pub games: Vec<Game>,
    pub listing_price: Option<f64>,
    pub notes: String,
}

#[derive(Clone, Debug, Serialize)]
pub struct Model {
    pub id: String,
    pub name: String,
}

fn thinking_for(model: &str) -> Option<Value> {
    let m = model.to_lowercase();
    let after = m.split("gemini-").nth(1).unwrap_or("");
    let major: u32 = after.chars().take_while(|c| c.is_ascii_digit()).collect::<String>().parse().unwrap_or(0);
    if major >= 3 {
        return Some(json!({ "thinkingLevel": if m.contains("pro") { "LOW" } else { "MINIMAL" } }));
    }
    if m.contains("gemini-2.5-flash") {
        return Some(json!({ "thinkingBudget": 0 }));
    }
    None
}

async fn send(client: &reqwest::Client, req: reqwest::RequestBuilder) -> Result<Value, String> {
    let _ = client; // the request was built from this client
    let res = req.send().await.map_err(|e| e.to_string())?;
    let status = res.status();
    let text = res.text().await.map_err(|e| e.to_string())?;
    let body: Value = serde_json::from_str(if text.trim().is_empty() { "{}" } else { &text }).unwrap_or(Value::Null);
    if !status.is_success() {
        let err = body.get("error");
        let msg = err
            .and_then(|e| e.get("message"))
            .and_then(Value::as_str)
            .map(str::to_string)
            .unwrap_or_else(|| text.chars().take(160).collect());
        let code = err.and_then(|e| e.get("status")).and_then(Value::as_str).unwrap_or("");
        return Err(format!("{} {}: {}", status.as_u16(), code, msg).replace("  ", " "));
    }
    if body.is_null() {
        return Err("Gemini's answer wasn't valid JSON.".into());
    }
    Ok(body)
}

/// Waits before each automatic retry when Gemini is busy (plus a little jitter).
const BUSY_RETRY_DELAYS_MS: [u64; 3] = [1_000, 2_500, 5_000];

/// Google sheds traffic with 500/502/503/504 ("high demand") when a model is busy. Those usually
/// succeed a moment later, so they're retried automatically. Quota (429) and key errors are not.
pub fn is_busy(err: &str) -> bool {
    let m = err.to_lowercase();
    ["500 ", "502 ", "503 ", "504 "].iter().any(|c| m.starts_with(c))
        || ["unavailable", "high demand", "overloaded", "deadline expired", "internal error"].iter().any(|w| m.contains(w))
}

/// Sends the request, retrying up to three times while Gemini is busy. `on_retry(attempt)` runs before
/// each retry (attempt 2, 3, 4) and returns false to give up (e.g. the scan was cancelled).
async fn send_retrying(
    client: &reqwest::Client,
    make: impl Fn() -> reqwest::RequestBuilder,
    on_retry: &(dyn Fn(u32) -> bool + Send + Sync),
) -> Result<Value, String> {
    let mut attempt = 1;
    loop {
        match send(client, make()).await {
            Err(e) if is_busy(&e) && (attempt as usize) <= BUSY_RETRY_DELAYS_MS.len() => {
                let wait = BUSY_RETRY_DELAYS_MS[attempt as usize - 1]
                    + u64::from(std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.subsec_millis()).unwrap_or(0))
                        % 400;
                tokio::time::sleep(std::time::Duration::from_millis(wait)).await;
                attempt += 1;
                if !on_retry(attempt) {
                    return Err(e);
                }
            }
            other => return other,
        }
    }
}

pub async fn identify_games(
    client: &reqwest::Client,
    api_key: &str,
    model: &str,
    detail: &str,
    jpeg_base64: &str,
    on_retry: &(dyn Fn(u32) -> bool + Send + Sync),
) -> Result<ScanResult, String> {
    if api_key.trim().is_empty() {
        return Err("No Gemini API key set. Add one in Settings → AI.".into());
    }
    let schema: Value = serde_json::from_str(SCHEMA).map_err(|e| e.to_string())?;
    let mut config = json!({ "responseMimeType": "application/json", "responseSchema": schema });
    if let Some(t) = thinking_for(model) {
        config["thinkingConfig"] = t;
    }
    if let Some(r) = media_resolution_for(detail) {
        config["mediaResolution"] = json!(r);
    }
    let lower = model.to_lowercase();
    if lower.contains("gemini-1.") || lower.contains("gemini-2.") {
        config["temperature"] = json!(0); // Gemini 3+ is tuned for the default temperature
    }
    let body = |cfg: &Value| {
        json!({
            "contents": [{ "role": "user", "parts": [
                { "inlineData": { "mimeType": "image/jpeg", "data": jpeg_base64 } },
                { "text": PROMPT.trim() }
            ]}],
            "generationConfig": cfg
        })
    };
    let url = format!("{BASE}/models/{}:generateContent", model.trim());
    let post = |cfg: &Value| client.post(&url).header("x-goog-api-key", api_key).json(&body(cfg));
    let mut res = send_retrying(client, || post(&config), on_retry).await;
    for _ in 0..2 {
        let Err(e) = &res else { break };
        let Some(key) = rejected_option(&config, e) else { break };
        // That model doesn't accept this setting — retry without it.
        if let Some(o) = config.as_object_mut() {
            o.remove(key);
        }
        res = send_retrying(client, || post(&config), on_retry).await;
    }
    parse_answer(&res?)
}

/// The Settings → AI "Image detail" choice. High sends nothing, so Gemini uses its own default (what older versions did).
fn media_resolution_for(detail: &str) -> Option<&'static str> {
    match detail {
        "medium" => Some("MEDIA_RESOLUTION_MEDIUM"),
        "low" => Some("MEDIA_RESOLUTION_LOW"),
        _ => None,
    }
}

/// The optional setting a model complained about, if the error names one we sent.
fn rejected_option(config: &Value, error: &str) -> Option<&'static str> {
    let e = error.to_lowercase();
    [("thinkingConfig", "thinking"), ("mediaResolution", "resolution")]
        .into_iter()
        .find(|(key, word)| config.get(*key).is_some() && e.contains(word))
        .map(|(key, _)| key)
}

pub fn parse_answer(res: &Value) -> Result<ScanResult, String> {
    let parts = res.pointer("/candidates/0/content/parts").and_then(Value::as_array).cloned().unwrap_or_default();
    let text: String = parts
        .iter()
        .filter(|p| !p.get("thought").and_then(Value::as_bool).unwrap_or(false))
        .filter_map(|p| p.get("text").and_then(Value::as_str))
        .collect::<Vec<_>>()
        .join("");
    let text = text.trim();
    if text.is_empty() {
        let reason = res.pointer("/promptFeedback/blockReason").and_then(Value::as_str).unwrap_or("");
        return Err(format!(
            "Gemini returned an empty answer (the image may have been blocked{}).",
            if reason.is_empty() { String::new() } else { format!(": {reason}") }
        ));
    }
    let cleaned = text.trim_start_matches("```json").trim_start_matches("```").trim_end_matches("```").trim();
    let parsed: Value = serde_json::from_str(cleaned).map_err(|_| "Gemini's answer wasn't valid JSON.".to_string())?;

    let games = parsed
        .get("games")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|g| {
                    let title = g.get("title").and_then(Value::as_str)?.split_whitespace().collect::<Vec<_>>().join(" ");
                    if title.is_empty() || title.eq_ignore_ascii_case("none") {
                        return None;
                    }
                    let condition = match g.get("condition").and_then(Value::as_str) {
                        Some(c @ ("BOXED" | "LOOSE_CARTRIDGE" | "LOOSE_DISC")) => c.to_string(),
                        _ => "BOXED".to_string(),
                    };
                    let confidence = g.get("confidence").and_then(Value::as_f64).filter(|c| c.is_finite()).unwrap_or(0.8).clamp(0.0, 1.0);
                    Some(Game {
                        title,
                        console: platforms::canonical(g.get("console").and_then(Value::as_str).unwrap_or("")),
                        condition,
                        confidence,
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    let listing_price = parsed
        .get("listingPrice")
        .and_then(Value::as_f64)
        .filter(|p| p.is_finite() && *p > 0.0 && *p < 100_000.0)
        .map(|p| (p * 100.0).round() / 100.0);
    let notes = parsed.get("notes").and_then(Value::as_str).unwrap_or("").trim().to_string();
    Ok(ScanResult { games, listing_price, notes })
}

pub async fn list_models(client: &reqwest::Client, api_key: &str) -> Result<Vec<Model>, String> {
    let mut out = Vec::new();
    let mut token = String::new();
    for _ in 0..5 {
        let mut url = format!("{BASE}/models?pageSize=100");
        if !token.is_empty() {
            url.push_str(&format!("&pageToken={token}"));
        }
        let res = send(client, client.get(&url).header("x-goog-api-key", api_key)).await?;
        for m in res.get("models").and_then(Value::as_array).cloned().unwrap_or_default() {
            let id = m.get("name").and_then(Value::as_str).unwrap_or("").trim_start_matches("models/").to_string();
            let actions: Vec<&str> = m
                .get("supportedGenerationMethods")
                .and_then(Value::as_array)
                .map(|a| a.iter().filter_map(Value::as_str).collect())
                .unwrap_or_default();
            let lower = id.to_lowercase();
            if !lower.starts_with("gemini") || (!actions.is_empty() && !actions.contains(&"generateContent")) {
                continue;
            }
            if ["embed", "tts", "image", "audio", "live", "native", "robotics", "computer-use"].iter().any(|w| lower.contains(w)) {
                continue;
            }
            let name = m.get("displayName").and_then(Value::as_str).unwrap_or(&id).to_string();
            out.push(Model { id, name });
        }
        token = res.get("nextPageToken").and_then(Value::as_str).unwrap_or("").to_string();
        if token.is_empty() {
            break;
        }
    }
    out.sort_by(|a, b| natural_cmp(&b.id, &a.id));
    Ok(out)
}

/// "gemini-3.10" sorts after "gemini-3.9".
fn natural_cmp(a: &str, b: &str) -> std::cmp::Ordering {
    fn chunks(s: &str) -> Vec<(bool, String)> {
        let mut out: Vec<(bool, String)> = Vec::new();
        for c in s.chars() {
            let d = c.is_ascii_digit();
            match out.last_mut() {
                Some((is_d, buf)) if *is_d == d => buf.push(c),
                _ => out.push((d, c.to_string())),
            }
        }
        out
    }
    let (x, y) = (chunks(a), chunks(b));
    for (p, q) in x.iter().zip(y.iter()) {
        let ord = if p.0 && q.0 {
            let (pn, qn) = (p.1.trim_start_matches('0'), q.1.trim_start_matches('0'));
            pn.len().cmp(&qn.len()).then_with(|| pn.cmp(qn))
        } else {
            p.1.to_lowercase().cmp(&q.1.to_lowercase())
        };
        if ord != std::cmp::Ordering::Equal {
            return ord;
        }
    }
    x.len().cmp(&y.len())
}

/// Short, human error text for the status bar.
pub fn friendly_error(msg: &str) -> String {
    let m = msg.to_lowercase();
    let has = |w: &[&str]| w.iter().any(|x| m.contains(x));
    if has(&["api key not valid", "api_key_invalid", "unauthenticated", "permission_denied", "401 ", "403 "]) {
        "Gemini rejected the API key — check it in Settings.".into()
    } else if has(&["404 ", "not found"]) {
        "That Gemini model isn't available — pick another in Settings.".into()
    } else if is_busy(msg) {
        "Gemini is busy right now (that's Google's servers, not Flipnizzy). Press Retry scan in a moment.".into()
    } else if has(&["429 ", "quota", "resource_exhausted", "rate"]) {
        "Gemini rate limit or quota hit — wait a moment or switch model.".into()
    } else if has(&["dns", "connect", "timed out", "timeout", "network", "error sending request"]) {
        "Couldn't reach Gemini — check your internet connection.".into()
    } else {
        let first = msg.lines().next().unwrap_or(msg);
        if first.chars().count() > 160 {
            format!("{}…", first.chars().take(160).collect::<String>())
        } else {
            first.to_string()
        }
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn busy_errors_are_retried_but_quota_and_keys_are_not() {
        use super::is_busy;
        assert!(is_busy("503 UNAVAILABLE: This model is currently experiencing high demand."));
        assert!(is_busy("500 INTERNAL: An internal error has occurred."));
        assert!(!is_busy("429 RESOURCE_EXHAUSTED: Quota exceeded"));
        assert!(!is_busy("400 INVALID_ARGUMENT: API key not valid."));
        assert!(super::friendly_error("503 UNAVAILABLE: high demand").contains("Retry scan"));
    }

    use super::*;

    #[test]
    fn parses_an_answer() {
        let inner = r#"{"notes":"A pile of Switch games.","listingPrice":24.999,"games":[
            {"title":"Mario  Kart 8 Deluxe","console":"switch","condition":"BOXED","confidence":0.95},
            {"title":"none","console":"","condition":"BOXED","confidence":1},
            {"title":"FIFA 23","console":"ps4","condition":"WEIRD","confidence":7}]}"#;
        let res = json!({ "candidates": [{ "content": { "parts": [{ "text": "thinking…", "thought": true }, { "text": inner }] } }] });
        let r = parse_answer(&res).unwrap();
        assert_eq!(r.games.len(), 2);
        assert_eq!(r.games[0].title, "Mario Kart 8 Deluxe");
        assert_eq!(r.games[0].console, "Nintendo Switch");
        assert_eq!(r.games[1].condition, "BOXED");
        assert_eq!(r.games[1].confidence, 1.0);
        assert_eq!(r.listing_price, Some(25.0));
    }

    #[test]
    fn sorts_models_naturally() {
        assert_eq!(natural_cmp("gemini-3.10", "gemini-3.9"), std::cmp::Ordering::Greater);
        assert!(thinking_for("gemini-3.5-flash-lite").is_some());
        assert!(thinking_for("gemini-1.5-pro").is_none());
    }

    #[test]
    fn image_detail_and_rejected_options() {
        assert_eq!(media_resolution_for("medium"), Some("MEDIA_RESOLUTION_MEDIUM"));
        assert_eq!(media_resolution_for("low"), Some("MEDIA_RESOLUTION_LOW"));
        assert_eq!(media_resolution_for("high"), None);
        let cfg = json!({ "thinkingConfig": {}, "mediaResolution": "MEDIA_RESOLUTION_LOW" });
        assert_eq!(rejected_option(&cfg, "Media resolution is not supported"), Some("mediaResolution"));
        assert_eq!(rejected_option(&cfg, "Thinking level is not supported"), Some("thinkingConfig"));
        assert_eq!(rejected_option(&json!({}), "media resolution"), None);
        assert_eq!(rejected_option(&cfg, "quota exceeded"), None);
    }
}
