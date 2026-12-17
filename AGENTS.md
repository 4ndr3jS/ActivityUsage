# Repository guidelines

## Architecture

- Desktop: Electron app in `apps/desktop`; reads local ActivityWatch at `http://127.0.0.1:5600`. Keep it on the ActivityWatch surface: the dormant upstream provider/quota/cloud engine and legacy dashboards were removed.
- Categories and subcategories come from the ActivityWatch category API. The app ships no personal taxonomy.
- Optional user rules live in `activity-category-rules.json` under the app's user-data directory on desktop, or the selected sync folder on Android. The bundled file is `apps/desktop/config/activity-category-rules.example.json`.
- The Android app in `apps/android` is the standalone companion. The user's merged ActivityWatch + Syncthing build is produced outside this repository; never install the standalone APK over the merged app.
- Manual activity uses minutes in the UI and stores hours internally. Entries may span midnight and accept decimal minutes.
- Desktop and Android share a sync contract: the format of `activity-category-rules.json`, manual entries, and the sync folder contents. Change it only when the request explicitly asks, and update both apps together.

## Privacy

- Never commit personal category names, activity titles, game/anime/site mappings, manual entries, ActivityWatch exports, databases, or machine-specific paths.
- Keep local rules, manual entries, mirrors, and exports outside the repository. `.gitignore` covers the known filenames, but verify with `git status` before committing.
- Tests and fixtures must use synthetic names such as `Example`, `Work`, `Browser`, and `Sample App`.
- Bundled defaults must stay empty examples; add real rules only through the user-local file.
- Machine-specific agent notes belong in `AGENTS.local.md`, which is ignored.

## Build and verify

- Desktop: run `bun run check`, then `bun run desktop:package`.
- Android companion: check `adb devices` first. Install with `adb install -r`; never uninstall, because the signing key and app data must be preserved. Never install the standalone APK over the user's merged ActivityWatch + Syncthing build; that build is produced and verified from its external source.
- Android companion work is not done until it is installed with `adb install -r` and smoke-tested on a phone that is not running the merged build.
- For sync changes, test with both devices online, then with one offline and reconnected.
- Verify against real data: desktop ActivityWatch on `5600`, phone embedded ActivityWatch on `5601` via `adb forward`, and the phone `test.db`/UsageStats history. Do not trust UI cache alone.
- Never round-trip text through PowerShell `Get-Content | Set-Content`; it corrupts UTF-8. Use the edit/write tools or .NET UTF-8 APIs.
- Batch rebuilds. Desktop packaging and Android builds take several minutes; collect changes and build once.

## Coding

- Prefer the simplest implementation that fully meets the current requirements.
- Do not add backward-compatibility layers unless the current task requires them.
- Existing data and sync formats must keep working; that is a constraint, not a reason to add compatibility layers elsewhere.