# Tessera Office

A free, offline-first desktop suite for Windows and Linux:

* **Tessera Docs**: word processor (DOCX, HTML, TXT; print and save as PDF)
* **Tessera Grid**: spreadsheet (XLSX, CSV, TSV; formulas, sort, filter, print)
* **Tessera PDF**: PDF viewer (zoom, rotate, find, thumbnails, print, password-protected files)

No subscriptions, accounts or cloud services. Nothing is uploaded anywhere.
Built with Tauri 2, React, TypeScript, Rust and SQLite.

* Architecture and library licences: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
* What works and what doesn't: [`docs/PROGRESS.md`](docs/PROGRESS.md)
* Build and run: [`docs/BUILDING.md`](docs/BUILDING.md)

Licence: GPL-3.0-or-later (required by the HyperFormula formula engine). See [`LICENSE`](LICENSE).

## Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by
[SignPath Foundation](https://signpath.org).

* Only installers built by this repository's GitHub Actions workflow
  ([`release.yml`](.github/workflows/release.yml)) from its public source are signed.
* Team roles:
  * Committers and reviewers: [mustafashoaib1999-cmd](https://github.com/mustafashoaib1999-cmd)
  * Approvers: [mustafashoaib1999-cmd](https://github.com/mustafashoaib1999-cmd)
* Every signing request is approved by hand by an approver.

## Privacy

This program will not transfer any information to other networked systems unless specifically
requested by the user or the person installing or operating it. Tessera Office has no accounts,
telemetry, update checks or cloud features: documents stay on your computer. Details:
[`docs/PRIVACY.md`](docs/PRIVACY.md).
