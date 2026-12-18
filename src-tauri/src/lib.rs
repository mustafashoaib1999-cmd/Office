//! Qalam Office native core.

pub mod commands;
pub mod error;
pub mod files;
pub mod launch;
#[cfg(target_os = "linux")]
pub mod pinch;
pub mod storage;
pub mod templates;
pub mod window;

use commands::AppState;
use std::sync::Mutex;
use tauri::{Emitter, Manager};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let _ = env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("info")).try_init();

    tauri::Builder::default()
        // Opening a document while the app is already running hands the file to the open
        // window instead of starting a second copy.
        .plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            let files = launch::files_from_args(argv, std::path::Path::new(&cwd));
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.unminimize();
                let _ = win.set_focus();
            }
            if !files.is_empty() {
                let _ = app.emit("open-files", files);
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let cwd = std::env::current_dir().unwrap_or_default();
            app.manage(launch::LaunchFiles(Mutex::new(launch::files_from_args(std::env::args(), &cwd))));
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(data_dir.join("recovery"))?;
            let db = storage::Storage::open(&data_dir.join("qalam.db"))
                .map_err(|e| Box::<dyn std::error::Error>::from(e.to_string()))?;
            log::info!("data directory: {}", data_dir.display());
            #[cfg(target_os = "linux")]
            templates::install_for_user(&data_dir);
            app.manage(window::WindowState::new(&data_dir));
            app.manage(AppState { db: Mutex::new(db), data_dir });
            if let Some(win) = app.get_webview_window("main") {
                window::place_and_show(&win);
                #[cfg(target_os = "linux")]
                pinch::install(&win);
                let w = win.clone();
                win.on_window_event(move |e| window::track(&w, e));
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::launch_files_take,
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
        .expect("error while running Qalam Office");
}
