//! Smaller household features: service providers, household papers, utility bills,
//! the pantry, the energy profile and the family calendar.

use crate::db::{new_id, now};
use crate::{dates, home, store};
use anyhow::{anyhow, bail, Result};
use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

fn ensure_id(id: &mut String) {
    if id.trim().is_empty() {
        *id = new_id();
    }
}

fn clean_date(d: Option<String>) -> Result<Option<String>> {
    match d.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) {
        None => Ok(None),
        Some(s) => Ok(Some(dates::fmt(dates::parse(&s)?))),
    }
}

// ---------------- energy profile ----------------

/// What the household pays for energy. The app uses it to compare gas with electric.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct EnergySettings {
    /// Country code such as "US" or "GB". Empty when not chosen. It selects the rebate list.
    pub region: String,
    /// Seasons are the other way round south of the equator.
    pub southern: bool,
    /// Price of one kWh of electricity.
    pub electricity_price: f64,
    /// Price of one unit of gas.
    pub gas_price: f64,
    /// kWh | therm | m3
    pub gas_unit: String,
    /// Price of one litre of heating oil.
    pub oil_price: f64,
    /// Heat the home needs in a year, in kWh. 0 means a typical home.
    pub heating_kwh: f64,
}

impl Default for EnergySettings {
    fn default() -> Self {
        Self { region: String::new(), southern: false, electricity_price: 0.0, gas_price: 0.0, gas_unit: "kWh".into(), oil_price: 0.0, heating_kwh: 0.0 }
    }
}

// ---------------- service providers ----------------

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Provider {
    pub id: String,
    pub name: String,
    /// What they do, such as "Plumber".
    pub trade: String,
    pub phone: String,
    pub email: String,
    pub website: String,
    pub notes: String,
    pub updated_at: String,
}

fn provider_row(r: &Row) -> rusqlite::Result<Provider> {
    Ok(Provider {
        id: r.get("id")?,
        name: r.get("name")?,
        trade: r.get("trade")?,
        phone: r.get("phone")?,
        email: r.get("email")?,
        website: r.get("website")?,
        notes: r.get("notes")?,
        updated_at: r.get("updated_at")?,
    })
}

pub fn list_providers(c: &Connection) -> Result<Vec<Provider>> {
    let mut stmt = c.prepare("SELECT * FROM providers ORDER BY name COLLATE NOCASE")?;
    let rows = stmt.query_map([], provider_row)?.collect::<Result<_, _>>()?;
    Ok(rows)
}

pub fn save_provider(c: &Connection, mut p: Provider) -> Result<Provider> {
    if p.name.trim().is_empty() {
        bail!("Give the provider a name");
    }
    ensure_id(&mut p.id);
    p.updated_at = now();
    c.execute(
        "INSERT INTO providers(id, name, trade, phone, email, website, notes, updated_at) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
         ON CONFLICT(id) DO UPDATE SET name=excluded.name, trade=excluded.trade, phone=excluded.phone, email=excluded.email,
           website=excluded.website, notes=excluded.notes, updated_at=excluded.updated_at",
        params![p.id, p.name.trim(), p.trade.trim(), p.phone.trim(), p.email.trim(), p.website.trim(), p.notes, p.updated_at],
    )?;
    Ok(p)
}

/// Delete a provider and remove them from the appliances and tasks that used them.
pub fn delete_provider(c: &Connection, id: &str) -> Result<()> {
    let ts = now();
    c.execute("UPDATE appliances SET provider_id = NULL, updated_at = ?1 WHERE provider_id = ?2", params![ts, id])?;
    c.execute("UPDATE maintenance_tasks SET provider_id = NULL, updated_at = ?1 WHERE provider_id = ?2", params![ts, id])?;
    c.execute("DELETE FROM providers WHERE id = ?1", [id])?;
    Ok(())
}

// ---------------- household papers ----------------

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Paper {
    pub id: String,
    /// Insurance | Inspection | Paint | Property | Vehicle | Tax | Other
    pub category: String,
    pub name: String,
    pub notes: String,
    /// When a policy or a certificate ends.
    pub expires_on: Option<String>,
    pub file_name: String,
    pub mime: String,
    pub size: i64,
    /// A home project this paper belongs to, such as a photo of the work.
    pub project_id: Option<String>,
    /// The file as base64. Lists leave it empty. When saving, empty keeps the stored file.
    pub data: String,
    pub created_at: String,
    pub updated_at: String,
}

