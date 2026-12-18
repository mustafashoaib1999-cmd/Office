//! Tauri command handlers. Thin wrappers that validate input and delegate to
//! `storage` and `files`.

use crate::error::{AppError, AppResult};
use crate::files::{self, FileStat};
use crate::storage::{now_ms, RecentFile, RecoverySnapshot, Storage};
use serde::Serialize;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::State;

pub struct AppState {
    pub db: Mutex<Storage>,
    pub data_dir: PathBuf,
}

impl AppState {
    fn db(&self) -> AppResult<std::sync::MutexGuard<'_, Storage>> {
        self.db.lock().map_err(|_| AppError::Invalid("Storage lock poisoned".into()))
    }
    fn recovery_dir(&self) -> PathBuf {
        self.data_dir.join("recovery")
    }
}

/// Decode a percent-encoded header value (the frontend uses encodeURIComponent so
/// non-ASCII paths survive HTTP header transport).
pub fn percent_decode(s: &str) -> AppResult<String> {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = std::str::from_utf8(&bytes[i + 1..i + 3])
                .map_err(|_| AppError::Invalid("Bad header encoding".into()))?;
            let v = u8::from_str_radix(hex, 16)
                .map_err(|_| AppError::Invalid("Bad header encoding".into()))?;
            out.push(v);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).map_err(|_| AppError::Invalid("Header is not UTF-8".into()))
}

fn header(req: &Request, name: &str) -> AppResult<String> {
    let raw = req
        .headers()
        .get(name)
        .ok_or_else(|| AppError::Invalid(format!("Missing header {name}")))?
        .to_str()
        .map_err(|_| AppError::Invalid(format!("Bad header {name}")))?;
    percent_decode(raw)
}

fn opt_header(req: &Request, name: &str) -> AppResult<Option<String>> {
    match req.headers().get(name) {
        None => Ok(None),
        Some(_) => header(req, name).map(|v| if v.is_empty() { None } else { Some(v) }),
    }
}

fn raw_body<'a>(req: &'a Request<'_>) -> AppResult<&'a [u8]> {
    match req.body() {
        InvokeBody::Raw(b) => Ok(b.as_slice()),
        _ => Err(AppError::Invalid("Expected binary body".into())),
    }
}

fn valid_id(id: &str) -> AppResult<()> {
    if id.is_empty() || id.len() > 64 || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return Err(AppError::Invalid("Invalid snapshot id".into()));
    }
    Ok(())
}

// ---------------- app ----------------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    version: String,
    platform: String,
    data_dir: String,
    documents_dir: Option<String>,
}

#[tauri::command]
pub fn app_info(app: tauri::AppHandle, state: State<AppState>) -> AppInfo {
    use tauri::Manager;
    AppInfo {
        version: app.package_info().version.to_string(),
        platform: std::env::consts::OS.to_string(),
        data_dir: state.data_dir.to_string_lossy().to_string(),
        documents_dir: app.path().document_dir().ok().map(|p| p.to_string_lossy().to_string()),
    }
}

// ---------------- settings ----------------

#[tauri::command]
pub fn settings_get_all(state: State<AppState>) -> AppResult<HashMap<String, serde_json::Value>> {
    state.db()?.settings_all()
}

#[tauri::command]
pub fn settings_set(state: State<AppState>, key: String, value: serde_json::Value) -> AppResult<()> {
    state.db()?.setting_set(&key, &value)
}

#[tauri::command]
pub fn settings_reset(state: State<AppState>, key: String) -> AppResult<()> {
    state.db()?.setting_delete(&key)
}

// ---------------- recent files ----------------

#[tauri::command]
pub fn recent_list(state: State<AppState>, limit: Option<i64>) -> AppResult<Vec<RecentFile>> {
    state.db()?.recent_list(limit.unwrap_or(100))
}

#[tauri::command]
pub fn recent_add(state: State<AppState>, file: RecentFile, keep: Option<i64>) -> AppResult<()> {
    state.db()?.recent_add(&file, keep.unwrap_or(50))
}

#[tauri::command]
pub fn recent_remove(state: State<AppState>, path: String) -> AppResult<()> {
    state.db()?.recent_remove(&path)
}

#[tauri::command]
pub fn recent_pin(state: State<AppState>, path: String, pinned: bool) -> AppResult<()> {
    state.db()?.recent_pin(&path, pinned)
}

