# Tessera Office — Progress Log

Read this first when resuming development. Status legend: ✅ done & tested · 🟡 partial · ⏳ planned (phase).

## Phase 1 (Foundation) — complete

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

## Current phase: 2 (Docs) — in progress

### Phase 2 deliverables so far
| Feature | Status | Notes / where |
|---|---|---|
| DOCX import (custom OOXML reader, JSZip) | ✅ | `modules/docs/docx/read.ts`: styles (Title/Heading/Quote/Code), alignment, line spacing, bold/italic/underline/strike/sub/sup, colour, size, font, highlight, bullet & numbered lists (nested), tables (merges, widths, shading, header rows), inline images, hyperlinks, page breaks, horizontal rules, page size/orientation/margins |
| DOCX export (`docx` library, MIT) | ✅ | `modules/docs/docx/write.ts`; DOCX is now the default save format |
| Dropped-feature warning on import | ✅ | toast lists what was not imported (headers/footers, comments, footnotes, tracked changes, shapes, floating positions) |
| Tables: grid picker, contextual Table tab (rows/cols, delete, merge/split, header row, cell shading), column resize | ✅ | `TablePicker.tsx`, `commands.tsx`, `ribbon.tsx` |
| Pictures: insert (PNG/JPEG/GIF/BMP/WebP, 25 MB cap), scaled to page width | ✅ | `insertPictures` in `commands.tsx` |
| Page setup: size (Letter/A4/Legal/A5/Executive), orientation, margins (Normal/Narrow/Moderate/Wide) | ✅ | `pageSetup.ts`, Layout tab |
| Page break (Ctrl+Enter) | ✅ | `extensions.ts` |
| Recovery snapshots keep full fidelity (`tessera-json`) | ✅ | `adapter.ts` |
| Desktop-office look: app-coloured title bar with app switcher, start pane only on start screens, ribbon card on grey band, Office-style start page per app | ✅ | `styles/office.css`, `TopBar.tsx`, `App.tsx` |
| Ruler (View ▸ Ruler, inches/cm by locale, follows margins & zoom) | ✅ | `modules/docs/Ruler.tsx` |
| Status bar: Page X of Y (estimated from layout until real pagination), word count, Read mode / Print layout buttons, zoom | ✅ | `DocsWorkspace.tsx` |
| Animations: per-app launch splash, gliding text cursor, staggered ribbon groups & start cards, sliding start pane/backstage, page entrance | ✅ | `AppSplash.tsx`, `smoothCaret.ts`, `office.css` (all honour Reduce motion) |

### Phase 2 tests
* 47 TypeScript tests incl. 12 DOCX round-trip/robustness tests and 7 tests reading a real Word-style fixture generated by python-docx (`scripts/make-docx-fixtures.py`).
* Exported DOCX independently verified with LibreOffice (text + PDF + PNG render).
* UI smoke test now covers table picker, contextual Table tab, landscape, Save As .docx, opening a .docx fixture.

### Phase 2 known gaps / remaining work
1. Pagination layout (visible page boundaries), headers/footers, page numbers, columns, section breaks.
2. Indentation that comes only from a Word paragraph *style* (e.g. "List Bullet 2") is not applied — only numbering levels are.
3. Image resize handles/crop/wrap; table borders UI.
4. Find & Replace, format painter, paragraph indent/spacing dialog, borders & shading.
5. PDF export + print preview.
6. Native font enumeration and spell check.
7. DOC/ODT/RTF (optional LibreOffice).
8. "Page X of Y" is an estimate until visual pagination (item 1) lands.

## Later phases
3 Grid · 4 Reader · 5 Google Drive · 6 Advanced · 7 Distribution — see `ARCHITECTURE.md` §13.