fn paper_row(r: &Row, with_data: bool) -> rusqlite::Result<Paper> {
    Ok(Paper {
        id: r.get("id")?,
        category: r.get("category")?,
        name: r.get("name")?,
        notes: r.get("notes")?,
        expires_on: r.get("expires_on")?,
        file_name: r.get("file_name")?,
        mime: r.get("mime")?,
        size: r.get("size")?,
        project_id: r.get("project_id")?,
        data: if with_data { r.get("data")? } else { String::new() },
        created_at: r.get("created_at")?,
        updated_at: r.get("updated_at")?,
    })
}

const PAPER_COLS: &str = "id, category, name, notes, expires_on, file_name, mime, size, created_at, updated_at, project_id";

pub fn list_papers(c: &Connection) -> Result<Vec<Paper>> {
    let mut stmt = c.prepare(&format!("SELECT {PAPER_COLS} FROM papers ORDER BY category, name COLLATE NOCASE"))?;
    let rows = stmt.query_map([], |r| paper_row(r, false))?.collect::<Result<_, _>>()?;
    Ok(rows)
}

pub fn get_paper(c: &Connection, id: &str) -> Result<Paper> {
    c.query_row("SELECT * FROM papers WHERE id = ?1", [id], |r| paper_row(r, true))
        .optional()?
        .ok_or_else(|| anyhow!("Paper not found"))
}

/// Save a paper. Send `data` to store or replace the file, and `removeFile` to delete it.
pub fn save_paper(c: &Connection, mut p: Paper, remove_file: bool) -> Result<Paper> {
    if p.name.trim().is_empty() {
        bail!("Give the paper a name");
    }
    let old = if p.id.trim().is_empty() { None } else { get_paper(c, &p.id).ok() };
    ensure_id(&mut p.id);
    p.updated_at = now();
    p.created_at = old.as_ref().map(|o| o.created_at.clone()).unwrap_or_else(|| p.updated_at.clone());
    p.expires_on = clean_date(p.expires_on)?;
    if p.category.trim().is_empty() {
        p.category = "Other".into();
    }
    if !p.data.is_empty() {
        let (mime, data) = home::clean_base64(&p.mime, &p.data)?;
        p.size = home::base64_len(&data);
        if p.size > home::MAX_DOCUMENT_BYTES {
            bail!("This file is too large. The limit is {} MB.", home::MAX_DOCUMENT_BYTES / 1024 / 1024);
        }
        p.mime = mime;
        p.data = data;
    } else if let (Some(o), false) = (&old, remove_file) {
        p.file_name = o.file_name.clone();
        p.mime = o.mime.clone();
        p.size = o.size;
        p.data = o.data.clone();
    } else {
        p.file_name = String::new();
        p.mime = String::new();
        p.size = 0;
    }
    c.execute(
        "INSERT INTO papers(id, category, name, notes, expires_on, file_name, mime, size, data, created_at, updated_at, project_id)
         VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
         ON CONFLICT(id) DO UPDATE SET category=excluded.category, name=excluded.name, notes=excluded.notes, expires_on=excluded.expires_on,
           file_name=excluded.file_name, mime=excluded.mime, size=excluded.size, data=excluded.data, updated_at=excluded.updated_at, project_id=excluded.project_id",
        params![p.id, p.category, p.name.trim(), p.notes, p.expires_on, p.file_name, p.mime, p.size, p.data, p.created_at, p.updated_at, p.project_id.clone().filter(|x| !x.is_empty())],
    )?;
    p.data = String::new();
    Ok(p)
}

pub fn delete_paper(c: &Connection, id: &str) -> Result<()> {
    c.execute("DELETE FROM papers WHERE id = ?1", [id])?;
    Ok(())
}

