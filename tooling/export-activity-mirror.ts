import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { readActivityWatchCategories, readActivityWatchData } from "../apps/desktop/src/shared/activitywatch";
import { createActivityMirror, type ActivityMirror } from "../apps/desktop/src/shared/activity-mirror";
import {
  copyMirrorCategoryRules,
  readMirrorExportManualActivities,
  readMirrorExportSettings,
  selectMirrorExport
} from "../apps/desktop/src/shared/activity-mirror-export";

const appData = process.env.APPDATA ?? join(homedir(), "AppData", "Roaming");
const userData = join(appData, "Activity Usage");
const settings = process.argv[2] ? null : await readMirrorExportSettings(join(userData, "activity-mirror.json"));
const selection = selectMirrorExport(process.argv.slice(2), settings);
if (selection) {
  const { folder, rangeDays } = selection;
  const end = new Date().toISOString();
  const start = rangeDays > 0 ? new Date(Date.parse(end) - rangeDays * 86_400_000).toISOString() : null;
  const [snapshot, categories, manualActivities] = await Promise.all([
    readActivityWatchData({ start, end, includeBrowserTabs: true }),
    readActivityWatchCategories(),
    readMirrorExportManualActivities(join(userData, "manual-activity-entries.json"))
  ]);
  if (!snapshot.buckets.length || snapshot.buckets.some(bucket => bucket.error)) {
    throw new Error("ActivityWatch did not return all watchers. The previous copy is still available.");
  }
  const mirror: ActivityMirror = createActivityMirror(snapshot, categories, manualActivities, end, rangeDays);
  const directory = resolve(folder);
  const temporary = resolve(directory, `.external.activityusage-history.json.gz.${process.pid}.tmp`);
  await mkdir(directory, { recursive: true });
  try {
    await writeFile(temporary, gzipSync(JSON.stringify(mirror), { level: 3 }), { mode: 0o600 });
    await rename(temporary, resolve(directory, "activityusage-history.json.gz"));
  } finally {
    await rm(temporary, { force: true });
  }
  // Keep the phone's local rules in step with the desktop app, as its mirror exporter does.
  await copyMirrorCategoryRules(join(userData, "activity-category-rules.json"), directory);
}
