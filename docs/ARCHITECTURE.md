# Qalam Office — Architecture Analysis

Qalam Office is a free, offline-first desktop suite with two modules:

| Module | Purpose | Primary format |
|---|---|---|
| **Qalam Docs** | Word processor | DOCX |
| **Qalam Sheets** | Spreadsheet | XLSX |

> **Scope change (December 2026).** Google Drive integration was dropped at the owner's request;
> §9 and §10 and the Drive rows in §3 are kept only as a record of the original design.
> The PDF Reader (`src/modules/reader/`, PDF.js) views, finds, prints and opens password-protected
> files. Editing that is built: highlights, underlines and notes (also those made in other PDF apps),
> deleting pages, and unlocking with the right password (pdf-lib, and qpdf compiled to WebAssembly).
> Not built from §8: forms, merge/split, PDFium.
> Nothing in the app talks to a server.

The name, icons and colour identity are original. No Microsoft, Google or Adobe
trademarks, logos or assets are used.

---

## 1. Software architecture

```
┌──────────────────────────── Tauri window (system WebView) ────────────────────────────┐
│  React + TypeScript UI                                                                 │
│  ┌──────────┐ ┌──────────────────────────────────────────────────────────────────────┐ │
│  │ Module   │ │ Document tabs · Ribbon (tabs → groups → commands) · Quick access bar │ │
│  │ rail     │ ├──────────────────────────────────────────────────────────────────────┤ │
│  │ Home     │ │  Module workspace                                                     │ │
│  │ Docs     │ │   Docs  → ProseMirror/TipTap editor + pagination layer               │ │
│  │ Grid     │ │   Grid  → canvas virtualised grid + HyperFormula engine             │ │
│  │          │ ├──────────────────────────────────────────────────────────────────────┤ │
│  │ Settings │ │ Status bar                                                            │ │
│  └──────────┘ └──────────────────────────────────────────────────────────────────────┘ │
│  Shared services: command registry · shortcuts · toasts · dialogs · theme · sessions   │
│  Platform adapter (src/platform) ── Tauri IPC in the app, in-memory adapter in tests   │
└───────────────────────────────────────────┬────────────────────────────────────────────┘
                                            │ invoke() / events
┌───────────────────────────────────────────▼────────────────────────────────────────────┐
│ Rust core (src-tauri)                                                                   │
│  storage.rs  SQLite (settings, recent files, recovery index, sync state)               │
│  files.rs    atomic writes, rename/duplicate/delete, recovery snapshots, backups       │
└─────────────────────────────────────────────────────────────────────────────────────────┘
```

Key principles

1. **One shell, three engines.** Modules share the shell, the document-session model
   (open → dirty → save / autosave / recover), the command registry and the ribbon
   component. Each module supplies its own ribbon definition and editor.
2. **Platform adapter.** All native access (files, dialogs, SQLite, keychain) goes through
   `src/platform/`. The Tauri implementation calls Rust commands; a memory implementation
   lets unit tests and browser screenshots run without a desktop window.
3. **Heavy work off the UI thread.** Formula recalculation, XLSX parsing, PDF parsing and OCR
   run in Web Workers or in Rust, never on the main thread.
4. **Data integrity first.** Every save is write-temp → fsync → rename. Autosave writes
   recovery snapshots to the app-data folder, never over the user's file. Cloud uploads
   check the remote revision before overwriting.

## 2. Technology stack

| Layer | Choice | Why |
|---|---|---|
| Desktop shell | **Tauri 2** | Uses the OS WebView (WebView2 on Windows, WebKitGTK on Linux): ~10 MB installers, low RAM, Rust backend, MSI/NSIS/AppImage/DEB/RPM bundlers built in |
| UI | **React 18 + TypeScript + Vite** | Mature ecosystem, strict typing |
| State | **Zustand** | Small, no boilerplate, works outside React (shortcuts, services) |
| Icons | **lucide-react** | Consistent, professional stroke icon set |
| Local DB | **SQLite via rusqlite (bundled)** | No system dependency; one file in the app-data dir |
| Tests | **Vitest** (TS), **cargo test** (Rust), **Playwright** (UI smoke) | |

## 3. Libraries and licences

Licence check performed for every candidate. Project licence: **GPL-3.0-or-later** (see §3.1).

