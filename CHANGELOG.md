# Changelog

Both apps share one version number. Each `## x.y.z` section below becomes that version's GitHub release text.

## 3.0.4

- **Choose your price sources.** Settings has a new Price sources list: switch eBay, CeX and Vinted on or off, and drag them into the order you want. Game cards, totals, copied text and spreadsheets all follow it. On Windows it's in Settings → Prices & profit.
- **eBay prices now come first**, unless you change the order.
- **New: Vinted prices.** Off to start with, so switch it on in Price sources to try it. Vinted doesn't show what things sold for, so these are what sellers are asking right now. They're marked "asking" and never count towards the best route or max offer. If Vinted wants to check you're human, press **Solve** on the game.
- Switching a source on looks up the games already on screen.

## 3.0.3

- **Image detail now starts on Low**, which is quicker and cheaper and works well for most photos. If you're updating from 3.0.2, your current level is kept: switch to Low in Settings → AI to try it. For busy photos with lots of small spines, like a full shelf or a big pile, Medium or High is less likely to miss a game.
- **Tidier settings on Android.** Profit is nearer the top. The eBay filters and the advanced options (Gemini model, lookup speed, price cache) fold away until you tap them. Help and About are now one section.
- Removed "Request desktop CeX pages" and "eBay fast mode" from Android. Lookups work the same without them.
- Windows settings use the same order and wording as Android.

## 3.0.2

- New **Image detail** setting in Settings → AI: High, Medium or Low. Medium sends Gemini about half as much per photo, so scans use fewer tokens and can be quicker. It may miss small text on game spines, so try it on a few of your own photos. High is still the default, so nothing changes unless you pick another option.
- The activity log shows the detail level next to how long each scan took, so you can compare.

## 3.0.1

- The first update delivered by the apps themselves: if you're reading this inside Flipnizzy, updating works.
- README tidy-ups.

**One app, two homes.** Flipnizzy now runs on Windows and Android from one codebase, and both update themselves from GitHub releases.

**Windows**
- Rebuilt in Rust with Tauri instead of Electron: a much smaller download, a faster start and less memory.
- No Chrome or Edge window to manage any more: lookups run in hidden windows built into the app. Sign in to eBay from Settings → Lookups.
- A refreshed look with rounder shapes, a clearer Scan button, and a **Sign in** or **Solve** button right on the game when eBay or CeX needs you.
- Your Gemini key is kept in Windows Credential Manager.
- Coming from 2.x: install 3.0 once. Your settings and history are brought over; enter your Gemini key and sign in to eBay again.

**Android**
- The camera is the home screen: point, shoot, and the bundle prices itself. Share a screenshot to Flipnizzy, or pick one from the gallery.
- Bundle actions now sit in a bottom bar that slides away while you scroll, and the camera controls line up properly.
- Updates itself: Settings → Updates.
- Wallpaper colours (Material You) are on by default, and CeX uses its phone site, which trips fewer bot checks.

**Both**
- CeX and eBay are read by the same shared script, so a fix for one app fixes both.
- When CeX or eBay runs a "checking you're not a bot" page, Flipnizzy opens it so it can finish (it usually passes by itself), then closes it and retries the waiting games. No more lookups sitting there.
- Closing the browser after signing in to eBay retries the lookups that were waiting on it.
- If Gemini is busy, scans retry by themselves before showing an error, and desktop has a **Retry scan** button.
- Handles eBay's sign-in page and its "Something went wrong" block with a clear message and a button to sort it.
- **Report a problem** from either app: say what happened, add a screenshot, and it opens a ready-filled report on GitHub with the games, activity log and version attached. On Android you can share it by email or chat instead.
- Each app points to the other: a QR code in the desktop's Settings → About & help for the Android download, and a "Send link to my PC" card in the Android settings.

## 3.0.0

**One app, two homes.** Flipnizzy now runs on Windows and Android from one codebase, and both update themselves from GitHub releases.

**Windows**
- Rebuilt in Rust with Tauri instead of Electron: a much smaller download, a faster start and less memory.
- No Chrome or Edge window to manage any more: lookups run in hidden windows built into the app. Sign in to eBay from Settings → Lookups.
- A refreshed look with rounder shapes, a clearer Scan button, and a **Sign in** or **Solve** button right on the game when eBay or CeX needs you.
- Your Gemini key is kept in Windows Credential Manager.
- Coming from 2.x: install 3.0 once. Your settings and history are brought over; enter your Gemini key and sign in to eBay again.

**Android**
- The camera is the home screen: point, shoot, and the bundle prices itself. Share a screenshot to Flipnizzy, or pick one from the gallery.
- Bundle actions now sit in a bottom bar that slides away while you scroll, and the camera controls line up properly.
- Updates itself: Settings → Updates.
- Wallpaper colours (Material You) are on by default, and CeX uses its phone site, which trips fewer bot checks.

**Both**
- CeX and eBay are read by the same shared script, so a fix for one app fixes both.
- When CeX or eBay runs a "checking you're not a bot" page, Flipnizzy opens it so it can finish (it usually passes by itself), then closes it and retries the waiting games. No more lookups sitting there.
- Closing the browser after signing in to eBay retries the lookups that were waiting on it.
- If Gemini is busy, scans retry by themselves before showing an error, and desktop has a **Retry scan** button.
- Handles eBay's sign-in page and its "Something went wrong" block with a clear message and a button to sort it.
- **Report a problem** from either app: say what happened, add a screenshot, and it opens a ready-filled report on GitHub with the games, activity log and version attached. On Android you can share it by email or chat instead.
- Each app points to the other: a QR code in the desktop's Settings → About & help for the Android download, and a "Send link to my PC" card in the Android settings.
