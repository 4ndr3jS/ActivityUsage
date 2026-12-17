export type AppRoute = "day" | "trends" | "statistics" | "insights" | "sources" | "settings";

export interface ActivityWatchRange {
  start: string | null;
  end: string;
  includeBrowserTabs?: boolean;
}

export type ActivityDevice = "computer" | "phone";

export interface ActivityWatchRecord {
  timestamp: string;
  duration: number;
  device: ActivityDevice;
  bucketId: string;
  app: string | null;
  title: string | null;
  manualCategory?: string[];
  manualId?: string;
  manualUpdatedAt?: number;
}

export interface ActivityWatchBucket {
  id: string;
  type: string;
  hostname: string;
  lastUpdated: string | null;
  device: ActivityDevice;
  eventCount: number;
  error: string | null;
}

export interface ActivityWatchPdf {
  timestamp: string;
  duration: number;
  bucketId: string;
  filename: string;
}

export interface ActivityWatchTab {
  timestamp: string;
  duration: number;
  bucketId: string;
  browser: string | null;
  site: string;
  page: string;
  title: string | null;
  pdfFilename?: string;
}

export interface ActivityWatchSnapshot {
  connected: true;
  source?: "desktop-mirror" | "android-local";
  fetchedAt: string;
  /** When the desktop mirror was exported. Legacy mirrors fall back to fetchedAt. */
  mirrorExportedAt?: string;
  /** File version token from the Android sync folder. */
  mirrorVersion?: string;
  /** A mirror refresh is still in flight behind the phone-first snapshot. */
  mirrorPending?: boolean;
  /** The last mirror refresh failed; cached phone data may still be shown. */
  mirrorError?: string;
  /** Live phone ActivityWatch data is included in this snapshot. */
  phoneLive?: boolean;
  buckets: ActivityWatchBucket[];
  events: ActivityWatchRecord[];
  tabs: ActivityWatchTab[];
  pdfs?: ActivityWatchPdf[];
}

/** Settings for the desktop-to-phone activity mirror written by the desktop app. */
export interface ActivityMirrorSettings {
  folder: string | null;
  enabled: boolean;
  intervalMinutes: number;
  /** 0 keeps all history; a positive value limits the mirror to recent days. */
  rangeDays: number;
}

export interface ActivityMirrorStatus {
  settings: ActivityMirrorSettings;
  exporting: boolean;
  lastExportAt: string | null;
  lastExportError: string | null;
  lastSizeBytes: number | null;
  lastDurationMs: number | null;
}

export interface ActivityWatchCategory {
  path: string[];
  color: string | null;
  rule: {
    pattern: string;
    ignoreCase: boolean;
    priority: number;
    fields: string[];
  } | null;
}

/** User-editable category rule from the local activity-category-rules.json file. */
export interface ActivityCategoryRule {
  name?: string;
  category: string[];
  fields: string[];
  pattern: string;
  ignoreCase?: boolean;
}

/** User-local cleanup hints for title categories; keeps site-specific names out of app code. */
export interface ActivityTitleCleanupConfig {
  /** Site or service names peeled off title prefixes and suffixes, and rejected as standalone titles. */
  sites: string[];
  /** Substrings marking wiki, list, or community pages that should stay in their original category. */
  markers: string[];
  /** Extra page-chrome labels rejected when they are the whole cleaned title. */
  genericTitles: string[];
  /** Phrases rejected when they remain in a cleaned title. */
  rejectedPhrases: string[];
}

/** Optional user-local category color overrides, keyed by "Parent > Child". */
export interface ActivityCategoryConfig {
  rules: ActivityCategoryRule[];
  colors: Record<string, string>;
  /** Category paths whose children should stay visible but not be drilled into. */
  flat: string[][];
  /** Category paths whose children should be ignored so the category shows apps instead. */
  leaf: string[][];
  /** Category paths that are grouped by the recorded window or tab title instead of their children. */
  titles: string[][];
  /** Local hints for cleaning recorded titles in title categories. */
  titleCleanup: ActivityTitleCleanupConfig;
}

export interface ManualActivityEntry {
  id: string;
  activity: string;
  category: string[];
  hours: number;
  /** Start of the interval. Older entries use this field the same way. */
  timestamp: string;
  device?: ActivityDevice;
}

export interface DesktopUpdateState {
  status: "idle" | "checking" | "current" | "downloading" | "ready" | "available" | "error" | "unavailable";
  currentVersion: string;
  availableVersion: string | null;
  error: string | null;
}

export interface ActivityUsageDesktopAPI {
  /** Lets the renderer leave room for the native window controls. */
  platform: NodeJS.Platform;
  getActivityWatchData(range: ActivityWatchRange): Promise<ActivityWatchSnapshot>;
  getActivityWatchCategories(): Promise<ActivityWatchCategory[]>;
  getActivityCategoryRules(): Promise<ActivityCategoryConfig>;
  saveActivityCategoryBehaviors(behaviors: { flat: string[][]; leaf: string[][] }): Promise<ActivityCategoryConfig>;
  getActivityMirrorStatus(): Promise<ActivityMirrorStatus>;
  chooseActivityMirrorFolder(): Promise<ActivityMirrorStatus>;
  updateActivityMirrorSettings(patch: Partial<ActivityMirrorSettings>): Promise<ActivityMirrorStatus>;
  exportActivityMirror(): Promise<ActivityMirrorStatus>;
  onActivityMirrorStatus(listener: (status: ActivityMirrorStatus) => void): () => void;
  getManualActivityEntries(): Promise<ManualActivityEntry[]>;
  getSyncedManualActivityEntries(): Promise<ManualActivityEntry[]>;
  saveManualActivityEntries(entries: ManualActivityEntry[]): Promise<void>;
  saveActivityWatchExport(json: string): Promise<boolean>;
  getUpdateState(): Promise<DesktopUpdateState>;
  checkForUpdates(): Promise<DesktopUpdateState>;
  installUpdate(): Promise<void>;
  onUpdateState(listener: (state: DesktopUpdateState) => void): () => void;
}

export const IPC = {
  getUpdateState: "updates:get",
  checkForUpdates: "updates:check",
  installUpdate: "updates:install",
  updateStateChanged: "updates:changed",
  activityWatchData: "activitywatch:data",
  activityWatchCategories: "activitywatch:categories",
  activityCategoryRules: "activity:category-rules",
  activityCategoryBehaviorsSave: "activity:category-behaviors-save",
  activityMirrorStatus: "activity:mirror-status",
  activityMirrorChooseFolder: "activity:mirror-choose-folder",
  activityMirrorSettingsUpdate: "activity:mirror-settings-update",
  activityMirrorExport: "activity:mirror-export",
  activityMirrorStatusChanged: "activity:mirror-status-changed",
  manualActivityEntriesLoad: "activity:manual-entries-load",
  manualActivityEntriesSave: "activity:manual-entries-save",
  saveActivityWatchExport: "activitywatch:export"
} as const;
