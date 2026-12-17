import { copyFile, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { readActivityWatchCategories, readActivityWatchData } from "./activitywatch";
import { createActivityMirror, type ActivityMirror } from "./activity-mirror";
import { parseManualActivityEntries } from "./manual-activity-entries";
import type { ManualActivityEntry } from "./desktop-api";

/** ActivityWatch ranges are capped at 366 days; keep the mirror limit inside the same bound. */
export const MAX_MIRROR_EXPORT_DAYS = 366;

export interface MirrorExportSettings {
  folder: string;
  rangeDays: number;
  enabled: boolean;
}

export interface MirrorExportSelection {
  folder: string;
  rangeDays: number;
}

export type MirrorExportRun =
  | { status: "exported"; settingsPath: string; folder: string; rangeDays: number }
  | { status: "disabled"; settingsPath: string }
  | { status: "settings-missing"; settingsPath: string };

export interface MirrorExportRunOptions {
  userDataDir: string;
  now?: () => Date;
}

export interface MirrorExportCliOptions extends MirrorExportRunOptions {
  stderr?: (message: string) => void;
}

export function resolveMirrorExportUserDataDirectory(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  home: string = homedir()
): string {
  if (platform === "win32") {
    const appData = env.APPDATA?.trim() || join(home, "AppData", "Roaming");
    return join(appData, "Activity Usage");
  }
  if (platform === "darwin") return join(home, "Library", "Application Support", "Activity Usage");
  const configHome = env.XDG_CONFIG_HOME?.trim() || join(home, ".config");
  return join(configHome, "Activity Usage");
}

export async function readMirrorExportSettings(settingsPath: string): Promise<MirrorExportSettings | null> {
  try {
    const value: unknown = JSON.parse(await readFile(settingsPath, "utf8"));
    if (!value || typeof value !== "object") throw new Error("Desktop mirror settings have an unsupported format.");
    const settings = value as { folder?: unknown; enabled?: unknown; rangeDays?: unknown };
    const folder = typeof settings.folder === "string" ? settings.folder.trim() : "";
    const rangeDays = typeof settings.rangeDays === "number" && Number.isInteger(settings.rangeDays) ? settings.rangeDays : 0;
    return { folder, rangeDays, enabled: settings.enabled === true };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export function selectMirrorExport(args: string[], settings: MirrorExportSettings | null): MirrorExportSelection | null {
  // Explicit arguments keep the original external-job invocation working.
  if (args[0]) {
    const rangeDays = Number(args[1] ?? 0);
    if (!Number.isInteger(rangeDays) || rangeDays < 0 || rangeDays > MAX_MIRROR_EXPORT_DAYS) {
      throw new Error(`The optional day limit must be an integer between 0 and ${MAX_MIRROR_EXPORT_DAYS}.`);
    }
    return { folder: args[0], rangeDays };
  }

  // No arguments: follow the live desktop Settings -> Desktop mirror configuration.
  if (!settings || !settings.enabled || !settings.folder) return null;
  if (!Number.isInteger(settings.rangeDays) || settings.rangeDays < 0 || settings.rangeDays > MAX_MIRROR_EXPORT_DAYS) {
    throw new Error(`The desktop mirror day limit must be an integer between 0 and ${MAX_MIRROR_EXPORT_DAYS}.`);
  }
  return { folder: settings.folder, rangeDays: settings.rangeDays };
}

export async function readMirrorExportManualActivities(entriesPath: string): Promise<ManualActivityEntry[]> {
  try {
    return parseManualActivityEntries(JSON.parse(await readFile(entriesPath, "utf8")));
  } catch {
    // Match the desktop mirror service: a missing or malformed file exports no manual entries.
    return [];
  }
}

export async function copyMirrorCategoryRules(sourcePath: string, directory: string): Promise<void> {
  const targetDirectory = resolve(directory);
  const target = resolve(targetDirectory, "activity-category-rules.json");
  const temporary = resolve(targetDirectory, `.external.activity-category-rules.json.${process.pid}.tmp`);
  try {
    await copyFile(sourcePath, temporary);
    await rename(temporary, target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  } finally {
    await rm(temporary, { force: true });
  }
}

interface MirrorExportStatusPatch {
  lastExportAt?: string | null;
  lastExportError?: string | null;
  lastSizeBytes?: number | null;
  lastDurationMs?: number | null;
}

/** Update the desktop mirror's last-export status so Settings stays accurate while the app is closed. */
export async function updateMirrorExportStatus(settingsPath: string, patch: MirrorExportStatusPatch): Promise<void> {
  let current: Record<string, unknown>;
  try {
    const value: unknown = JSON.parse(await readFile(settingsPath, "utf8"));
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error("Desktop mirror settings have an unsupported format.");
    }
    current = value as Record<string, unknown>;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
    throw error;
  }
  const temporary = `${settingsPath}.${process.pid}.tmp`;
  try {
    await writeFile(temporary, `${JSON.stringify({ ...current, ...patch }, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
    await rename(temporary, settingsPath);
  } finally {
    await rm(temporary, { force: true });
  }
}

async function recordExportFailure(settingsPath: string, error: unknown, started: number): Promise<void> {
  try {
    await updateMirrorExportStatus(settingsPath, {
      lastExportError: (error instanceof Error ? error.message : "The desktop mirror could not be exported.").slice(0, 300),
      lastDurationMs: Date.now() - started
    });
  } catch {
    /* Preserve the original export error. */
  }
}

export async function runMirrorExport(args: string[], options: MirrorExportRunOptions): Promise<MirrorExportRun> {
  const { userDataDir } = options;
  const settingsPath = join(userDataDir, "activity-mirror.json");
  const explicit = Boolean(args[0]);
  const settings = explicit ? null : await readMirrorExportSettings(settingsPath);
  if (!explicit && settings === null) return { status: "settings-missing", settingsPath };

  const started = Date.now();
  let selection: MirrorExportSelection | null;
  try {
    selection = selectMirrorExport(args, settings);
  } catch (error) {
    if (!explicit) await recordExportFailure(settingsPath, error, started);
    throw error;
  }
  if (!selection) return { status: "disabled", settingsPath };

  try {
    const { folder, rangeDays } = selection;
    const end = options.now?.() ?? new Date();
    const endIso = end.toISOString();
    const start = rangeDays > 0 ? new Date(end.getTime() - rangeDays * 86_400_000).toISOString() : null;
    const [snapshot, categories, manualActivities] = await Promise.all([
      readActivityWatchData({ start, end: endIso, includeBrowserTabs: true }),
      readActivityWatchCategories(),
      readMirrorExportManualActivities(join(userDataDir, "manual-activity-entries.json"))
    ]);
    if (!snapshot.buckets.length || snapshot.buckets.some(bucket => bucket.error)) {
      throw new Error("ActivityWatch did not return all watchers. The previous copy is still available.");
    }
    const mirror: ActivityMirror = createActivityMirror(snapshot, categories, manualActivities, endIso, rangeDays);
    const directory = resolve(folder);
    const temporary = resolve(directory, `.external.activityusage-history.json.gz.${process.pid}.tmp`);
    await mkdir(directory, { recursive: true });
    let sizeBytes: number;
    try {
      const compressed = gzipSync(JSON.stringify(mirror), { level: 3 });
      sizeBytes = compressed.byteLength;
      await writeFile(temporary, compressed, { mode: 0o600 });
      await rename(temporary, resolve(directory, "activityusage-history.json.gz"));
    } finally {
      await rm(temporary, { force: true });
    }
    // Keep the phone's local rules in step with the desktop app, as its mirror exporter does.
    await copyMirrorCategoryRules(join(userDataDir, "activity-category-rules.json"), directory);
    if (!explicit) {
      await updateMirrorExportStatus(settingsPath, {
        lastExportAt: endIso,
        lastExportError: null,
        lastSizeBytes: sizeBytes,
        lastDurationMs: Date.now() - started
      });
    }
    return { status: "exported", settingsPath, folder, rangeDays };
  } catch (error) {
    if (!explicit) await recordExportFailure(settingsPath, error, started);
    throw error;
  }
}

export async function runMirrorExportCli(args: string[], options: MirrorExportCliOptions): Promise<number> {
  const stderr = options.stderr ?? (message => console.error(message));
  try {
    const result = await runMirrorExport(args, options);
    if (result.status === "settings-missing") {
      stderr(`Desktop mirror settings were not found at ${result.settingsPath}.`);
      return 1;
    }
    if (result.status === "disabled") {
      stderr("Desktop mirror export is disabled or has no sync folder; nothing to export.");
      return 0;
    }
    return 0;
  } catch (error) {
    stderr(error instanceof Error ? error.message : "The desktop mirror could not be exported.");
    return 1;
  }
}
