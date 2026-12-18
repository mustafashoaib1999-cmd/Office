//! Qalam Office native core.

pub mod commands;
pub mod error;
pub mod files;
pub mod launch;
pub mod storage;

use commands::AppState;
use std::sync::Mutex;
use tauri::{Emitter, Manager};

/// Opens the window at a size that fits the screen. On small or high-scaling screens (a 1366x768
/// laptop at 125%, say) the default size would push the status bar and zoom control off-screen,
/// so there the window starts maximized instead.
fn fit_to_screen(win: &tauri::WebviewWindow) {
    let Ok(Some(mon)) = win.current_monitor() else { return };
    let scale = mon.scale_factor();
    let area = mon.work_area().size.to_logical::<f64>(scale);
    let Ok(size) = win.outer_size() else { return };
    let size = size.to_logical::<f64>(scale);
    if size.width + 40.0 > area.width || size.height + 40.0 > area.height {
        let _ = win.maximize();
    }
}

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
            app.manage(AppState { db: Mutex::new(db), data_dir });
            if let Some(win) = app.get_webview_window("main") {
                fit_to_screen(&win);
                let _ = win.show();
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
