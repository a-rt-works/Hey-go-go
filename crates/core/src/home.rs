//! The home: appliances with their receipts and warranties, and maintenance tasks.

use crate::db::{new_id, now};
use crate::dates;
use anyhow::{anyhow, bail, Result};
use chrono::{Duration, Months, NaiveDate};
use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};

/// Largest file the app stores, in bytes. Phone photos are made smaller before they are sent.
pub const MAX_DOCUMENT_BYTES: i64 = 12 * 1024 * 1024;

fn ensure_id(id: &mut String) {
    if id.trim().is_empty() {
        *id = new_id();
    }
}

/// Keep a date only when it is a real "YYYY-MM-DD" date.
fn clean_date(d: Option<String>) -> Result<Option<String>> {
    match d.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) {
        None => Ok(None),
        Some(s) => Ok(Some(dates::fmt(dates::parse(&s)?))),
    }
}

// ---------------- appliances ----------------

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Appliance {
    pub id: String,
    pub name: String,
    pub category: String,
    pub brand: String,
    pub model: String,
    pub serial: String,
    /// Where it is in the home, such as "Kitchen".
    pub location: String,
    /// electric | gas | oil | wood | none
    pub fuel: String,
    pub purchase_date: Option<String>,
    pub price: Option<f64>,
    pub vendor: String,
    pub warranty_until: Option<String>,
    pub notes: String,
    /// The shop, installer or repair person for this appliance.
    pub provider_id: Option<String>,
    /// What a replacement is likely to cost, when the household knows.
    pub replace_cost: Option<f64>,
    /// Receipts, warranties and manuals, without the file contents.
    pub documents: Vec<Document>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Document {
    pub id: String,
    pub appliance_id: String,
    /// receipt | warranty | manual | other
    pub kind: String,
    pub name: String,
    pub mime: String,
    /// Size of the file in bytes.
    pub size: i64,
    /// The file as base64. Lists leave it empty; `get_document` fills it.
    pub data: String,
    pub created_at: String,
    pub updated_at: String,
}

fn appliance_row(r: &Row) -> rusqlite::Result<Appliance> {
    Ok(Appliance {
        id: r.get("id")?,
        name: r.get("name")?,
        category: r.get("category")?,
        brand: r.get("brand")?,
        model: r.get("model")?,
        serial: r.get("serial")?,
        location: r.get("location")?,
        fuel: r.get("fuel")?,
        purchase_date: r.get("purchase_date")?,
        price: r.get("price")?,
        vendor: r.get("vendor")?,
        warranty_until: r.get("warranty_until")?,
        notes: r.get("notes")?,
        provider_id: r.get("provider_id")?,
        replace_cost: r.get("replace_cost")?,
        documents: vec![],
        updated_at: r.get("updated_at")?,
    })
}

fn document_row(r: &Row, with_data: bool) -> rusqlite::Result<Document> {
    Ok(Document {
        id: r.get("id")?,
        appliance_id: r.get("appliance_id")?,
        kind: r.get("kind")?,
        name: r.get("name")?,
        mime: r.get("mime")?,
        size: r.get("size")?,
        data: if with_data { r.get("data")? } else { String::new() },
        created_at: r.get("created_at")?,
        updated_at: r.get("updated_at")?,
    })
}

const DOC_COLS: &str = "id, appliance_id, kind, name, mime, size, created_at, updated_at";

pub fn list_appliances(c: &Connection) -> Result<Vec<Appliance>> {
    let mut stmt = c.prepare("SELECT * FROM appliances ORDER BY name COLLATE NOCASE")?;
    let mut list: Vec<Appliance> = stmt.query_map([], appliance_row)?.collect::<Result<_, _>>()?;
    let mut stmt = c.prepare(&format!("SELECT {DOC_COLS} FROM documents ORDER BY created_at"))?;
    let docs: Vec<Document> = stmt.query_map([], |r| document_row(r, false))?.collect::<Result<_, _>>()?;
    for d in docs {
        if let Some(a) = list.iter_mut().find(|a| a.id == d.appliance_id) {
            a.documents.push(d);
        }
    }
    Ok(list)
}

pub fn get_appliance(c: &Connection, id: &str) -> Result<Appliance> {
    let mut a = c
        .query_row("SELECT * FROM appliances WHERE id = ?1", [id], appliance_row)
        .optional()?
        .ok_or_else(|| anyhow!("Appliance not found"))?;
    let mut stmt = c.prepare(&format!("SELECT {DOC_COLS} FROM documents WHERE appliance_id = ?1 ORDER BY created_at"))?;
    a.documents = stmt.query_map([id], |r| document_row(r, false))?.collect::<Result<_, _>>()?;
    Ok(a)
}

pub fn save_appliance(c: &Connection, mut a: Appliance) -> Result<Appliance> {
    if a.name.trim().is_empty() {
        bail!("Give the appliance a name");
    }
    ensure_id(&mut a.id);
    a.updated_at = now();
    a.purchase_date = clean_date(a.purchase_date)?;
    a.warranty_until = clean_date(a.warranty_until)?;
    if a.category.trim().is_empty() {
        a.category = "Other".into();
    }
    if a.fuel.trim().is_empty() {
        a.fuel = "electric".into();
    }
    c.execute(
        "INSERT INTO appliances(id, name, category, brand, model, serial, location, fuel, purchase_date, price, vendor, warranty_until, notes, updated_at, provider_id, replace_cost)
         VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)
         ON CONFLICT(id) DO UPDATE SET name=excluded.name, category=excluded.category, brand=excluded.brand, model=excluded.model,
           serial=excluded.serial, location=excluded.location, fuel=excluded.fuel, purchase_date=excluded.purchase_date, price=excluded.price,
           vendor=excluded.vendor, warranty_until=excluded.warranty_until, notes=excluded.notes, updated_at=excluded.updated_at,
           provider_id=excluded.provider_id, replace_cost=excluded.replace_cost",
        params![a.id, a.name.trim(), a.category, a.brand, a.model, a.serial, a.location, a.fuel, a.purchase_date, a.price, a.vendor, a.warranty_until, a.notes, a.updated_at,
            a.provider_id.clone().filter(|s| !s.is_empty()), a.replace_cost],
    )?;
    get_appliance(c, &a.id)
}

