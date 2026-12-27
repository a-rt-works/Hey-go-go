//! Exchange of changes between two databases, such as a phone and the household server.
//!
//! Each database logs the newest change to every row in `sync_log`. A device sends the
//! changes after the last position it sent, and asks for the changes after the last
//! position it received. When both sides changed the same row, the newer change wins.

use crate::db::SYNC_TABLES;
use anyhow::{bail, Result};
use rusqlite::types::{Value as SqlValue, ValueRef};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Map, Value};

/// A random name for this database, so a device notices when the server was replaced.
pub fn database_id(c: &Connection) -> Result<String> {
    if let Some(id) = c.query_row("SELECT value FROM settings WHERE key = 'database_id'", [], |r| r.get(0)).optional()? {
        return Ok(id);
    }
    let id = crate::db::new_id();
    c.execute("INSERT INTO settings(key, value) VALUES('database_id', ?1)", [&id])?;
    Ok(id)
}

fn row_json(c: &Connection, table: &str, id: &str) -> Result<Option<Value>> {
    let mut stmt = c.prepare(&format!("SELECT * FROM {table} WHERE id = ?1"))?;
    let cols: Vec<String> = stmt.column_names().iter().map(|s| s.to_string()).collect();
    let row = stmt
        .query_row([id], |r| {
            let mut o = Map::new();
            for (i, name) in cols.iter().enumerate() {
                let v = match r.get_ref(i)? {
                    ValueRef::Null | ValueRef::Blob(_) => Value::Null,
                    ValueRef::Integer(n) => json!(n),
                    ValueRef::Real(f) => json!(f),
                    ValueRef::Text(t) => json!(String::from_utf8_lossy(t)),
                };
                o.insert(name.clone(), v);
            }
            Ok(Value::Object(o))
        })
        .optional()?;
    Ok(row)
}

/// Changes logged after position `after`. `limit` keeps one answer to a sensible size.
pub fn changes(c: &Connection, after: i64, limit: i64) -> Result<Value> {
    let mut stmt = c.prepare("SELECT seq, tbl, id, op, at FROM sync_log WHERE seq > ?1 ORDER BY seq LIMIT ?2")?;
    let log: Vec<(i64, String, String, String, String)> =
        stmt.query_map(params![after, limit], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))?.collect::<Result<_, _>>()?;
    let mut list = vec![];
    let mut seq = after;
    for (s, tbl, id, op, at) in log {
        seq = s;
        if !SYNC_TABLES.contains(&tbl.as_str()) {
            continue;
        }
        if op == "D" {
            list.push(json!({ "tbl": tbl, "id": id, "op": "D", "at": at }));
        } else if let Some(row) = row_json(c, &tbl, &id)? {
            list.push(json!({ "tbl": tbl, "id": id, "op": "U", "at": at, "row": row }));
        }
    }
    let last: i64 = c.query_row("SELECT COALESCE(MAX(seq), 0) FROM sync_log", [], |r| r.get(0))?;
    Ok(json!({ "databaseId": database_id(c)?, "seq": seq, "more": seq < last, "changes": list }))
}

fn sql_value(v: &Value) -> SqlValue {
    match v {
        Value::Null => SqlValue::Null,
        Value::Bool(b) => SqlValue::Integer(*b as i64),
        Value::Number(n) => n.as_i64().map(SqlValue::Integer).unwrap_or_else(|| SqlValue::Real(n.as_f64().unwrap_or(0.0))),
        Value::String(s) => SqlValue::Text(s.clone()),
        other => SqlValue::Text(other.to_string()),
    }
}

/// Merge changes from another database. Returns how many rows changed here.
pub fn apply(c: &Connection, list: &[Value]) -> Result<usize> {
    // Rows can arrive before the rows they point to, so the checks wait until the end.
    c.execute_batch("PRAGMA foreign_keys = OFF;")?;
    let result = apply_inner(c, list);
    c.execute_batch("PRAGMA foreign_keys = ON;")?;
    result
}

fn apply_inner(c: &Connection, list: &[Value]) -> Result<usize> {
    let tx = c.unchecked_transaction()?;
    let mut changed = 0;
    for ch in list {
        let (Some(tbl), Some(id), Some(at)) = (ch["tbl"].as_str(), ch["id"].as_str(), ch["at"].as_str()) else { bail!("A change is missing its table, id or time") };
        if !SYNC_TABLES.contains(&tbl) {
            bail!("The other device sent a table this version does not know: {tbl}. Update the app on both sides.");
        }
        let local: Option<String> = tx.query_row(&format!("SELECT updated_at FROM {tbl} WHERE id = ?1"), [id], |r| r.get(0)).optional()?;
        let logged: Option<(String, String)> =
            tx.query_row("SELECT op, at FROM sync_log WHERE tbl = ?1 AND id = ?2", [tbl, id], |r| Ok((r.get(0)?, r.get(1)?))).optional()?;

        if ch["op"] == "D" {
            match local {
                // The row changed here after the other side deleted it, so the row stays.
                Some(mine) if mine.as_str() > at => {}
                Some(_) => {
                    tx.execute(&format!("DELETE FROM {tbl} WHERE id = ?1"), [id])?;
                    tx.execute("UPDATE sync_log SET at = ?1 WHERE tbl = ?2 AND id = ?3", params![at, tbl, id])?;
                    changed += 1;
                }
                // Remember the delete, so an older copy of the row cannot come back later.
                None if logged.is_none() => {
                    tx.execute("INSERT INTO sync_log(tbl, id, op, at) VALUES(?1, ?2, 'D', ?3)", params![tbl, id, at])?;
                }
                None => {}
            }
            continue;
        }

        let Some(row) = ch["row"].as_object() else { continue };
        let theirs = row.get("updated_at").and_then(|v| v.as_str()).unwrap_or(at);
        if local.as_deref().is_some_and(|mine| mine >= theirs) {
            continue;
        }
        if local.is_none() && logged.as_ref().is_some_and(|(op, when)| op == "D" && when.as_str() >= theirs) {
            continue;
        }
        // Keep only the columns this version has, with plain names, to keep the SQL safe.
        let mut stmt = tx.prepare(&format!("SELECT name FROM pragma_table_info('{tbl}')"))?;
        let known: Vec<String> = stmt.query_map([], |r| r.get(0))?.collect::<Result<_, _>>()?;
        let cols: Vec<&String> = row.keys().filter(|k| known.contains(k)).collect();
        if !cols.iter().any(|k| k.as_str() == "id") {
            continue;
        }
        let names = cols.iter().map(|k| k.as_str()).collect::<Vec<_>>();
        let sql = format!(
            "INSERT INTO {tbl}({}) VALUES({}) ON CONFLICT(id) DO UPDATE SET {}",
            names.join(","),
            (1..=names.len()).map(|i| format!("?{i}")).collect::<Vec<_>>().join(","),
            names.iter().filter(|k| **k != "id").map(|k| format!("{k}=excluded.{k}")).collect::<Vec<_>>().join(",")
        );
        tx.execute(&sql, rusqlite::params_from_iter(cols.iter().map(|k| sql_value(&row[*k]))))?;
        changed += 1;
    }
    tx.commit()?;
    Ok(changed)
}
