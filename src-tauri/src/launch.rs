//! Files passed to the app by the operating system: "Open with", double-clicking a document,
//! dragging a file onto the app icon, or `tessera-office file.docx` from a terminal.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// Files given on the command line of the first launch, until the UI asks for them.
#[derive(Default)]
pub struct LaunchFiles(pub Mutex<Vec<String>>);

/// Picks the existing files out of a command line (the first item is the program itself).
/// Relative paths are resolved against `cwd`; `file://` URIs (some Linux file managers) are
/// decoded; flags and anything that is not an existing file are ignored.
pub fn files_from_args<I: IntoIterator<Item = String>>(args: I, cwd: &Path) -> Vec<String> {
    args.into_iter()
        .skip(1)
        .filter(|a| !a.starts_with('-'))
        .filter_map(|a| {
            let p = match a.strip_prefix("file://") {
                Some(rest) => PathBuf::from(crate::commands::percent_decode(rest).ok()?),
                None => PathBuf::from(&a),
            };
            let p = if p.is_absolute() { p } else { cwd.join(p) };
            let p = std::fs::canonicalize(&p).unwrap_or(p);
            if p.is_file() {
                Some(display_path(&p))
            } else {
                None
            }
        })
        .collect()
}

/// Windows `canonicalize` returns `\\?\C:\...`; the UI and the recent list use plain paths.
fn display_path(p: &Path) -> String {
    let s = p.to_string_lossy().into_owned();
    match s.strip_prefix(r"\\?\") {
        Some(rest) if !rest.starts_with("UNC\\") => rest.to_string(),
        Some(rest) => format!(r"\\{}", &rest[4..]),
        None => s,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(v: &[&str]) -> Vec<String> {
        v.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn keeps_only_existing_files() {
        let dir = tempfile::tempdir().unwrap();
        let doc = dir.path().join("Report final.docx");
        std::fs::write(&doc, b"x").unwrap();
        let got = files_from_args(
            args(&["tessera-office", "--flag", "missing.xlsx", "Report final.docx", dir.path().to_str().unwrap()]),
            dir.path(),
        );
        assert_eq!(got.len(), 1);
        assert!(got[0].ends_with("Report final.docx"));
        assert!(Path::new(&got[0]).is_absolute());
    }

    #[test]
    fn decodes_file_uris() {
        let dir = tempfile::tempdir().unwrap();
        let sheet = dir.path().join("my budget.xlsx");
        std::fs::write(&sheet, b"x").unwrap();
        let uri = format!("file://{}", sheet.to_str().unwrap().replace(' ', "%20"));
        let got = files_from_args(args(&["app", &uri]), dir.path());
        assert_eq!(got.len(), 1);
        assert!(got[0].ends_with("my budget.xlsx"));
    }

    #[test]
    fn strips_windows_verbatim_prefix() {
        assert_eq!(display_path(Path::new(r"\\?\C:\Users\a\b.docx")), r"C:\Users\a\b.docx");
        assert_eq!(display_path(Path::new(r"\\?\UNC\server\share\b.docx")), r"\\server\share\b.docx");
        assert_eq!(display_path(Path::new("/home/a/b.docx")), "/home/a/b.docx");
    }
}
