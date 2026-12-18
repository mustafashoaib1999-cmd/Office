//! Main window placement: a default size that fits the screen, and the size, position and
//! maximized state the user left it in, restored on the next start.
//!
//! The window is created hidden (tauri.conf.json `visible: false`) so it can be placed before
//! anyone sees it. It is shown first and maximized after, never maximized while hidden:
//! Windows keeps the size a window had when it was maximized as its "restore down" size, and a
//! window maximized before it was ever placed would restore to a size larger than the screen,
//! with its edges out of reach.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{LogicalSize, Manager, PhysicalPosition, PhysicalRect, WebviewWindow, WindowEvent};

/// Preferred first-start size (logical pixels), shrunk to fit smaller screens.
const DEFAULT_W: f64 = 1280.0;
const DEFAULT_H: f64 = 800.0;
/// Must match minWidth / minHeight in tauri.conf.json.
const MIN_W: f64 = 640.0;
const MIN_H: f64 = 460.0;

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
pub struct Placement {
    /// Outer top-left corner, physical pixels.
    pub x: i32,
    pub y: i32,
    /// Inner size, logical pixels.
    pub width: f64,
    pub height: f64,
    pub maximized: bool,
}

/// Latest windowed (not maximized, not minimized) bounds, and where to save them.
pub struct WindowState {
    file: PathBuf,
    last: Mutex<Option<Placement>>,
}

impl WindowState {
    pub fn new(data_dir: &Path) -> Self {
        Self { file: data_dir.join("window.json"), last: Mutex::new(None) }
    }
}

fn load(file: &Path) -> Option<Placement> {
    let p: Placement = serde_json::from_str(&std::fs::read_to_string(file).ok()?).ok()?;
    (p.width.is_finite() && p.height.is_finite() && p.width >= MIN_W && p.height >= MIN_H).then_some(p)
}

/// True when the title-bar area of a window at (x, y) of `w` physical pixels is on one of `areas`,
/// so the user can grab it.
pub fn title_bar_visible(x: i32, y: i32, w: i32, areas: &[PhysicalRect<i32, u32>]) -> bool {
    let (tx, ty) = (x + w.min(200) / 2, y + 12);
    areas.iter().any(|a| {
        tx >= a.position.x && tx < a.position.x + a.size.width as i32 && ty >= a.position.y && ty < a.position.y + a.size.height as i32
    })
}

/// Fits a logical size inside a work area (also logical), keeping a margin.
pub fn fit_size(w: f64, h: f64, area_w: f64, area_h: f64) -> (f64, f64) {
    let max_w = (area_w - 32.0).max(MIN_W);
    let max_h = (area_h - 32.0).max(MIN_H);
    (w.clamp(MIN_W, max_w), h.clamp(MIN_H, max_h))
}

/// Places the main window and shows it.
pub fn place_and_show(win: &WebviewWindow) {
    let state = win.state::<WindowState>();
    let saved = load(&state.file);
    let areas: Vec<_> = win.available_monitors().unwrap_or_default().iter().map(|m| *m.work_area()).collect();
    let monitor = win.current_monitor().ok().flatten().or_else(|| win.primary_monitor().ok().flatten());

    let mut maximize = false;
    match (saved, &monitor) {
        (Some(p), _) if title_bar_visible(p.x, p.y, p.width as i32, &areas) => {
            let _ = win.set_size(LogicalSize::new(p.width, p.height));
            let _ = win.set_position(PhysicalPosition::new(p.x, p.y));
            maximize = p.maximized;
            *state.last.lock().unwrap() = Some(Placement { maximized: false, ..p });
        }
        (saved, Some(m)) => {
            // First start, or the saved spot is on a monitor that is gone: fit and centre.
            let scale = m.scale_factor();
            let area = m.work_area();
            let lw = area.size.width as f64 / scale;
            let lh = area.size.height as f64 / scale;
            let (w, h) = saved.map_or((DEFAULT_W, DEFAULT_H), |p| (p.width, p.height));
            let (w, h) = fit_size(w, h, lw, lh);
            let _ = win.set_size(LogicalSize::new(w, h));
            // Centre from the size just set: window.center() can read the old size, since some
            // platforms apply a resize asynchronously.
            let (pw, ph) = ((w * scale) as i32, (h * scale) as i32);
            let x = area.position.x + (area.size.width as i32 - pw) / 2;
            let y = area.position.y + ((area.size.height as i32 - ph) / 2).max(0);
            let _ = win.set_position(PhysicalPosition::new(x, y));
            // Small screens (most 1366x768 laptops) start maximized, like Office does. The
            // windowed size set above stays the "restore down" size.
            maximize = saved.map_or(lw < DEFAULT_W + 32.0 || lh < DEFAULT_H + 32.0, |p| p.maximized);
        }
        _ => {}
    }
    let _ = win.show();
    if maximize {
        let _ = win.maximize();
    }
    let _ = win.set_focus();
}

/// Keeps track of the windowed bounds as the user moves and resizes the window.
pub fn track(win: &WebviewWindow, event: &WindowEvent) {
    match event {
        WindowEvent::Moved(_) | WindowEvent::Resized(_) => {
            if win.is_maximized().unwrap_or(false) || win.is_minimized().unwrap_or(false) {
                return;
            }
            let (Ok(pos), Ok(size), Ok(scale)) = (win.outer_position(), win.inner_size(), win.scale_factor()) else { return };
            if size.width == 0 || size.height == 0 {
                return;
            }
            let size = size.to_logical::<f64>(scale);
            *win.state::<WindowState>().last.lock().unwrap() =
                Some(Placement { x: pos.x, y: pos.y, width: size.width, height: size.height, maximized: false });
        }
        WindowEvent::CloseRequested { .. } | WindowEvent::Destroyed => save(win),
        _ => {}
    }
}

fn save(win: &WebviewWindow) {
    let state = win.state::<WindowState>();
    let Some(mut p) = *state.last.lock().unwrap() else { return };
    p.maximized = win.is_maximized().unwrap_or(false);
    if let Ok(json) = serde_json::to_string(&p) {
        let _ = std::fs::write(&state.file, json);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri::{PhysicalPosition, PhysicalSize};

    fn rect(x: i32, y: i32, w: u32, h: u32) -> PhysicalRect<i32, u32> {
        PhysicalRect { position: PhysicalPosition::new(x, y), size: PhysicalSize::new(w, h) }
    }

    #[test]
    fn fits_small_screens() {
        assert_eq!(fit_size(1280.0, 800.0, 1366.0, 728.0), (1280.0, 696.0));
        assert_eq!(fit_size(1280.0, 800.0, 1920.0, 1040.0), (1280.0, 800.0));
        // never below the minimum, even on a tiny screen
        assert_eq!(fit_size(1280.0, 800.0, 600.0, 400.0), (MIN_W, MIN_H));
    }

    #[test]
    fn off_screen_title_bar_is_rejected() {
        let areas = [rect(0, 0, 1920, 1040)];
        assert!(title_bar_visible(100, 100, 1280, &areas));
        assert!(!title_bar_visible(3000, 100, 1280, &areas)); // monitor unplugged
        assert!(!title_bar_visible(100, -200, 1280, &areas)); // title bar above the screen
        let two = [rect(0, 0, 1920, 1040), rect(-1280, 0, 1280, 984)];
        assert!(title_bar_visible(-1200, 50, 1000, &two)); // left monitor
    }
}
