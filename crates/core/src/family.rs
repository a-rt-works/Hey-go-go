//! Bills, cars, pets, to-dos and family events: the parts that need more than plain storage.

use crate::db::{new_id, now};
use crate::extras::CalendarEvent;
use crate::{dates, generic, home};
use anyhow::{bail, Result};
use chrono::{Datelike, Duration, NaiveDate};
use rusqlite::{params, Connection};
use serde_json::{json, Value};

fn text(v: &Value, k: &str) -> String {
    v[k].as_str().unwrap_or_default().to_string()
}
fn date(v: &Value, k: &str) -> Option<NaiveDate> {
    v[k].as_str().and_then(|d| dates::parse(d).ok())
}

// ---------------- bills ----------------

/// Record a payment. A bill that repeats moves to its next date.
pub fn pay_bill(c: &Connection, id: &str, paid_on: &str, amount: Option<f64>) -> Result<Value> {
    let bill = generic::need(c, "bills", id)?;
    let Some(due) = date(&bill, "nextDue") else { bail!("This bill is already paid") };
    dates::parse(paid_on)?;
    let n = bill["everyN"].as_i64().unwrap_or(0);
    let next = (n > 0).then(|| dates::fmt(home::add_interval(due, n, bill["everyUnit"].as_str().unwrap_or("months"))));
    c.execute(
        "INSERT INTO bill_log(id, bill_id, date, amount, prev_due, updated_at) VALUES(?1, ?2, ?3, ?4, ?5, ?6)",
        params![new_id(), id, paid_on, amount.or(bill["amount"].as_f64()), dates::fmt(due), now()],
    )?;
    c.execute("UPDATE bills SET next_due = ?1, updated_at = ?2 WHERE id = ?3", params![next, now(), id])?;
    generic::need(c, "bills", id)
}

/// Take a payment back. The bill returns to the date it had before.
pub fn unpay_bill(c: &Connection, log_id: &str) -> Result<()> {
    let log = generic::need(c, "bill_log", log_id)?;
    c.execute("UPDATE bills SET next_due = ?1, updated_at = ?2 WHERE id = ?3", params![log["prevDue"].as_str(), now(), log["billId"].as_str()])?;
    generic::delete(c, "bill_log", log_id)
}

/// What the bills cost in a year, at their current amounts.
pub fn yearly_cost(bill: &Value) -> f64 {
    let n = bill["everyN"].as_f64().unwrap_or(0.0);
    let per_year = match bill["everyUnit"].as_str().unwrap_or("months") {
        _ if n <= 0.0 => 0.0,
        "days" => 365.0 / n,
        "weeks" => 52.0 / n,
        "years" => 1.0 / n,
        _ => 12.0 / n,
    };
    bill["amount"].as_f64().unwrap_or(0.0) * per_year
}

// ---------------- bin days ----------------

/// The bins that are collected on a day.
pub fn bins_on(bins: &[crate::reminders::Bin], day: NaiveDate) -> Vec<String> {
    bins.iter()
        .filter(|b| !b.name.trim().is_empty())
        .filter(|b| dates::parse(&b.next).is_ok_and(|first| (day - first).num_days().rem_euclid(7 * b.every_weeks.clamp(1, 8)) == 0))
        .map(|b| b.name.trim().to_string())
        .collect()
}

// ---------------- dates for the calendar and the reminders ----------------

struct Dated {
    date: NaiveDate,
    kind: &'static str,
    title: String,
    detail: String,
    member_id: Option<String>,
    link: &'static str,
    /// Remind this many days before, as well as on the day. 0 means only on the day.
    warn_days: i64,
    key: String,
}

