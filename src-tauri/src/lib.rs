//! Tauri shell. The UI calls one command, `api`, which forwards to the shared Rust core.
//! The same code builds for macOS, Windows, Linux, iOS and Android.

use hgg_core::App;
use serde_json::Value;
use tauri::Manager;

/// Show reminders from the core while the desktop app runs.
/// Phones will schedule upcoming reminders with the system instead.
#[cfg(desktop)]
fn start_reminders(app: tauri::AppHandle) {
    use std::collections::HashSet;
    use tauri_plugin_notification::NotificationExt;
    tauri::async_runtime::spawn(async move {
        let fmt = |t: chrono::NaiveDateTime| t.format("%Y-%m-%dT%H:%M:%S").to_string();
        // Start a little in the past, so a reminder due while the app was opening still shows.
        let mut last = chrono::Local::now().naive_local() - chrono::Duration::minutes(5);
        let mut shown: HashSet<String> = HashSet::new();
        loop {
            let now = chrono::Local::now().naive_local();
            let core = app.state::<App>();
            let args = serde_json::json!({ "from": fmt(last), "to": fmt(now + chrono::Duration::seconds(1)) });
            if let Ok(Value::Array(list)) = core.dispatch("reminders.upcoming", args).await {
                for r in list {
                    let id = r["id"].as_str().unwrap_or_default().to_string();
                    if !shown.insert(id) {
                        continue;
                    }
                    let _ = app
                        .notification()
                        .builder()
                        .title(r["title"].as_str().unwrap_or("Hey Go Go"))
                        .body(r["body"].as_str().unwrap_or(""))
                        .show();
                }
            }
            last = now;
            tokio_sleep(30).await;
        }
    });
}

#[cfg(desktop)]
async fn tokio_sleep(secs: u64) {
    tauri::async_runtime::spawn_blocking(move || std::thread::sleep(std::time::Duration::from_secs(secs)))
        .await
        .ok();
}

#[tauri::command]
async fn api(state: tauri::State<'_, App>, cmd: String, args: Option<Value>) -> Result<Value, String> {
    state
        .dispatch(&cmd, args.unwrap_or(Value::Null))
        .await
        .map_err(|e| format!("{e:#}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            // ~/Library/Application Support/app.heygogo.family/hey-go-go.db on macOS,
            // and the app's private data folder on iOS and Android.
            let dir = app.path().app_data_dir()?;
            let db = dir.join("hey-go-go.db");
            let core = App::open(&db).map_err(|e| e.to_string())?;
            app.manage(core);
            #[cfg(desktop)]
            start_reminders(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![api])
        .run(tauri::generate_context!())
        .expect("error while running Hey Go Go");
}
