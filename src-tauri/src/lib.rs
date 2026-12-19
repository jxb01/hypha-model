use serde::Serialize;
use tauri::Manager;

#[derive(Serialize)]
struct HostInfo {
    name: &'static str,
    version: &'static str,
    os: &'static str,
}

/// Small IPC ping so the JS side can tell it is running inside Tauri and not a plain browser.
#[tauri::command]
fn host_info() -> HostInfo {
    HostInfo {
        name: "hypha-model",
        version: env!("CARGO_PKG_VERSION"),
        os: std::env::consts::OS,
    }
}

fn models_dir(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("models");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// Save a model source into the app-data models/ folder (real filesystem, not localStorage).
#[tauri::command]
fn save_model_file(app: tauri::AppHandle, name: String, contents: String) -> Result<String, String> {
    let safe: String = name.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_').collect();
    if safe.is_empty() { return Err("bad model name".into()); }
    let file = models_dir(&app)?.join(format!("{}.html", safe));
    std::fs::write(&file, contents).map_err(|e| e.to_string())?;
    Ok(file.to_string_lossy().to_string())
}

#[tauri::command]
fn list_model_files(app: tauri::AppHandle) -> Result<Vec<String>, String> {
    let dir = models_dir(&app)?;
    let mut out = Vec::new();
    if let Ok(rd) = std::fs::read_dir(&dir) {
        for e in rd.flatten() {
            let n = e.file_name().to_string_lossy().to_string();
            if n.ends_with(".html") { out.push(n); }
        }
    }
    out.sort();
    Ok(out)
}

#[tauri::command]
fn read_model_file(app: tauri::AppHandle, name: String) -> Result<String, String> {
    let dir = models_dir(&app)?;
    std::fs::read_to_string(dir.join(&name)).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![host_info, save_model_file, list_model_files, read_model_file])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}