# Tessera Office — Progress Log

Read this first when resuming development. Status legend: ✅ done & tested · 🟡 partial · ⏳ planned (phase).

## Current phase: 1 (Foundation) — complete

### Phase 1 deliverables
| Feature | Status | Notes / where |
|---|---|---|
| Tauri 2 desktop shell (Rust + React/TS) | ✅ | `src-tauri/`, `src/` |
| SQLite storage with migrations | ✅ | `src-tauri/src/storage.rs` (settings, recent files, recovery index) |
| Atomic file writes, rename, duplicate, delete-to-trash | ✅ | `src-tauri/src/files.rs` |
| Binary-safe IPC (raw bodies, percent-encoded path headers) | ✅ | `commands.rs`, `src/platform/tauri.ts` |
| Platform adapter (Tauri + in-memory for tests/browser) | ✅ | `src/platform/` |
| App shell: module rail, top bar, document tabs, status bar | ✅ | `src/app/` |
| Ribbon (tabs, groups, large/small buttons, split buttons, dropdowns, selects, rich tooltips, collapse/peek) | ✅ | `src/components/Ribbon.tsx` |
| Quick Access Toolbar (customizable: Settings + right-click ribbon button) | ✅ | `TopBar.tsx`, `Settings.tsx` |
| Command registry + global shortcuts + command search (Alt+Q) | ✅ | `src/services/commands.ts`, `CommandPalette.tsx` |
| File backstage (Info / New / Open / Save / Save As / Rename / Print / Close / Options) | ✅ | `Backstage.tsx` |
| Home: new cards, recent files (filter, search, pin, rename, duplicate, remove, delete), recovery banner | ✅ | `modules/home/Home.tsx` |
| Themes: light / dark / system, accent colours (presets + custom), reduce motion | ✅ | `useTheme.ts`, `styles/tokens.css` |
| Settings persisted in SQLite | ✅ | `state/settings.ts`, `modules/settings/` |
| Document lifecycle: new/open/save/save as/rename/close, unsaved-changes prompts (tab & window close) | ✅ | `services/documents.ts` |
| Crash recovery snapshots + restore; optional AutoSave to file | ✅ | `documents.ts` (`autosaveTick`) |
| Toasts, modal dialogs, context menus, animations (60 fps CSS transforms/opacity only) | ✅ | `components/`, `styles/app.css` |
| Docs (head start on Phase 2): TipTap editor with fonts, sizes, B/I/U/S, sub/sup, colour, highlight, case, clear formatting, alignment, line spacing, lists, quote, code, styles, links, date/time, word count, zoom, read mode, print | ✅ | `modules/docs/` |
| Docs formats: HTML and TXT open/save | ✅ | `modules/docs/convert.ts` |
| Linux packages: DEB, RPM, AppImage | ✅ built locally | `npm run app:build` |
| Windows installers: NSIS EXE + MSI | 🟡 configured; built by CI on `windows-latest` (not verifiable from the Linux dev box) | `.github/workflows/build.yml` |

Planned ribbon features are visible but **disabled**, with a tooltip naming the phase they arrive in.
No button pretends to work.

### Tests
* Rust: 13 unit tests (`npm run test:rust`): migrations, settings, recents ordering/pin/trim, recovery CRUD, atomic write, rename safety, duplicate naming, path validation, header decoding.
* TypeScript: 27 tests (`npm test`): paths, file-type phase gating, shortcut matching (incl. non-Latin layouts), fuzzy search, settings sanitising/persistence, HTML sanitising, text decoding, and full document lifecycle integration (save/reopen, cancel, dirty prompts, recovery & restore, autosave, rename/duplicate/trash, edit-during-save race).
* UI smoke (`npm run build && npm run test:e2e`): drives the built UI in Chromium through 15 steps (editing, ribbon state, shortcuts, palette, theme, backstage, save, unsaved prompt, recents, settings).

### Known limitations of Phase 1
* Docs uses a continuous page (no pagination, headers/footers or page setup yet) → Phase 2.
* Font list is curated; any installed font can be typed. Native system-font enumeration → Phase 2.
* The ribbon Paste button needs clipboard permission on some systems; Ctrl+V always works.
* File paths from the renderer are validated as absolute but not yet restricted to user-chosen paths (scope tracking → Phase 7 security review).
* Custom keyboard shortcut rebinding UI not yet built (registry supports it).

## Next: Phase 2 — Docs (start here)
1. Add `jszip` + custom OOXML reader → DOCX import (`modules/docs/docx/read.ts`), `docx` library writer → DOCX export. Bump `CURRENT_PHASE`/`openPhase` for docx in `core/fileTypes.ts`.
2. Pagination layout pass + page setup (size, margins, orientation, columns), headers/footers, page numbers, page/section breaks.
3. Tables (TipTap table extensions, MIT) with merge/split/resize/borders/shading; images (insert, resize, crop, wrap).
4. Find & Replace panel, format painter, paragraph indent/spacing, borders & shading.
5. PDF export via print-to-PDF path; print preview.
6. Native font enumeration (`fontdb` crate) and Hunspell spell-check worker.
7. DOC/ODT/RTF via optional LibreOffice detection.
Write round-trip tests with a DOCX fixture corpus under `src/modules/docs/__fixtures__/`.

## Later phases
3 Grid · 4 Reader · 5 Google Drive · 6 Advanced · 7 Distribution — see `ARCHITECTURE.md` §13.
