// Prevents an extra console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(target_os = "linux")]
    wsl_graphics_defaults();
    tessera_lib::run()
}

/// Under WSL the WebView usually can't open the GPU (/dev/dri permission denied), which floods
/// the terminal with Mesa warnings and can leave the window blank. Use software rendering
/// there, unless the user has set these variables themselves.
#[cfg(target_os = "linux")]
fn wsl_graphics_defaults() {
    let is_wsl = std::env::var_os("WSL_DISTRO_NAME").is_some()
        || std::fs::read_to_string("/proc/sys/kernel/osrelease")
            .map(|s| s.to_lowercase().contains("microsoft"))
            .unwrap_or(false);
    if !is_wsl {
        return;
    }
    for (key, value) in [
        ("LIBGL_ALWAYS_SOFTWARE", "1"),
        ("WEBKIT_DISABLE_DMABUF_RENDERER", "1"),
        ("EGL_LOG_LEVEL", "fatal"),
    ] {
        if std::env::var_os(key).is_none() {
            std::env::set_var(key, value);
        }
    }
}
