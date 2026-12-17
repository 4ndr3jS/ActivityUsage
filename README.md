<p align="center">
  <img src="branding/activityusage-logo.png" width="144" height="144" alt="Activity Usage app icon">
</p>

<h1 align="center">Activity Usage</h1>

<p align="center">
  Private device-activity analytics for your computer and Android phone.<br>
  The dashboard reads activity data on the device where it runs.
</p>

## What it does

Activity Usage reads local ActivityWatch records and turns them into a desktop dashboard:

- Today and historical activity across your computer and phone
- Computer, phone, and combined active-time charts
- Interactive category statistics, app and window title rankings, observed patterns, and source health
- Fixed and custom date ranges, prior-period comparison, and JSON export
- Privacy controls for window titles and exported app labels

## Setup

Activity Usage reads the local ActivityWatch API at `http://127.0.0.1:5600/api/0`. It does not open or modify ActivityWatch's database files.

For phone app activity, install ActivityWatch on Android, grant its Usage Access permission, and sync the phone's data to the desktop instance. Activity Usage reads the synced buckets from the desktop API.

Totals are calculated from the intervals ActivityWatch records. Combined time counts overlapping computer and phone intervals once. These records do not measure attention or productivity.

## Categories

Categories and subcategories come from your ActivityWatch category settings. Activity Usage does not ship a personal taxonomy. If you need rules that are not in ActivityWatch, create an optional local `activity-category-rules.json`; the repository includes an empty example at `apps/desktop/config/activity-category-rules.example.json`. Desktop rules live in `%APPDATA%\Activity Usage\activity-category-rules.json`, and Android reads the same-named file from the selected sync folder. Do not commit your personal rules, manual activities, or ActivityWatch exports. See `apps/desktop/config/README.md` for the format.

## Privacy

Activity records are read locally. If you enable the optional desktop sync below, the history file is sent to your paired phone through your chosen sync tool. Window titles are hidden by default and can be shown under **Statistics → Top window titles**. Exported summaries omit app labels unless you enable them and do not include visited pages.

Activity records are read locally. If you enable the optional desktop sync below, the history file is sent to your paired phone through your chosen sync tool. Window titles are hidden by default and can be shown under **Statistics → Top window titles**. Exported summaries omit app labels unless you enable them and do not include visited pages.

## Build

Requires Bun 1.3.14 and Node.js 22.13 or newer.

```bash
git clone https://github.com/4ndr3jS/ActivityUsage.git
cd ActivityUsage
bun ci
bun run desktop:start
```

For everyday use on Windows, build once with `bun run desktop:package`, then open `apps/desktop/out/ActivityUsage-win32-x64/ActivityUsage.exe`. Rebuild after changing the source. Create a platform installer with `bun run desktop:make`.

### Android

On Windows, use JDK 21, Android platform 36 and Build Tools 36 to build the Android app.

```powershell
.\apps\android\Build.ps1
adb -s DEVICE_SERIAL install -r .\apps\android\out\ActivityUsage.apk
```

The script uses `ANDROID_HOME` and `JAVA_HOME` by default. Keep the generated `apps/android/out/local.keystore` for in-place updates.

Open ActivityWatch on the phone and copy its key from **API Authentication**. In Activity Usage, select **Connect** and paste the key for access to local phone activity.

#### PDF reading

In Android Activity Usage, open **Settings → PDF reading → Open accessibility settings**, then enable **Activity Usage PDF reading** under Installed apps. Open PDFs in a supported reader. The service records the filename and how long the reader stays in the foreground while the screen is unlocked. It sends the intervals to ActivityWatch on the phone, and your existing ActivityWatch sync carries them to the computer.

On the computer, open **Statistics** and select the category you assigned to PDFs. Select **Show titles** in **Top window titles** to see recorded document names. Use the date and device filters to compare computer and phone activity. Desktop browser viewing uses the ActivityWatch browser extension alongside the window watcher. For local PDFs, give the extension permission to read file URLs in your browser's extension settings. Supported standalone PDF readers use the filename in the window title.

To record Chrome page titles and URLs on Android, open **Settings → Chrome reading → Open accessibility settings** and enable **Activity Usage Chrome reading**. The phone saves those page records to ActivityWatch and syncs them to the computer. Categories are applied by ActivityWatch rules or your local `activity-category-rules.json`; the app has no built-in site list.

For combined history on Android, first arrange for ActivityWatch phone records to be imported on the PC. In desktop Activity Usage, open **Settings → Desktop mirror**, choose the private sync folder, and enable automatic export. The app writes `activityusage-history.json.gz` every five minutes by default, can limit the mirror to the last 30, 90 or 365 days, and keeps `activity-category-rules.json` in the same folder. The same exporter is available for headless jobs with `bun tooling/export-activity-mirror.ts [private-sync-folder] [days]`; without arguments it follows the live **Settings → Desktop mirror** configuration, records the last export status there, and exits with an error when the settings file is missing.

Share this folder with just the phone in Syncthing, using Send Only on the PC, Receive Only on Android, and no file versioning. The folder contains a compressed copy of your recorded activity, including window titles, browser details and category rules. Keep it outside the repository. In Android Activity Usage, open **Settings → Desktop sync** and choose the received folder. The phone shows the last export age, uses its live ActivityWatch data immediately, and fills in PC data when the mirror arrives.

To control category drill-down, use **Settings → Category drill-down** on the desktop. **Normal** opens children, **Flat** keeps children visible but inert, and **Leaf** ignores children so the category shows apps instead.

## Credits

An independent adaptation of [SRX9/UsageAtlas](https://github.com/SRX9/UsageAtlas). The original commit history and MIT license are preserved.

## License

Source code is available under the [MIT License](LICENSE).