// ---------------- utility bills and meter readings ----------------

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct UtilityEntry {
    pub id: String,
    /// electricity | gas | water
    pub utility: String,
    /// The day of the reading, or the last day of the bill.
    pub date: String,
    /// The number on the meter.
    pub reading: Option<f64>,
    /// The amount used since the entry before. Worked out from the readings when empty.
    pub usage: Option<f64>,
    pub cost: Option<f64>,
    pub notes: String,
    pub updated_at: String,
}

pub fn list_utilities(c: &Connection) -> Result<Vec<UtilityEntry>> {
    let mut stmt = c.prepare("SELECT * FROM utility_entries ORDER BY date, updated_at")?;
    let rows = stmt
        .query_map([], |r| {
            Ok(UtilityEntry {
                id: r.get("id")?,
                utility: r.get("utility")?,
                date: r.get("date")?,
                reading: r.get("reading")?,
                usage: r.get("usage")?,
                cost: r.get("cost")?,
                notes: r.get("notes")?,
                updated_at: r.get("updated_at")?,
            })
        })?
        .collect::<Result<_, _>>()?;
    Ok(rows)
}

pub fn save_utility(c: &Connection, mut u: UtilityEntry) -> Result<UtilityEntry> {
    if !["electricity", "gas", "water", "solar"].contains(&u.utility.as_str()) {
        bail!("Choose electricity, gas, water or solar");
    }
    if u.reading.is_none() && u.usage.is_none() && u.cost.is_none() {
        bail!("Enter a meter reading, an amount used or a cost");
    }
    u.date = dates::fmt(dates::parse(&u.date)?);
    ensure_id(&mut u.id);
    u.updated_at = now();
    c.execute(
        "INSERT INTO utility_entries(id, utility, date, reading, usage, cost, notes, updated_at) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
         ON CONFLICT(id) DO UPDATE SET utility=excluded.utility, date=excluded.date, reading=excluded.reading, usage=excluded.usage,
           cost=excluded.cost, notes=excluded.notes, updated_at=excluded.updated_at",
        params![u.id, u.utility, u.date, u.reading, u.usage, u.cost, u.notes, u.updated_at],
    )?;
    Ok(u)
}

pub fn delete_utility(c: &Connection, id: &str) -> Result<()> {
    c.execute("DELETE FROM utility_entries WHERE id = ?1", [id])?;
    Ok(())
}

// ---------------- pantry ----------------

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct PantryItem {
    pub id: String,
    pub name: String,
    pub qty: String,
    pub category: String,
    /// The last good day for this food.
    pub use_by: Option<String>,
    pub updated_at: String,
}

/// The form of a name that the shopping list compares: lower case, no size words, singular.
pub fn pantry_key(name: &str) -> String {
    let mut item = name.trim().to_lowercase();
    for prefix in ["fresh ", "large ", "medium ", "small ", "chopped ", "diced ", "minced "] {
        if let Some(rest) = item.strip_prefix(prefix) {
            item = rest.to_string();
        }
    }
    if item.len() > 3 && item.ends_with("es") && (item.ends_with("oes") || item.ends_with("shes") || item.ends_with("ches")) {
        item.truncate(item.len() - 2);
    } else if item.len() > 3 && item.ends_with('s') && !item.ends_with("ss") {
        item.truncate(item.len() - 1);
    }
    item
}

pub fn pantry_names(c: &Connection) -> Result<HashSet<String>> {
    Ok(list_pantry(c)?.iter().map(|p| pantry_key(&p.name)).collect())
}

pub fn list_pantry(c: &Connection) -> Result<Vec<PantryItem>> {
    let mut stmt = c.prepare("SELECT * FROM pantry_items ORDER BY category, name COLLATE NOCASE")?;
    let rows = stmt
        .query_map([], |r| Ok(PantryItem { id: r.get("id")?, name: r.get("name")?, qty: r.get("qty")?, category: r.get("category")?, use_by: r.get("use_by")?, updated_at: r.get("updated_at")? }))?
        .collect::<Result<_, _>>()?;
    Ok(rows)
}

