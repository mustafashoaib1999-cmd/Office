//! File-system helpers. Every write is atomic: data goes to a temporary file in the
//! same directory, is flushed to disk, then renamed over the destination. A crash
//! mid-save therefore never leaves a half-written document.

use crate::error::{AppError, AppResult};
use serde::Serialize;
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FileStat {
    pub exists: bool,
    pub size: u64,
    pub modified: i64,
    pub readonly: bool,
    pub is_dir: bool,
}

/// Reject relative paths and empty strings: the renderer must always pass absolute
/// paths obtained from a dialog or the recent-files list.
pub fn checked_path(p: &str) -> AppResult<PathBuf> {
    if p.trim().is_empty() {
        return Err(AppError::Invalid("Empty path".into()));
    }
    let path = PathBuf::from(p);
    if !path.is_absolute() {
        return Err(AppError::Invalid(format!("Path must be absolute: {p}")));
    }
    Ok(path)
}

pub fn read(path: &Path) -> AppResult<Vec<u8>> {
    Ok(fs::read(path)?)
}

pub fn stat(path: &Path) -> AppResult<FileStat> {
    match fs::metadata(path) {
        Ok(m) => Ok(FileStat {
            exists: true,
            size: m.len(),
            modified: m
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as i64)
                .unwrap_or(0),
            readonly: m.permissions().readonly(),
            is_dir: m.is_dir(),
        }),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(FileStat {
            exists: false,
            size: 0,
            modified: 0,
            readonly: false,
            is_dir: false,
        }),
        Err(e) => Err(e.into()),
    }
}

pub fn atomic_write(path: &Path, data: &[u8]) -> AppResult<()> {
    let dir = path
        .parent()
        .ok_or_else(|| AppError::Invalid("Path has no parent directory".into()))?;
    if !dir.exists() {
        fs::create_dir_all(dir)?;
    }
    let file_name = path
        .file_name()
        .ok_or_else(|| AppError::Invalid("Path has no file name".into()))?
        .to_string_lossy();
    let tmp = dir.join(format!(".~{}.{}.tmp", file_name, std::process::id()));
    {
        let mut f = File::create(&tmp)?;
        if let Err(e) = f.write_all(data).and_then(|_| f.sync_all()) {
            let _ = fs::remove_file(&tmp);
            return Err(e.into());
        }
    }
    // Preserve permissions of an existing file.
    if let Ok(meta) = fs::metadata(path) {
        let _ = fs::set_permissions(&tmp, meta.permissions());
    }
    if let Err(e) = fs::rename(&tmp, path) {
        let _ = fs::remove_file(&tmp);
        return Err(e.into());
    }
    Ok(())
}

/// Rename within the same directory. Refuses to overwrite an existing file.
pub fn rename(from: &Path, new_name: &str) -> AppResult<PathBuf> {
    validate_file_name(new_name)?;
    let to = from
        .parent()
        .ok_or_else(|| AppError::Invalid("Path has no parent directory".into()))?
        .join(new_name);
    if to.exists() {
        return Err(AppError::Invalid(format!("A file named '{new_name}' already exists")));
    }
    fs::rename(from, &to)?;
    Ok(to)
}

/// Copy `path` to "<stem> (copy).<ext>", "<stem> (copy 2).<ext>", … and return the new path.
pub fn duplicate(path: &Path) -> AppResult<PathBuf> {
    let dir = path
        .parent()
        .ok_or_else(|| AppError::Invalid("Path has no parent directory".into()))?;
    let stem = path.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
    let ext = path.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
    for n in 1..1000 {
        let suffix = if n == 1 { " (copy)".to_string() } else { format!(" (copy {n})") };
        let candidate = dir.join(format!("{stem}{suffix}{ext}"));
        if !candidate.exists() {
            fs::copy(path, &candidate)?;
            return Ok(candidate);
        }
    }
    Err(AppError::Invalid("Too many copies".into()))
}

/// Move to the OS recycle bin / trash rather than deleting permanently.
pub fn trash(path: &Path) -> AppResult<()> {
    trash::delete(path).map_err(|e| AppError::Trash(e.to_string()))
}

pub fn validate_file_name(name: &str) -> AppResult<()> {
    const BAD: &[char] = &['/', '\\', ':', '*', '?', '"', '<', '>', '|', '\0'];
    let trimmed = name.trim();
    if trimmed.is_empty() || trimmed == "." || trimmed == ".." || name.contains(BAD) || name.len() > 255 {
        return Err(AppError::Invalid(format!("'{name}' is not a valid file name")));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn atomic_write_creates_and_replaces() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("sub").join("a.txt");
        atomic_write(&p, b"one").unwrap();
        assert_eq!(fs::read(&p).unwrap(), b"one");
        atomic_write(&p, b"two!").unwrap();
        assert_eq!(fs::read(&p).unwrap(), b"two!");
        // No temp files left behind.
        let leftovers: Vec<_> = fs::read_dir(p.parent().unwrap()).unwrap().collect();
        assert_eq!(leftovers.len(), 1);
    }

    #[test]
    fn stat_missing_and_present() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("x.bin");
        assert!(!stat(&p).unwrap().exists);
        fs::write(&p, [1, 2, 3]).unwrap();
        let s = stat(&p).unwrap();
        assert!(s.exists && s.size == 3 && !s.is_dir && s.modified > 0);
    }

    #[test]
    fn rename_refuses_overwrite_and_bad_names() {
        let d = tempfile::tempdir().unwrap();
        let a = d.path().join("a.docx");
        let b = d.path().join("b.docx");
        fs::write(&a, "a").unwrap();
        fs::write(&b, "b").unwrap();
        assert!(rename(&a, "b.docx").is_err());
        assert!(rename(&a, "../evil.docx").is_err());
        assert!(rename(&a, "").is_err());
        let c = rename(&a, "c.docx").unwrap();
        assert!(c.exists() && !a.exists());
    }

    #[test]
    fn duplicate_numbers_copies() {
        let d = tempfile::tempdir().unwrap();
        let a = d.path().join("Report.xlsx");
        fs::write(&a, "data").unwrap();
        let c1 = duplicate(&a).unwrap();
        let c2 = duplicate(&a).unwrap();
        assert_eq!(c1.file_name().unwrap(), "Report (copy).xlsx");
        assert_eq!(c2.file_name().unwrap(), "Report (copy 2).xlsx");
        assert_eq!(fs::read(&c2).unwrap(), b"data");
    }

    #[test]
    fn checked_path_rejects_relative() {
        assert!(checked_path("relative/file.txt").is_err());
        assert!(checked_path("").is_err());
        #[cfg(unix)]
        assert!(checked_path("/abs/file.txt").is_ok());
        #[cfg(windows)]
        assert!(checked_path("C:\\abs\\file.txt").is_ok());
    }
}
