//! Sponsored suggestions from vendors, matched on this device.
//!
//! The app downloads one public list of offers. Every household gets the same list. The device
//! then picks the offers that fit its own appliances. Nothing about the household is sent.
//! A tap on an offer can report the offer's id, and nothing else, so a vendor can count taps.

use crate::home::Appliance;
use anyhow::{anyhow, bail, Result};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

/// Where the app gets the list when the household did not enter an address. Empty until a public list exists.
pub const DEFAULT_URL: &str = "";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct OfferSettings {
    pub enabled: bool,
    /// Address of the offer list. Empty means the app's own default.
    pub url: String,
}
impl Default for OfferSettings {
    fn default() -> Self {
        Self { enabled: true, url: String::new() }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Offer {
    pub id: String,
    /// product | installer
    pub kind: String,
    pub vendor: String,
    pub title: String,
    pub text: String,
    pub url: String,
    /// Appliance types this offer is for. Empty means every type.
    pub categories: Vec<String>,
    /// Fuels of the appliance to replace, such as "gas". Empty means every fuel.
    pub fuels: Vec<String>,
    /// Show only for an appliance at least this many years old.
    pub min_age: f64,
    /// Country codes. Empty means every country.
    pub regions: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct OfferList {
    pub updated: String,
    /// The app posts `{ "id": "<offer id>" }` here on a tap. Empty means taps are not counted.
    pub click_url: String,
    pub offers: Vec<Offer>,
    /// When this device fetched the list.
    pub fetched_at: String,
}

fn safe_url(url: &str) -> bool {
    url.starts_with("https://") || url.starts_with("http://localhost") || url.starts_with("http://127.0.0.1")
}

/// Check a downloaded list and cut it to a sensible size. A bad entry is dropped, so one vendor cannot break the list.
pub fn clean(mut list: OfferList) -> OfferList {
    let cut = |s: &mut String, n: usize| *s = s.trim().chars().take(n).collect();
    list.offers.retain(|o| !o.id.trim().is_empty() && !o.title.trim().is_empty() && !o.vendor.trim().is_empty() && safe_url(&o.url));
    list.offers.truncate(300);
    for o in &mut list.offers {
        cut(&mut o.title, 80);
        cut(&mut o.vendor, 60);
        cut(&mut o.text, 240);
        if o.kind != "installer" {
            o.kind = "product".into();
        }
    }
    if !safe_url(&list.click_url) {
        list.click_url.clear();
    }
    list
}

pub fn cached(c: &Connection) -> Result<OfferList> {
    let text: Option<String> = c.query_row("SELECT value FROM settings WHERE key = 'offers_cache'", [], |r| r.get(0)).optional()?;
    Ok(text.and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default())
}

pub fn store(c: &Connection, list: &OfferList) -> Result<()> {
    c.execute(
        "INSERT INTO settings(key, value) VALUES('offers_cache', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![serde_json::to_string(list)?],
    )?;
    Ok(())
}

/// Download the public list. The request carries no household data: no cookies, no ids, no query.
pub async fn fetch(http: &reqwest::Client, url: &str) -> Result<OfferList> {
    if !safe_url(url) {
        bail!("The offer list needs an https address");
    }
    let res = http.get(url).timeout(std::time::Duration::from_secs(15)).send().await.map_err(|_| anyhow!("Could not reach the offer list"))?;
    if !res.status().is_success() {
        bail!("The offer list answered with an error ({})", res.status().as_u16());
    }
    let mut list = clean(res.json::<OfferList>().await.map_err(|_| anyhow!("The offer list is not in the expected format"))?);
    list.fetched_at = crate::db::now();
    Ok(list)
}

fn age_years(a: &Appliance, today: chrono::NaiveDate) -> Option<f64> {
    let bought = crate::dates::parse(a.purchase_date.as_deref()?).ok()?;
    Some((today - bought).num_days() as f64 / 365.25)
}

fn fits(o: &Offer, a: &Appliance, region: &str, today: chrono::NaiveDate) -> bool {
    (o.categories.is_empty() || o.categories.iter().any(|c| c == &a.category))
        && (o.fuels.is_empty() || o.fuels.iter().any(|f| f == &a.fuel))
        && (o.regions.is_empty() || o.regions.iter().any(|r| r == region))
        && (o.min_age <= 0.0 || age_years(a, today).is_some_and(|age| age >= o.min_age))
}

/// The offers that fit this household. The work happens here, on the device.
/// Returns, for each appliance id, up to two product offers and up to three installers.
pub fn matched(list: &OfferList, appliances: &[Appliance], region: &str, today: chrono::NaiveDate) -> Value {
    let mut out = serde_json::Map::new();
    for a in appliances {
        let products: Vec<&Offer> = list.offers.iter().filter(|o| o.kind == "product" && fits(o, a, region, today)).take(2).collect();
        let installers: Vec<&Offer> = list.offers.iter().filter(|o| o.kind == "installer" && fits(o, a, region, today)).take(3).collect();
        if !products.is_empty() || !installers.is_empty() {
            out.insert(a.id.clone(), json!({ "products": products, "installers": installers }));
        }
    }
    Value::Object(out)
}

/// Tell the list's owner that someone tapped an offer. The message holds the offer id and nothing else.
pub async fn report_tap(http: &reqwest::Client, click_url: &str, offer_id: &str) {
    if safe_url(click_url) {
        let _ = http.post(click_url).json(&json!({ "id": offer_id })).timeout(std::time::Duration::from_secs(8)).send().await;
    }
}