pub fn save_pantry(c: &Connection, mut p: PantryItem) -> Result<PantryItem> {
    if p.name.trim().is_empty() {
        bail!("Give the item a name");
    }
    // One row for each food, whatever the spelling of the plural.
    if p.id.trim().is_empty() {
        if let Some(old) = list_pantry(c)?.into_iter().find(|o| pantry_key(&o.name) == pantry_key(&p.name)) {
            p.id = old.id;
        }
    }
    ensure_id(&mut p.id);
    p.updated_at = now();
    if p.category.is_empty() {
        p.category = crate::ingredients::categorize(&p.name).to_string();
    }
    c.execute(
        "INSERT INTO pantry_items(id, name, qty, category, updated_at, use_by) VALUES(?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT(id) DO UPDATE SET name=excluded.name, qty=excluded.qty, category=excluded.category, updated_at=excluded.updated_at, use_by=excluded.use_by",
        params![p.id, p.name.trim(), p.qty.trim(), p.category, p.updated_at, p.use_by.clone().filter(|d| !d.is_empty())],
    )?;
    Ok(p)
}

pub fn delete_pantry(c: &Connection, id: &str) -> Result<()> {
    c.execute("DELETE FROM pantry_items WHERE id = ?1", [id])?;
    Ok(())
}

/// Move the ticked shopping items into the pantry. Returns how many moved.
pub fn stock_from_shopping(c: &Connection) -> Result<usize> {
    let ticked: Vec<_> = store::list_shopping(c)?.into_iter().filter(|s| s.checked).collect();
    for s in &ticked {
        save_pantry(c, PantryItem { name: s.name.clone(), qty: s.qty.clone(), category: s.category.clone(), ..Default::default() })?;
        store::delete_shopping(c, &s.id)?;
    }
    Ok(ticked.len())
}

// ---------------- family calendar ----------------

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CalendarEvent {
    pub date: String,
    /// meal | workout | maintenance | warranty | paper
    pub kind: String,
    pub title: String,
    pub detail: String,
    pub member_id: Option<String>,
    /// The screen that shows the event, such as "/recipes/<id>".
    pub link: String,
    pub done: bool,
}

/// Everything planned between `start` and `end`: meals, training, home tasks and dates that end.
pub fn calendar(c: &Connection, start: &str, end: &str) -> Result<Vec<CalendarEvent>> {
    let (from, to) = (dates::parse(start)?, dates::parse(end)?);
    let (start, end) = (dates::fmt(from), dates::fmt(to));
    let mut out = vec![];
    for e in store::list_plan(c, &start, &end)? {
        out.push(CalendarEvent {
            date: e.date.clone(),
            kind: "meal".into(),
            title: e.recipe_title.clone().unwrap_or_else(|| e.title.clone()),
            detail: e.slot.clone(),
            member_id: None,
            link: e.recipe_id.as_ref().map(|r| format!("/recipes/{r}")).unwrap_or_else(|| "/plan".into()),
            done: false,
        });
    }
    for s in store::list_schedule(c, &start, &end, None)? {
        if s.workout_id == crate::fitness::REST_DAY {
            continue;
        }
        out.push(CalendarEvent {
            date: s.date.clone(),
            kind: "workout".into(),
            title: s.workout_name.clone().unwrap_or_default(),
            detail: String::new(),
            member_id: Some(s.member_id.clone()),
            link: format!("/workouts/{}", s.workout_id),
            done: s.status == "done",
        });
    }
    for t in home::list_tasks(c)? {
        let Some(mut due) = t.next_due.as_deref().and_then(|d| dates::parse(d).ok()) else { continue };
        // The next date, and the dates after it when the task repeats inside the range.
        for _ in 0..60 {
            if due > to {
                break;
            }
            if due >= from {
                out.push(CalendarEvent {
                    date: dates::fmt(due),
                    kind: "maintenance".into(),
                    title: t.name.clone(),
                    detail: t.appliance_name.clone().unwrap_or_default(),
                    member_id: t.member_id.clone(),
                    link: "/home".into(),
                    done: false,
                });
            }
            let next = home::add_interval(due, t.every_n, &t.every_unit);
            if t.every_n <= 0 || next <= due {
                break;
            }
            due = next;
        }
    }
    for a in home::list_appliances(c)? {
        if let Some(w) = a.warranty_until.filter(|w| *w >= start && *w <= end) {
            out.push(CalendarEvent { date: w, kind: "warranty".into(), title: format!("Warranty ends: {}", a.name), detail: String::new(), member_id: None, link: "/appliances".into(), done: false });
        }
    }
    for p in list_papers(c)? {
        if let Some(x) = p.expires_on.filter(|x| *x >= start && *x <= end) {
            out.push(CalendarEvent { date: x, kind: "paper".into(), title: format!("Ends: {}", p.name), detail: p.category, member_id: None, link: "/papers".into(), done: false });
        }
    }
    out.extend(crate::family::calendar(c, from, to)?);
    out.sort_by(|a, b| a.date.cmp(&b.date));
    Ok(out)
}

