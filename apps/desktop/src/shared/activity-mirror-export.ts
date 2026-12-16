import { copyFile, readFile, rename, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { parseManualActivityEntries } from "./manual-activity-entries";
import type { ManualActivityEntry } from "./desktop-api";

export const MAX_MIRROR_EXPORT_DAYS = 3_650;

export interface MirrorExportSettings {
  folder: string;
  rangeDays: number;
  enabled: boolean;
}

export interface MirrorExportSelection {
  folder: string;
  rangeDays: number;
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
      throw new Error("The optional day limit must be an integer between 0 and 3650.");
    }
    return { folder: args[0], rangeDays };
  }

  // No arguments: follow the live desktop Settings -> Desktop mirror configuration.
  if (!settings || !settings.enabled || !settings.folder) return null;
  if (!Number.isInteger(settings.rangeDays) || settings.rangeDays < 0 || settings.rangeDays > MAX_MIRROR_EXPORT_DAYS) {
    throw new Error("The desktop mirror day limit must be an integer between 0 and 3650.");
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
