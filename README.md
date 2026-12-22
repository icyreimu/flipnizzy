<p align="center">
  <img src="assets/brand/icon.png" width="96" alt="Flipnizzy">
</p>

<h1 align="center">Flipnizzy</h1>

<p align="center">
  Snipe game bundles fast. Point your phone at a pile of games, or screenshot a Vinted, eBay or Facebook listing, and Flipnizzy uses Gemini to spot every game, then pulls recent <b>eBay UK sold prices</b> and live <b>CeX cash/voucher prices</b> side by side.
</p>

<p align="center">
  <a href="https://github.com/icyreimu/flipnizzy/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/icyreimu/flipnizzy?label=download"></a>
  <a href="https://github.com/icyreimu/flipnizzy/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/icyreimu/flipnizzy/actions/workflows/ci.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="MIT licence" src="https://img.shields.io/github/license/icyreimu/flipnizzy"></a>
</p>

<p align="center">
  <img src="docs/img/desktop.png" height="420" alt="Flipnizzy on Windows: a three-game Switch bundle priced, Good flip">
  &nbsp;
  <img src="docs/img/android.png" height="420" alt="Flipnizzy on Android: a bundle photographed with the camera and priced">
</p>

> [!NOTE]
> **Flipnizzy is still a work in progress, and it's vibecoded: built almost entirely with AI.** Expect the odd bug, especially when eBay, CeX or Vinted change their sites. If something breaks, shows a wrong price or picks the wrong game, please report it: use **Report a problem** in the app (it fills in the details for you) or [open an issue](https://github.com/icyreimu/flipnizzy/issues/new/choose). Ideas are welcome too.

## Download

Grab both from **[Releases](https://github.com/icyreimu/flipnizzy/releases/latest)**:

| | File | |
|---|---|---|
| **Windows** | `Flipnizzy_x.y.z_x64-setup.exe` | One-click install, no admin needed. Updates itself. |
| **Android** | `Flipnizzy-x.y.z.apk` | Android 9 or newer. Updates itself from Settings → Updates. |

> Windows may say "Windows protected your PC" because the app isn't code-signed. Click **More info → Run anyway**. Android will ask you to allow installing apps from your browser or file manager the first time.

## What it does

- **Android: the camera comes first.** Open the app, point it at the games or at a listing on another screen, tap the shutter. You can also share a screenshot to Flipnizzy or pick one from the gallery.
- **Windows: auto-scans any screenshot you copy** (Win+Shift+S), or paste/drop an image. Global hotkeys and a tray icon keep it out of the way.
- The last eBay sold listings with median or average, plus CeX cash, voucher and sell prices.
- Optional Vinted prices. Vinted doesn't show what things sold for, so these are the asking prices of listings that are up now.
- Choose your price sources: switch eBay, CeX and Vinted on or off, and drag them into the order you want.
- Skips eBay "choose your game" listings, job lots and empty cases that would skew sold prices.
- Reads the listing price and tells you if it's a **Good flip**, **Thin margin** or **Pass**, plus the **max offer** for your target profit.
- Sort by value, retry failed lookups, scan history, CSV export, copy or share a summary, dark and light themes.
- Both apps update themselves from this repo's releases, and both are always on the same version.

## First-time setup

1. Get a free Gemini API key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey) and paste it into Settings → AI.
2. Sign in to eBay once (Settings → Lookups → **Sign in to eBay**). eBay only shows sold prices to signed-in visitors. Tick **Stay signed in**.
3. If a site asks "are you human?", Flipnizzy shows a **Solve** button on that game. Do the check, then press Retry.

Windows uses the Edge WebView2 engine that comes with Windows 10 and 11, so there's nothing else to install.

### Coming from 2.x (the Electron version)?

2.x can't update to 3.0 by itself, so download the 3.0 installer once and uninstall the old Flipnizzy. Your settings and scan history are copied over the first time 3.0 starts. Your Gemini key and eBay sign-in aren't, so you'll enter those again. From then on, updates are automatic.

## How it's built

Flipnizzy is written in **Rust** (Windows app backend, via Tauri 2), **Kotlin** (Android app) and **JavaScript** (the Windows screens and the shared scraper and pricing code that both apps use).

```
shared/     The parts both apps use, so a fix lands in both
  runtime/    flip-scraper.js (reads CeX, eBay and Vinted), platforms.json, the Gemini prompt and schema, pricing.js
  tests/      Node tests, plus real-browser tests against saved pages
desktop/    Windows app: Rust + Tauri 2, with the UI in plain HTML/CSS/JS
android/    Android app: Kotlin, Jetpack Compose, Material 3 Expressive, CameraX
scripts/    Version and release helpers
```

Both apps open CeX, eBay and Vinted in hidden browser windows and read them with the **same** script (`shared/runtime/scraper/flip-scraper.js`). When a site changes its layout, fixing that one file fixes both apps. The price maths is shared the same way: `pricing.js` on desktop, and `Pricing.kt` on Android, which a test checks gives identical answers.

## Build it yourself

| | Needs | Run | Build |
|---|---|---|---|
| Desktop | [Rust](https://rustup.rs), [Node.js](https://nodejs.org) 22+ | `cd desktop`<br>`npm install`<br>`npm run dev` | `npm run build` |
| Android | [Android Studio](https://developer.android.com/studio) | Open the `android` folder, press ▶ | `./gradlew assembleRelease` |
| Tests | Node.js 22+ | `npm install`<br>`npx playwright install chromium`<br>`npm test` | |

Debug Android builds install as a separate app ("Flipnizzy" with the package `com.icyreimu.flipnizzy.dev`), so they never clash with the release version.

See [CONTRIBUTING.md](CONTRIBUTING.md) for how the pieces fit, and [docs/releasing.md](docs/releasing.md) for publishing a new version.

## Licence

[MIT](LICENSE)
