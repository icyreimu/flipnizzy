# Working on Flipnizzy

## The one rule

If a change can live in `shared/`, put it there. Both apps load the same files:

| File | Desktop uses it via | Android uses it via |
|---|---|---|
| `shared/runtime/scraper/flip-scraper.js` | `scraper.rs` (hidden WebView2 windows) | `WebScraper.kt` (hidden WebViews) |
| `shared/runtime/scraper/cex-hook.js` | window init script | document-start script |
| `shared/runtime/platforms.json` | `platforms.rs`, and the UI's console list | `Platforms.kt` |
| `shared/runtime/gemini/*` | `gemini.rs` | `Gemini.kt` |
| `shared/runtime/pricing.js` | the UI, directly | mirrored in `Pricing.kt`, checked by `PricingParityTest` |

Android packages `shared/runtime` as its assets. The desktop build copies what the UI needs into `desktop/ui/shared/` (`npm run sync`, which runs automatically before dev and build). Rust reads the rest at compile time.

## When CeX or eBay change their pages

1. Save the new page into `shared/tests/fixtures/` (browser → Save page as → HTML only), replacing the old one.
2. Run `npm test`. The DOM tests load each fixture at its real address in Chromium and read it exactly the way the apps do.
3. Fix `flip-scraper.js` until they pass. Both apps get the fix.

`scraper.test.mjs` compares the matching rules against answers recorded from 2.2, so you'll see if a change moves any result.

## Changing the price maths

Change `shared/runtime/pricing.js` **and** `android/.../core/Pricing.kt`, then:

```
npm run golden                                         # record the new answers
npm test                                               # desktop side
cd android && ./gradlew testDebugUnitTest              # Android side must give the same answers
```

## Versions

Never edit version numbers by hand. `node scripts/bump-version.mjs 3.1.0` (or `patch`, `minor`, `major`) updates every file, and CI fails if they ever disagree.

## Commits

Short, present tense: "Read eBay's new results layout". If Claude helped, add a trailer so it shows as a contributor:

```
Co-authored-by: Claude <noreply@anthropic.com>
```
