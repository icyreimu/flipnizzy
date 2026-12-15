# Releasing

A release is one tag. Pushing `v3.0.1` makes GitHub Actions build the Windows installer and the Android APK, sign both, attach them to one GitHub release, and publish it. Installed apps on both platforms then see the update.

## One-time setup: signing keys

Updates are only trusted if they're signed with **your** keys. Each key is made once and kept forever: lose one and installed apps can't take updates from you any more, so back both up somewhere safe (a password manager is ideal).

### 1. Desktop updater key

In PowerShell, from the repo folder:

```powershell
cd desktop
npm install
npx tauri signer generate -w "$HOME\.tauri\flipnizzy.key"
```

Choose a password when asked. This creates two files:

- `%USERPROFILE%\.tauri\flipnizzy.key`: the **private** key. Secret.
- `%USERPROFILE%\.tauri\flipnizzy.key.pub`: the **public** key. Not secret.

Open `desktop/src-tauri/tauri.conf.json`, find `"pubkey": "REPLACE_WITH_YOUR_UPDATER_PUBLIC_KEY"` and replace the placeholder with the whole contents of `flipnizzy.key.pub` (one long line). Commit that change.

Then add two repository secrets on GitHub (**Settings → Secrets and variables → Actions → New repository secret**):

| Name | Value |
|---|---|
| `TAURI_SIGNING_PRIVATE_KEY` | the whole contents of `flipnizzy.key` |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | the password you chose |

### 2. Android signing key

`keytool` comes with Android Studio. In PowerShell:

```powershell
& "C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe" -genkeypair -v `
  -keystore "$HOME\.android\flipnizzy-release.jks" -alias flipnizzy `
  -keyalg RSA -keysize 4096 -validity 10000
```

Pick a password and answer the questions (only the name matters, anything is fine). Then copy the keystore as text:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\.android\flipnizzy-release.jks")) | Set-Clipboard
```

Add four more secrets:

| Name | Value |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | paste (the clipboard from the command above) |
| `ANDROID_KEYSTORE_PASSWORD` | the keystore password |
| `ANDROID_KEY_ALIAS` | `flipnizzy` |
| `ANDROID_KEY_PASSWORD` | the key password (the same as the keystore password unless you chose a different one) |

To build signed APKs on your own PC too, create `android/keystore.properties` (it's git-ignored):

```properties
storeFile=C:/Users/YOU/.android/flipnizzy-release.jks
storePassword=...
keyAlias=flipnizzy
keyPassword=...
```

Without it, local release builds are signed with the debug key and don't update themselves. That's fine for testing.

## Every release

```powershell
node scripts/bump-version.mjs patch      # or minor, major, or an exact 3.1.0
```

1. Add a `## 3.0.1` section at the top of `CHANGELOG.md`. It becomes the release text and the "What's new" in both apps.
2. Commit and push:
   ```powershell
   git add -A
   git commit -m "Release 3.0.1"
   git push
   ```
3. Start the release. Either open **Actions → Release → Run workflow** on GitHub (it tags the version for you), or tag it and push the tag:
   ```powershell
   git tag v3.0.1
   git push origin v3.0.1
   ```
4. Watch it under the repo's **Actions** tab. It takes about 10–15 minutes. When it's green, the release is live.

If a run fails, open it, fix the problem, delete the draft release and the tag, and tag again:

```powershell
git tag -d v3.0.1
git push origin :refs/tags/v3.0.1
```

## What each app checks

- **Desktop** fetches `https://github.com/icyreimu/flipnizzy/releases/latest/download/latest.json` 20 seconds after starting, then every 4 hours. It downloads the update in the background and installs it when you quit, or straight away from the tray menu or Settings → Updates.
- **Android** asks the GitHub API for the latest release when the app opens. If it's newer, Settings → Updates offers **Download & install**, checks the file against GitHub's SHA-256, and hands it to Android's installer.
