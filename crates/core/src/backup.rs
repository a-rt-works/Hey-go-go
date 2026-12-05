//! Whole-database export and import as JSON. Used for backups and for moving
//! data between devices until live sync arrives.

use crate::db::TABLES;
use anyhow::{bail, Result};
use rusqlite::types::{Value as SqlValue, ValueRef};
use rusqlite::Connection;
use serde_json::{json, Map, Value};

pub fn export(c: &Connection) -> Result<Value> {
    let mut tables = Map::new();
    for t in TABLES {
        let mut stmt = c.prepare(&format!("SELECT * FROM {t}"))?;
        let cols: Vec<String> = stmt.column_names().iter().map(|s| s.to_string()).collect();
        let rows = stmt.query_map([], |r| {
            let mut o = Map::new();
            for (i, name) in cols.iter().enumerate() {
                let v = match r.get_ref(i)? {
                    ValueRef::Null => Value::Null,
                    ValueRef::Integer(n) => json!(n),
                    ValueRef::Real(f) => json!(f),
                    ValueRef::Text(t) => json!(String::from_utf8_lossy(t)),
                    ValueRef::Blob(_) => Value::Null,
                };
                o.insert(name.clone(), v);
            }
            Ok(Value::Object(o))
        })?;
        tables.insert(t.to_string(), Value::Array(rows.collect::<Result<_, _>>()?));
    }
    Ok(json!({ "app": "hey-go-go", "schema": crate::db::SCHEMA_VERSION, "exportedAt": crate::db::now(), "tables": tables }))
}

/// Replace all data with the contents of an export.
pub fn import(c: &mut Connection, data: &Value) -> Result<()> {
    if data["app"] != "hey-go-go" {
        bail!("This file is not a Hey Go Go backup");
    }
    let tables = data["tables"].as_object().cloned().unwrap_or_default();
    let tx = c.transaction()?;
    tx.execute_batch("PRAGMA defer_foreign_keys = ON;")?;
    for t in TABLES.iter().rev() {
        tx.execute(&format!("DELETE FROM {t}"), [])?;
    }
    for t in TABLES {
        let Some(rows) = tables.get(*t).and_then(|v| v.as_array()) else { continue };
        for row in rows {
            let Some(o) = row.as_object() else { continue };
            // Only accept plain column names to keep the SQL safe.
            let cols: Vec<&String> = o.keys().filter(|k| k.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '_')).collect();
            if cols.is_empty() {
                continue;
            }
            let sql = format!(
                "INSERT OR REPLACE INTO {t}({}) VALUES({})",
                cols.iter().map(|c| c.as_str()).collect::<Vec<_>>().join(","),
                (1..=cols.len()).map(|i| format!("?{i}")).collect::<Vec<_>>().join(",")
            );
            let vals: Vec<SqlValue> = cols
                .iter()
                .map(|k| match &o[*k] {
                    Value::Null => SqlValue::Null,
                    Value::Bool(b) => SqlValue::Integer(*b as i64),
                    Value::Number(n) => n.as_i64().map(SqlValue::Integer).unwrap_or_else(|| SqlValue::Real(n.as_f64().unwrap_or(0.0))),
                    Value::String(s) => SqlValue::Text(s.clone()),
                    other => SqlValue::Text(other.to_string()),
                })
                .collect();
            tx.execute(&sql, rusqlite::params_from_iter(vals))?;
        }
    }
    tx.commit()?;
    Ok(())
}
