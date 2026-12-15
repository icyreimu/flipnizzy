# Changelog

Both apps share one version number. Each `## x.y.z` section below becomes that version's GitHub release text.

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

**Both**
- CeX and eBay are read by the same shared script, so a fix for one app fixes both.
- Handles eBay's sign-in page, its "Something went wrong" block and bot checks with a clear message and a button to sort it.
