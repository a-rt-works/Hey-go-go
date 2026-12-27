//! Hey Go Go household server.
//!
//! Runs the same core as the desktop app, but over HTTP, so phones, tablets and other
//! computers on the home network (or a small cloud VM) can share one database.
//!
//! Usage: hgg-server [--db PATH] [--port 8787] [--ui DIR] [--password WORDS]
//!   The password can also come from the HGG_PASSWORD environment variable.
//!   With a password, every /api call must send "Authorization: Bearer <password>".
//!   POST /api/<command>   JSON body = command arguments
//!   GET  /                the web UI (when --ui points at the built `ui/dist`)

use axum::{
    extract::{DefaultBodyLimit, Path, State},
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
}

struct Shared {
    app: App,
    password: Option<String>,
}

/// Compare two texts in the same time whatever they hold, so timing does not leak the password.
fn same(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

fn parse_args() -> Opts {
    let password = std::env::var("HGG_PASSWORD").ok().filter(|p| !p.is_empty());
    let mut opts = Opts { db: PathBuf::from("hey-go-go.db"), port: 8787, ui: None, password };
    let mut args = std::env::args().skip(1);
    while let Some(a) = args.next() {
        match a.as_str() {
            "--db" => opts.db = args.next().map(PathBuf::from).unwrap_or(opts.db),
            "--port" => opts.port = args.next().and_then(|p| p.parse().ok()).unwrap_or(opts.port),
            "--ui" => opts.ui = args.next().map(PathBuf::from),
            "--password" => opts.password = args.next().filter(|p| !p.is_empty()),
            "-h" | "--help" => {
                println!("hgg-server [--db PATH] [--port 8787] [--ui DIR] [--password WORDS]");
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

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let opts = parse_args();
    let has_password = opts.password.is_some();
    let app = Arc::new(Shared { app: App::open(&opts.db)?, password: opts.password.clone() });

    let mut router = Router::new()
        .route("/api/:cmd", post(api))
        .route("/health", get(move || async move { if has_password { "ok password" } else { "ok" } }))
        .with_state(app)
        // Receipts, warranty photos and backups are larger than the default 2 MB limit.
        .layer(DefaultBodyLimit::max(64 * 1024 * 1024))
        .layer(CorsLayer::permissive());
    if let Some(ui) = &opts.ui {
        router = router.fallback_service(ServeDir::new(ui));
    }

    let addr = SocketAddr::from(([0, 0, 0, 0], opts.port));
    println!("Hey Go Go server v{} on http://{addr}", hgg_core::VERSION);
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
