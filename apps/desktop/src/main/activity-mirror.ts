import { app } from "electron";
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gzip } from "node:zlib";
import { promisify } from "node:util";
import { readActivityWatchCategories, readActivityWatchData } from "../shared/activitywatch";
import { createActivityMirror } from "../shared/activity-mirror";
import { parseManualActivityEntries } from "../shared/manual-activity-entries";
import type { ActivityMirrorSettings, ActivityMirrorStatus, ManualActivityEntry } from "../shared/desktop-api";

const gzipAsync = promisify(gzip);
const DEFAULT_INTERVAL_MINUTES = 5;
const MAX_INTERVAL_MINUTES = 1_440;
const MAX_RANGE_DAYS = 3_650;
const STARTUP_EXPORT_DELAY_MS = 2_000;

interface StoredMirrorState extends ActivityMirrorSettings {
  lastExportAt: string | null;
  lastExportError: string | null;
  lastSizeBytes: number | null;
  lastDurationMs: number | null;
}

function defaults(): StoredMirrorState {
  return {
    folder: null,
    enabled: false,
    intervalMinutes: DEFAULT_INTERVAL_MINUTES,
    rangeDays: 0,
    lastExportAt: null,
    lastExportError: null,
    lastSizeBytes: null,
    lastDurationMs: null
  };
}

function sanitizeFolder(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const folder = value.trim();
  return folder && folder.length <= 4_096 ? path.resolve(folder) : null;
}

function sanitizeInteger(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}

export class ActivityMirrorService {
  private readonly filePath: string;
  private state: StoredMirrorState;
  private timer: ReturnType<typeof setInterval> | undefined;
  private startupTimer: ReturnType<typeof setTimeout> | undefined;
  private currentExport: Promise<ActivityMirrorStatus> | null = null;
  private exporting = false;
  private disposed = false;

  constructor(private readonly changed: (status: ActivityMirrorStatus) => void = () => {}) {
    this.filePath = path.join(app.getPath("userData"), "activity-mirror.json");
    this.state = this.read();
    this.schedule();
  }

  status(): ActivityMirrorStatus {
    return {
      settings: this.settings(),
      exporting: this.exporting,
      lastExportAt: this.state.lastExportAt,
      lastExportError: this.state.lastExportError,
      lastSizeBytes: this.state.lastSizeBytes,
      lastDurationMs: this.state.lastDurationMs
    };
  }

  update(patch: Partial<ActivityMirrorSettings>): ActivityMirrorStatus {
    if ("folder" in patch) this.state.folder = sanitizeFolder(patch.folder);
    if (typeof patch.enabled === "boolean") {
      this.state.enabled = patch.enabled;
      if (patch.enabled && !this.state.folder) {
        this.state.enabled = false;
        this.state.lastExportError = "Choose a sync folder first.";
      }
    }
    if (patch.intervalMinutes !== undefined) {
      this.state.intervalMinutes = sanitizeInteger(patch.intervalMinutes, DEFAULT_INTERVAL_MINUTES, 1, MAX_INTERVAL_MINUTES);
    }
    if (patch.rangeDays !== undefined) {
      this.state.rangeDays = sanitizeInteger(patch.rangeDays, 0, 0, MAX_RANGE_DAYS);
    }
    this.persist();
    this.schedule();
    this.changed(this.status());
    return this.status();
  }

  syncCategoryRules(): void {
    if (!this.state.folder) return;
    const source = path.join(app.getPath("userData"), "activity-category-rules.json");
    if (!existsSync(source)) return;
    const directory = path.resolve(this.state.folder);
    const target = path.join(directory, "activity-category-rules.json");
    const temporary = path.join(directory, ".syncthing.activity-category-rules.json.tmp");
    try {
      mkdirSync(directory, { recursive: true });
      copyFileSync(source, temporary);
      renameSync(temporary, target);
    } finally {
      try { unlinkSync(temporary); } catch { /* rename already removed it */ }
    }
  }