| Need | Library | Licence | Redistribution | Notes / restrictions |
|---|---|---|---|---|
| Desktop | Tauri 2 + plugins (dialog, log) | MIT / Apache-2.0 | Yes | — |
| UI | React, Vite, TypeScript | MIT / MIT / Apache-2.0 | Yes | — |
| Rich-text editing | ProseMirror, TipTap core + free extensions | MIT | Yes | TipTap "Pro" extensions are paid — **not used** |
| DOCX → editor | mammoth.js | BSD-2-Clause | Yes | Semantic import; loses some exact layout (see §12) |
| DOCX fidelity view | docx-preview | Apache-2.0 | Yes | Used for print-faithful preview |
| Editor → DOCX | docx (dolanmiu) | MIT | Yes | Programmatic writer: paragraphs, runs, tables, images, headers/footers, sections |
| DOC / ODT / RTF | LibreOffice `soffice --headless --convert-to` (optional, user-installed) | MPL-2.0 | Run as separate process | Detected at runtime; features degrade gracefully when absent |
| XLSX read/write with styles | ExcelJS | MIT | Yes | Preserves formulas, styles, merges, freeze panes, validation |
| XLS / ODS read | SheetJS Community Edition | Apache-2.0 | Yes | CE cannot write styles, so ExcelJS is the writer |
| Formula engine | **HyperFormula** | GPL-3.0 (or commercial) | Yes, under GPL-3.0 | ~400 Excel-compatible functions, dependency graph, named ranges, cross-sheet refs. Requires our project to be GPL-3.0-compatible → chosen project licence |
| Undo history for presentations | immer | MIT | Yes | Structural sharing: unchanged slides keep their identity, which is how the PPTX writer knows what to copy verbatim |
| PPTX packages | JSZip (already used for DOCX) + the browser's DOMParser/XMLSerializer | MIT (JSZip dual MIT/GPL-3.0) | Yes | No PowerPoint or LibreOffice needed |
| Charts | Apache ECharts | Apache-2.0 | Yes | All required chart types |
| PDF rendering, text layer, search, form widgets | PDF.js | Apache-2.0 | Yes | Canvas rendering; not a browser `<iframe>` viewer |
| PDF modification (pages, annotations, forms, merge/split, watermark) | pdf-lib | MIT | Yes | No encryption support |
| PDF decryption (Unlock PDF, with the user's password) | qpdf 12.2 compiled to WebAssembly (`@neslinesli93/qpdf-wasm`) | Apache-2.0 (qpdf), ISC (wrapper) | Yes | Runs in the PDF worker; 1.3 MB wasm, loaded only when unlocking |
| PDF rasterising / printing fallback | PDFium via `pdfium-render` | BSD-3 / Apache-2.0 (+MIT) | Yes | Ship prebuilt pdfium library |
| OCR | Tesseract (sidecar) or tesseract.js + `eng.traineddata` | Apache-2.0 | Yes | Fully offline |
| Drive auth / HTTP | `oauth2`, `reqwest` crates | MIT / Apache-2.0 | Yes | PKCE loopback flow |
| Token storage | `keyring` crate | MIT / Apache-2.0 | Yes | Windows Credential Manager, Linux Secret Service |
| SQLite | `rusqlite` (bundled) | MIT | Yes | SQLite itself is public domain |

**Rejected:** MuPDF (AGPL-3.0 / commercial — the network clause and commercial licensing are
unnecessary burdens when PDF.js + pdf-lib + PDFium cover the needs); Handsontable (non-commercial
licence since v7); TipTap Pro extensions (paid); SheetJS Pro (paid); any cloud OCR/conversion API.

### 3.1 Licence decision
HyperFormula is the only mature, Excel-compatible JS formula engine with a real dependency graph.
Its free licence is GPL-3.0, so Qalam Office is licensed **GPL-3.0-or-later**. All other
dependencies (MIT, BSD, Apache-2.0, ISC, MPL-2.0) are GPL-3.0-compatible. This keeps the suite free
forever and permits redistribution. If a permissive licence is ever required, HyperFormula would be
replaced by an in-house engine (the formula layer is isolated behind `GridEngine` to allow this).

## 4. Project folder structure

```
qalam-office/
├─ docs/                     ARCHITECTURE.md, PROGRESS.md, BUILDING.md
├─ src/                      React/TypeScript frontend
│  ├─ app/                   shell: App, ModuleRail, DocTabs, StatusBar, CommandPalette
│  ├─ components/            reusable UI: Ribbon, Dialog, Toasts, ContextMenu, Tooltip, Icon
│  ├─ core/                  framework-free logic: file types, shortcuts, commands, sessions
│  ├─ platform/              native adapter: types.ts, tauri.ts, memory.ts
│  ├─ state/                 Zustand stores: settings, workspace (open documents), ui
│  ├─ modules/
│  │  ├─ home/               launcher, recents, search
│  │  ├─ docs/               Writer
│  │  ├─ grid/               Spreadsheet
│  │  ├─ slides/             Presentations (model, PPTX reader/writer, canvas, slide show)
│  │  └─ settings/
│  ├─ styles/                design tokens, themes, animations
│  └─ test/                  test setup
├─ src-tauri/
│  ├─ src/                   main.rs, lib.rs, storage.rs, files.rs, commands.rs, error.rs
│  ├─ capabilities/          Tauri permission manifests
│  ├─ icons/                 generated app icons
│  └─ tauri.conf.json
├─ e2e/                      Playwright UI smoke tests
└─ package.json
```

## 5. Database design (SQLite, `<app-data>/qalam.db`)

```sql
CREATE TABLE schema_version (version INTEGER NOT NULL);

CREATE TABLE settings (               -- key/value, JSON-encoded values
  key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL);

CREATE TABLE recent_files (
  path TEXT PRIMARY KEY, name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('docs','grid','reader')),
  source TEXT NOT NULL DEFAULT 'local',          -- 'local' | 'drive'
  drive_file_id TEXT, size INTEGER,
  opened_at INTEGER NOT NULL, pinned INTEGER NOT NULL DEFAULT 0);

CREATE TABLE recovery_snapshots (     -- autosave / crash recovery
  id TEXT PRIMARY KEY,                -- document session id
  original_path TEXT, name TEXT NOT NULL, kind TEXT NOT NULL,
  snapshot_path TEXT NOT NULL, saved_at INTEGER NOT NULL);

-- Phase 5
CREATE TABLE drive_files (            -- local mirror of Drive metadata
  drive_file_id TEXT PRIMARY KEY, name TEXT, mime_type TEXT, parent_id TEXT,
  remote_md5 TEXT, remote_version INTEGER, remote_modified INTEGER,
  local_path TEXT, local_hash TEXT, offline_pinned INTEGER DEFAULT 0,
  sync_state TEXT);                   -- synced | local_ahead | remote_ahead | conflict
CREATE TABLE sync_queue (
  id INTEGER PRIMARY KEY, drive_file_id TEXT, op TEXT, attempts INTEGER,
  next_attempt_at INTEGER, last_error TEXT);

-- Phase 6
CREATE TABLE file_versions (id INTEGER PRIMARY KEY, path TEXT, snapshot_path TEXT, created_at INTEGER);
```

Migrations are applied in order by `storage.rs` using `schema_version`.

## 6. Writer (Qalam Docs) strategy

* **Editing model:** ProseMirror (via TipTap) document schema extended with: page/section
  breaks, columns, headers/footers, footnotes, comments, tracked insert/delete marks, fields
  (page number, date, TOC), images with wrap/crop attributes, tables with merge/split.
* **Pagination:** ProseMirror is flow-based. A layout pass measures rendered blocks and
  places them into fixed-size page frames (A4/Letter/Legal/custom, margins, orientation),
  splitting paragraphs and table rows across pages. Headers/footers render per page.
* **DOCX import:** custom OOXML reader (JSZip + XML) mapping `w:p`, `w:r`, `w:tbl`, `w:sectPr`,
  numbering, styles, headers/footers, images into the schema. mammoth.js is the fallback for
  unusual documents. **DOCX export:** `docx` library builds the package from the schema.
* **Other formats:** TXT, HTML native; RTF/ODT/DOC via LibreOffice when installed.
* **PDF export / print:** paginated pages rendered to print CSS → WebView print-to-PDF; on
  Linux WebKitGTK and Windows WebView2 both expose native print dialogs.
* **Spell check:** Hunspell dictionaries (LGPL/MPL, per-language) via `nspell` (MIT) in a worker.

## 7. Spreadsheet (Qalam Sheets) strategy (as built)

* **Grid:** custom `<canvas>` renderer over a native scroll container; only visible cells are
  drawn. A hidden textarea keeps keyboard/clipboard focus; an overlay textarea is the in-cell
  editor. Frozen panes, merges, multi-range selection, fill handle, column/row resize and hide.
  Row/column positions come from `Axis` (`layout.ts`), which binary-searches size overrides.
* **Model:** sparse cells per sheet plus per-sheet metadata (sizes, merges, freeze, filter,
  page setup) — `model.ts`, `engine.ts`.
* **Formula engine:** HyperFormula 3.5.0 (pinned; 4.x is not GPL) on the main thread. Cross-sheet
  references, absolute/relative references, sheet rename keeps formulas. The Insert Function
  catalogue lists only functions HyperFormula really implements (`functions.ts`).
* **I/O:** ExcelJS for XLSX (values, formulas, styles, number formats, merges, freeze, widths,
  heights, hidden rows/cols, page setup); in-house CSV/TSV parser (UTF-8, Windows-1252 fallback).
* **Not built:** charts, pivot tables, conditional formatting, comments, pictures, data
  validation, XLS/ODS.

## 8. PDF Reader (Qalam PDF) strategy — viewer built; editing not built

* **Rendering:** PDF.js (`pdfjs-dist`) in a worker. Virtualised page list: only pages near the
  viewport are rendered; canvases recycled. Text layer for selection/copy, find controller for
  search, outline/thumbnails from the PDF.js API.
* **Annotations:** in-app annotation model (highlight/underline/strike via text-layer quads, ink,
  free text, shapes, arrows, sticky notes) → written as **standard PDF annotation objects** with
  pdf-lib so they appear in any reader. Original page content streams are never re-encoded.
* **Page management:** pdf-lib `copyPages` (rotate, delete, reorder, extract, merge, split, insert,
  duplicate, crop boxes, watermark/stamps).
* **Forms:** PDF.js AnnotationLayer for interactive fields; values written with pdf-lib form API.
* **Signatures:** drawn/typed/imported image stamped as appearance — clearly labelled
  "visual signature (not cryptographically verified)". Optional PAdES digital signing later.
* **Security:** password-protected PDFs opened via PDF.js password callback; encrypted export via
  qpdf; JavaScript in PDFs is **never executed** (PDF.js `enableScripting: false`); warnings shown
  for embedded files, launch actions and external links.

## 8a. Presentations (Qalam Slides) strategy (as built)

* **Model** (`modules/slides/model.ts`): slides of positioned elements in points (1 pt = 12 700
  EMU): shapes with preset or custom geometry, text boxes and placeholders, pictures (with crop),
  tables, groups, and "raw" elements for what the editor cannot edit (charts, SmartArt, OLE, media,
  ink). Colours stay theme references (`accent1/lumMod:75000`) so a theme change recolours the deck.
* **Reading** (`pptx/read.ts`): theme, master, all layouts and slides, with placeholder
  inheritance (slide → layout → master text styles) for position and text look. Everything the model
  does not cover is kept as the original XML (per element, paragraph, run, body, table, animation
  and transition) and listed in an info bar ("kept as-is, not editable here"), never dropped.
* **Writing** (`pptx/write.ts`): starts from a copy of the original package. Slides that were not
  changed are copied byte for byte; changed slides are regenerated, and elements that were not
  changed are written back from their original XML. Duplicated slides get their own copies of
  charts, notes and diagrams. Deleting a slide removes its notes and comments and fixes sections
  and custom shows. New presentations come from a template package built in code
  (`pptx/template.ts`: our own master, seven layouts and theme).
* **Rendering** (`render.tsx`): HTML + SVG at the slide's size in points, scaled with a CSS
  transform; the same renderer draws the canvas, the thumbnails (lazily, off-screen ones not at
  all), the slide show and the print/PDF output. Fonts that are usually missing on Linux fall back
  to metric-compatible ones (Calibri → Carlito, Arial → Liberation Sans).
* **Editing**: pointer gestures for move (with snapping guides), resize, rotate, crop, line
  ends and drawing; TipTap for text with one "run" mark so bold/italic/size set explicitly to
  "off" in the file stays off. Undo/redo keeps up to 100 snapshots of the immutable model.
* **Animations and transitions**: entrance effects appear, fade, fly in, wipe, zoom; transitions
  fade, push, wipe, cover, split, zoom, with duration, delay, order and start (on click / with /
  after previous). Played with CSS keyframes. Effects from a file that the editor cannot rebuild
  are kept as XML and play as a simple appear/fade.
* **Slide show**: full screen through Tauri (`setFullscreen`) or the Fullscreen API; any window
  size and aspect ratio (letterboxed); arrows, Page Up/Down, Space, Enter, Backspace, Home, End,
  Esc, mouse click and wheel; hidden slides are skipped.
* **PDF export**: the print path with `@page { size: <slide size> }` and one page per visible
  slide; the system print dialog saves it as a vector PDF on Windows and Linux.

## 9. Google Drive integration architecture — dropped, not built

* **OAuth 2.0 for installed apps** with PKCE and a loopback redirect (`http://127.0.0.1:<random>`),
  handled entirely in Rust. No intermediary server.
* **Credentials are never hardcoded.** The user supplies their own OAuth client ID (Google Cloud
  console, "Desktop app" type, free) in Settings; a guided setup explains the steps. Tokens
  are stored in the OS keychain via `keyring`.
* **Scopes:** `drive.file` by default (files the app opens/creates). Full browsing of an existing
  Drive needs `drive` (a *restricted* scope). For a personal client ID that is allowed for the
  owner's own account without Google verification; the UI explains the trade-off and lets the user
  choose.
* **Google Docs/Sheets:** native Workspace files are not binary files; they are imported via
  `files.export` to DOCX/XLSX and shown with a "Google Docs (converted copy)" badge. Saving back
  either creates a DOCX/XLSX alongside or re-imports into the Google file via `files.update`
  with conversion — the user chooses explicitly. Perfect fidelity is **not** promised.

## 10. Offline synchronisation strategy — dropped, not built

* Every Drive file opened is mirrored into `<app-data>/drive-cache/<fileId>` with metadata in
  `drive_files` (remote `md5Checksum`, `version`, `modifiedTime`).
* Local edits mark `local_ahead` and enqueue an upload in `sync_queue` (exponential back-off).
* Before upload the client fetches remote metadata. If remote version ≠ last-seen version and the
  local copy also changed → **conflict**: never overwrite; offer *Keep mine (upload as new
  revision)*, *Keep theirs*, or *Keep both (save copy)*.
* Change detection uses the Drive `changes.list` page token; background sync runs on an interval
  and on network-reconnect events.

## 11. Security considerations

* Tauri capability manifests grant only the commands/plugins used; no shell plugin.
* Content Security Policy restricts scripts to the bundle; no remote code.
* File access goes through Rust commands that canonicalise paths; renderer has no raw FS access.
* PDF scripting disabled; external links require confirmation.
* OAuth tokens only in the OS keychain; no telemetry; no upload without explicit user action or a
  file the user placed under sync.
* Atomic saves + recovery snapshots + rolling backups prevent data loss.

## 12. Technical limitations (honest assessment)

* **Exact DOCX fidelity is not achievable** by any non-Microsoft engine (LibreOffice included).
  Complex floating layouts, SmartArt, embedded OLE objects, some field codes and exotic
  numbering will be approximated. The target is "everyday documents round-trip cleanly".
* **Legacy DOC/XLS/ODT/RTF write** relies on an optional LibreOffice install.
* **PDF → DOCX** conversion is heuristic (text runs, simple tables, images); complex layouts
  will not convert perfectly.
* **Printing** uses the WebView's native print path; per-printer advanced options vary by OS.
* **Drive full-browse scope** requires the user's own Google Cloud OAuth client (free) because
  restricted-scope verification for a public client ID requires a paid security assessment.
* **Native Google Docs/Sheets** can only be imported/exported through conversion.
* **OCR** accuracy depends on scan quality; large documents are slow on low-end CPUs.
* **PPTX**: charts, SmartArt, equations, video/audio and OLE objects are shown as their saved
  preview picture or a labelled placeholder and saved back unchanged; they cannot be edited.
  Shadows, glow, reflection, 3-D and some pattern fills are not drawn. Speaker notes are kept but
  not shown. Text autofit is approximated, so a line may wrap differently from PowerPoint.
* **WebKitGTK** (Linux) is slower than Chromium for very large canvases; virtualisation mitigates.

## 13. Roadmap

| Phase | Scope | Status |
|---|---|---|
| 1 Foundation | Tauri shell, SQLite, settings, themes, ribbon, home, recents, open/save/autosave/recovery, shortcuts, command search | Done |
| 2 Docs | Formatting, tables, images, headers/footers, DOCX import/export, PDF export via print | Done (see PROGRESS.md for gaps) |
| 3 Grid | Canvas grid, editing, formatting, formulas, sort/filter, XLSX/CSV, print | Done (no charts) |
| 3b Slides | Presentations: PPTX open/edit/save, layouts, themes, objects, animations, transitions, slide show, PDF export | Done (see PROGRESS.md for gaps) |
| 4 Reader | — | Dropped |
| 5 Drive | — | Dropped |
| 6 Advanced | Track changes, comments, pivots, charts, templates | Not started |
| 7 Distribution | Code signing, security review, CI installers | Installers configured in CI; signing not done |
