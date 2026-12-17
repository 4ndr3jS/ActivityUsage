# Changelog

All notable Activity Usage changes are recorded here.

## 0.2.67 — 2026-12-17

### Changed

- Removed the dormant upstream provider, quota, cloud, leaderboard, and legacy dashboard code so the desktop app builds and tests only the ActivityWatch activity surface, mirror export, and update plumbing.
- Removed the generated cloud contracts package, the vestigial `apps/web` folder, and stale upstream provider/cloud documentation.
- Moved title cleanup site names, page markers, generic titles, and rejected phrases into the local `activity-category-rules.json` `titleCleanup` config; the app ships no built-in site list.
- Custom date ranges treat single days as day views, page forward to a final range ending today, expose validation accessibility attributes, and use a 48 px Android Apply button.
- Headless mirror exports resolve user-data folders cross-platform, report missing settings, update the mirror's last-export status, and cap day limits at ActivityWatch's 366 days.
- 15-second dashboard refreshes reuse unchanged snapshot objects instead of rebuilding statistics and rankings every tick.
- Corrupt category-rule files are reported instead of silently ignored, and out-of-range numeric HTML entities no longer throw.

## Earlier fork work — 0.2.3 to 0.2.66

- Added the ActivityWatch reader, today/history/statistics/insights/sources/settings dashboard, charts, rankings, observed patterns, and source health.
- Added custom category rules, colors, flat/leaf drill-down controls, title categories, manual activities, and privacy controls.
- Added PDF and Chrome reading on Android, desktop mirror export, phone-first sync status, and the ActivityWatch Android companion.
- Added update checks, install handling, and the custom desktop chrome.

## Upstream base — UsageAtlas 0.2.0 to 0.2.2 (2026-07-18 to 2026-07-19)

- Inherited the MIT-licensed UsageAtlas base: Electron shell, React renderer, provider/quota analytics, updates, and release tooling. Its provider and cloud features were replaced by the ActivityWatch dashboard above; the original commit history is preserved.