  exportNow(): Promise<ActivityMirrorStatus> {
    if (this.currentExport) return this.currentExport;
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = undefined;
    }
    if (!this.state.folder) {
      this.state.lastExportError = "Choose a sync folder first.";
      this.persist();
      this.changed(this.status());
      return Promise.resolve(this.status());
    }
    const folder = this.state.folder;
    this.exporting = true;
    this.changed(this.status());
    const started = Date.now();
    this.currentExport = (async () => {
      try {
        const end = new Date();
        const start = this.state.rangeDays > 0
          ? new Date(end.getTime() - this.state.rangeDays * 86_400_000).toISOString()
          : null;
        const [snapshot, categories] = await Promise.all([
          readActivityWatchData({ start, end: end.toISOString(), includeBrowserTabs: true }),
          readActivityWatchCategories()
        ]);
        if (!snapshot.buckets.length || snapshot.buckets.some(bucket => bucket.error)) {
          throw new Error("ActivityWatch did not return all watchers. The previous copy is still available.");
        }
        const mirror = createActivityMirror(snapshot, categories, this.readManualActivities(), end.toISOString(), this.state.rangeDays);
        const compressed = await gzipAsync(Buffer.from(JSON.stringify(mirror)), { level: 3 });
        const directory = path.resolve(folder);
        mkdirSync(directory, { recursive: true });
        const temporary = path.join(directory, ".syncthing.activityusage-history.json.gz.tmp");
        const target = path.join(directory, "activityusage-history.json.gz");
        try {
          writeFileSync(temporary, compressed, { mode: 0o600 });
          renameSync(temporary, target);
        } finally {
          try { unlinkSync(temporary); } catch { /* rename already removed it */ }
        }
        this.syncCategoryRules();
        this.state.lastExportAt = end.toISOString();
        this.state.lastExportError = null;
        this.state.lastSizeBytes = compressed.byteLength;
        this.state.lastDurationMs = Date.now() - started;
      } catch (error) {
        this.state.lastExportError = error instanceof Error ? error.message : "The desktop mirror could not be exported.";
      } finally {
        this.exporting = false;
        this.persist();
        this.changed(this.status());
        this.currentExport = null;
      }
      return this.status();
    })();
    return this.currentExport;
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer) clearInterval(this.timer);
    if (this.startupTimer) clearTimeout(this.startupTimer);
  }

  private settings(): ActivityMirrorSettings {
    return {
      folder: this.state.folder,
      enabled: this.state.enabled,
      intervalMinutes: this.state.intervalMinutes,
      rangeDays: this.state.rangeDays
    };
  }

  private schedule(): void {
    if (this.disposed) return;
    if (this.timer) clearInterval(this.timer);
    if (this.startupTimer) clearTimeout(this.startupTimer);
    this.timer = undefined;
    this.startupTimer = undefined;
    if (!this.state.enabled || !this.state.folder) return;
    this.timer = setInterval(() => { void this.exportNow(); }, this.state.intervalMinutes * 60_000);
    const last = this.state.lastExportAt ? Date.parse(this.state.lastExportAt) : 0;
    if (!last || Date.now() - last >= this.state.intervalMinutes * 60_000) {
      this.startupTimer = setTimeout(() => { void this.exportNow(); }, STARTUP_EXPORT_DELAY_MS);
    }
  }

  private readManualActivities(): ManualActivityEntry[] {
    const filePath = path.join(app.getPath("userData"), "manual-activity-entries.json");
    if (!existsSync(filePath)) return [];
    try {
      return parseManualActivityEntries(JSON.parse(readFileSync(filePath, "utf8")));
    } catch {
      return [];
    }
  }

  private read(): StoredMirrorState {
    const fallback = defaults();
    if (!existsSync(this.filePath)) return fallback;
    try {
      const parsed = JSON.parse(readFileSync(this.filePath, "utf8")) as Partial<StoredMirrorState>;
      const folder = sanitizeFolder(parsed.folder);
      return {
        folder,
        enabled: parsed.enabled === true && Boolean(folder),
        intervalMinutes: sanitizeInteger(parsed.intervalMinutes, fallback.intervalMinutes, 1, MAX_INTERVAL_MINUTES),
        rangeDays: sanitizeInteger(parsed.rangeDays, fallback.rangeDays, 0, MAX_RANGE_DAYS),
        lastExportAt: typeof parsed.lastExportAt === "string" && Number.isFinite(Date.parse(parsed.lastExportAt))
          ? parsed.lastExportAt : null,
        lastExportError: typeof parsed.lastExportError === "string" ? parsed.lastExportError.slice(0, 300) : null,
        lastSizeBytes: typeof parsed.lastSizeBytes === "number" && Number.isFinite(parsed.lastSizeBytes)
          ? parsed.lastSizeBytes : null,
        lastDurationMs: typeof parsed.lastDurationMs === "number" && Number.isFinite(parsed.lastDurationMs)
          ? parsed.lastDurationMs : null
      };
    } catch {
      return fallback;
    }
  }

  private persist(): void {
    const temporary = `${this.filePath}.${process.pid}.tmp`;
    try {
      writeFileSync(temporary, `${JSON.stringify(this.state, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
      renameSync(temporary, this.filePath);
    } finally {
      try { unlinkSync(temporary); } catch { /* rename already removed it */ }
    }
  }
}
