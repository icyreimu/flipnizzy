# Putting Flipnizzy on GitHub (fresh start)

You only do this once. Afterwards, releases are just a tag ([releasing.md](releasing.md)).

Everything below happens in **PowerShell** on Windows.

## 1. Install the tools

- [Git for Windows](https://git-scm.com/download/win): the defaults are fine. It includes Git Credential Manager, which signs you in to GitHub through your browser.
- [Node.js LTS](https://nodejs.org) and [Rust](https://rustup.rs): only needed to build the desktop app yourself.
- [Android Studio](https://developer.android.com/studio): you already have this.

Tell Git who you are. Using GitHub's private "noreply" address keeps your real email off public commits. Find yours at **github.com → Settings → Emails** (it looks like `12345678+icyreimu@users.noreply.github.com`).

```powershell
git config --global user.name "icyreimu"
git config --global user.email "12345678+icyreimu@users.noreply.github.com"
git config --global init.defaultBranch main
```

## 2. Delete the old repo and make an empty one

1. Open **github.com/icyreimu/flipnizzy → Settings**, scroll to **Danger Zone → Delete this repository**, and confirm.
2. Open **github.com/new**:
   - Repository name: `flipnizzy`
   - Public
   - Leave **Add a README**, **.gitignore** and **license** all off. The project already has them, and an empty repo pushes cleanly.
3. Click **Create repository**.

## 3. Unzip the project somewhere new

Unzip `flipnizzy.zip` to, for example, `C:\Users\Icy\Code\flipnizzy`. Don't put it inside the old `flipnizzy-main` folder.

## 4. Make the first commit and push

```powershell
cd C:\Users\Icy\Code\flipnizzy
git init
git add -A
git commit -m "Flipnizzy 3.0" -m "Co-authored-by: Claude <noreply@anthropic.com>"
git remote add origin https://github.com/icyreimu/flipnizzy.git
git push -u origin main
```

A browser window asks you to sign in to GitHub the first time. The `Co-authored-by` line puts Claude next to you on the commit, and GitHub usually adds Claude to the repo's Contributors list once it refreshes.

Open the **Actions** tab on GitHub. The **CI** run tests the shared core, builds a debug APK and checks the Rust code. If the Rust job fails, copy the error into a chat with Claude.

## 5. Build once, then commit the lock files

Lock files pin exact dependency versions so every build is the same. They're created by the first build:

```powershell
npm install
cd desktop
npm install
npm run build
cd ..
git add package-lock.json desktop/package-lock.json desktop/src-tauri/Cargo.lock
git commit -m "Add lock files"
git push
```

The installer it builds is in `desktop\src-tauri\target\release\bundle\nsis\`.

## 6. Signing keys and the first release

Follow [releasing.md](releasing.md): **One-time setup** (steps 1 and 2), then commit the public key change. Then tag 3.0.0:

```powershell
git add desktop/src-tauri/tauri.conf.json
git commit -m "Add updater public key"
git push
git tag v3.0.0
git push origin v3.0.0
```

When the **Release** workflow finishes, the release page has the Windows installer, `latest.json` and the APK.

## 7. Make the repo page look finished

On the repo's front page, click the ⚙️ next to **About**:

- Description: `Snipe game bundles fast: CeX and eBay sold prices from a photo or screenshot.`
- Topics: `tauri`, `rust`, `kotlin`, `jetpack-compose`, `android`, `gemini`, `reselling`
- Untick **Packages** and **Deployments** if you like a tidier sidebar.

## 8. Switch your own devices over (once)

- **Windows:** install `Flipnizzy_3.0.0_x64-setup.exe` from the release, then remove the old version in **Settings → Apps → Installed apps → Flipnizzy** (it's the one with version 2.2.0). 3.0 copies your settings and history across the first time it starts. Paste your Gemini key again and sign in to eBay from Settings → Lookups.
- **Android:** uninstall the Flipnizzy you installed from Android Studio, then install `Flipnizzy-3.0.0.apk` from the release. Release builds are signed with your new key, and Android won't install them over an app signed with a different key. From now on, Android Studio builds install separately as the dev version, so you can keep both.