pub fn delete_appliance(c: &Connection, id: &str) -> Result<()> {
    c.execute("DELETE FROM appliances WHERE id = ?1", [id])?;
    Ok(())
}

// ---------------- documents ----------------

/// Bytes in a base64 text, without decoding it.
pub fn base64_len(data: &str) -> i64 {
    let pad = data.bytes().rev().take_while(|b| *b == b'=').count();
    (data.len() / 4 * 3).saturating_sub(pad) as i64
}

/// Check a file sent as base64. Accepts a full "data:image/png;base64,…" address too.
/// Returns the file type and the plain base64.
pub fn clean_base64(mime: &str, data: &str) -> Result<(String, String)> {
    let (mut mime, mut data) = (mime.to_string(), data.to_string());
    if let Some(rest) = data.strip_prefix("data:") {
        if let Some((head, body)) = rest.split_once(',') {
            if mime.is_empty() {
                mime = head.split(';').next().unwrap_or_default().to_string();
            }
            data = body.to_string();
        }
    }
    if data.is_empty() {
        bail!("The file is empty");
    }
    if !data.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/' | b'=')) {
        bail!("The file could not be read");
    }
    Ok((mime, data))
}

pub fn decode_base64(data: &str) -> Result<Vec<u8>> {
    use base64::Engine;
    base64::engine::general_purpose::STANDARD.decode(data).map_err(|_| anyhow!("The file could not be read"))
}

