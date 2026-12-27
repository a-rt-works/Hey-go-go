//! Safety recall check against the public list of the US Consumer Product Safety Commission.
//!
//! The app sends only the brand name, and only when someone presses the button.
//! The model number is compared on this device.

use anyhow::{bail, Context, Result};
use serde::Serialize;
use serde_json::Value;

const URL: &str = "https://www.saferproducts.gov/RestWebServices/Recall";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Recall {
    pub title: String,
    pub date: String,
    pub url: String,
    pub hazard: String,
    /// True when the recall text names this model number.
    pub model_match: bool,
}

/// Letters and digits only, in upper case, so "SMS-4HVI 33E" equals "sms4hvi33e".
fn squash(s: &str) -> String {
    s.chars().filter(|c| c.is_ascii_alphanumeric()).map(|c| c.to_ascii_uppercase()).collect()
}

/// Pick the recalls that fit one appliance from the records for its brand.
pub fn pick(records: &[Value], model: &str, words: &[String]) -> Vec<Recall> {
    let model = squash(model);
    let mut out: Vec<Recall> = records
        .iter()
        .filter_map(|r| {
            let title = r["Title"].as_str().unwrap_or_default();
            let text = format!("{title} {} {}", r["Description"].as_str().unwrap_or_default(), r["Products"]);
            let model_match = model.len() >= 4 && squash(&text).contains(&model);
            let lower = text.to_lowercase();
            let kind_match = words.iter().any(|w| lower.contains(w));
            (model_match || kind_match).then(|| Recall {
                title: title.to_string(),
                date: r["RecallDate"].as_str().unwrap_or_default().chars().take(10).collect(),
                url: r["URL"].as_str().unwrap_or_default().to_string(),
                hazard: r["Hazards"][0]["Name"].as_str().unwrap_or_default().to_string(),
                model_match,
            })
        })
        .collect();
    out.sort_by(|a, b| b.model_match.cmp(&a.model_match).then(b.date.cmp(&a.date)));
    out.truncate(12);
    out
}

/// Words that say what kind of product an appliance type is.
pub fn kind_words(category: &str, name: &str) -> Vec<String> {
    let stop = ["or", "and", "the", "of", "small", "outdoor", "kitchen", "other", "tools"];
    format!("{category} {name}")
        .to_lowercase()
        .split(|c: char| !c.is_ascii_alphabetic())
        .filter(|w| w.len() > 3 && !stop.contains(w))
        .map(|w| w.trim_end_matches('s').to_string())
        .collect()
}

pub async fn check(http: &reqwest::Client, brand: &str, model: &str, category: &str, name: &str) -> Result<Vec<Recall>> {
    let brand = brand.trim();
    if brand.is_empty() {
        bail!("Enter the brand first. The recall check searches by brand.");
    }
    // The service matches titles by exact case, and titles start brands with a capital letter.
    let mut title = brand.to_string();
    if let Some(first) = title.get(0..1) {
        title = format!("{}{}", first.to_uppercase(), &title[1..]);
    }
    let resp = http
        .get(URL)
        .query(&[("format", "json"), ("RecallTitle", title.as_str())])
        .timeout(std::time::Duration::from_secs(40))
        .send()
        .await
        .context("Could not reach the recall list")?;
    if !resp.status().is_success() {
        bail!("The recall list answered with an error ({})", resp.status().as_u16());
    }
    let records: Vec<Value> = resp.json().await.context("The recall list sent an answer the app cannot read")?;
    Ok(pick(&records, model, &kind_words(category, name)))
}
