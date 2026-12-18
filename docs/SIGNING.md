# Signing the Windows installers (SignPath Foundation)

Windows **Smart App Control** only runs programs with a trusted signature. SignPath Foundation
signs open-source projects for free. Signed files show **SignPath Foundation** as the publisher.

The pieces in this repository:

| File | What it does |
|---|---|
| `.github/workflows/release.yml` | Builds the MSI installers (x64 and ARM64), sends them to SignPath, publishes a GitHub release |
| `packaging/signpath/artifact-configuration.xml` | Tells SignPath what to sign: the app inside each MSI, then the MSI |
| `README.md` → *Code signing policy*, *Privacy* | The statements SignPath asks projects to publish |
| `LICENSE` | GPL-3.0-or-later |

Until step 4 is done the release workflow still builds unsigned installers; it only skips signing.

## 1. Make the repository public
SignPath Foundation only signs software whose source is public.
GitHub: repository **Settings → General → Danger Zone → Change visibility → Public**.
Everything in the history becomes visible, including commit author names and emails.

## 2. Turn on two-factor sign-in
SignPath requires two-factor authentication (2FA) for project members, on GitHub and on
SignPath. GitHub: **Settings → Password and authentication → Enable two-factor authentication**.

## 3. Apply
Read the conditions and fill in the application form on **https://signpath.org** (Apply).
Check the current conditions there; they can change. Suggested answers:

* **Project name:** Tessera Office
* **Repository:** https://github.com/mustafashoaib1999-cmd/Office
* **Licence:** GPL-3.0-or-later
* **Description:** Free, offline desktop office suite for Windows and Linux: word processor,
  spreadsheet and PDF viewer. Built with Tauri, React, TypeScript and Rust.
* **Build system:** GitHub Actions (`.github/workflows/release.yml`)
* **Files to sign:** MSI installers for Windows x64 and ARM64, and the program inside them
* **Code signing policy URL:** https://github.com/mustafashoaib1999-cmd/Office#code-signing-policy

They review applications by hand; it can take a while. They may ask for changes.

## 4. Connect GitHub to SignPath
When the project is approved, SignPath gives you a SignPath organisation and a project.
On signpath.io:
1. Install the SignPath GitHub app / add GitHub as a trusted build system for the project, as
   their instructions say.
2. Create (or check) the **artifact configuration**: paste
   `packaging/signpath/artifact-configuration.xml`. Note its slug.
3. Create an **API token** for a CI user that may submit signing requests.

Then on GitHub, **Settings → Secrets and variables → Actions**:

| Kind | Name | Value |
|---|---|---|
| Secret | `SIGNPATH_API_TOKEN` | the API token |
| Variable | `SIGNPATH_ORGANIZATION_ID` | organisation ID (signpath.io) |
| Variable | `SIGNPATH_PROJECT_SLUG` | project slug |
| Variable | `SIGNPATH_SIGNING_POLICY_SLUG` | signing policy slug (default `release-signing`) |
| Variable | `SIGNPATH_ARTIFACT_CONFIGURATION_SLUG` | artifact configuration slug |

## 5. Release
Raise `version` in `src-tauri/tauri.conf.json` and `package.json`, commit, then tag and push:

```
git tag v0.1.0
git push origin v0.1.0
```

The workflow builds both installers and waits. Approve the signing request on signpath.io
(you get an email). Then the signed `.msi` files appear on the repository's **Releases** page.

## Installing on Windows
Download the MSI for your PC (`arm64` for Snapdragon/ARM, `x64` for Intel/AMD) and run it.
Smart App Control checks the signature; a newly signed app may still show a SmartScreen
"unrecognised app" notice for the first releases until it builds a reputation.