/// Store a new file. The result leaves out the file contents.
pub fn save_document(c: &Connection, mut d: Document) -> Result<Document> {
    let (mime, data) = clean_base64(&d.mime, &d.data)?;
    d.mime = mime;
    d.data = data;
    d.size = base64_len(&d.data);
    if d.size > MAX_DOCUMENT_BYTES {
        bail!("This file is too large. The limit is {} MB.", MAX_DOCUMENT_BYTES / 1024 / 1024);
    }
    get_appliance(c, &d.appliance_id)?;
    ensure_id(&mut d.id);
    d.updated_at = now();
    d.created_at = d.updated_at.clone();
    if d.kind.is_empty() {
        d.kind = "receipt".into();
    }
    if d.name.trim().is_empty() {
        d.name = d.kind.clone();
    }
    c.execute(
        "INSERT INTO documents(id, appliance_id, kind, name, mime, size, data, created_at, updated_at) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![d.id, d.appliance_id, d.kind, d.name.trim(), d.mime, d.size, d.data, d.created_at, d.updated_at],
    )?;
    d.data = String::new();
    Ok(d)
}

/// Change the name or the kind of a stored file.
pub fn update_document(c: &Connection, id: &str, name: &str, kind: &str) -> Result<()> {
    let n = c.execute("UPDATE documents SET name = ?1, kind = ?2, updated_at = ?3 WHERE id = ?4", params![name.trim(), kind, now(), id])?;
    if n == 0 {
        bail!("File not found");
    }
    Ok(())
}

/// One file, with its contents.
pub fn get_document(c: &Connection, id: &str) -> Result<Document> {
    c.query_row("SELECT * FROM documents WHERE id = ?1", [id], |r| document_row(r, true))
        .optional()?
        .ok_or_else(|| anyhow!("File not found"))
}

pub fn delete_document(c: &Connection, id: &str) -> Result<()> {
    c.execute("DELETE FROM documents WHERE id = ?1", [id])?;
    Ok(())
}

