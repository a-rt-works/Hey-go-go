//! Plain rows for the simple lists: bills, cars, pets, to-dos and so on.
//! Each row travels as JSON with camelCase names. The table decides the columns.

use crate::db::{new_id, now};
use anyhow::{anyhow, bail, Result};
use rusqlite::types::{Value as SqlValue, ValueRef};
use rusqlite::{Connection, OptionalExtension};
use serde_json::{json, Map, Value};

/// The tables this module may touch. Names never come from outside.
pub const TABLES: &[&str] = &["bills", "bill_log", "projects", "vehicles", "pets", "pet_events", "todos", "events", "info_sheets", "reading_log", "jobs"];

fn camel(s: &str) -> String {
    let mut out = String::new();
    let mut up = false;
    for ch in s.chars() {
        if ch == '_' {
            up = true;
        } else if up {
            out.extend(ch.to_uppercase());
            up = false;
        } else {
            out.push(ch);
        }
    }
    out
}

struct Col {
    name: String,
    bool: bool,
    nullable: bool,
}

fn columns(c: &Connection, table: &str) -> Result<Vec<Col>> {
    if !TABLES.contains(&table) {
        bail!("Unknown list: {table}");
    }
    let mut stmt = c.prepare(&format!("SELECT name, type, \"notnull\" FROM pragma_table_info('{table}')"))?;
    let cols = stmt
        .query_map([], |r| Ok(Col { name: r.get(0)?, bool: r.get::<_, String>(1)? == "BOOL", nullable: r.get::<_, i64>(2)? == 0 }))?
        .collect::<Result<_, _>>()?;
    Ok(cols)
}

fn read(cols: &[Col], r: &rusqlite::Row) -> rusqlite::Result<Value> {
    let mut o = Map::new();
    for (i, col) in cols.iter().enumerate() {
        let v = match r.get_ref(i)? {
            ValueRef::Null | ValueRef::Blob(_) => Value::Null,
            ValueRef::Integer(n) if col.bool => json!(n != 0),
            ValueRef::Integer(n) => json!(n),
            ValueRef::Real(f) => json!(f),
            ValueRef::Text(t) => json!(String::from_utf8_lossy(t)),
        };
        o.insert(camel(&col.name), v);
    }
    Ok(Value::Object(o))
}

/// Rows of a table. `filter` is one column that must equal a value. `order` is fixed text from the caller.
pub fn list(c: &Connection, table: &str, filter: Option<(&str, &str)>, order: &str) -> Result<Vec<Value>> {
    let cols = columns(c, table)?;
    let names = cols.iter().map(|c| c.name.as_str()).collect::<Vec<_>>().join(",");
    let rows = match filter {
        Some((col, value)) if cols.iter().any(|c| c.name == col) => {
            let mut stmt = c.prepare(&format!("SELECT {names} FROM {table} WHERE {col} = ?1 ORDER BY {order}"))?;
            let rows = stmt.query_map([value], |r| read(&cols, r))?.collect::<Result<_, _>>()?;
            rows
        }
        _ => {
            let mut stmt = c.prepare(&format!("SELECT {names} FROM {table} ORDER BY {order}"))?;
            let rows = stmt.query_map([], |r| read(&cols, r))?.collect::<Result<_, _>>()?;
            rows
        }
    };
    Ok(rows)
}

pub fn get(c: &Connection, table: &str, id: &str) -> Result<Option<Value>> {
    let cols = columns(c, table)?;
    let names = cols.iter().map(|c| c.name.as_str()).collect::<Vec<_>>().join(",");
    Ok(c.query_row(&format!("SELECT {names} FROM {table} WHERE id = ?1"), [id], |r| read(&cols, r)).optional()?)
}

pub fn need(c: &Connection, table: &str, id: &str) -> Result<Value> {
    get(c, table, id)?.ok_or_else(|| anyhow!("This entry no longer exists"))
}

/// Add or change a row. `required` names a field that must hold text. Fields the caller leaves out keep their value.
pub fn save(c: &Connection, table: &str, row: &Value, required: &str) -> Result<Value> {
    let cols = columns(c, table)?;
    let obj = row.as_object().ok_or_else(|| anyhow!("Nothing to save"))?;
    let id = obj.get("id").and_then(|v| v.as_str()).filter(|s| !s.is_empty()).map(str::to_string).unwrap_or_else(new_id);
    let is_new = get(c, table, &id)?.is_none();
    if !required.is_empty() {
        let text = obj.get(required).and_then(|v| v.as_str()).map(str::trim).unwrap_or_default();
        if text.is_empty() && (is_new || obj.contains_key(required)) {
            bail!("Give it a name");
        }
    }
    let mut names = vec!["id".to_string(), "updated_at".to_string()];
    let mut values = vec![SqlValue::Text(id.clone()), SqlValue::Text(now())];
    for col in cols.iter().filter(|c| c.name != "id" && c.name != "updated_at") {
        let Some(v) = obj.get(&camel(&col.name)) else { continue };
        let v = match v {
            Value::Null if col.nullable => SqlValue::Null,
            Value::Null => continue,
            Value::String(s) if s.trim().is_empty() && col.nullable => SqlValue::Null,
            Value::String(s) => SqlValue::Text(s.trim().to_string()),
            Value::Bool(b) => SqlValue::Integer(*b as i64),
            Value::Number(n) => n.as_i64().map(SqlValue::Integer).unwrap_or_else(|| SqlValue::Real(n.as_f64().unwrap_or(0.0))),
            other => SqlValue::Text(other.to_string()),
        };
        names.push(col.name.clone());
        values.push(v);
    }
    let sql = format!(
        "INSERT INTO {table}({}) VALUES({}) ON CONFLICT(id) DO UPDATE SET {}",
        names.join(","),
        (1..=names.len()).map(|i| format!("?{i}")).collect::<Vec<_>>().join(","),
        names.iter().skip(1).map(|k| format!("{k}=excluded.{k}")).collect::<Vec<_>>().join(",")
    );
    c.execute(&sql, rusqlite::params_from_iter(values))?;
    need(c, table, &id)
}

pub fn delete(c: &Connection, table: &str, id: &str) -> Result<()> {
    columns(c, table)?;
    c.execute(&format!("DELETE FROM {table} WHERE id = ?1"), [id])?;
    Ok(())
}
