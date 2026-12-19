//! SQLite-backed storage for settings, recent files and the recovery index.

use crate::error::{AppError, AppResult};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// Ordered list of migrations. Index + 1 == schema version after applying.
const MIGRATIONS: &[&str] = &[
    // v1
    r#"
    CREATE TABLE settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at INTEGER NOT NULL
    );
    CREATE TABLE recent_files (
        path TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('docs','grid','reader')),
        source TEXT NOT NULL DEFAULT 'local',
        drive_file_id TEXT,
        size INTEGER,
        opened_at INTEGER NOT NULL,
        pinned INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX recent_files_opened ON recent_files(opened_at DESC);
    CREATE TABLE recovery_snapshots (
        id TEXT PRIMARY KEY,
        original_path TEXT,
        name TEXT NOT NULL,
        kind TEXT NOT NULL,
        format TEXT NOT NULL,
        snapshot_path TEXT NOT NULL,
        saved_at INTEGER NOT NULL
    );
    "#,
    // v2: presentations (Slides). SQLite cannot change a CHECK constraint in place,
    // so the recent-files table is rebuilt with the wider list.
    r#"
    CREATE TABLE recent_files_v2 (
        path TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('docs','grid','reader','slides')),
        source TEXT NOT NULL DEFAULT 'local',
        drive_file_id TEXT,
        size INTEGER,
        opened_at INTEGER NOT NULL,
        pinned INTEGER NOT NULL DEFAULT 0
    );
    INSERT INTO recent_files_v2 SELECT path, name, kind, source, drive_file_id, size, opened_at, pinned FROM recent_files;
    DROP TABLE recent_files;
    ALTER TABLE recent_files_v2 RENAME TO recent_files;
    CREATE INDEX recent_files_opened ON recent_files(opened_at DESC);
    "#,
];