// ---------------- maintenance ----------------

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct MaintenanceTask {
    pub id: String,
    pub name: String,
    pub category: String,
    pub notes: String,
    /// How often the task repeats. 0 means the task happens once.
    pub every_n: i64,
    /// days | weeks | months | years
    pub every_unit: String,
    /// None when a one-time task is done.
    pub next_due: Option<String>,
    pub last_done: Option<String>,
    /// The person who usually does it.
    pub member_id: Option<String>,
    pub appliance_id: Option<String>,
    pub appliance_name: Option<String>,
    /// The person or company that does this work.
    pub provider_id: Option<String>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct MaintenanceLog {
    pub id: String,
    pub task_id: String,
    pub task_name: Option<String>,
    pub category: Option<String>,
    pub date: String,
    pub member_id: Option<String>,
    pub notes: String,
    pub cost: Option<f64>,
    pub updated_at: String,
}

fn task_row(r: &Row) -> rusqlite::Result<MaintenanceTask> {
    Ok(MaintenanceTask {
        id: r.get("id")?,
        name: r.get("name")?,
        category: r.get("category")?,
        notes: r.get("notes")?,
        every_n: r.get("every_n")?,
        every_unit: r.get("every_unit")?,
        next_due: r.get("next_due")?,
        last_done: r.get("last_done")?,
        member_id: r.get("member_id")?,
        appliance_id: r.get("appliance_id")?,
        appliance_name: r.get("appliance_name")?,
        provider_id: r.get("provider_id")?,
        updated_at: r.get("updated_at")?,
    })
}

const TASK_SELECT: &str =
    "SELECT t.*, a.name AS appliance_name FROM maintenance_tasks t LEFT JOIN appliances a ON a.id = t.appliance_id";

/// Tasks that are due first, then tasks that are finished.
pub fn list_tasks(c: &Connection) -> Result<Vec<MaintenanceTask>> {
    let mut stmt = c.prepare(&format!("{TASK_SELECT} ORDER BY t.next_due IS NULL, t.next_due, t.name COLLATE NOCASE"))?;
    let rows = stmt.query_map([], task_row)?.collect::<Result<_, _>>()?;
    Ok(rows)
}

pub fn get_task(c: &Connection, id: &str) -> Result<MaintenanceTask> {
    c.query_row(&format!("{TASK_SELECT} WHERE t.id = ?1"), [id], task_row)
        .optional()?
        .ok_or_else(|| anyhow!("Maintenance task not found"))
}

/// The date one interval after `from`.
pub fn add_interval(from: NaiveDate, n: i64, unit: &str) -> NaiveDate {
    let n = n.clamp(0, 10_000);
    let months = |m: i64| from.checked_add_months(Months::new(m as u32)).unwrap_or(from);
    match unit {
        "days" => from + Duration::days(n),
        "weeks" => from + Duration::weeks(n),
        "years" => months(n * 12),
        _ => months(n),
    }
}

pub fn save_task(c: &Connection, mut t: MaintenanceTask) -> Result<MaintenanceTask> {
    if t.name.trim().is_empty() {
        bail!("Give the task a name");
    }
    let is_new = t.id.trim().is_empty();
    ensure_id(&mut t.id);
    t.updated_at = now();
    t.every_n = t.every_n.max(0);
    if !["days", "weeks", "months", "years"].contains(&t.every_unit.as_str()) {
        t.every_unit = "months".into();
    }
    if t.category.trim().is_empty() {
        t.category = "General".into();
    }
    t.next_due = clean_date(t.next_due)?;
    t.last_done = clean_date(t.last_done)?;
    // A new task with no date starts one interval after the last time, or after today.
    if is_new && t.next_due.is_none() {
        let from = t.last_done.as_deref().and_then(|d| dates::parse(d).ok()).unwrap_or_else(dates::today);
        t.next_due = Some(dates::fmt(add_interval(from, t.every_n, &t.every_unit)));
    }
    let blank = |v: &Option<String>| v.clone().filter(|s| !s.is_empty());
    c.execute(
        "INSERT INTO maintenance_tasks(id, name, category, notes, every_n, every_unit, next_due, last_done, member_id, appliance_id, updated_at, provider_id)
         VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
         ON CONFLICT(id) DO UPDATE SET name=excluded.name, category=excluded.category, notes=excluded.notes, every_n=excluded.every_n,
           every_unit=excluded.every_unit, next_due=excluded.next_due, last_done=excluded.last_done, member_id=excluded.member_id,
           appliance_id=excluded.appliance_id, updated_at=excluded.updated_at, provider_id=excluded.provider_id",
        params![t.id, t.name.trim(), t.category, t.notes, t.every_n, t.every_unit, t.next_due, t.last_done, blank(&t.member_id), blank(&t.appliance_id), t.updated_at, blank(&t.provider_id)],
    )?;
    get_task(c, &t.id)
}

pub fn delete_task(c: &Connection, id: &str) -> Result<()> {
    c.execute("DELETE FROM maintenance_tasks WHERE id = ?1", [id])?;
    Ok(())
}

/// Record that a task was done, and move its due date one interval after `date`.
pub fn complete_task(c: &Connection, id: &str, date: &str, member_id: Option<String>, notes: &str, cost: Option<f64>) -> Result<MaintenanceTask> {
    let t = get_task(c, id)?;
    let day = dates::parse(date)?;
    let next = (t.every_n > 0).then(|| dates::fmt(add_interval(day, t.every_n, &t.every_unit)));
    let ts = now();
    c.execute(
        "INSERT INTO maintenance_log(id, task_id, date, member_id, notes, cost, prev_due, prev_done, updated_at) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![new_id(), id, dates::fmt(day), member_id.filter(|s| !s.is_empty()), notes, cost, t.next_due, t.last_done, ts],
    )?;
    c.execute(
        "UPDATE maintenance_tasks SET last_done = ?1, next_due = ?2, updated_at = ?3 WHERE id = ?4",
        params![dates::fmt(day), next, ts, id],
    )?;
    get_task(c, id)
}

/// Remove a history entry. Removing the newest entry also puts the due date back.
pub fn undo_completion(c: &Connection, log_id: &str) -> Result<()> {
    let row: Option<(String, Option<String>, Option<String>)> = c
        .query_row("SELECT task_id, prev_due, prev_done FROM maintenance_log WHERE id = ?1", [log_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
        .optional()?;
    let Some((task_id, prev_due, prev_done)) = row else { bail!("History entry not found") };
    let newest: Option<String> = c
        .query_row("SELECT id FROM maintenance_log WHERE task_id = ?1 ORDER BY updated_at DESC LIMIT 1", [&task_id], |r| r.get(0))
        .optional()?;
    if newest.as_deref() == Some(log_id) {
        c.execute(
            "UPDATE maintenance_tasks SET next_due = ?1, last_done = ?2, updated_at = ?3 WHERE id = ?4",
            params![prev_due, prev_done, now(), task_id],
        )?;
    }
    c.execute("DELETE FROM maintenance_log WHERE id = ?1", [log_id])?;
    Ok(())
}

/// Finished work, newest first. Pass a task id to see one task only.
pub fn list_history(c: &Connection, task_id: Option<&str>, limit: i64) -> Result<Vec<MaintenanceLog>> {
    let mut stmt = c.prepare(
        "SELECT l.*, t.name AS task_name, t.category AS category FROM maintenance_log l JOIN maintenance_tasks t ON t.id = l.task_id
         WHERE (?1 IS NULL OR l.task_id = ?1) ORDER BY l.date DESC, l.updated_at DESC LIMIT ?2",
    )?;
    let rows = stmt
        .query_map(params![task_id, limit], |r| {
            Ok(MaintenanceLog {
                id: r.get("id")?,
                task_id: r.get("task_id")?,
                task_name: r.get("task_name")?,
                category: r.get("category")?,
                date: r.get("date")?,
                member_id: r.get("member_id")?,
                notes: r.get("notes")?,
                cost: r.get("cost")?,
                updated_at: r.get("updated_at")?,
            })
        })?
        .collect::<Result<_, _>>()?;
    Ok(rows)
}

// ---------------- receipts read by Claude ----------------

pub const RECEIPT_SYSTEM: &str = "You read receipts, invoices and warranty cards for a home inventory app. \
Copy what the document says; never guess. Leave a field empty, or null for numbers and dates, when the document does not show it. \
If the document lists several products, describe the main appliance or the most expensive item. \
Write dates as YYYY-MM-DD. Give the price of that item as a plain number, without a money sign.";

pub fn receipt_schema() -> serde_json::Value {
    let text = serde_json::json!({ "type": "string" });
    let or_null = |t: &str| serde_json::json!({ "anyOf": [{ "type": t }, { "type": "null" }] });
    serde_json::json!({
        "type": "object",
        "additionalProperties": false,
        "required": ["is_receipt", "name", "brand", "model", "serial", "vendor", "purchase_date", "price", "warranty_months"],
        "properties": {
            "is_receipt": { "type": "boolean", "description": "False if this is not a receipt, an invoice or a warranty document." },
            "name": { "type": "string", "description": "Short everyday name of the product, such as 'Dishwasher'." },
            "brand": text, "model": text, "serial": text,
            "vendor": { "type": "string", "description": "The shop or company that sold it." },
            "purchase_date": or_null("string"),
            "price": or_null("number"),
            "warranty_months": { "anyOf": [{ "type": "integer" }, { "type": "null" }], "description": "Length of the warranty in months, only when the document states it." }
        }
    })
}

/// Turn Claude's reading of a receipt into the fields of an appliance.
pub fn receipt_fields(v: &serde_json::Value) -> Result<serde_json::Value> {
    if v["is_receipt"] == false {
        bail!("This does not look like a receipt or a warranty.");
    }
    let s = |k: &str| v[k].as_str().unwrap_or_default().trim().to_string();
    let purchase = v["purchase_date"].as_str().and_then(|d| dates::parse(d).ok());
    let warranty = match (purchase, v["warranty_months"].as_i64()) {
        (Some(d), Some(m)) if m > 0 && m <= 600 => Some(dates::fmt(add_interval(d, m, "months"))),
        _ => None,
    };
    Ok(serde_json::json!({
        "name": s("name"), "brand": s("brand"), "model": s("model"), "serial": s("serial"), "vendor": s("vendor"),
        "purchaseDate": purchase.map(dates::fmt), "price": v["price"].as_f64().filter(|p| *p >= 0.0), "warrantyUntil": warranty,
    }))
}
