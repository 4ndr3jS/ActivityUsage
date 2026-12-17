import { readActivityWatchCategories, readActivityWatchData } from "../shared/activitywatch";
import { selectMirrorRange, type ActivityMirror } from "../shared/activity-mirror";
import { CATEGORY_RULES_READ_ERROR, parseActivityCategoryConfig } from "../shared/activity-category-rules";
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
const LOCAL_READ_GRACE_MS = 3_000;
const PHONE_NEWER_MS = 30_000;
const MIRROR_RETRY_MS = 60_000;
export const ANDROID_CONNECTED_EVENT = "activityusage:android-connected";
export const ANDROID_MIRROR_EVENT = "activityusage:android-mirror-ready";
export const ANDROID_REFRESH_EVENT = "activityusage:android-refresh";
export const ANDROID_LOCAL_READY_EVENT = "activityusage:android-local-ready";
const ANDROID_EXPORT_EVENT = "activityusage:android-export";

type MirrorState = "idle" | "loading" | "ready" | "error";

interface CachedMirror {
  version: string;
  mirror: ActivityMirror;
  loadedAt: string;
}

export function installAndroidAPI(android: ActivityUsageAndroid): void {
  let cached: CachedMirror | null = null;
  let mirrorRequest: Promise<ActivityMirror | null> | null = null;
  let mirrorState: MirrorState = "idle";
  let mirrorError: string | null = null;
  let mirrorRetryAt = 0;
  let notifiedVersion: string | null = null;
  let mirrorMissingAnnounced = false;
  const seenLocalSignatures = new Set<string>();

  function resetMirrorState(): void {
    cached = null;
    mirrorRequest = null;
    mirrorState = "idle";
    mirrorError = null;
    mirrorRetryAt = 0;
    notifiedVersion = null;
    mirrorMissingAnnounced = false;
    seenLocalSignatures.clear();
  }

  function noteDeliveredLocal(local: ActivityWatchSnapshot | null | undefined): void {
    if (isUsableLocal(local)) seenLocalSignatures.add(localDataSignature(local));
  }

  function announceLateLocal(local: ActivityWatchSnapshot | null): void {
    if (!isUsableLocal(local)) return;
    const signature = localDataSignature(local);
    if (seenLocalSignatures.has(signature)) return;
    seenLocalSignatures.add(signature);
    window.dispatchEvent(new CustomEvent(ANDROID_LOCAL_READY_EVENT));
  }

  window.addEventListener(ANDROID_CONNECTED_EVENT, resetMirrorState);

  async function readMirror(): Promise<ActivityMirror | null> {
    const response = await fetch("/synced-activity", {
      cache: "no-store",
      headers: cached ? { "X-Snapshot-Version": cached.version } : {},
      signal: AbortSignal.timeout(15_000)
    });
    if (response.status === 204 || !response.ok || !response.body) {
      if (!cached) {
        mirrorState = "idle";
        mirrorError = null;
      }
      return cached?.mirror ?? null;
    }
    const json = new Response(response.body.pipeThrough(new DecompressionStream("gzip")));
    const mirror = await json.json() as ActivityMirror;
    if (!isValidMirror(mirror)) throw new Error("Desktop history copy has an unsupported format.");
    const version = response.headers.get("X-Snapshot-Version") ?? "";
    cached = { version, mirror, loadedAt: new Date().toISOString() };
    mirrorState = "ready";
    mirrorError = null;
    mirrorRetryAt = 0;
    mirrorMissingAnnounced = false;
    if (version && version !== notifiedVersion) {
      notifiedVersion = version;
      window.dispatchEvent(new CustomEvent(ANDROID_MIRROR_EVENT, { detail: { ok: true, version } }));
    }
    return mirror;
  }

  function refreshMirror(): Promise<ActivityMirror | null> {
    if (!android.hasSyncFolder()) return Promise.resolve(null);
    if (mirrorRequest) return mirrorRequest;
    if (mirrorState === "error" && Date.now() < mirrorRetryAt) {
      return Promise.resolve(cached?.mirror ?? null);
    }
    mirrorState = cached ? "ready" : "loading";
    mirrorRequest = readMirror()
      .catch((error: unknown) => {
        mirrorState = "error";
        mirrorError = error instanceof Error ? error.message : "Desktop history could not be read.";
        mirrorRetryAt = Date.now() + MIRROR_RETRY_MS;
        window.dispatchEvent(new CustomEvent(ANDROID_MIRROR_EVENT, { detail: { ok: false, error: mirrorError } }));
        return cached?.mirror ?? null;
      })
      .finally(() => { mirrorRequest = null; });
    return mirrorRequest;
  }

  async function getMirror(): Promise<ActivityMirror | null> {
    if (!android.hasSyncFolder()) return null;
    if (cached) {
      void refreshMirror();
      return cached.mirror;
    }
    return refreshMirror();
  }

  function mirrorSnapshot(mirror: ActivityMirror, range: Parameters<typeof selectMirrorRange>[1], pending = false): ActivityWatchSnapshot {
    return {
      ...selectMirrorRange(mirror, range, cached?.version),
      mirrorPending: pending,
      ...(mirrorError ? { mirrorError } : {})
    };
  }

  function localSnapshot(local: ActivityWatchSnapshot, pending: boolean): ActivityWatchSnapshot {
    return {
      ...local,
      source: "android-local",
      phoneLive: true,
      mirrorPending: pending,
      ...(mirrorError ? { mirrorError } : {})
    };
  }

  function currentMirrorPending(): boolean {
    return mirrorRequest !== null || (!cached && mirrorState === "loading");
  }

  const updates: DesktopUpdateState = { status: "unavailable", currentVersion: "", availableVersion: null, error: null };
  const api: Pick<ActivityUsageDesktopAPI,
    "platform" | "getActivityWatchData" | "getActivityWatchCategories" | "getActivityCategoryRules" | "saveActivityWatchExport" |
    "getManualActivityEntries" | "getSyncedManualActivityEntries" | "saveManualActivityEntries" |
    "getUpdateState" | "checkForUpdates" | "installUpdate" | "onUpdateState"
  > = {
    platform: "android",
    getActivityWatchData: async range => {
      if (!android.hasSyncFolder()) {
        return { ...await readActivityWatchData(range, API_PATH), source: "android-local", phoneLive: true };
      }

      // Start the desktop mirror request, but do not make the phone wait for it.
      const mirrorPromise = refreshMirror();
      let localOutcome: ActivityWatchSnapshot | null | undefined;
      const localPromise = readActivityWatchData(range, API_PATH)
        .catch(() => null)
        .then(value => {
          localOutcome = value;
          return value;
        });
      const local = await Promise.race([
        localPromise,
        new Promise<null>(resolve => window.setTimeout(() => resolve(null), LOCAL_READ_GRACE_MS))
      ]);

      if (isUsableLocal(local)) {
        noteDeliveredLocal(local);
        if (cached) {
          const mirrored = mirrorSnapshot(cached.mirror, range);
          const localLatest = latestTimestamp([...local.events, ...local.tabs, ...(local.pdfs ?? [])]);
          const mirrorLatest = latestPhoneTimestamp(mirrored);
          if (localLatest > mirrorLatest + PHONE_NEWER_MS) {
            return {
              ...mergeWithLocalPhone(mirrored, local),
              mirrorPending: false,
              ...(mirrorError ? { mirrorError } : {})
            };
          }
          return mirrored;
        }
        // The phone is on screen now. If the mirror finishes without a file, nudge the
        // dashboard once so it stops waiting for PC data.
        void mirrorPromise.then(mirror => {
          if (mirror || mirrorMissingAnnounced) return;
          mirrorMissingAnnounced = true;
          window.dispatchEvent(new CustomEvent(ANDROID_REFRESH_EVENT));
        });
        return localSnapshot(local, currentMirrorPending());
      }

      if (cached) {
        // The cached mirror is already usable; a background revalidation is not a pending
        // phone read. If the slower local phone read lands later, ask the dashboard to reload.
        void localPromise.then(announceLateLocal);
        return mirrorSnapshot(cached.mirror, range);
      }

      const mirror = await mirrorPromise;
      if (mirror) {
        void localPromise.then(announceLateLocal);
        return mirrorSnapshot(mirror, range);
      }
      if (isUsableLocal(localOutcome)) {
        noteDeliveredLocal(localOutcome);
        return localSnapshot(localOutcome, currentMirrorPending());
      }
      const lateLocal = await localPromise;
      if (isUsableLocal(lateLocal)) {
        noteDeliveredLocal(lateLocal);
        return localSnapshot(lateLocal, currentMirrorPending());
      }
      if (lateLocal) return localSnapshot(lateLocal, false);
      throw new Error(mirrorError ?? "ActivityWatch data is unavailable.");
    },
    getActivityWatchCategories: async () => (await getMirror())?.categories ?? readActivityWatchCategories(API_PATH),
    getActivityCategoryRules: async () => {
      try {
        const json = typeof android.getCategoryRules === "function" ? android.getCategoryRules() : "";
        return json.trim() ? parseActivityCategoryConfig(JSON.parse(json)) : DEFAULT_ACTIVITY_CATEGORY_CONFIG;
      } catch {
        throw new Error(CATEGORY_RULES_READ_ERROR);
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

function hasActivityData(snapshot: ActivityWatchSnapshot): boolean {
  return snapshot.events.length > 0 || snapshot.tabs.length > 0 || Boolean(snapshot.pdfs?.length);
}

function isUsableLocal(snapshot: ActivityWatchSnapshot | null | undefined): snapshot is ActivityWatchSnapshot {
  return Boolean(snapshot && hasActivityData(snapshot) && !snapshot.buckets.some(bucket => bucket.error));
}

function localDataSignature(snapshot: ActivityWatchSnapshot): string {
  const latest = latestTimestamp([...snapshot.events, ...snapshot.tabs, ...(snapshot.pdfs ?? [])]);
  return `${snapshot.events.length}:${snapshot.tabs.length}:${snapshot.pdfs?.length ?? 0}:${latest}`;
}

function isValidMirror(value: unknown): value is ActivityMirror {
  if (!value || typeof value !== "object") return false;
  const mirror = value as Partial<ActivityMirror>;
  if (mirror.version !== 1 || !mirror.snapshot || !Array.isArray(mirror.snapshot.events) ||
    !Array.isArray(mirror.snapshot.buckets) || !Array.isArray(mirror.snapshot.tabs) || !Array.isArray(mirror.categories) ||
    (mirror.snapshot.pdfs !== undefined && !Array.isArray(mirror.snapshot.pdfs)) ||
    (mirror.manualActivities !== undefined && !Array.isArray(mirror.manualActivities))) return false;
  if (mirror.exportedAt !== undefined && (typeof mirror.exportedAt !== "string" || !Number.isFinite(Date.parse(mirror.exportedAt)))) return false;
  if (mirror.rangeDays !== undefined && (!Number.isInteger(mirror.rangeDays) || mirror.rangeDays < 0)) return false;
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
    source: "desktop-mirror",
    phoneLive: true,
    mirrorPending: false
  };
}
