# Qalam Office — Progress Log

**Scope (December 2026):** Docs, Grid and a PDF viewer. Google Drive was dropped at the owner's request. The PDF module views files only; it does not edit or annotate them.

**Name (December 2026):** the suite was renamed from Tessera Office to **Qalam Office** (qalam = pen in Urdu). Apps: Qalam Docs, Qalam Sheets (was Grid), Qalam PDF. Icons are our own folded-page designs in `public/icons/`; the app icon files in `src-tauri/icons/` are generated from `public/icons/suite.svg` with `npx tauri icon`. The app identifier changed to `org.qalam.office`, so settings and recent files from the old name are not carried over. Internal file-format tags (`tessera-json`, CSS class `tessera-doc`) keep the old name so saved recovery data still loads.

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

No button pretends to work: anything not built is simply not in the ribbon.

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

## Phase 2 (Docs) — done

| Feature | Status | Notes / where |
|---|---|---|
| DOCX import (custom OOXML reader, JSZip) | ✅ | `modules/docs/docx/read.ts`: styles, alignment, spacing, indents, character formatting, lists (nested), tables (merges, widths, shading, header rows), images, hyperlinks, page breaks, rules, page setup, headers/footers, columns, borders/shading |
| DOCX export (`docx` library, MIT) | ✅ | `modules/docs/docx/write.ts`; DOCX is the default save format |
| Dropped-feature warning on import | ✅ | toast lists what was not imported (comments, footnotes, tracked changes, shapes, floating positions) |
| Tables, pictures, page setup, page break | ✅ | Insert/Layout tabs, contextual Table tab |
| Find & Replace (match case, whole word, replace one/all) | ✅ | `FindPanel.tsx` |
| Format painter, paragraph dialog (indents, spacing), borders & shading | ✅ | `formatPainter.ts`, `paragraph.ts` |
| Headers/footers with page fields, page numbers, columns, table of contents, symbols | ✅ | `HeaderFooter.tsx`, `moreCommands.tsx` |
| Print and Export to PDF (via the system print dialog) using page size, margins, header, footer | ✅ | |
| Ruler, read mode, zoom, word count, Office-style look and animations | ✅ | |

### Docs known gaps
1. No visual page boundaries while editing (continuous page); "Page X of Y" is estimated. Printing paginates correctly.
2. Indentation that comes only from a Word paragraph *style* is not applied.
3. No image resize handles/crop/wrap; no table borders UI.
4. No spell check, no native font list, no DOC/ODT/RTF.
5. No track changes or comments.

## Phase 3 (Grid) — done

