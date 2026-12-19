//! Linux right-click "New" entries.
//!
//! Windows gets its New menu entries from the installer (see windows/hooks.nsh). On Linux the
//! desktop file managers read templates from the user's folders instead:
//! * GNOME Files (Nautilus), Nemo, Caja, Thunar: every file in the XDG Templates folder
//!   (`XDG_TEMPLATES_DIR` in user-dirs.dirs, usually ~/Templates) appears under New Document.
//! * KDE Dolphin: `.desktop` links in ~/.local/share/templates appear under Create New.
//!
//! The blank templates are built into the binary. Each is copied once per user; a marker in the
//! app data folder lists the ones already installed, so a template the user deletes is not put back
//! while one added in a newer version still arrives. Existing files are never overwritten.

use std::fs;
use std::path::{Path, PathBuf};

pub const DOCX_NAME: &str = "New Document.docx";
pub const XLSX_NAME: &str = "New Spreadsheet.xlsx";
pub const PPTX_NAME: &str = "New Presentation.pptx";
pub const DOCX: &[u8] = include_bytes!("../templates/New Document.docx");
pub const XLSX: &[u8] = include_bytes!("../templates/New Spreadsheet.xlsx");
pub const PPTX: &[u8] = include_bytes!("../templates/New Presentation.pptx");

/// (file name, bytes, Dolphin link file, icon name, label)
const TEMPLATES: [(&str, &[u8], &str, &str, &str); 3] = [
    (DOCX_NAME, DOCX, "qalam-office-document.desktop", "x-office-document", "Document"),
    (XLSX_NAME, XLSX, "qalam-office-spreadsheet.desktop", "x-office-spreadsheet", "Spreadsheet"),
    (PPTX_NAME, PPTX, "qalam-office-presentation.desktop", "x-office-presentation", "Presentation"),
];
const MARKER: &str = "templates-installed";

/// The XDG Templates folder named in `user-dirs.dirs`, with `$HOME` expanded. None when the
/// user has not got one configured or it is set to the home folder itself (meaning "disabled").
pub fn xdg_templates_dir(home: &Path, config_home: &Path) -> Option<PathBuf> {
    let text = fs::read_to_string(config_home.join("user-dirs.dirs")).ok()?;
    let mut found = None;
    for line in text.lines() {
        let line = line.trim();
        if let Some(rest) = line.strip_prefix("XDG_TEMPLATES_DIR=") {
            let v = rest.trim().trim_matches('"');
            let p = if let Some(r) = v.strip_prefix("$HOME") {
                home.join(r.trim_start_matches('/'))
            } else {
                PathBuf::from(v)
            };
            found = Some(p);
        }
    }
    let p = found.unwrap_or_else(|| home.join("Templates"));
    if p == home || !p.is_absolute() {
        return None;
    }
    Some(p)
}

fn write_new(path: &Path, bytes: &[u8]) -> std::io::Result<bool> {
    use std::io::Write;
    match fs::OpenOptions::new().write(true).create_new(true).open(path) {
        Ok(mut f) => {
            f.write_all(bytes)?;
            Ok(true)
        }
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => Ok(false),
        Err(e) => Err(e),
    }
}

fn kde_link(name: &str, url: &Path, icon: &str, comment: &str) -> String {
    format!(
        "[Desktop Entry]\nType=Link\nName={name}...\nComment={comment}\nIcon={icon}\nURL={}\n",
        url.display()
    )
}

/// Templates already installed, from the marker. The first versions wrote just "1" after
/// installing the document and spreadsheet templates.
fn installed(marker: &Path) -> Vec<String> {
    match fs::read_to_string(marker) {
        Ok(t) if t.trim() == "1" => vec![DOCX_NAME.into(), XLSX_NAME.into()],
        Ok(t) => t.lines().map(|l| l.trim().to_string()).filter(|l| !l.is_empty()).collect(),
        Err(_) => vec![],
    }
}

/// Copies the templates not installed before into the given folders. Returns the files written.
pub fn install(home: &Path, config_home: &Path, data_home: &Path, data_dir: &Path) -> std::io::Result<Vec<PathBuf>> {
    let marker = data_dir.join(MARKER);
    let mut done = installed(&marker);
    let todo: Vec<_> = TEMPLATES.iter().filter(|t| !done.iter().any(|d| d == t.0)).collect();
    if todo.is_empty() {
        return Ok(vec![]);
    }
    let mut written = vec![];
    let xdg = xdg_templates_dir(home, config_home);
    if let Some(dir) = &xdg {
        fs::create_dir_all(dir)?;
    }
    // Dolphin: links pointing at our own copies, kept in the app data folder.
    let own = data_dir.join("templates");
    fs::create_dir_all(&own)?;
    let kde = data_home.join("templates");
    fs::create_dir_all(&kde)?;
    for (name, bytes, file, icon, label) in todo {
        if let Some(dir) = &xdg {
            let p = dir.join(name);
            if write_new(&p, bytes)? {
                written.push(p);
            }
        }
        let src = own.join(name);
        write_new(&src, bytes)?;
        let p = kde.join(file);
        if write_new(&p, kde_link(label, &src, icon, label).as_bytes())? {
            written.push(p);
        }
        done.push(name.to_string());
    }
    fs::write(marker, done.join("\n") + "\n")?;
    Ok(written)
}

