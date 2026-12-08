import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { readActivityWatchCategories, readActivityWatchData } from "../apps/desktop/src/shared/activitywatch";
import { createActivityMirror, type ActivityMirror } from "../apps/desktop/src/shared/activity-mirror";
import type { ManualActivityEntry } from "../apps/desktop/src/shared/desktop-api";

const folder = process.argv[2];
if (!folder) throw new Error("Pass the path to your private Activity Usage sync folder.");
const rangeDays = Number(process.argv[3] ?? 0);
if (!Number.isInteger(rangeDays) || rangeDays < 0 || rangeDays > 3_650) {
  throw new Error("The optional day limit must be an integer between 0 and 3650.");
}
const end = new Date().toISOString();
const start = rangeDays > 0 ? new Date(Date.parse(end) - rangeDays * 86_400_000).toISOString() : null;
const appData = process.env.APPDATA ?? join(homedir(), "AppData", "Roaming");
const manualEntriesPath = join(appData, "Activity Usage", "manual-activity-entries.json");
async function readManualActivities(): Promise<ManualActivityEntry[]> {
  try {
    const value: unknown = JSON.parse(await readFile(manualEntriesPath, "utf8"));
    if (!Array.isArray(value)) throw new Error("Manual activity storage has an unsupported format.");
    return value.filter((entry): entry is ManualActivityEntry => Boolean(entry &&
      typeof entry.id === "string" && typeof entry.activity === "string" &&
      Array.isArray(entry.category) && entry.category.length > 0 &&
      entry.category.every((part: unknown) => typeof part === "string" && part.trim().length > 0) &&
      typeof entry.hours === "number" && Number.isFinite(entry.hours) && entry.hours > 0 && entry.hours <= 24 &&
      typeof entry.timestamp === "string" && Number.isFinite(Date.parse(entry.timestamp))));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}
const [snapshot, categories, manualActivities] = await Promise.all([
  readActivityWatchData({ start, end, includeBrowserTabs: true }),
  readActivityWatchCategories(),
  readManualActivities()
]);
if (!snapshot.buckets.length || snapshot.buckets.some(bucket => bucket.error)) {
  throw new Error("ActivityWatch did not return all watchers. The previous copy is still available.");
}
const mirror: ActivityMirror = createActivityMirror(snapshot, categories, manualActivities, end, rangeDays);
const directory = resolve(folder);
const temp = resolve(directory, ".syncthing.activityusage-history.json.gz.tmp");
await mkdir(directory, { recursive: true });
try {
  await writeFile(temp, gzipSync(JSON.stringify(mirror), { level: 3 }));
  await rename(temp, resolve(directory, "activityusage-history.json.gz"));
} finally {
  await rm(temp, { force: true });
}