#[tauri::command]
pub fn recent_clear(state: State<AppState>, include_pinned: bool) -> AppResult<()> {
    state.db()?.recent_clear(include_pinned)
}

// ---------------- files ----------------

#[tauri::command]
pub fn file_read(path: String) -> AppResult<Response> {
    let p = files::checked_path(&path)?;
    Ok(Response::new(files::read(&p)?))
}

/// Binary body = file contents; header `x-path` = percent-encoded absolute path.
#[tauri::command]
pub fn file_write(request: Request) -> AppResult<FileStat> {
    let p = files::checked_path(&header(&request, "x-path")?)?;
    files::atomic_write(&p, raw_body(&request)?)?;
    files::stat(&p)
}

#[tauri::command]
pub fn file_stat(path: String) -> AppResult<FileStat> {
    files::stat(&files::checked_path(&path)?)
}

#[tauri::command]
pub fn file_rename(state: State<AppState>, path: String, new_name: String) -> AppResult<String> {
    let from = files::checked_path(&path)?;
    let to = files::rename(&from, &new_name)?;
    let to_s = to.to_string_lossy().to_string();
    state.db()?.recent_rename(&path, &to_s, &new_name)?;
    Ok(to_s)
}

#[tauri::command]
pub fn file_duplicate(path: String) -> AppResult<String> {
    let p = files::checked_path(&path)?;
    Ok(files::duplicate(&p)?.to_string_lossy().to_string())
}

#[tauri::command]
pub fn file_trash(state: State<AppState>, path: String) -> AppResult<()> {
    let p = files::checked_path(&path)?;
    files::trash(&p)?;
    state.db()?.recent_remove(&path)
}

// ---------------- recovery ----------------

/// Headers: x-id, x-name, x-kind, x-format, x-original (optional). Body: snapshot bytes.
#[tauri::command]
pub fn recovery_save(state: State<AppState>, request: Request) -> AppResult<RecoverySnapshot> {
    let id = header(&request, "x-id")?;
    valid_id(&id)?;
    let snap_path = state.recovery_dir().join(format!("{id}.snap"));
    files::atomic_write(&snap_path, raw_body(&request)?)?;
    let snap = RecoverySnapshot {
        id,
        original_path: opt_header(&request, "x-original")?,
        name: header(&request, "x-name")?,
        kind: header(&request, "x-kind")?,
        format: header(&request, "x-format")?,
        snapshot_path: snap_path.to_string_lossy().to_string(),
        saved_at: now_ms(),
    };
    state.db()?.recovery_upsert(&snap)?;
    Ok(snap)
}

#[tauri::command]
pub fn recovery_list(state: State<AppState>) -> AppResult<Vec<RecoverySnapshot>> {
    state.db()?.recovery_list()
}

#[tauri::command]
pub fn recovery_read(state: State<AppState>, id: String) -> AppResult<Response> {
    valid_id(&id)?;
    let snap = state
        .db()?
        .recovery_get(&id)?
        .ok_or_else(|| AppError::Invalid("Recovery snapshot not found".into()))?;
    Ok(Response::new(files::read(std::path::Path::new(&snap.snapshot_path))?))
}

#[tauri::command]
pub fn recovery_discard(state: State<AppState>, id: String) -> AppResult<()> {
    valid_id(&id)?;
    let _ = std::fs::remove_file(state.recovery_dir().join(format!("{id}.snap")));
    state.db()?.recovery_delete(&id)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_percent_encoding() {
        assert_eq!(percent_decode("%2Fhome%2Fu%2FR%C3%A9sum%C3%A9.docx").unwrap(), "/home/u/Résumé.docx");
        assert_eq!(percent_decode("plain").unwrap(), "plain");
        assert!(percent_decode("%ZZ").is_err());
    }

    #[test]
    fn validates_ids() {
        assert!(valid_id("doc-123_abc").is_ok());
        assert!(valid_id("../etc").is_err());
        assert!(valid_id("").is_err());
    }
}

/// Files the app was started with ("Open with", double-click). Returned once.
#[tauri::command]
pub fn launch_files_take(files: State<crate::launch::LaunchFiles>) -> Vec<String> {
    std::mem::take(&mut *files.0.lock().unwrap_or_else(|e| e.into_inner()))
}
