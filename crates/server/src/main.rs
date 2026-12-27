//! Our Homes household server.
//!
//! Runs the same core as the desktop app, but over HTTP, so phones, tablets and other
//! computers on the home network (or a small cloud VM) can share one database.
//!
//! Usage: hgg-server [--db PATH] [--port 8787] [--ui DIR] [--password WORDS] [--offers FILE]
//!   The password can also come from the HGG_PASSWORD environment variable.
//!   With a password, every /api call must send "Authorization: Bearer <password>".
//!   POST /api/<command>   JSON body = command arguments
//!   GET  /                the web UI (when --ui points at the built `ui/dist`)

use axum::{
    extract::{DefaultBodyLimit, Path, Query, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use hgg_core::App;
use serde_json::{json, Value};
use std::{net::SocketAddr, path::PathBuf, sync::Arc};
use tower_http::{cors::CorsLayer, services::ServeDir};

struct Opts {
    db: PathBuf,
    port: u16,
    ui: Option<PathBuf>,
    password: Option<String>,
    offers: Option<PathBuf>,
}

struct Shared {
    app: App,
    password: Option<String>,
    /// A public list of sponsored offers that this server hands out, and the file with the tap counts.
    offers: Option<PathBuf>,
    taps: std::sync::Mutex<()>,
}

/// Compare two texts in the same time whatever they hold, so timing does not leak the password.
fn same(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

fn parse_args() -> Opts {
    let password = std::env::var("HGG_PASSWORD").ok().filter(|p| !p.is_empty());
    let mut opts = Opts { db: PathBuf::from("hey-go-go.db"), port: 8787, ui: None, password, offers: None };
    let mut args = std::env::args().skip(1);
    while let Some(a) = args.next() {
        match a.as_str() {
            "--db" => opts.db = args.next().map(PathBuf::from).unwrap_or(opts.db),
            "--port" => opts.port = args.next().and_then(|p| p.parse().ok()).unwrap_or(opts.port),
            "--ui" => opts.ui = args.next().map(PathBuf::from),
            "--offers" => opts.offers = args.next().map(PathBuf::from),
            "--password" => opts.password = args.next().filter(|p| !p.is_empty()),
            "-h" | "--help" => {
                println!("hgg-server [--db PATH] [--port 8787] [--ui DIR] [--password WORDS] [--offers FILE]");
                std::process::exit(0);
            }
            other => eprintln!("Ignoring unknown argument: {other}"),
        }
    }
    if opts.ui.is_none() {
        let default = PathBuf::from("ui/dist");
        if default.join("index.html").exists() {
            opts.ui = Some(default);
        }
    }
    opts
}

async fn api(State(shared): State<Arc<Shared>>, Path(cmd): Path<String>, headers: HeaderMap, body: Option<Json<Value>>) -> Response {
    if let Some(password) = &shared.password {
        let sent = headers.get("authorization").and_then(|v| v.to_str().ok()).and_then(|v| v.strip_prefix("Bearer ")).unwrap_or_default();
        if !same(sent, password) {
            return (StatusCode::UNAUTHORIZED, Json(json!({ "error": "This household server needs its password." }))).into_response();
        }
    }
    let app = &shared.app;
    let args = body.map(|Json(v)| v).unwrap_or_else(|| json!({}));
    match app.dispatch(&cmd, args).await {
        Ok(v) => Json(v).into_response(),
        Err(e) => (StatusCode::BAD_REQUEST, Json(json!({ "error": format!("{e:#}") }))).into_response(),
    }
}

/// The family calendar for calendar apps. A calendar app cannot send a header, so the password goes in the address.
async fn calendar(State(shared): State<Arc<Shared>>, Query(q): Query<std::collections::HashMap<String, String>>) -> Response {
    if let Some(password) = &shared.password {
        if !same(q.get("key").map(String::as_str).unwrap_or_default(), password) {
            return StatusCode::UNAUTHORIZED.into_response();
        }
    }
    match shared.app.dispatch("calendar.ics", json!({})).await {
        Ok(v) => ([("content-type", "text/calendar; charset=utf-8")], v["ics"].as_str().unwrap_or_default().to_string()).into_response(),
        Err(_) => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}

/// The public offer list. It is the same for everyone, and it needs no password.
async fn offers(State(shared): State<Arc<Shared>>) -> Response {
    match shared.offers.as_ref().and_then(|p| std::fs::read_to_string(p).ok()) {
        Some(text) => ([("content-type", "application/json"), ("cache-control", "public, max-age=3600")], text).into_response(),
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

fn taps_path(offers: &std::path::Path) -> PathBuf {
    offers.with_extension("taps.json")
}

/// Count one tap on an offer. The server stores a total for each offer id and nothing about the sender.
async fn offer_tap(State(shared): State<Arc<Shared>>, Json(body): Json<Value>) -> Response {
    let (Some(path), Some(id)) = (shared.offers.as_ref(), body["id"].as_str().filter(|i| !i.is_empty() && i.len() <= 80)) else { return StatusCode::NOT_FOUND.into_response() };
    let known = std::fs::read_to_string(path).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok());
    if !known.is_some_and(|v| v["offers"].as_array().is_some_and(|a| a.iter().any(|o| o["id"] == id))) {
        return StatusCode::NOT_FOUND.into_response();
    }
    let _guard = shared.taps.lock().unwrap_or_else(|e| e.into_inner());
    let file = taps_path(path);
    let mut counts: Value = std::fs::read_to_string(&file).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_else(|| json!({}));
    counts[id] = json!(counts[id].as_u64().unwrap_or(0) + 1);
    let _ = std::fs::write(&file, counts.to_string());
    StatusCode::NO_CONTENT.into_response()
}

async fn offer_taps(State(shared): State<Arc<Shared>>) -> Response {
    let counts = shared.offers.as_ref().and_then(|p| std::fs::read_to_string(taps_path(p)).ok()).and_then(|t| serde_json::from_str::<Value>(&t).ok());
    Json(counts.unwrap_or_else(|| json!({}))).into_response()
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let opts = parse_args();
    let has_password = opts.password.is_some();
    let app = Arc::new(Shared { app: App::open(&opts.db)?, password: opts.password.clone(), offers: opts.offers.clone(), taps: Default::default() });

    let mut router = Router::new()
        .route("/api/:cmd", post(api))
        .route("/calendar.ics", get(calendar))
        .route("/offers.json", get(offers))
        .route("/offers/tap", post(offer_tap))
        .route("/offers/taps", get(offer_taps))
        .route("/health", get(move || async move { if has_password { "ok password" } else { "ok" } }))
        .with_state(app)
        // Receipts, warranty photos and backups are larger than the default 2 MB limit.
        .layer(DefaultBodyLimit::max(64 * 1024 * 1024))
        .layer(CorsLayer::permissive());
    if let Some(ui) = &opts.ui {
        router = router.fallback_service(ServeDir::new(ui));
    }

    let addr = SocketAddr::from(([0, 0, 0, 0], opts.port));
    println!("Our Homes server v{} on http://{addr}", hgg_core::VERSION);
    println!("  database: {}", opts.db.display());
    match &opts.ui {
        Some(ui) => println!("  web UI:   {}", ui.display()),
        None => println!("  web UI:   not served (build ui/ and pass --ui ui/dist)"),
    }
    match has_password {
        true => println!("  sign-in:  password needed"),
        false => println!("  sign-in:  none. Start with --password to protect your data."),
    }
    let listener = tokio::net::TcpListener::bind(addr).await?;
    axum::serve(listener, router).await?;
    Ok(())
}
