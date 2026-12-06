import { readActivityWatchCategories, readActivityWatchData } from "../shared/activitywatch";
import { selectMirrorRange, type ActivityMirror } from "../shared/activity-mirror";
import { parseActivityCategoryConfig } from "../shared/activity-category-rules";
import { DEFAULT_ACTIVITY_CATEGORY_CONFIG } from "./activity-category-rules";
import type { ActivityUsageDesktopAPI, ActivityWatchSnapshot, ActivityWatchTab, DesktopUpdateState, ManualActivityEntry } from "../shared/desktop-api";

export interface ActivityUsageAndroid {
  hasConnection(): boolean;
  openActivityWatch(): void;
  connectActivityWatch(): void;
  hasSyncFolder(): boolean;
  chooseSyncFolder(): void;
  getManualActivityEntries(): string;
  saveManualActivityEntries(json: string): void;
  getCategoryRules(): string;
  openAccessibilitySettings(): void;
  saveExport(json: string): void;
}

const API_PATH = "/activitywatch";
const LOCAL_READ_GRACE_MS = 1_500;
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
    if (!isValidMirror(mirror)) throw new Error("Desktop history copy has an unsupported format.");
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
    "platform" | "getActivityWatchData" | "getActivityWatchCategories" | "getActivityCategoryRules" | "saveActivityWatchExport" |
    "getManualActivityEntries" | "getSyncedManualActivityEntries" | "saveManualActivityEntries" |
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
      const localPromise = readActivityWatchData(range, API_PATH).catch(() => null);
      const local = await Promise.race([
        localPromise,
        new Promise<null>(resolve => window.setTimeout(() => resolve(null), LOCAL_READ_GRACE_MS))
      ]);
      if (!local || (!local.events.length && !local.tabs.length && !(local.pdfs?.length))) return mirrored;
      if (local.buckets.some(bucket => bucket.error)) return mirrored;
      const localLatest = latestTimestamp([...local.events, ...local.tabs, ...(local.pdfs ?? [])]);
      const mirrorLatest = latestPhoneTimestamp(mirrored);
      if (localLatest > mirrorLatest + 30_000) return mergeWithLocalPhone(mirrored, local);
      return mirrored;
    },
    getActivityWatchCategories: async () => (await getMirror())?.categories ?? readActivityWatchCategories(API_PATH),
    getActivityCategoryRules: async () => {
      try {
        const json = typeof android.getCategoryRules === "function" ? android.getCategoryRules() : "";
        return json.trim() ? parseActivityCategoryConfig(JSON.parse(json)) : DEFAULT_ACTIVITY_CATEGORY_CONFIG;
      } catch {
        return DEFAULT_ACTIVITY_CATEGORY_CONFIG;
      }
    },
    getManualActivityEntries: async () => {
      try {
        const value: unknown = JSON.parse(android.getManualActivityEntries());
        return Array.isArray(value) ? value.filter(isManualActivityEntry) : [];
      } catch {
        return [];
      }
    },
    getSyncedManualActivityEntries: async () => (await getMirror())?.manualActivities?.filter(isManualActivityEntry) ?? [],
    saveManualActivityEntries: async entries => {
      try { android.saveManualActivityEntries(JSON.stringify(entries)); } catch { /* Keep the in-memory list. */ }
    },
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

function isValidMirror(value: unknown): value is ActivityMirror {
  if (!value || typeof value !== "object") return false;
  const mirror = value as Partial<ActivityMirror>;
  if (mirror.version !== 1 || !mirror.snapshot || !Array.isArray(mirror.snapshot.events) ||
    !Array.isArray(mirror.snapshot.buckets) || !Array.isArray(mirror.snapshot.tabs) || !Array.isArray(mirror.categories) ||
    (mirror.snapshot.pdfs !== undefined && !Array.isArray(mirror.snapshot.pdfs)) ||
    (mirror.manualActivities !== undefined && !Array.isArray(mirror.manualActivities))) return false;
  const validRow = (row: unknown): boolean => {
    if (!row || typeof row !== "object") return false;
    const record = row as { timestamp?: unknown; duration?: unknown; bucketId?: unknown; device?: unknown };
    return typeof record.timestamp === "string" && Number.isFinite(Date.parse(record.timestamp)) &&
      typeof record.duration === "number" && Number.isFinite(record.duration) && record.duration >= 0 &&
      typeof record.bucketId === "string" &&
      (record.device === undefined || record.device === "computer" || record.device === "phone");
  };
  if (!mirror.snapshot.events.every(validRow) || !mirror.snapshot.tabs.every(validRow) ||
    (mirror.snapshot.pdfs !== undefined && !mirror.snapshot.pdfs.every(validRow)) ||
    !mirror.snapshot.buckets.every(bucket => Boolean(bucket && typeof bucket === "object" && typeof (bucket as { id?: unknown }).id === "string"))) {
    return false;
  }
  if (!mirror.categories.every(category => Boolean(category && Array.isArray(category.path) &&
    category.path.length > 0 && category.path.every(part => typeof part === "string")))) return false;
  return mirror.manualActivities === undefined || mirror.manualActivities.every(isManualActivityEntry);
}

function isManualActivityEntry(value: unknown): value is ManualActivityEntry {
  if (!value || typeof value !== "object") return false;
  const entry = value as Partial<ManualActivityEntry>;
  return typeof entry.id === "string" && typeof entry.activity === "string" &&
    Array.isArray(entry.category) && entry.category.length > 0 &&
    entry.category.every(part => typeof part === "string" && part.trim().length > 0) &&
    typeof entry.hours === "number" && Number.isFinite(entry.hours) && entry.hours > 0 && entry.hours <= 24 &&
    typeof entry.timestamp === "string" && Number.isFinite(Date.parse(entry.timestamp)) &&
    (entry.device === undefined || entry.device === "computer" || entry.device === "phone");
}

function latestTimestamp(events: { timestamp: string }[]): number {
  let latest = 0;
  for (const event of events) latest = Math.max(latest, Date.parse(event.timestamp));
  return latest;
}

function latestPhoneTimestamp(snapshot: ActivityWatchSnapshot): number {
  const phoneBuckets = new Set(snapshot.buckets.filter(bucket => bucket.device === "phone").map(bucket => bucket.id));
  return latestTimestamp([
    ...snapshot.events.filter(event => event.device === "phone"),
    ...snapshot.tabs.filter(tab => phoneBuckets.has(tab.bucketId)),
    ...(snapshot.pdfs ?? []).filter(pdf => phoneBuckets.has(pdf.bucketId))
  ]);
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
  const pdfs = new Map<string, NonNullable<ActivityWatchSnapshot["pdfs"]>[number]>();
  for (const pdf of [...(mirrored.pdfs ?? []), ...(local.pdfs ?? [])]) {
    pdfs.set(JSON.stringify([pdf.bucketId, pdf.timestamp, pdf.filename]), pdf);
  }
  return {
    ...mirrored,
    fetchedAt: local.fetchedAt,
    buckets: [...mirrored.buckets.filter(bucket => bucket.device !== "phone"), ...local.buckets],
    events: [...mirrored.events.filter(event => event.device !== "phone"), ...local.events]
      .sort((left, right) => Date.parse(left.timestamp) - Date.parse(right.timestamp)),
    tabs: [...tabs.values()],
    pdfs: [...pdfs.values()],
    source: "desktop-mirror"
  };
}
