//! Tessera Office native core.

pub mod commands;
pub mod error;
pub mod files;
pub mod storage;

use commands::AppState;
use std::sync::Mutex;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let _ = env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("info")).try_init();

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(data_dir.join("recovery"))?;
            let db = storage::Storage::open(&data_dir.join("tessera.db"))
                .map_err(|e| Box::<dyn std::error::Error>::from(e.to_string()))?;
            log::info!("data directory: {}", data_dir.display());
            app.manage(AppState { db: Mutex::new(db), data_dir });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::settings_get_all,
            commands::settings_set,
            commands::settings_reset,
            commands::recent_list,
            commands::recent_add,
            commands::recent_remove,
            commands::recent_pin,
            commands::recent_clear,
            commands::file_read,
            commands::file_write,
            commands::file_stat,
            commands::file_rename,
            commands::file_duplicate,
            commands::file_trash,
            commands::recovery_save,
            commands::recovery_list,
            commands::recovery_read,
            commands::recovery_discard,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Tessera Office");
}
