//! Linux touchpad pinch.
//!
//! WebKitGTK does not pass touchpad pinches to the page (no ctrl+wheel, no gesture events); it
//! magnifies the whole window instead, ribbon included. A GTK zoom gesture on the web view,
//! run before WebKit's own, takes the pinch and sends it to the app as a `pinch` event, which
//! zooms the document the same way as on Windows (services/zoom.ts).

use gtk::prelude::*;
use serde::Serialize;
use tauri::{Emitter, WebviewWindow};

#[derive(Clone, Serialize)]
struct Pinch {
    phase: &'static str,
    /// Scale relative to the start of the gesture.
    scale: f64,
    /// Centre of the fingers, in window (CSS) pixels.
    x: f64,
    y: f64,
}

pub fn install(win: &WebviewWindow) {
    let w = win.clone();
    let _ = win.with_webview(move |wv| {
        let view = wv.inner();
        let gesture = gtk::GestureZoom::new(&view);
        gesture.set_propagation_phase(gtk::PropagationPhase::Capture);
        let send = move |g: &gtk::GestureZoom, phase: &'static str, scale: f64| {
            let (x, y) = g.bounding_box_center().unwrap_or((0.0, 0.0));
            let _ = w.emit("pinch", Pinch { phase, scale, x, y });
        };
        let s = send.clone();
        gesture.connect_begin(move |g, _| {
            // Claiming the gesture stops WebKit from magnifying the whole window.
            g.set_state(gtk::EventSequenceState::Claimed);
            s(g, "begin", 1.0);
        });
        let s = send.clone();
        gesture.connect_scale_changed(move |g, scale| s(g, "change", scale));
        gesture.connect_end(move |g, _| send(g, "end", 1.0));
        // GTK 3 gestures are not owned by their widget: keep it for the life of the window.
        std::mem::forget(gesture);
    });
}
