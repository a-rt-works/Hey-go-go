//! SQLite schema and small helpers.
//!
//! Every row uses a text UUID primary key and an `updated_at` timestamp so that a
//! future sync layer (household server or cloud) can merge rows by last-write-wins.

use anyhow::Result;
use rusqlite::Connection;

pub const SCHEMA_VERSION: i64 = 3;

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
    "appliances",
    "documents",
    "maintenance_tasks",
    "maintenance_log",
    "chores",
    "rewards",
    "points",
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
