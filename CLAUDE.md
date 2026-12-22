# Flipnizzy: notes for Claude

Flipnizzy prices game bundles: Gemini reads a photo or screenshot, then the app looks up recent eBay UK sold prices, CeX trade-in prices and (optional, off by default) Vinted asking prices. Owner: @icyreimu (not a developer by trade: explain in plain words, give exact commands for **PowerShell on Windows**, and say which folder to run them in).

## Layout

| Folder | What |
|---|---|
| `shared/runtime/` | Used by **both** apps. `scraper/flip-scraper.js` (reads CeX, eBay and Vinted pages), `scraper/cex-hook.js`, `platforms.json`, `gemini/prompt.txt` + `response-schema.json`, `pricing.js`, `report.js` (bug-report links) |
| `shared/tests/` | `npm test` (Node). DOM tests load saved pages in Chromium (`fixtures/`); golden files record JS answers for Kotlin to match |
| `desktop/` | Windows app: Rust + Tauri 2 (`src-tauri/src/*.rs`), UI in plain HTML/CSS/JS (`ui/`). `npm run sync` copies shared files into `ui/shared/` (git-ignored) |
| `android/` | Kotlin, Jetpack Compose, Material 3 Expressive, CameraX. `shared/runtime` is packaged as its assets |
| `scripts/` | `bump-version.mjs`, `check-version.mjs`, `release-notes.mjs`, `sync-shared.mjs` |

## Rules we work by

- **A change should land in both apps where it can.** Put logic in `shared/` when possible. Pricing exists twice (`pricing.js` and `Pricing.kt`); bug reports too (`report.js` and `Report.kt`). Change both, run `npm run golden`, and `PricingParityTest`/`ReportParityTest` must pass.
- **Never edit version numbers by hand**: `node scripts/bump-version.mjs patch|minor|major|x.y.z`. Both apps share one version (`VERSION`). Android's versionCode = major*10000 + minor*100 + patch.
- Every `## x.y.z` in `CHANGELOG.md` becomes that release's notes and the in-app "What's new". Write it for users, not developers.
- Commits: short, present tense, end with `Co-authored-by: Claude <noreply@anthropic.com>`. Don't put the owner's personal email anywhere.
- CI (`.github/workflows/ci.yml`) must stay green: shared tests, Android unit tests + debug build, `cargo fmt --check`, `cargo test`, `cargo clippy -- -D warnings`. Rust is formatted with `desktop/src-tauri/rustfmt.toml` (max width 140).
- Test builds: every push to `main` uploads a Windows installer and a debug APK as CI artifacts (14 days). Debug APKs are signed with the checked-in `android/debug.keystore`, so they install over each other; the debug app id is `com.icyreimu.flipnizzy.dev`.

## Releasing

1. `node scripts/bump-version.mjs patch`, add `## x.y.z` to `CHANGELOG.md`, commit, push.
2. GitHub → Actions → **Release → Run workflow** (it creates the tag), or push a `vX.Y.Z` tag.
3. The workflow drafts a release, builds the signed Windows installer + `latest.json` (tauri-action) and the signed APK, then publishes. It's safe to rerun after a failure.

Secrets (already set): `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. The owner holds the key files; never ask for them or their passwords. Updates: desktop checks `latest.json` (minisign key in `tauri.conf.json`); Android checks the GitHub API for the latest release's APK and verifies its SHA-256.

## Things learned the hard way

- **eBay** only shows sold listings to signed-in users; it serves "Error Page | eBay" if the user agent looks wrong (Android uses the phone's real UA for eBay; desktop CeX uses a desktop UA).
- **Price sources** (`sourceOrder`, `useEbay`, `useCex`, `useVinted`) set what's looked up and the order it's shown in, everywhere: cards, totals, copy, CSV. The rules are `sourceOrder()`/`sources()` in `pricing.js`, mirrored in `Settings.kt` and `settings.rs` and checked against the golden file.
- **Vinted** has no sold prices, only what's for sale now. So it's never a "best route" and never counts towards the max offer. It shows a Cloudflare "verify you are human" page (seen 22 Dec 2026): two lookups at a time at most, and the person does any check themselves. The reader was written from public examples of the card layout because the site blocks cloud sessions; the owner confirmed it works in the apps before 3.0.4.
- **CeX/Cloudflare** checks rarely clear in a hidden page. Both apps open the check in a visible browser, watch it with `FlipScraper.pageCheck()`, close it when it's clear and retry the waiting lookups. While a check is waiting, other lookups for that site fail fast.
- **Gemini 503 "high demand"** is Google shedding load. Both apps retry 500/502/503/504 three times (1 s, 2.5 s, 5 s) before showing an error.
- Android: `URLEncoder.encode(s, Charset)` needs API 33 (minSdk is 28, so use the `"UTF-8"` overload). Compose BOM 2026.12 needs compileSdk 37.1+.
- Tauri: sync commands run on the main thread, so file or network work goes in `async` commands or `spawn_blocking`.
- Dependabot groups updates monthly; `reqwest` (minor/major) and `keyring` (major) are held back because they change APIs.
- Two known Android deprecation warnings remain (password field `VisualTransformation`; `rememberModalBottomSheetState`), left until the replacements are stable.

## History

- 2.x: Electron desktop app (retired). 3.0.0 (15 Dec 2026): Rust/Tauri rewrite, Android app, shared core, in-app updates on both. 3.0.1: first update delivered in-app, confirmed working on both devices.
