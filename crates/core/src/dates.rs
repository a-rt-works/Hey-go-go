//! Date helpers. Dates are stored as "YYYY-MM-DD" text.

use anyhow::{Context, Result};
use chrono::{Datelike, Duration, Local, NaiveDate};

pub fn parse(s: &str) -> Result<NaiveDate> {
    NaiveDate::parse_from_str(s.trim(), "%Y-%m-%d").with_context(|| format!("Invalid date: {s}"))
}

pub fn fmt(d: NaiveDate) -> String {
    d.format("%Y-%m-%d").to_string()
}

pub fn today() -> NaiveDate {
    Local::now().date_naive()
}

pub fn add_days(s: &str, n: i64) -> Result<String> {
    Ok(fmt(parse(s)? + Duration::days(n)))
}

/// Monday of the week containing `d`.
pub fn week_start(d: NaiveDate) -> NaiveDate {
    d - Duration::days(d.weekday().num_days_from_monday() as i64)
}
