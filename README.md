# Flipnizzy

Snipe game bundles fast. Screenshot a Vinted (or eBay/Facebook) listing and Flipnizzy uses Gemini AI to spot every game, then pulls live **CeX cash/voucher prices** and recent **eBay UK sold prices** side by side.

<img width="1182" height="955" alt="Untitled" src="https://github.com/user-attachments/assets/75565ad6-f543-4f3d-8bcb-d26063e244f5" />

⚠️ This shi vibecoded as hell bruh. This line is the only thing I've done manually.

## Download

Grab the latest from **[Releases](https://github.com/icyreimu/flipnizzy/releases/latest)**:

- **`Flipnizzy-Setup-x.y.z.exe` (recommended)**: one-click install, no admin needed. Starts fastest and updates itself in the background.
- **`Flipnizzy-x.y.z.exe` (portable)**: a single file, nothing installed. Slower to start because it unpacks itself every launch. Also updates itself.

> Windows may say "Windows protected your PC" because the app isn't code-signed. Click **More info → Run anyway**. Updates after that install without the warning.

## Features

- Auto-scans any screenshot you copy (Win+Shift+S), or paste/drop an image
- CeX cash, voucher and sell prices + the last eBay sold listings with median/average
- Skips eBay "choose your game" listings, job lots and empty cases that would skew sold prices
- Reads the listing price and tells you if it's a **Good flip**, **Thin margin** or **Pass**, plus the **max offer** for your target profit
- Notifications with the prices when Flipnizzy is in the background
- Sort by value, retry failed lookups, scan history, CSV export, copy summary, global hotkeys, tray mode, dark/light theme
- Automatic updates from GitHub (switch off in Settings → Updates)

## First-time setup

1. Get a free Gemini API key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey) and paste it into Settings → AI.
2. Settings → Browser → **Open eBay to log in** (once), so eBay doesn't block lookups.
3. Needs Chrome or Edge installed (Edge comes with Windows).

## Updates

Flipnizzy checks this repo's releases every few hours and downloads new versions in the background. They install when you restart it, or straight away if you click **Restart to update**.

Your settings, API key, scan history and eBay login live in `%APPDATA%\Flipnizzy`. They carry over to every update, and uninstalling doesn't delete them.

Coming from 2.1.0 or older? Those versions can't update themselves. Download the latest version once and it will keep itself up to date from then on.

## Run from source

Requires [Node.js](https://nodejs.org) 22 or newer.

    npm install
    npm start

Build the single-file exe with `npm run dist` (output goes to `dist/`).