pub struct Storage {
    conn: Connection,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RecentFile {
    pub path: String,
    pub name: String,
    pub kind: String,
    #[serde(default = "default_source")]
    pub source: String,
    #[serde(default)]
    pub drive_file_id: Option<String>,
    #[serde(default)]
    pub size: Option<i64>,
    #[serde(default)]
    pub opened_at: i64,
    #[serde(default)]
    pub pinned: bool,
}

fn default_source() -> String {
    "local".into()
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RecoverySnapshot {
    pub id: String,
    pub original_path: Option<String>,
    pub name: String,
    pub kind: String,
    pub format: String,
    pub snapshot_path: String,
    pub saved_at: i64,
}

const VALID_KINDS: &[&str] = &["docs", "grid", "reader", "slides"];

impl Storage {
    pub fn open(path: &Path) -> AppResult<Self> {
        let conn = Connection::open(path)?;
        Self::init(conn)
    }

    pub fn open_in_memory() -> AppResult<Self> {
        Self::init(Connection::open_in_memory()?)
    }

    fn init(conn: Connection) -> AppResult<Self> {
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "foreign_keys", "ON")?;
        let mut s = Storage { conn };
        s.migrate()?;
        Ok(s)
    }

    fn migrate(&mut self) -> AppResult<()> {
        self.conn
            .execute_batch("CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL);")?;
        let current: i64 = self
            .conn
            .query_row("SELECT version FROM schema_version", [], |r| r.get(0))
            .optional()?
            .unwrap_or(0);
        if current == 0 {
            self.conn.execute("INSERT INTO schema_version (version) VALUES (0)", [])?;
        }
        for (i, sql) in MIGRATIONS.iter().enumerate().skip(current as usize) {
            let tx = self.conn.transaction()?;
            tx.execute_batch(sql)?;
            tx.execute("UPDATE schema_version SET version = ?1", params![(i + 1) as i64])?;
            tx.commit()?;
            log::info!("applied migration v{}", i + 1);
        }
        Ok(())
    }

    pub fn schema_version(&self) -> AppResult<i64> {
        Ok(self.conn.query_row("SELECT version FROM schema_version", [], |r| r.get(0))?)
    }

    // ---------- settings ----------

    pub fn settings_all(&self) -> AppResult<HashMap<String, serde_json::Value>> {
        let mut stmt = self.conn.prepare("SELECT key, value FROM settings")?;
        let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
        let mut out = HashMap::new();
        for row in rows {
            let (k, v) = row?;
            // A corrupt value must not break startup: skip it and let defaults apply.
            match serde_json::from_str(&v) {
                Ok(val) => {
                    out.insert(k, val);
                }
                Err(e) => log::warn!("ignoring corrupt setting {k}: {e}"),
            }
        }
        Ok(out)
    }

    pub fn setting_set(&self, key: &str, value: &serde_json::Value) -> AppResult<()> {
        if key.is_empty() || key.len() > 128 {
            return Err(AppError::Invalid("Invalid setting key".into()));
        }
        self.conn.execute(
            "INSERT INTO settings (key, value, updated_at) VALUES (?1, ?2, ?3)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
            params![key, serde_json::to_string(value)?, now_ms()],
        )?;
        Ok(())
    }

    pub fn setting_delete(&self, key: &str) -> AppResult<()> {
        self.conn.execute("DELETE FROM settings WHERE key = ?1", params![key])?;
        Ok(())
    }

    // ---------- recent files ----------

    pub fn recent_list(&self, limit: i64) -> AppResult<Vec<RecentFile>> {
        let mut stmt = self.conn.prepare(
            "SELECT path, name, kind, source, drive_file_id, size, opened_at, pinned
             FROM recent_files ORDER BY pinned DESC, opened_at DESC LIMIT ?1",
        )?;
        let rows = stmt.query_map(params![limit], |r| {
            Ok(RecentFile {
                path: r.get(0)?,
                name: r.get(1)?,
                kind: r.get(2)?,
                source: r.get(3)?,
                drive_file_id: r.get(4)?,
                size: r.get(5)?,
                opened_at: r.get(6)?,
                pinned: r.get::<_, i64>(7)? != 0,
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    /// Insert or refresh a recent-file entry, keeping its pinned flag, then trim
    /// unpinned entries beyond `keep`.
    pub fn recent_add(&self, f: &RecentFile, keep: i64) -> AppResult<()> {
        if !VALID_KINDS.contains(&f.kind.as_str()) {
            return Err(AppError::Invalid(format!("Unknown document kind '{}'", f.kind)));
        }
        let opened = if f.opened_at > 0 { f.opened_at } else { now_ms() };
        self.conn.execute(
            "INSERT INTO recent_files (path, name, kind, source, drive_file_id, size, opened_at, pinned)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0)
             ON CONFLICT(path) DO UPDATE SET name = excluded.name, kind = excluded.kind,
               source = excluded.source, drive_file_id = excluded.drive_file_id,
               size = excluded.size, opened_at = excluded.opened_at",
            params![f.path, f.name, f.kind, f.source, f.drive_file_id, f.size, opened],
        )?;
        self.conn.execute(
            "DELETE FROM recent_files WHERE pinned = 0 AND path NOT IN
               (SELECT path FROM recent_files WHERE pinned = 0 ORDER BY opened_at DESC LIMIT ?1)",
            params![keep.max(1)],
        )?;
        Ok(())
    }

    pub fn recent_remove(&self, path: &str) -> AppResult<()> {
        self.conn.execute("DELETE FROM recent_files WHERE path = ?1", params![path])?;
        Ok(())
    }

    pub fn recent_rename(&self, from: &str, to: &str, new_name: &str) -> AppResult<()> {
        self.conn.execute(
            "UPDATE OR REPLACE recent_files SET path = ?2, name = ?3 WHERE path = ?1",
            params![from, to, new_name],
        )?;
        Ok(())
    }

    pub fn recent_pin(&self, path: &str, pinned: bool) -> AppResult<()> {
        self.conn.execute(
            "UPDATE recent_files SET pinned = ?2 WHERE path = ?1",
            params![path, pinned as i64],
        )?;
        Ok(())
    }

    pub fn recent_clear(&self, include_pinned: bool) -> AppResult<()> {
        if include_pinned {
            self.conn.execute("DELETE FROM recent_files", [])?;
        } else {
            self.conn.execute("DELETE FROM recent_files WHERE pinned = 0", [])?;
        }
        Ok(())
    }

    // ---------- recovery ----------

    pub fn recovery_upsert(&self, s: &RecoverySnapshot) -> AppResult<()> {
        self.conn.execute(
            "INSERT INTO recovery_snapshots (id, original_path, name, kind, format, snapshot_path, saved_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(id) DO UPDATE SET original_path = excluded.original_path, name = excluded.name,
               kind = excluded.kind, format = excluded.format,
               snapshot_path = excluded.snapshot_path, saved_at = excluded.saved_at",
            params![s.id, s.original_path, s.name, s.kind, s.format, s.snapshot_path, s.saved_at],
        )?;
        Ok(())
    }

    pub fn recovery_list(&self) -> AppResult<Vec<RecoverySnapshot>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, original_path, name, kind, format, snapshot_path, saved_at
             FROM recovery_snapshots ORDER BY saved_at DESC",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(RecoverySnapshot {
                id: r.get(0)?,
                original_path: r.get(1)?,
                name: r.get(2)?,
                kind: r.get(3)?,
                format: r.get(4)?,
                snapshot_path: r.get(5)?,
                saved_at: r.get(6)?,
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    pub fn recovery_get(&self, id: &str) -> AppResult<Option<RecoverySnapshot>> {
        Ok(self.recovery_list()?.into_iter().find(|s| s.id == id))
    }

    pub fn recovery_delete(&self, id: &str) -> AppResult<()> {
        self.conn.execute("DELETE FROM recovery_snapshots WHERE id = ?1", params![id])?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rf(path: &str, at: i64) -> RecentFile {
        RecentFile {
            path: path.into(),
            name: path.rsplit('/').next().unwrap().into(),
            kind: "docs".into(),
            source: "local".into(),
            drive_file_id: None,
            size: Some(10),
            opened_at: at,
            pinned: false,
        }
    }

    #[test]
    fn migrations_are_idempotent() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("t.db");
        {
            let s = Storage::open(&p).unwrap();
            assert_eq!(s.schema_version().unwrap(), MIGRATIONS.len() as i64);
            s.setting_set("theme", &serde_json::json!("dark")).unwrap();
        }
        let s = Storage::open(&p).unwrap();
        assert_eq!(s.schema_version().unwrap(), MIGRATIONS.len() as i64);
        assert_eq!(s.settings_all().unwrap()["theme"], serde_json::json!("dark"));
    }

    #[test]
    fn settings_roundtrip_and_overwrite() {
        let s = Storage::open_in_memory().unwrap();
        s.setting_set("autosave", &serde_json::json!({"enabled": true, "seconds": 30})).unwrap();
        s.setting_set("autosave", &serde_json::json!({"enabled": false, "seconds": 60})).unwrap();
        let all = s.settings_all().unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(all["autosave"]["seconds"], 60);
        s.setting_delete("autosave").unwrap();
        assert!(s.settings_all().unwrap().is_empty());
        assert!(s.setting_set("", &serde_json::json!(1)).is_err());
    }

    #[test]
    fn corrupt_setting_is_skipped() {
        let s = Storage::open_in_memory().unwrap();
        s.conn
            .execute("INSERT INTO settings VALUES ('bad', '{not json', 0)", [])
            .unwrap();
        s.setting_set("good", &serde_json::json!(1)).unwrap();
        let all = s.settings_all().unwrap();
        assert_eq!(all.len(), 1);
        assert!(all.contains_key("good"));
    }

    #[test]
    fn recents_order_dedupe_trim_and_pin() {
        let s = Storage::open_in_memory().unwrap();
        for i in 0..5 {
            s.recent_add(&rf(&format!("/d/f{i}.docx"), 100 + i), 3).unwrap();
        }
        let list = s.recent_list(50).unwrap();
        assert_eq!(list.iter().map(|f| f.path.as_str()).collect::<Vec<_>>(),
                   vec!["/d/f4.docx", "/d/f3.docx", "/d/f2.docx"]);

        // Pinned survives trimming and sorts first.
        s.recent_pin("/d/f2.docx", true).unwrap();
        s.recent_add(&rf("/d/f5.docx", 200), 2).unwrap();
        s.recent_add(&rf("/d/f6.docx", 201), 2).unwrap();
        let list = s.recent_list(50).unwrap();
        assert_eq!(list[0].path, "/d/f2.docx");
        assert!(list[0].pinned);
        assert_eq!(list.len(), 3);

        // Re-adding refreshes timestamp and keeps pin.
        s.recent_add(&rf("/d/f2.docx", 300), 2).unwrap();
        assert!(s.recent_list(50).unwrap()[0].pinned);

        s.recent_clear(false).unwrap();
        assert_eq!(s.recent_list(50).unwrap().len(), 1);
        s.recent_clear(true).unwrap();
        assert!(s.recent_list(50).unwrap().is_empty());
    }

    #[test]
    fn v1_database_upgrades_and_accepts_presentations() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("old.db");
        {
            // A database as version 0.1.3 left it: schema v1 with one recent file.
            let c = Connection::open(&p).unwrap();
            c.execute_batch("CREATE TABLE schema_version (version INTEGER NOT NULL); INSERT INTO schema_version VALUES (1);").unwrap();
            c.execute_batch(MIGRATIONS[0]).unwrap();
            c.execute("INSERT INTO recent_files (path,name,kind,opened_at,pinned) VALUES ('/a/r.docx','r.docx','docs',5,1)", []).unwrap();
        }
        let s = Storage::open(&p).unwrap();
        assert_eq!(s.schema_version().unwrap(), MIGRATIONS.len() as i64);
        let mut deck = rf("/a/deck.pptx", 9);
        deck.kind = "slides".into();
        s.recent_add(&deck, 10).unwrap();
        let l = s.recent_list(10).unwrap();
        assert_eq!(l.len(), 2);
        assert!(l.iter().any(|f| f.kind == "slides" && f.path == "/a/deck.pptx"));
        assert!(l.iter().any(|f| f.kind == "docs" && f.pinned));
    }

    #[test]
    fn recents_reject_unknown_kind_and_rename() {
        let s = Storage::open_in_memory().unwrap();
        let mut bad = rf("/x.exe", 1);
        bad.kind = "exe".into();
        assert!(s.recent_add(&bad, 10).is_err());
        s.recent_add(&rf("/a/old.docx", 1), 10).unwrap();
        s.recent_rename("/a/old.docx", "/a/new.docx", "new.docx").unwrap();
        let l = s.recent_list(10).unwrap();
        assert_eq!(l[0].path, "/a/new.docx");
        assert_eq!(l[0].name, "new.docx");
    }

    #[test]
    fn recovery_crud() {
        let s = Storage::open_in_memory().unwrap();
        let snap = RecoverySnapshot {
            id: "abc".into(),
            original_path: None,
            name: "Untitled".into(),
            kind: "docs".into(),
            format: "html".into(),
            snapshot_path: "/tmp/x".into(),
            saved_at: 5,
        };
        s.recovery_upsert(&snap).unwrap();
        s.recovery_upsert(&RecoverySnapshot { saved_at: 9, ..snap.clone() }).unwrap();
        let l = s.recovery_list().unwrap();
        assert_eq!(l.len(), 1);
        assert_eq!(l[0].saved_at, 9);
        s.recovery_delete("abc").unwrap();
        assert!(s.recovery_get("abc").unwrap().is_none());
    }
}
