# Repository guidelines

## Coding approach

- Do not preserve backward compatibility.
- Choose the simplest implementation that fully meets the current requirements.
- Prefer established, well-maintained libraries over custom implementations when possible.

## Local Windows installation

- When working on the user's Windows workstation, finish desktop app changes by updating the local Activity Usage installation and verifying that the desktop shortcut launches the updated build.

## Hard-won lessons on this workstation

- **Never round-trip text files through PowerShell `Get-Content | Set-Content`.** It decodes UTF-8 as ANSI and corrupts `–`, `—`, `·`, `’`, and other non-ASCII characters in source and regexes. Use the edit tool, or `[IO.File]::ReadAllText/WriteAllText` with `[Text.UTF8Encoding]::new($false)`.
- **Check provider entitlements before designing on them.** Cloudflare R2 was not enabled on this account; the relay had to be rebuilt on Workers KV. Confirm the capability first.
- **Batch rebuilds.** A desktop change costs a 4–6 minute electron-forge/Squirrel cycle and an Android change costs a build + install + relaunch. Collect all taxonomy, color, and logic changes, verify them with one data script, then build once. Do not rebuild per request.
- **Check `adb devices` before building or installing the APK.** The phone drops off USB; a disconnected install silently wastes a build.
- **The Android renderer staging must delete stale `index-*.js` / `index-*.css`.** The build script now does this and fails if more than one bundle remains.
- **Verify behaviour against the real data pipeline** (ActivityWatch API, the phone's `test.db`, `usagestats`) before declaring a fix, but do not over-verify cosmetic or mechanical changes.

