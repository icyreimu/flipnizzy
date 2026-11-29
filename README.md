# Flipnizzy

Snipe game bundles fast. Screenshot a Vinted (or eBay/Facebook) listing and Flipnizzy uses Gemini AI to spot every game, then pulls live **CeX cash/voucher prices** and recent **eBay UK sold prices** side by side.

<img width="1182" height="955" alt="Untitled" src="https://github.com/user-attachments/assets/75565ad6-f543-4f3d-8bcb-d26063e244f5" />

⚠️ This shi vibecoded as hell bruh. This line is the only thing I've done manually.

## Download

Grab the latest `Flipnizzy-x.x.x.exe` from **[Releases](https://github.com/YOUR-USERNAME/flipnizzy/releases/latest)**. It's a single file with no install needed.

> Windows may say "Windows protected your PC" because the app isn't code-signed. Click **More info → Run anyway**.

## Features

- Auto-scans any screenshot you copy (Win+Shift+S), or paste/drop an image
- CeX cash, voucher and sell prices + the last eBay sold listings with median/average
- Reads the listing price and tells you if it's a **Good flip**, **Thin margin** or **Pass**
- Scan history, CSV export, copy summary, global hotkeys, tray mode, dark/light theme

## First-time setup

1. Get a free Gemini API key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey) and paste it into Settings → AI.
2. Settings → Browser → **Open eBay to log in** (once), so eBay doesn't block lookups.
3. Needs Chrome or Edge installed (Edge comes with Windows).

## Run from source

Requires [Node.js LTS](https://nodejs.org).

```
npm install
npm start
```

Build the single-file exe with `npm run dist` (output goes to `dist/`).