// ---------------- pantry helpers ----------------

/// Look up a product by its barcode in Open Food Facts, a public database. The request holds the barcode and nothing else.
pub async fn lookup_barcode(http: &reqwest::Client, code: &str) -> Result<serde_json::Value> {
    let code: String = code.chars().filter(|c| c.is_ascii_digit()).collect();
    if !(6..=14).contains(&code.len()) {
        bail!("A barcode has 6 to 14 digits");
    }
    let url = format!("https://world.openfoodfacts.org/api/v2/product/{code}.json?fields=product_name,brands,quantity");
    let res = http.get(url).header("User-Agent", "HomeApp/1.0").timeout(std::time::Duration::from_secs(12)).send().await.map_err(|_| anyhow!("Could not reach the product database"))?;
    let v: serde_json::Value = res.json().await.map_err(|_| anyhow!("The product database gave an answer the app could not read"))?;
    let name = v["product"]["product_name"].as_str().unwrap_or_default().trim().to_string();
    if name.is_empty() {
        bail!("The product database does not know this barcode. Type the name instead.");
    }
    let brand = v["product"]["brands"].as_str().unwrap_or_default().split(',').next().unwrap_or_default().trim().to_string();
    let name = if brand.is_empty() || name.to_lowercase().contains(&brand.to_lowercase()) { name } else { format!("{brand} {name}") };
    Ok(serde_json::json!({ "name": name, "qty": v["product"]["quantity"].as_str().unwrap_or_default() }))
}

pub const COOK_SYSTEM: &str = "You suggest family dinners from the food a household already has. \
Prefer ideas that use food with an early use-by date. Prefer a saved recipe when one fits, and then copy its title exactly into saved_recipe. \
Keep each idea simple. List only a few missing ingredients. Assume the household has water, salt, pepper and cooking oil.";

pub fn cook_schema() -> serde_json::Value {
    let list = serde_json::json!({ "type": "array", "items": { "type": "string" } });
    serde_json::json!({
        "type": "object", "additionalProperties": false, "required": ["ideas"],
        "properties": { "ideas": { "type": "array", "items": {
            "type": "object", "additionalProperties": false, "required": ["title", "description", "uses", "missing", "saved_recipe"],
            "properties": {
                "title": { "type": "string" },
                "description": { "type": "string", "description": "Two short sentences on how to make it." },
                "uses": list, "missing": list,
                "saved_recipe": { "anyOf": [{ "type": "string" }, { "type": "null" }], "description": "The exact title of a saved recipe, or null." }
            } } } }
    })
}

/// The text Claude gets: the pantry and the titles of the saved recipes. No names of people.
pub fn cook_prompt(c: &Connection) -> Result<String> {
    let pantry = list_pantry(c)?;
    if pantry.is_empty() {
        bail!("Add food to the pantry first");
    }
    let food: Vec<String> = pantry
        .iter()
        .map(|p| format!("- {}{}{}", p.name, if p.qty.is_empty() { String::new() } else { format!(" ({})", p.qty) }, p.use_by.as_ref().map(|d| format!(", use by {d}")).unwrap_or_default()))
        .collect();
    let recipes: Vec<String> = store::list_recipes(c)?.into_iter().map(|r| format!("- {}", r.title)).collect();
    Ok(format!("Today is {}.\n\nFood at home:\n{}\n\nSaved recipes:\n{}\n\nSuggest 4 dinners.", dates::fmt(dates::today()), food.join("\n"), recipes.join("\n")))
}