/// Every dated thing between two days. Repeating bills and yearly events appear once for each time they fall in the range.
fn dated(c: &Connection, from: NaiveDate, to: NaiveDate) -> Result<Vec<Dated>> {
    let mut out = vec![];
    let within = |d: NaiveDate| d >= from && d <= to;

    let bins = crate::store::get_settings(c)?.notifications.bins;
    let mut day = from;
    while !bins.is_empty() && day <= to && (day - from).num_days() < 800 {
        let names = bins_on(&bins, day);
        if !names.is_empty() {
            out.push(Dated { date: day, kind: "bin", title: format!("Bin day: {}", names.join(", ")), detail: String::new(), member_id: None, link: "/home?tab=bins", warn_days: 0, key: String::new() });
        }
        day += Duration::days(1);
    }

    for b in generic::list(c, "bills", None, "name")? {
        let Some(mut d) = date(&b, "nextDue") else { continue };
        let n = b["everyN"].as_i64().unwrap_or(0);
        let money = b["amount"].as_f64().map(|a| format!("{a:.2}")).unwrap_or_default();
        let detail = [money, if b["autopay"] == true { "paid automatically".into() } else { String::new() }].into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(" · ");
        for _ in 0..400 {
            if d > to {
                break;
            }
            if within(d) {
                out.push(Dated { date: d, kind: "bill", title: format!("Bill: {}", text(&b, "name")), detail: detail.clone(), member_id: None, link: "/bills", warn_days: if b["autopay"] == true { 0 } else { 3 }, key: text(&b, "id") });
            }
            if n <= 0 {
                break;
            }
            d = home::add_interval(d, n, b["everyUnit"].as_str().unwrap_or("months"));
        }
    }

    for e in generic::list(c, "events", None, "date")? {
        let Some(d) = date(&e, "date") else { continue };
        let detail = [text(&e, "time"), text(&e, "notes")].into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(" · ");
        let mut days = vec![];
        if e["yearly"] == true {
            for year in from.year()..=to.year() {
                // 29 February falls on 28 February in other years.
                let day = NaiveDate::from_ymd_opt(year, d.month(), d.day()).or_else(|| NaiveDate::from_ymd_opt(year, d.month(), 28));
                days.extend(day.filter(|x| *x >= d));
            }
        } else {
            days.push(d);
        }
        for day in days.into_iter().filter(|x| within(*x)) {
            let title = if e["kind"] == "birthday" { format!("🎂 {}", text(&e, "title")) } else { text(&e, "title") };
            out.push(Dated { date: day, kind: "event", title, detail: detail.clone(), member_id: e["memberId"].as_str().map(str::to_string), link: "/family?tab=events", warn_days: 0, key: text(&e, "id") });
        }
    }

    for t in generic::list(c, "todos", None, "due")? {
        if let (Some(d), false) = (date(&t, "due"), t["done"] == true) {
            if within(d) {
                out.push(Dated { date: d, kind: "todo", title: text(&t, "text"), detail: String::new(), member_id: t["memberId"].as_str().map(str::to_string), link: "/family", warn_days: 0, key: text(&t, "id") });
            }
        }
    }

    for v in generic::list(c, "vehicles", None, "name")? {
        for (field, what) in [("insuranceUntil", "Insurance ends"), ("inspectionUntil", "Inspection due"), ("serviceDue", "Service due"), ("tyresDue", "Tyres due")] {
            if let Some(d) = date(&v, field).filter(|d| within(*d)) {
                out.push(Dated { date: d, kind: "car", title: format!("{what}: {}", text(&v, "name")), detail: String::new(), member_id: None, link: "/cars", warn_days: 14, key: format!("{}:{field}", text(&v, "id")) });
            }
        }
    }

    let pets = generic::list(c, "pets", None, "name")?;
    for e in generic::list(c, "pet_events", None, "next_due")? {
        if let Some(d) = date(&e, "nextDue").filter(|d| within(*d)) {
            let pet = pets.iter().find(|p| p["id"] == e["petId"]).map(|p| text(p, "name")).unwrap_or_default();
            out.push(Dated { date: d, kind: "pet", title: format!("{pet}: {}", text(&e, "name")), detail: text(&e, "kind"), member_id: None, link: "/cars?tab=pets", warn_days: 7, key: text(&e, "id") });
        }
    }
    Ok(out)
}

pub fn calendar(c: &Connection, from: NaiveDate, to: NaiveDate) -> Result<Vec<CalendarEvent>> {
    Ok(dated(c, from, to)?
        .into_iter()
        .map(|d| CalendarEvent { date: dates::fmt(d.date), kind: d.kind.into(), title: d.title, detail: d.detail, member_id: d.member_id, link: d.link.into(), done: false })
        .collect())
}

