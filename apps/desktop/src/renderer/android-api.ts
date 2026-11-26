import { readActivityWatchCategories, readActivityWatchData } from "../shared/activitywatch";
import { selectMirrorRange, type ActivityMirror } from "../shared/activity-mirror";
import type { ActivityUsageDesktopAPI, ActivityWatchSnapshot, ActivityWatchTab, DesktopUpdateState, ManualActivityEntry } from "../shared/desktop-api";

export interface ActivityUsageAndroid {
  hasConnection(): boolean;
  openActivityWatch(): void;
  connectActivityWatch(): void;
  hasSyncFolder(): boolean;
  chooseSyncFolder(): void;
  openAccessibilitySettings(): void;
  saveExport(json: string): void;
}

const API_PATH = "/activitywatch";
export const ANDROID_CONNECTED_EVENT = "activityusage:android-connected";
const ANDROID_EXPORT_EVENT = "activityusage:android-export";

export function installAndroidAPI(android: ActivityUsageAndroid): void {
  let cached: { version: string; mirror: ActivityMirror } | null = null;
  let pending: Promise<ActivityMirror | null> | null = null;
  window.addEventListener(ANDROID_CONNECTED_EVENT, () => { cached = null; });
  async function readMirror(): Promise<ActivityMirror | null> {
    const response = await fetch("/synced-activity", {
      cache: "no-store",
      headers: cached ? { "X-Snapshot-Version": cached.version } : {},
      signal: AbortSignal.timeout(15_000)
    });
    if (response.status === 204 || !response.ok || !response.body) return cached?.mirror ?? null;
    const json = new Response(response.body.pipeThrough(new DecompressionStream("gzip")));
    const mirror = await json.json() as ActivityMirror;
    if (mirror.version !== 1 || !Array.isArray(mirror.snapshot?.events) ||
      !Array.isArray(mirror.snapshot.buckets) || !Array.isArray(mirror.snapshot.tabs) || !Array.isArray(mirror.categories) ||
      (mirror.manualActivities !== undefined && !Array.isArray(mirror.manualActivities))) {
      throw new Error("Desktop history copy has an unsupported format.");
    }
    cached = { version: response.headers.get("X-Snapshot-Version") ?? "", mirror };
    return mirror;
  }
  function getMirror(): Promise<ActivityMirror | null> {
    if (!android.hasSyncFolder()) return Promise.resolve(null);
    pending ??= readMirror().catch(() => cached?.mirror ?? null).finally(() => { pending = null; });
    return pending;
  }
  const updates: DesktopUpdateState = { status: "unavailable", currentVersion: "", availableVersion: null, error: null };
  const api: Pick<ActivityUsageDesktopAPI,
    "platform" | "getActivityWatchData" | "getActivityWatchCategories" | "saveActivityWatchExport" |
    "getSyncedManualActivityEntries" | "saveManualActivityEntries" |
    "getUpdateState" | "checkForUpdates" | "installUpdate" | "onUpdateState"
  > = {
    platform: "android",
    getActivityWatchData: async range => {
      const mirror = await getMirror();
      if (!mirror) return { ...await readActivityWatchData(range, API_PATH), source: "android-local" };
      const mirrored = selectMirrorRange(mirror, range);
      // The mirror only advances while both devices are online together. The embedded
      // ActivityWatch server on this phone always has the phone's own latest activity, so use it
      // whenever it is ahead of the desktop copy instead of waiting for the next file sync.
      const local = await readActivityWatchData(range, API_PATH).catch(() => null);
      if (!local || !local.events.length) return mirrored;
      const localLatest = latestTimestamp(local.events.filter(event => event.device === "phone"));
      const mirrorLatest = latestTimestamp(mirrored.events.filter(event => event.device === "phone"));
      if (localLatest > mirrorLatest + 30_000) return mergeWithLocalPhone(mirrored, local);
      return mirrored;
    },
    getActivityWatchCategories: async () => (await getMirror())?.categories ?? readActivityWatchCategories(API_PATH),
    getSyncedManualActivityEntries: async () => (await getMirror())?.manualActivities?.filter(isManualActivityEntry) ?? [],
    saveManualActivityEntries: async () => {},
    saveActivityWatchExport: json => new Promise((resolve, reject) => {
      const complete = (event: Event) => {
        const result = (event as CustomEvent<boolean | null>).detail;
        if (result === null) reject(new Error("The activity summary could not be saved."));
        else resolve(result);
      };
      window.addEventListener(ANDROID_EXPORT_EVENT, complete, { once: true });
      try {
        android.saveExport(json);
      } catch (error) {
        window.removeEventListener(ANDROID_EXPORT_EVENT, complete);
        reject(error);
      }
    }),
    getUpdateState: async () => updates,
    checkForUpdates: async () => updates,
    installUpdate: async () => {},
    onUpdateState: () => () => {}
  };
  Object.defineProperty(window, "usageAtlas", { value: Object.freeze(api) });
}

function isManualActivityEntry(value: unknown): value is ManualActivityEntry {
  if (!value || typeof value !== "object") return false;
  const entry = value as Partial<ManualActivityEntry>;
  return typeof entry.id === "string" && typeof entry.activity === "string" &&
    Array.isArray(entry.category) && entry.category.length > 0 &&
    entry.category.every(part => typeof part === "string" && part.trim().length > 0) &&
    typeof entry.hours === "number" && Number.isFinite(entry.hours) && entry.hours > 0 && entry.hours <= 24 &&
    typeof entry.timestamp === "string" && Number.isFinite(Date.parse(entry.timestamp));
}

function latestTimestamp(events: { timestamp: string }[]): number {
  let latest = 0;
  for (const event of events) latest = Math.max(latest, Date.parse(event.timestamp));
  return latest;
}

/**
 * Replaces the mirror's phone events with the embedded server's newer ones while keeping the
 * desktop data from the mirror. This is what stops the phone waiting for a file sync.
 */
export function mergeWithLocalPhone(mirrored: ActivityWatchSnapshot, local: ActivityWatchSnapshot): ActivityWatchSnapshot {
  const tabs = new Map<string, ActivityWatchTab>();
  for (const tab of [...mirrored.tabs, ...local.tabs]) {
    tabs.set(JSON.stringify([tab.bucketId, tab.timestamp, tab.page, tab.title]), tab);
  }
  return {
    ...mirrored,
    fetchedAt: local.fetchedAt,
    buckets: [...mirrored.buckets.filter(bucket => bucket.device !== "phone"), ...local.buckets],
    events: [...mirrored.events.filter(event => event.device !== "phone"), ...local.events]
      .sort((left, right) => Date.parse(left.timestamp) - Date.parse(right.timestamp)),
    tabs: [...tabs.values()],
    source: "desktop-mirror"
  };
}
