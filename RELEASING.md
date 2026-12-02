# Releasing a new version of Flipnizzy

Installed and portable copies update themselves from this repo's **GitHub Releases**. A release only reaches users if it's done like this.

## Every release

1. **Bump `"version"` in `package.json`.** It must be higher than the last release: 2.2.0 → 2.2.1 for fixes, 2.3.0 for new features. Updaters ignore anything that isn't higher.
2. **Rewrite `RELEASE_NOTES.md`.** It becomes the GitHub release text and the in-app "What's new" window.
3. **Commit and push.**
4. **Publish**, either way:
   - **A. GitHub Actions (easiest).** Run:
     ```
     git tag v2.2.1
     git push origin v2.2.1
     ```
     The Actions tab shows progress. About 5–10 minutes later the release appears with all its files.
   - **B. From your PC.** Make a token (see below), then in PowerShell:
     ```
     $env:GH_TOKEN = "github_pat_..."
     npm run release
     ```
5. **Check the release has all four files:**
   - `Flipnizzy-Setup-x.y.z.exe`
   - `Flipnizzy-Setup-x.y.z.exe.blockmap`
   - `latest.yml`
   - `Flipnizzy-x.y.z.exe`

   Without `latest.yml` and the `.blockmap`, installed copies can't update. Without the plain `.exe`, portable copies can't.

Don't create the GitHub release by hand first, and don't mark it as a draft or pre-release. Updaters skip drafts and pre-releases, and the build expects to create the release itself.

## Never change

- `appId` / `productName` in `package.json`
- `build.publish` owner/repo in `package.json`, and `OWNER` / `REPO` in `src/updater.js`
- The `artifactName` patterns (`Flipnizzy-Setup-${version}.exe`, `Flipnizzy-${version}.exe`)
- The user-data folder code at the top of `main.js`

## When a release touches saved settings or icons

- **New setting:** add it to `DEFAULTS` in `src/settings.js`. Existing users get the default automatically.
- **Renamed or reshaped setting:** bump `SCHEMA_VERSION` in `src/settings.js` and add a step to `migrate()` that converts the old value.
- **Changed `src/icon.js`:** bump `ICON_REV` in `main.js` so cached icons are redrawn.

## Token for option B

Go to github.com → Settings → Developer settings → Fine-grained tokens:

- Repository access: only `flipnizzy`
- Permissions: Contents = Read and write

Keep the token private.