/// Reminders for one day: (id, title, body). `bills` and `family` are the two switches in Settings.
pub fn reminders(c: &Connection, day: NaiveDate, bills: bool, family: bool) -> Result<Vec<(String, String, String)>> {
    let mut out = vec![];
    for d in dated(c, day, day + Duration::days(14))? {
        // Bin days have their own reminder, the evening before.
        if d.kind == "bin" {
            continue;
        }
        if (d.kind == "bill") != bills && (d.kind != "bill") != family {
            continue;
        }
        let ahead = (d.date - day).num_days();
        if ahead != 0 && (d.warn_days == 0 || ahead != d.warn_days) {
            continue;
        }
        let when = if ahead == 0 { "today".to_string() } else { format!("on {}", d.date.format("%-d %B")) };
        let title = match d.kind {
            "bill" => "A bill is due 💳",
            "event" => "On the calendar today 🗓️",
            "todo" => "To do today ✅",
            "car" => "For the car 🚗",
            _ => "For your pet 🐾",
        };
        let body = if d.detail.is_empty() { format!("{} · {when}", d.title) } else { format!("{} · {} · {when}", d.title, d.detail) };
        out.push((format!("{}:{}:{}", d.kind, d.key, dates::fmt(day)), title.to_string(), body));
    }
    if family {
        // Food in the pantry that goes off within two days.
        let soon: Vec<String> = crate::extras::list_pantry(c)?
            .into_iter()
            .filter(|p| p.use_by.as_deref().and_then(|d| dates::parse(d).ok()).is_some_and(|d| (d - day).num_days() == 2))
            .map(|p| p.name)
            .collect();
        if !soon.is_empty() {
            out.push((format!("useby:{}", dates::fmt(day)), "Use this food soon 🥫".into(), format!("{} — use by {}.", soon.join(", "), (day + Duration::days(2)).format("%-d %B"))));
        }
    }
    Ok(out)
}

// ---------------- calendar export ----------------

fn ics_text(s: &str) -> String {
    s.replace('\\', "\\\\").replace(';', "\\;").replace(',', "\\,").replace('\n', "\\n").replace('\r', "")
}

/// The family calendar as an iCalendar file, from 30 days back to one year ahead.
pub fn ics(c: &Connection, today: NaiveDate) -> Result<String> {
    let events = crate::extras::calendar(c, &dates::fmt(today - Duration::days(30)), &dates::fmt(today + Duration::days(365)))?;
    let name = crate::store::get_settings(c)?.household_name;
    let stamp = chrono::Utc::now().format("%Y%m%dT%H%M%SZ");
    let mut out = vec![
        "BEGIN:VCALENDAR".to_string(),
        "VERSION:2.0".into(),
        "PRODID:-//Our Homes//Family calendar//EN".into(),
        "CALSCALE:GREGORIAN".into(),
        format!("X-WR-CALNAME:{}", ics_text(if name.is_empty() { "Family calendar" } else { &name })),
    ];
    for (i, e) in events.iter().enumerate() {
        let Ok(d) = dates::parse(&e.date) else { continue };
        // The same event keeps the same UID, so calendar apps update it and do not copy it.
        let uid: u64 = format!("{}{}{}", e.date, e.kind, e.title).bytes().fold(1469598103934665603u64, |h, b| (h ^ b as u64).wrapping_mul(1099511628211));
        out.extend([
            "BEGIN:VEVENT".to_string(),
            format!("UID:{uid:x}-{i}@heygogo"),
            format!("DTSTAMP:{stamp}"),
            format!("DTSTART;VALUE=DATE:{}", d.format("%Y%m%d")),
            format!("DTEND;VALUE=DATE:{}", (d + Duration::days(1)).format("%Y%m%d")),
            format!("SUMMARY:{}", ics_text(&e.title)),
        ]);
        if !e.detail.is_empty() {
            out.push(format!("DESCRIPTION:{}", ics_text(&e.detail)));
        }
        out.push("END:VEVENT".into());
    }
    out.push("END:VCALENDAR".into());
    Ok(out.join("\r\n") + "\r\n")
}

/// A to-do that is ticked records when. A to-do that is new records when it was made.
pub fn save_todo(c: &Connection, mut todo: Value) -> Result<Value> {
    let old = todo["id"].as_str().filter(|s| !s.is_empty()).map(|id| generic::get(c, "todos", id)).transpose()?.flatten();
    if old.is_none() {
        todo["createdAt"] = json!(now());
    }
    if todo.get("done").is_some() {
        let was = old.as_ref().is_some_and(|o| o["done"] == true);
        if todo["done"] == true && !was {
            todo["doneAt"] = json!(now());
        } else if todo["done"] != true {
            todo["doneAt"] = Value::Null;
        }
    }
    generic::save(c, "todos", &todo, "text")
}
