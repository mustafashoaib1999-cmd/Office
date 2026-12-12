# Building and running Tessera Office

## Prerequisites
* Node.js 20+ and npm
* Rust (stable, 1.77+) — https://rustup.rs
* **Linux:** `sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libssl-dev build-essential file patchelf`
  (Fedora: `sudo dnf install webkit2gtk4.1-devel gtk3-devel libappindicator-gtk3-devel librsvg2-devel openssl-devel`)
* **Windows 10/11:** Microsoft C++ Build Tools ("Desktop development with C++") and WebView2 (preinstalled on Windows 11).

## Run in development
```bash
npm install
npm run app:dev        # opens the desktop window with hot reload
```
UI-only work in a browser (uses an in-memory file system, nothing is saved to disk):
```bash
npm run dev            # http://localhost:1420
```

## Tests
```bash
npm test               # TypeScript unit + integration tests
npm run test:rust      # Rust tests
npm run build && npm run test:e2e   # UI smoke test (needs Playwright + Chromium)
```

## Build installers
```bash
npm run app:build      # all bundle targets for the current OS
npx tauri build --bundles deb,rpm,appimage   # Linux only
npx tauri build --bundles nsis,msi           # Windows only
```
Output: `src-tauri/target/release/bundle/`.
Installers can only be built on their own OS; the GitHub Actions workflow in `.github/workflows/build.yml` builds both.

## Where data lives
* Linux: `~/.local/share/org.tessera.office/` (`tessera.db`, `recovery/`)
* Windows: `%APPDATA%\org.tessera.office\`
Your documents are always saved where you choose; the data folder holds only settings, the recent list and crash-recovery snapshots.