| Feature | Status | Notes / where |
|---|---|---|
| Canvas grid: scrolling, zoom (Ctrl+wheel), freeze panes, gridlines/headings toggles | ✅ | `GridView.tsx`, `render.ts`, `layout.ts` |
| Selection: click/drag/Shift/Ctrl multi-range, whole rows/cols, Ctrl+arrows, Home/End, PgUp/PgDn, Name box & Go To (incl. `Sheet!A1`) | ✅ | `actions.ts` |
| Editing: type to replace, F2, Alt+Enter newline, Ctrl+Enter fill selection, Tab/Enter return-to-column | ✅ | |
| Formulas (HyperFormula 3.5, GPL-3.0): point mode by click/drag/arrows, coloured references, F4 absolute toggle, auto-close brackets, AutoSum (Alt+=), Insert Function dialog (Shift+F3), cross-sheet references, show formulas (Ctrl+`) | ✅ | `engine.ts`, `functions.ts` |
| Clipboard: cut/copy/paste within the app and as TSV/HTML to other apps; Paste values/formulas/formats/transpose; formulas shift on paste | ✅ | |
| Fill handle (series and copy), fill down/right | ✅ | |
| Formatting: font, size, B/I/U/S, colours, borders, alignment, wrap, merge, number formats, cell styles, Format Cells (Ctrl+1), format painter | ✅ | `commands.tsx`, `format.ts` |
| Rows/columns: insert, delete, resize, autofit, hide/unhide | ✅ | |
| Sheets: add, delete, rename, duplicate, move | ✅ | `GridWorkspace.tsx` |
| Data: sort A–Z/Z–A and custom sort, AutoFilter (Ctrl+Shift+L), remove duplicates, find & replace | ✅ | |
| Page layout and print: orientation, paper, margins, print gridlines/headings | ✅ | `print.ts` |
| Files: XLSX open/save (ExcelJS), CSV/TSV open/save, recovery snapshots | ✅ | `xlsx.ts`, `adapter.ts` |
| Status bar: Ready/Enter/Edit/Point, Average/Count/Sum | ✅ | |

### Grid known gaps
1. No charts, pivot tables, conditional formatting, comments, pictures or data validation.
2. No XLS/ODS. CSV/TSV save only the active sheet (a toast says so).
3. XLSX features Qalam can't show are dropped on import (a toast lists them).
4. Linux WebKitGTK may not print header/footer margin boxes.

## PDF viewer (Qalam PDF) — done (view only)
| Feature | Status | Notes |
|---|---|---|
| Open .pdf (Open dialog, Home card, recents, Open with, drag-drop) | ✅ | |
| Continuous page view, only visible pages rendered | ✅ | Text is selectable and copyable |
| Zoom in/out, Ctrl+wheel, fit width, fit page, actual size | ✅ | |
| Rotate view left/right | ✅ | The file is not changed |
| Thumbnails, page number box, Go to page, first/prev/next/last | ✅ | |
| Find (match case, whole word), highlights, next/previous | ✅ | |
| Print (pages rendered at 150 dpi) | ✅ | |
| Password-protected files; damaged files show an error | ✅ | |
| Document properties | ✅ | |
| Annotate, fill forms, edit, merge/split pages | ⏳ | Not built |
| Clickable links and the outline (bookmarks) panel | ⏳ | Not built |
| Scanned PDFs (OCR) | ⏳ | Not built: pages show, but there is no text to find |

## QA pass (December 2026) — bugs found and fixed
* Grid: `TRUE`/`FALSE` typed in formulas gave `#NAME?`, which broke `VLOOKUP(...,FALSE)`.
* Grid: `CONCAT`, `AVERAGEIFS`, `RANK`, `MODE` were missing.
* Grid: formula results did not take the date/currency/percent format of their inputs (`=A1+1` on a date showed a number).
* Grid: dates and long numbers showed `####` in default-width columns; the column now widens.
* Grid: after typing in the Name box and pressing Enter, focus sometimes jumped back to the Name box.
* All modules: Ctrl+P did nothing in Grid (Print was only enabled for Docs).
* Docs: Undo after Replace All also undid the typing before it.
* PDF: search highlights could land on the wrong line; fit-page view was off-centre.

Known limits found in QA (not fixed):
* Grid: array constants such as `{1,"a";2,"b"}` give `#VALUE!`; `LET` and `INDIRECT` are not supported.
* UI smoke test: the Grid fill-handle step fails now and then; it was not reproduced by hand.

## Tests (current)
* TypeScript: 126 tests (`npm test`): core, documents lifecycle, DOCX round-trips, paragraph logic, Grid engine/format/files/filter/find/layout/print/extra functions, PDF search.
* Rust: 23 tests (`npm run test:rust`).
* UI smoke (`npm run build && npm run test:e2e`): steps covering Docs, Grid and PDF (typing, formulas, pointing, fill handle, copy/paste, filter, sort, sheets, save XLSX and reopen). It passed 6 of 7 runs on the final build; the one failure was not reproduced.

## Opening files from the system
* "Open with", double-clicking a .docx/.xlsx/.csv, and dragging files onto the window open them in the app (`src-tauri/src/launch.rs`, `openHandedFiles` in `services/documents.ts`).
* Only one copy of the app runs: opening another file hands it to the open window.
* PDFs open in the PDF viewer.

## Windows signing / Smart App Control
* The NSIS/MSI installers are unsigned, so Smart App Control blocks them.
* CI also builds Microsoft Store packages (`packaging/msix/`). Publishing through the Store gets them signed by Microsoft for free: steps in `docs/STORE.md`. Needs the owner's Partner Center account; not done yet.

## Zoom, window size and PDF notes (Dec 2026)
* Zoom works the same in Docs, Sheets and PDF: Ctrl + plus/minus/0, Ctrl + mouse wheel, and trackpad pinch (also WebKitGTK gesture events on Linux). Zoom keeps the point under the pointer in place and animates.
* Docs fits the page to the window width on its own until you zoom by hand; Ctrl+0 goes back to fit.
* Shortcuts that clashed with zoom moved: Docs subscript/superscript are now Ctrl+Alt+, and Ctrl+Alt+. ; Sheets insert/delete rows are Ctrl+Alt+Plus and Ctrl+Alt+-.
* The window maximizes on first start when its default size doesn't fit the screen (for example 1366x768 laptops). Minimum size is 640x460.
* Ribbon groups fold into drop-down buttons from the right when the window is narrow; the title bar and status bar hide less important items.
* Windows installer (NSIS) gives .docx, .xlsx, .csv and .pdf files their own icons. Not tested on Windows yet; the MSI installer does not set these icons.
* PDF: highlight text in six colours, add sticky notes, add comments to highlights, change colour or delete. Saving writes standard PDF annotations (they show in other PDF readers) and keeps the original file's other content. Password-protected PDFs can be viewed but not annotated. E2E test: `e2e/qa-annot.mjs`.

## Window, layout, pinch zoom and smoothness (Dec 2026)
* Window: the old start-up code maximized the window while it was still hidden on screens smaller than 1360×860. Windows then kept the oversized default as the "restore down" size, so restoring gave a window bigger than the screen whose edges could not be dragged. Now (`src-tauri/src/window.rs`) the default size (1280×800) is fitted to the screen, the window is shown before it is maximized, and size, position and maximized state are remembered between starts (`window.json` in the app data folder). A saved position on a monitor that is gone falls back to a centred window. Minimum size 640×460.
* Pinch zoom on Windows: Tauri turns WebView2 pinch zoom off by default (`zoomHotkeysEnabled`), which also stops Precision Touchpad pinches from reaching the page. It is on now; the app cancels every ctrl+wheel and Ctrl +/-/0 so the web view never scales the interface, and touchscreen pinch is blocked by `touch-action`. A wheel notch under display scaling (125%, 150%) was mistaken for a pinch and jumped the zoom; fixed.
* Docs zoom on long documents: CSS zoom re-lays out the whole document each frame (about 9 fps on 100 pages). The page is now scaled on the GPU while zooming and laid out once when it settles, in the same position (60 fps).
* PDF: pages were off-centre and cut off when a PDF mixed portrait and landscape pages; thumbnails are slimmer in small windows; jumping to a nearby page scrolls smoothly; zoom steps animate. Highlights and notes are read and written in a background worker, so opening or editing a large PDF no longer freezes the window.
* Home and Settings adapt to the space they have (container queries): no sideways scrolling at 640 px.
* Motion: the File menu animates out as well as in, the PDF sidebar slides in, small buttons give press feedback, loading pages shimmer; all follow the reduced-motion setting, including the zoom animation.
* Tests: `e2e/qa-layout.mjs` (every screen at 640×460 to 1920×1040 plus a resize stress run: no control off-screen, clipped or covered, no sideways scrolling), `e2e/qa-zoom.mjs` (pinch in/out, wheel notch, two-finger scroll, shortcuts in Docs, Sheets and PDF). Native window behaviour was checked on Linux (Xvfb + openbox) at 1366×768 and 1920×1080; not yet on a real Windows PC.
* Known, unchanged: `e2e/qa-grid.mjs` reports 3 Sheets mismatches (SUM of a percent and a currency cell shown as a percent, VLOOKUP with an array constant, 1E+20 formatting); they fail the same way on the previous release.

## New-file menu, direct opening, PDF editing, Linux (Dec 2026)
* **Right-click › New (Windows):** the installer adds "Document" and "Spreadsheet" to Explorer's New menu (`src-tauri/windows/hooks.nsh`). Explorer copies a blank template (`src-tauri/templates/`, made by the app's own writers and checked by `src/core/templates.test.ts`, python-docx and openpyxl), names it "New Document.docx" / "New Spreadsheet.xlsx", and adds " (2)" itself when the name is taken. The keys live under Qalam Office's own file types (`.docx\QalamOffice.Document\ShellNew`), so Microsoft Office's entries are never touched; the uninstaller removes ours. The names avoid the words Word and Excel (trademarks). The NSIS script compiles with makensis 3; not yet run on a real Windows PC.
* **Right-click › New (Linux):** on first start the app copies the two templates into the XDG Templates folder (GNOME Files, Nemo, Caja, Thunar show them under New Document) and adds `.desktop` links in `~/.local/share/templates` (KDE Dolphin's Create New). Existing files are never overwritten and deleted ones are not put back (`src-tauri/src/templates.rs`, 3 tests). The .deb already registers the app for .docx/.xlsx/.csv/.pdf (`Exec=qalam-office %F`).
* **Opening a file directly:** a file opened from the file manager (or several) shows a short "Opening …" screen and then the document: Home, recent files or another document never flash first. Paths with spaces and symbols work; a missing file shows a message and then Home; a normal start still shows Home (`e2e/qa-launch.mjs`). .doc and .xls (old binary formats) are not supported and say so.
* **PDF annotations from any app:** highlights, underlines, strikethroughs, squiggles and notes made in other PDF apps are read, drawn, re-coloured, commented, replied to and deleted; their author, dates and ids are kept when saving. Drawings, shapes, stamps, text boxes and other kinds are listed and can be commented on or deleted (pdf.js draws them, so their colour and shape can't be changed). A Comments panel lists everything by page, with filters, right-click menus, "Remove highlights" and "Highlight colour". Flattened annotations (already part of the page image) can't be edited by any viewer.
* **Highlights are painted into the page image** with multiply blending. CSS blending over the canvas was unreliable in WebKitGTK (text washed out on Linux).
* **Delete pages:** select thumbnails (click, Ctrl+click, Shift+click, Ctrl+A), then Delete, the right-click menu, or Organize › Delete pages (also takes "2, 4-6"). A confirmation names the pages and the comments on them. Ctrl+Z / Undo brings them back until the file is saved. Objects only the deleted pages used are removed, so the file shrinks.
* **Unlock PDF:** a protected PDF shows what is protected. Unlock removes the open password once it was typed to open the file; restrictions (no printing, no changes…) are removed only with the permissions (owner) password, which is checked by qpdf. Wrong passwords are refused; nothing is guessed. The unlocked file replaces the open one in memory only.
* **Save / Save a Copy (all apps):** Save a Copy writes the current state to a new file and leaves the original and the open document unchanged. Save over the original asks first when pages were deleted or protection removed, and when another app changed the file since it was opened (Cancel / Save a copy / Replace). Auto-save never overwrites in those cases; it keeps a recovery snapshot instead.
* **Fixed:** every save added two small content streams per annotated page (pdf-lib's addAnnot "normalizes" the page), and old appearance streams were left behind, so files grew a little with each save. Saving twice now gives the same size.
* **Linux pinch:** WebKitGTK does not give touchpad pinches to the page (and its gesture events are Apple-only), so a GTK zoom gesture on the web view takes the pinch and sends it to the app (`src-tauri/src/pinch.rs`); the document zooms as on Windows instead of the whole window. Builds and runs on Linux; not tried with a physical touchpad here (no touchpad in the test machine).
* Tests: vitest 121; Rust 21; `e2e/qa-pdfedit.mjs` (44 checks: other app's annotations, reply, shape deletion, page delete/undo/renumbering, Save a Copy, overwrite warning, file size, unlock with open password and with permissions password, wrong password, read-only without it); native Linux build under Xvfb opens a PDF from the command line and installs the templates.

## Slides: presentations (Dec 2026)
A fourth app, **Qalam Slides** (rail, Home card, Ctrl+Alt+4, File › New presentation), opens, edits and saves PowerPoint presentations (.pptx). No PowerPoint or LibreOffice is needed. Design notes: ARCHITECTURE.md §8a.
* **Create:** a blank presentation, or one of four coloured themes from the Slides start screen. Seven layouts: Title Slide, Title and Content, Section Header, Two Content, Comparison, Title Only, Blank.
* **Slides:** new (Ctrl+M, or pick a layout), duplicate, delete, hide, change layout, copy/paste between presentations. Thumbnails on the left: click, Ctrl/Shift+click, drag to reorder (with auto-scroll), right-click menu.
* **Objects:** text boxes; about 35 shapes, lines and arrows; pictures (insert, paste from the clipboard, resize keeping proportions, crop with handles, picture fill); tables (pick a size, type in cells, insert/delete rows and columns, header row and banding).
  * Move with snapping guides to the slide centre/edges and other objects; resize; rotate (Shift: 15° steps); arrow keys nudge (Shift ×10).
  * Group/ungroup; bring forward/to front; align and distribute; exact position, size and rotation in the Format pane.
* **Text:** font, size, colour, bold, italic, underline, strike, grow/shrink, clear formatting; alignment, vertical anchor; bullets, numbering (1. a. i. …) and list levels (Tab / Shift+Tab).
* **Design:**
  * Themes (colours + fonts), theme fonts and colours separately.
  * Slide background: solid, gradient or picture, this slide or all.
  * Slide size 16:9 / 4:3 / 16:10 / A4 (content is scaled).
* **Undo/redo** for everything (Ctrl+Z / Ctrl+Y, 100 steps; typing and dragging merge into one step).
* **Animations:** appear, fade, fly in, wipe, zoom, with direction, start (on click / with / after previous), duration, delay and order, in the Animation pane; preview on the canvas.
* **Transitions:** fade, push, wipe, cover, split, zoom, with direction, duration, "advance after", "apply to all"; preview.
* **Slide show:** from the beginning (F5) or the current slide (Shift+F5), full screen.
  * Next: → ↓ Page Down, Space, Enter, click or wheel. Previous: ← ↑ Page Up, Backspace. Also Home and End.
  * Esc ends the show. Hidden slides are skipped.
  * On-screen controls that fade out with the mouse pointer; any screen size or aspect ratio (black bars).
* **PPTX fidelity:**
  * Slides that were not changed are saved byte for byte. Objects that were not changed keep their original XML, and edited ones keep every property the editor does not know.
  * Charts, SmartArt, equations, media and OLE objects are kept, shown as their preview or a labelled box, and listed in a yellow bar ("Kept as-is, not editable here") so nothing is silently removed.
  * Duplicating a slide with a chart copies the chart. Deleted slides take their notes and comments with them; sections are updated.
  * Files written by Qalam Slides open in python-pptx and LibreOffice Impress.
  * .ppt and .odp are refused with a message to save as .pptx.
* **Save / Save As / Save a Copy / recovery / unsaved-changes warning** work as in the other apps. **Export to PDF** uses the print dialog with one page per visible slide at the slide's size (vector text).
* **Windows/Linux integration:**
  * .pptx file association with its own orange icon.
  * Right-click › New › Presentation in Windows Explorer (installer).
  * A "New Presentation.pptx" template in the Linux Templates folder and in Dolphin's Create New. It is added for existing users too: the template marker now lists the names installed.
* **Tests:**
  * `src/modules/slides/pptx/roundtrip.test.ts`: read; untouched slides kept byte-identical; edit, new, duplicated (chart copied) and deleted slides, transition and animation round-trip; template.
  * `shippedTemplate.test.ts`.
  * Rust test for the template upgrade.
  * `e2e/qa-slides.mjs`: the ten checks of the request — create; add/edit slides with bullets and levels; insert text box, shape, picture, table; duplicate and drag-reorder with undo/redo; theme + bold/italic; transition to all + fly-in + preview; slide show keys and from-current; open/edit/save the sample PPTX (chart kept); save, reopen and compare everything; PDF export page count.
  * `e2e/qa-layout.mjs` now includes the Slides screens.
* **Native Linux check (release build, WebKitGTK 2.52, Xvfb + openbox):**
  * Opened the sample .pptx from the command line.
  * F5 went full screen; → advanced; Esc came back to the edited slide.
  * Edited the title, added a slide with Ctrl+M and saved with Ctrl+S. python-pptx then read both edits, with the picture, group, table and chart kept.
  * The presentation template was added to the Linux templates.
* **Performance:** a 300-slide deck opens in about 1.3 s in the browser build. Only visible thumbnails are drawn, scrolling them runs at about 56 fps, and saving takes about 0.5 s.
* **Windows:** CI runs `e2e/qa-slides.mjs` on windows-latest with Edge (the WebView2 engine) and Chromium, and on Ubuntu with WebKit and Chromium. The NSIS hooks for .pptx are written the same way as the .docx/.xlsx ones. Not yet tried on a physical Windows PC.
* **Not done / limits:**
  * Speaker notes are kept but not shown or editable.
  * No charts, SmartArt, video or audio editing (kept as-is).
  * Shadows, glow, 3-D effects are not drawn.
  * Text autofit is approximate.
  * No hyperlink editing, no spell-check language choice, no presenter view, no rehearsed timings.

## Not done
* Store submission (owner's account needed, see above).
* Phase 6 extras (track changes, comments, charts, pivots, templates).
