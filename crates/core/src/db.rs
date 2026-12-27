//! SQLite schema and small helpers.
//!
//! Every row uses a text UUID primary key and an `updated_at` timestamp so that a
//! future sync layer (household server or cloud) can merge rows by last-write-wins.

use anyhow::Result;
use rusqlite::Connection;

pub const SCHEMA_VERSION: i64 = 5;

const SCHEMA_V1: &str = r#"
CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS members (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'adult',
    avatar TEXT NOT NULL DEFAULT '',
    color TEXT NOT NULL DEFAULT '#f97316',
    birth_year INTEGER,
    targets TEXT NOT NULL DEFAULT '{}',
    kb_light REAL NOT NULL DEFAULT 8,
    kb_medium REAL NOT NULL DEFAULT 12,
    kb_heavy REAL NOT NULL DEFAULT 16,
    sort_order INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS recipes (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    source_url TEXT NOT NULL DEFAULT '',
    image_url TEXT NOT NULL DEFAULT '',
    servings REAL NOT NULL DEFAULT 4,
    prep_minutes INTEGER,
    cook_minutes INTEGER,
    ingredients TEXT NOT NULL DEFAULT '[]',
    steps TEXT NOT NULL DEFAULT '[]',
    tags TEXT NOT NULL DEFAULT '[]',
    nutrition TEXT NOT NULL DEFAULT '{}',
    kid_friendly INTEGER NOT NULL DEFAULT 0,
    favorite INTEGER NOT NULL DEFAULT 0,
    rating INTEGER,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS meal_plan (
    id TEXT PRIMARY KEY,
    date TEXT NOT NULL,
    slot TEXT NOT NULL,
    recipe_id TEXT REFERENCES recipes(id) ON DELETE SET NULL,
    title TEXT NOT NULL DEFAULT '',
    servings REAL NOT NULL DEFAULT 4,
    member_ids TEXT NOT NULL DEFAULT '[]',
    notes TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_meal_plan_date ON meal_plan(date);

CREATE TABLE IF NOT EXISTS shopping_items (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    qty TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'Other',
    checked INTEGER NOT NULL DEFAULT 0,
    source TEXT NOT NULL DEFAULT 'manual',
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS food_log (
    id TEXT PRIMARY KEY,
    member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    slot TEXT NOT NULL DEFAULT 'snack',
    recipe_id TEXT REFERENCES recipes(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    servings REAL NOT NULL DEFAULT 1,
    calories REAL NOT NULL DEFAULT 0,
    protein REAL NOT NULL DEFAULT 0,
    carbs REAL NOT NULL DEFAULT 0,
    fat REAL NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_food_log_member_date ON food_log(member_id, date);

CREATE TABLE IF NOT EXISTS body_metrics (
    id TEXT PRIMARY KEY,
    member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    weight_kg REAL NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS exercises (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    equipment TEXT NOT NULL,
    primary_muscle TEXT NOT NULL DEFAULT '',
    secondary TEXT NOT NULL DEFAULT '[]',
    difficulty TEXT NOT NULL DEFAULT 'beginner',
    set_type TEXT NOT NULL DEFAULT 'reps',
    description TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    default_reps INTEGER,
    default_seconds INTEGER,
    default_rest INTEGER,
    tags TEXT NOT NULL DEFAULT '[]',
    kid_friendly INTEGER NOT NULL DEFAULT 0,
    custom INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS workouts (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    focus TEXT NOT NULL DEFAULT 'mixed',
    level TEXT NOT NULL DEFAULT 'beginner',
    est_minutes INTEGER NOT NULL DEFAULT 30,
    kid_friendly INTEGER NOT NULL DEFAULT 0,
    blocks TEXT NOT NULL DEFAULT '[]',
    builtin INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS schedule (
    id TEXT PRIMARY KEY,
    member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    workout_id TEXT NOT NULL REFERENCES workouts(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'planned',
    notes TEXT NOT NULL DEFAULT '',
    log_id TEXT,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_schedule_member_date ON schedule(member_id, date);

CREATE TABLE IF NOT EXISTS workout_logs (
    id TEXT PRIMARY KEY,
    member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    workout_id TEXT REFERENCES workouts(id) ON DELETE SET NULL,
    schedule_id TEXT,
    workout_name TEXT NOT NULL DEFAULT '',
    date TEXT NOT NULL,
    duration_sec INTEGER NOT NULL DEFAULT 0,
    rpe INTEGER,
    notes TEXT NOT NULL DEFAULT '',
    sets TEXT NOT NULL DEFAULT '[]',
    volume_kg REAL NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_workout_logs_member_date ON workout_logs(member_id, date);
"#;

/// Home: appliances with their receipts and warranties, maintenance tasks, chores and points.
const SCHEMA_V3: &str = r#"
CREATE TABLE IF NOT EXISTS appliances (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'Other',
    brand TEXT NOT NULL DEFAULT '',
    model TEXT NOT NULL DEFAULT '',
    serial TEXT NOT NULL DEFAULT '',
    location TEXT NOT NULL DEFAULT '',
    fuel TEXT NOT NULL DEFAULT 'electric',
    purchase_date TEXT,
    price REAL,
    vendor TEXT NOT NULL DEFAULT '',
    warranty_until TEXT,
    notes TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
);

-- Files are stored as base64 text, so the JSON backup carries them too.
CREATE TABLE IF NOT EXISTS documents (
    id TEXT PRIMARY KEY,
    appliance_id TEXT NOT NULL REFERENCES appliances(id) ON DELETE CASCADE,
    kind TEXT NOT NULL DEFAULT 'receipt',
    name TEXT NOT NULL DEFAULT '',
    mime TEXT NOT NULL DEFAULT '',
    size INTEGER NOT NULL DEFAULT 0,
    data TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_documents_appliance ON documents(appliance_id);

CREATE TABLE IF NOT EXISTS maintenance_tasks (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'General',
    notes TEXT NOT NULL DEFAULT '',
    every_n INTEGER NOT NULL DEFAULT 0,
    every_unit TEXT NOT NULL DEFAULT 'months',
    next_due TEXT,
    last_done TEXT,
    member_id TEXT REFERENCES members(id) ON DELETE SET NULL,
    appliance_id TEXT REFERENCES appliances(id) ON DELETE SET NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS maintenance_log (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL REFERENCES maintenance_tasks(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    member_id TEXT REFERENCES members(id) ON DELETE SET NULL,
    notes TEXT NOT NULL DEFAULT '',
    cost REAL,
    prev_due TEXT,
    prev_done TEXT,
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_maintenance_log_task ON maintenance_log(task_id, date);

CREATE TABLE IF NOT EXISTS chores (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    emoji TEXT NOT NULL DEFAULT '',
    points INTEGER NOT NULL DEFAULT 5,
    frequency TEXT NOT NULL DEFAULT 'daily',
    member_ids TEXT NOT NULL DEFAULT '[]',
    active INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rewards (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    emoji TEXT NOT NULL DEFAULT '',
    cost INTEGER NOT NULL DEFAULT 50,
    active INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL
);

-- One ledger for points earned and spent. A balance is the sum of approved rows.
CREATE TABLE IF NOT EXISTS points (
    id TEXT PRIMARY KEY,
    member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'chore',
    ref_id TEXT,
    description TEXT NOT NULL DEFAULT '',
    points INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'approved',
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_points_member_date ON points(member_id, date);
"#;

/// Service providers, household papers, utility bills, the pantry and the change log for sync.
const SCHEMA_V4: &str = r#"
CREATE TABLE IF NOT EXISTS providers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    trade TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    website TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
);

-- Insurance policies, inspection reports, paint colours and other papers. A file is optional.
CREATE TABLE IF NOT EXISTS papers (
    id TEXT PRIMARY KEY,
    category TEXT NOT NULL DEFAULT 'Other',
    name TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    expires_on TEXT,
    file_name TEXT NOT NULL DEFAULT '',
    mime TEXT NOT NULL DEFAULT '',
    size INTEGER NOT NULL DEFAULT 0,
    data TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- One meter reading or one bill. `reading` is the number on the meter; `usage` is the amount used.
CREATE TABLE IF NOT EXISTS utility_entries (
    id TEXT PRIMARY KEY,
    utility TEXT NOT NULL DEFAULT 'electricity',
    date TEXT NOT NULL,
    reading REAL,
    usage REAL,
    cost REAL,
    notes TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_utility_entries ON utility_entries(utility, date);

CREATE TABLE IF NOT EXISTS pantry_items (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    qty TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'Other',
    updated_at TEXT NOT NULL
);

-- The newest change to each row, in order. Devices use it to exchange changes.
CREATE TABLE IF NOT EXISTS sync_log (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    tbl TEXT NOT NULL,
    id TEXT NOT NULL,
    op TEXT NOT NULL,
    at TEXT NOT NULL,
    UNIQUE(tbl, id)
);
"#;

/// Columns added to existing tables in version 4.
const SCHEMA_V5: &str = r#"
-- Settings that every device of the household shares. Sync carries these rows.
CREATE TABLE IF NOT EXISTS shared_settings (id TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS bills (
  id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT 'Other', amount REAL,
  every_n INTEGER NOT NULL DEFAULT 1, every_unit TEXT NOT NULL DEFAULT 'months', next_due TEXT, autopay BOOL NOT NULL DEFAULT 0,
  provider_id TEXT, notes TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS bill_log (
  id TEXT PRIMARY KEY, bill_id TEXT NOT NULL REFERENCES bills(id) ON DELETE CASCADE, date TEXT NOT NULL DEFAULT '', amount REAL,
  prev_due TEXT, updated_at TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'planned', room TEXT NOT NULL DEFAULT '',
  started TEXT, finished TEXT, cost REAL, provider_id TEXT, notes TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS vehicles (
  id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', emoji TEXT NOT NULL DEFAULT '🚗', make TEXT NOT NULL DEFAULT '', model TEXT NOT NULL DEFAULT '',
  year INTEGER, plate TEXT NOT NULL DEFAULT '', odometer REAL, insurance_until TEXT, inspection_until TEXT, service_due TEXT, tyres_due TEXT,
  notes TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS pets (
  id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', emoji TEXT NOT NULL DEFAULT '🐶', species TEXT NOT NULL DEFAULT '', birthday TEXT,
  food TEXT NOT NULL DEFAULT '', provider_id TEXT, notes TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS pet_events (
  id TEXT PRIMARY KEY, pet_id TEXT NOT NULL REFERENCES pets(id) ON DELETE CASCADE, kind TEXT NOT NULL DEFAULT 'vet', name TEXT NOT NULL DEFAULT '',
  date TEXT, next_due TEXT, notes TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS todos (
  id TEXT PRIMARY KEY, text TEXT NOT NULL DEFAULT '', member_id TEXT, due TEXT, done BOOL NOT NULL DEFAULT 0, done_at TEXT,
  created_at TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT '', date TEXT NOT NULL DEFAULT '', time TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL DEFAULT 'other',
  yearly BOOL NOT NULL DEFAULT 0, member_id TEXT, notes TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS info_sheets (id TEXT PRIMARY KEY, data TEXT NOT NULL DEFAULT '{}', updated_at TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS reading_log (
  id TEXT PRIMARY KEY, member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE, date TEXT NOT NULL DEFAULT '', minutes INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', emoji TEXT NOT NULL DEFAULT '⭐', points INTEGER NOT NULL DEFAULT 10, claimed_by TEXT,
  status TEXT NOT NULL DEFAULT 'open', updated_at TEXT NOT NULL DEFAULT '');
"#;

const COLUMNS_V5: &[(&str, &str, &str)] = &[("papers", "project_id", "TEXT"), ("pantry_items", "use_by", "TEXT")];

/// Tables that joined sync in version 5.
const SYNC_TABLES_V5: &[&str] = &["shared_settings", "bills", "bill_log", "projects", "vehicles", "pets", "pet_events", "todos", "events", "info_sheets", "reading_log", "jobs"];

const COLUMNS_V4: &[(&str, &str, &str)] = &[
    ("appliances", "provider_id", "TEXT"),
    ("appliances", "replace_cost", "REAL"),
    ("maintenance_tasks", "provider_id", "TEXT"),
    ("chores", "audience", "TEXT NOT NULL DEFAULT 'children'"),
    ("chores", "rotate", "INTEGER NOT NULL DEFAULT 0"),
    ("chores", "needs_photo", "INTEGER NOT NULL DEFAULT 0"),
    ("points", "photo", "TEXT"),
];

/// Tables that devices exchange. Settings stay on each device, and built-in exercises come with the app.
pub const SYNC_TABLES: &[&str] = &[
    "members", "recipes", "meal_plan", "shopping_items", "food_log", "body_metrics", "workouts", "schedule", "workout_logs",
    "appliances", "documents", "providers", "maintenance_tasks", "maintenance_log", "chores", "rewards", "points",
    "papers", "utility_entries", "pantry_items",
    "shared_settings", "bills", "bill_log", "projects", "vehicles", "pets", "pet_events", "todos", "events", "info_sheets", "reading_log", "jobs",
];

fn add_column(conn: &Connection, table: &str, column: &str, decl: &str) -> Result<()> {
    let has: bool = conn.prepare(&format!("SELECT 1 FROM pragma_table_info('{table}') WHERE name = ?1"))?.exists([column])?;
    if !has {
        conn.execute_batch(&format!("ALTER TABLE {table} ADD COLUMN {column} {decl};"))?;
    }
    Ok(())
}

/// Triggers that write every insert, update and delete into `sync_log`.
fn sync_triggers(conn: &Connection) -> Result<()> {
    for t in SYNC_TABLES {
        // Built-in workouts are rewritten each time the app starts, so they stay out of the log.
        let when = if *t == "workouts" { "WHEN NEW.builtin = 0" } else { "" };
        // Delete then insert: a trigger takes the conflict rule of the statement that fired it,
        // so "INSERT OR REPLACE" is not reliable here.
        let log = |id: &str, op: &str, at: &str| {
            format!("DELETE FROM sync_log WHERE tbl = '{t}' AND id = {id}; INSERT INTO sync_log(tbl, id, op, at) VALUES('{t}', {id}, '{op}', {at});")
        };
        conn.execute_batch(&format!(
            "CREATE TRIGGER IF NOT EXISTS sync_{t}_i AFTER INSERT ON {t} {when} BEGIN {} END;
             CREATE TRIGGER IF NOT EXISTS sync_{t}_u AFTER UPDATE ON {t} {when} BEGIN {} END;
             CREATE TRIGGER IF NOT EXISTS sync_{t}_d AFTER DELETE ON {t} BEGIN {} END;",
            log("NEW.id", "U", "NEW.updated_at"),
            log("NEW.id", "U", "NEW.updated_at"),
            log("OLD.id", "D", "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"),
        ))?;
    }
    Ok(())
}

/// Tables in dependency order. Used by export and import.
pub const TABLES: &[&str] = &[
    "settings",
    "members",
    "recipes",
    "meal_plan",
    "shopping_items",
    "food_log",
    "body_metrics",
    "exercises",
    "workouts",
    "schedule",
    "workout_logs",
    "providers",
    "appliances",
    "documents",
    "maintenance_tasks",
    "maintenance_log",
    "chores",
    "rewards",
    "points",
    "papers",
    "utility_entries",
    "pantry_items",
    "shared_settings",
    "bills",
    "bill_log",
    "projects",
    "vehicles",
    "pets",
    "pet_events",
    "todos",
    "events",
    "info_sheets",
    "reading_log",
    "jobs",
];

pub fn open(path: &std::path::Path) -> Result<Connection> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let conn = Connection::open(path)?;
    configure(&conn)?;
    Ok(conn)
}

pub fn open_in_memory() -> Result<Connection> {
    let conn = Connection::open_in_memory()?;
    configure(&conn)?;
    Ok(conn)
}

fn configure(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        "PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;",
    )?;
    migrate(conn)
}

fn migrate(conn: &Connection) -> Result<()> {
    let version: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    if version < 1 {
        conn.execute_batch(SCHEMA_V1)?;
    }
    if version < 2 {
        // Workouts now belong to a sport: kettlebell or cycling.
        let has: bool = conn
            .prepare("SELECT 1 FROM pragma_table_info('workouts') WHERE name = 'sport'")?
            .exists([])?;
        if !has {
            conn.execute_batch("ALTER TABLE workouts ADD COLUMN sport TEXT NOT NULL DEFAULT 'kettlebell';")?;
        }
    }
    if version < 3 {
        conn.execute_batch(SCHEMA_V3)?;
    }
    if version < 4 {
        conn.execute_batch(SCHEMA_V4)?;
        for (table, column, decl) in COLUMNS_V4 {
            add_column(conn, table, column, decl)?;
        }
        // Rows that existed before the log did.
        for t in SYNC_TABLES.iter().filter(|t| !SYNC_TABLES_V5.contains(t)) {
            let skip = if *t == "workouts" { "WHERE builtin = 0" } else { "" };
            conn.execute_batch(&format!("INSERT OR IGNORE INTO sync_log(tbl, id, op, at) SELECT '{t}', id, 'U', updated_at FROM {t} {skip};"))?;
        }
    }
    if version < 5 {
        conn.execute_batch(SCHEMA_V5)?;
        for (table, column, decl) in COLUMNS_V5 {
            add_column(conn, table, column, decl)?;
        }
        sync_triggers(conn)?;
        // The household's settings move to the shared table. The parent PIN is stored scrambled from now on.
        crate::store::share_settings(conn)?;
    }
    if version < SCHEMA_VERSION {
        conn.execute_batch(&format!("PRAGMA user_version = {SCHEMA_VERSION}"))?;
    }
    Ok(())
}

pub fn now() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

pub fn new_id() -> String {
    uuid::Uuid::new_v4().to_string()
}

/// Parse a JSON text column, falling back to the type's default on bad data.
pub fn from_json<T: serde::de::DeserializeOwned + Default>(s: &str) -> T {
    serde_json::from_str(s).unwrap_or_default()
}

pub fn to_json<T: serde::Serialize>(v: &T) -> String {
    serde_json::to_string(v).unwrap_or_else(|_| "null".into())
}
