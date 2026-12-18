# Publishing to the Microsoft Store (free signing)

Windows **Smart App Control** blocks unsigned installers and has no per-app exception.
Apps installed from the Microsoft Store are signed by Microsoft, so they run with Smart App
Control on. Registering as an individual Store developer is free (check the current terms when
you sign up), and the repository can stay private.

The GitHub build already produces Store packages: the `tessera-Windows` artifact contains
`msix/TesseraOffice_x64.msix`, and `tessera-Windows-ARM64` contains
`msix/TesseraOffice_arm64.msix`. Until step 3 is done they carry placeholder identity values and
the Store will reject them.

## 1. Create the developer account
Sign up as an **individual** developer at https://storedeveloper.microsoft.com and finish
identity verification.

## 2. Reserve the app name
In Partner Center: **Apps and games → New product → MSIX or PWA app**, and reserve a name
(for example "Tessera Office"; if it is taken, pick another).

## 3. Copy the identity values into GitHub
In Partner Center open the app → **Product management → Product identity**. Copy:

| Partner Center field | GitHub variable |
|---|---|
| Package/Identity/Name | `MSIX_IDENTITY_NAME` |
| Package/Identity/Publisher (starts with `CN=`) | `MSIX_PUBLISHER` |
| Package/Properties/PublisherDisplayName | `MSIX_PUBLISHER_DISPLAY_NAME` |

On GitHub: repository **Settings → Secrets and variables → Actions → Variables tab → New
repository variable**, once for each. These are not secrets.

Then **Actions → build → Run workflow** (or push any commit) and download the two artifacts.

## 4. Submit
Start a submission in Partner Center:
* **Pricing and availability:** Free.
* **Properties:** category Productivity. For the *runFullTrust* restricted capability, explain:
  "Desktop office app: opens and saves documents the user chooses on their PC."
* **Age ratings:** complete the questionnaire (no user content sharing, no data collection).
* **Packages:** upload both `.msix` files.
* **Store listing:** description, and screenshots from `docs/screenshots/`.
* **Privacy policy URL** (if asked): the policy must be at a public web address. Publish
  `docs/PRIVACY.md` as a public GitHub Gist and paste its link.

Certification usually takes a few days. After that, install Tessera Office from the Store app.

## Updating
Raise `version` in `src-tauri/tauri.conf.json`, let the build run, and upload the new `.msix`
files in a new submission. The Store updates installed copies automatically.