/// Linux start-up hook: install the templates for the current user, once.
#[cfg(target_os = "linux")]
pub fn install_for_user(data_dir: &Path) {
    let Some(home) = std::env::var_os("HOME").map(PathBuf::from) else { return };
    let env_dir = |var: &str, dflt: &str| {
        std::env::var_os(var)
            .map(PathBuf::from)
            .filter(|p| p.is_absolute())
            .unwrap_or_else(|| home.join(dflt))
    };
    let config = env_dir("XDG_CONFIG_HOME", ".config");
    let data = env_dir("XDG_DATA_HOME", ".local/share");
    match install(&home, &config, &data, data_dir) {
        Ok(w) if !w.is_empty() => log::info!("installed New-file templates: {w:?}"),
        Ok(_) => {}
        Err(e) => log::warn!("could not install New-file templates: {e}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_user_dirs_and_installs_once() {
        let t = tempfile::tempdir().unwrap();
        let home = t.path().join("home");
        let config = home.join(".config");
        let data = home.join(".local/share");
        let app = home.join("app");
        fs::create_dir_all(&config).unwrap();
        fs::create_dir_all(&app).unwrap();
        fs::write(config.join("user-dirs.dirs"), "# x\nXDG_TEMPLATES_DIR=\"$HOME/Vorlagen\"\n").unwrap();
        assert_eq!(xdg_templates_dir(&home, &config), Some(home.join("Vorlagen")));

        // An existing file with the same name is left alone.
        fs::create_dir_all(home.join("Vorlagen")).unwrap();
        fs::write(home.join("Vorlagen").join(XLSX_NAME), b"mine").unwrap();
        let w = install(&home, &config, &data, &app).unwrap();
        assert!(w.contains(&home.join("Vorlagen").join(DOCX_NAME)));
        assert_eq!(fs::read(home.join("Vorlagen").join(DOCX_NAME)).unwrap(), DOCX);
        assert_eq!(fs::read(home.join("Vorlagen").join(XLSX_NAME)).unwrap(), b"mine");
        let link = fs::read_to_string(data.join("templates/qalam-office-document.desktop")).unwrap();
        assert!(link.contains("Type=Link") && link.contains(&format!("URL={}", app.join("templates").join(DOCX_NAME).display())));
        assert_eq!(fs::read(app.join("templates").join(DOCX_NAME)).unwrap(), DOCX);

        // Deleted by the user: not put back on the next start.
        fs::remove_file(home.join("Vorlagen").join(DOCX_NAME)).unwrap();
        assert!(install(&home, &config, &data, &app).unwrap().is_empty());
        assert!(!home.join("Vorlagen").join(DOCX_NAME).exists());
    }

    #[test]
    fn templates_disabled_when_set_to_home() {
        let t = tempfile::tempdir().unwrap();
        let home = t.path().to_path_buf();
        fs::write(home.join("user-dirs.dirs"), "XDG_TEMPLATES_DIR=\"$HOME/\"\n").unwrap();
        assert_eq!(xdg_templates_dir(&home, &home), None);
    }

    #[test]
    fn templates_are_zip_files() {
        assert_eq!(&DOCX[..2], b"PK");
        assert_eq!(&XLSX[..2], b"PK");
        assert_eq!(&PPTX[..2], b"PK");
    }

    #[test]
    fn upgrade_adds_only_the_new_presentation_template() {
        let t = tempfile::tempdir().unwrap();
        let home = t.path().join("home");
        let config = home.join(".config");
        let data = home.join(".local/share");
        let app = home.join("app");
        fs::create_dir_all(&config).unwrap();
        fs::create_dir_all(&app).unwrap();
        fs::write(config.join("user-dirs.dirs"), "XDG_TEMPLATES_DIR=\"$HOME/Templates\"\n").unwrap();
        // An older version installed the two first templates; the user deleted the document one.
        fs::write(app.join(MARKER), b"1").unwrap();
        fs::create_dir_all(home.join("Templates")).unwrap();
        fs::write(home.join("Templates").join(XLSX_NAME), XLSX).unwrap();
        let w = install(&home, &config, &data, &app).unwrap();
        assert!(w.contains(&home.join("Templates").join(PPTX_NAME)));
        assert!(!home.join("Templates").join(DOCX_NAME).exists());
        assert!(data.join("templates/qalam-office-presentation.desktop").exists());
        assert!(install(&home, &config, &data, &app).unwrap().is_empty());
        assert_eq!(installed(&app.join(MARKER)).len(), 3);
    }
}
