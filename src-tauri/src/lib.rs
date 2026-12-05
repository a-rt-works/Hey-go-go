//! Tauri shell. The UI calls one command, `api`, which forwards to the shared Rust core.
//! The same code builds for macOS, Windows, Linux, iOS and Android.

use hgg_core::App;
use serde_json::Value;
use tauri::Manager;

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
        .setup(|app| {
            // ~/Library/Application Support/app.heygogo.family/hey-go-go.db on macOS,
            // and the app's private data folder on iOS and Android.
            let dir = app.path().app_data_dir()?;
            let db = dir.join("hey-go-go.db");
            let core = App::open(&db).map_err(|e| e.to_string())?;
            app.manage(core);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![api])
        .run(tauri::generate_context!())
        .expect("error while running Hey Go Go");
}
