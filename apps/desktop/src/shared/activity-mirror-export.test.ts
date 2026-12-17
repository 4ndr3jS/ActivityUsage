import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  copyMirrorCategoryRules,
  MAX_MIRROR_EXPORT_DAYS,
  readMirrorExportManualActivities,
  readMirrorExportSettings,
  resolveMirrorExportUserDataDirectory,
  runMirrorExport,
  runMirrorExportCli,
  selectMirrorExport,
  updateMirrorExportStatus
} from "./activity-mirror-export";

const scratch: string[] = [];
async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "activityusage-mirror-export-"));
  scratch.push(dir);
  return dir;
}

afterEach(async () => {
  vi.unstubAllGlobals();
  await Promise.all(scratch.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});

function stubActivityWatchFetch() {
  const fetch = vi.fn(async (url: string) => {
    const path = new URL(url).pathname;
    if (path === "/api/0/buckets/") return Response.json([{ id: "windows", type: "currentwindow", hostname: "PC" }]);
    if (path === "/api/0/settings/classes") return Response.json([]);
    return Response.json([{ timestamp: "2026-12-17T10:00:00Z", duration: 60, data: { app: "Example", title: "Sample" } }]);
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

describe("resolveMirrorExportUserDataDirectory", () => {
  it("resolves the Electron user-data folder on Windows, macOS, and Linux", () => {
    expect(resolveMirrorExportUserDataDirectory("win32", { APPDATA: join("C:", "Users", "Example", "AppData", "Roaming") }, join("C:", "Users", "Example")))
      .toBe(join(join("C:", "Users", "Example", "AppData", "Roaming"), "Activity Usage"));
    expect(resolveMirrorExportUserDataDirectory("win32", {}, join("C:", "Users", "Example")))
      .toBe(join(join("C:", "Users", "Example", "AppData", "Roaming"), "Activity Usage"));
    expect(resolveMirrorExportUserDataDirectory("darwin", {}, "/Users/example"))
      .toBe(join("/Users/example", "Library", "Application Support", "Activity Usage"));
    expect(resolveMirrorExportUserDataDirectory("linux", { XDG_CONFIG_HOME: "/tmp/example-config" }, "/home/example"))
      .toBe(join("/tmp/example-config", "Activity Usage"));
    expect(resolveMirrorExportUserDataDirectory("linux", {}, "/home/example"))
      .toBe(join("/home/example", ".config", "Activity Usage"));
  });
});

describe("readMirrorExportSettings", () => {
  it("returns null when the desktop app has no mirror settings yet", async () => {
    const dir = await tempDir();
    await expect(readMirrorExportSettings(join(dir, "activity-mirror.json"))).resolves.toBeNull();
  });

  it("reads and trims the live mirror settings", async () => {
    const dir = await tempDir();
    const path = join(dir, "activity-mirror.json");
    await writeFile(path, JSON.stringify({ folder: "  C:\\sync  ", enabled: true, rangeDays: 30 }));
    await expect(readMirrorExportSettings(path)).resolves.toEqual({ folder: "C:\\sync", rangeDays: 30, enabled: true });
  });

  it("defaults missing fields and rejects unsupported settings", async () => {
    const dir = await tempDir();
    const path = join(dir, "activity-mirror.json");
    await writeFile(path, JSON.stringify({ folder: null, enabled: "yes", rangeDays: "30" }));
    await expect(readMirrorExportSettings(path)).resolves.toEqual({ folder: "", rangeDays: 0, enabled: false });
    await writeFile(path, "null");
    await expect(readMirrorExportSettings(path)).rejects.toThrow("unsupported format");
  });
});

describe("selectMirrorExport", () => {
  it("follows live settings only when mirror export is enabled with a folder", () => {
    const settings = { folder: "C:\\sync", rangeDays: 90, enabled: true };
    expect(selectMirrorExport([], settings)).toEqual({ folder: "C:\\sync", rangeDays: 90 });
    expect(selectMirrorExport([], { ...settings, enabled: false })).toBeNull();
    expect(selectMirrorExport([], { ...settings, folder: "" })).toBeNull();
    expect(selectMirrorExport([], null)).toBeNull();
  });

  it("keeps explicit folder and day arguments working", () => {
    expect(selectMirrorExport(["C:\\explicit"], { folder: "C:\\sync", rangeDays: 30, enabled: true }))
      .toEqual({ folder: "C:\\explicit", rangeDays: 0 });
    expect(selectMirrorExport(["C:\\explicit", "60"], null)).toEqual({ folder: "C:\\explicit", rangeDays: 60 });
  });

  it("rejects day limits beyond the ActivityWatch range cap", () => {
    expect(MAX_MIRROR_EXPORT_DAYS).toBe(366);
    expect(() => selectMirrorExport(["C:\\explicit", "367"], null)).toThrow("between 0 and 366");
    expect(() => selectMirrorExport(["C:\\explicit", "-1"], null)).toThrow("between 0 and 366");
    expect(() => selectMirrorExport(["C:\\explicit", "1.5"], null)).toThrow("between 0 and 366");
    expect(() => selectMirrorExport([], { folder: "C:\\sync", rangeDays: MAX_MIRROR_EXPORT_DAYS + 1, enabled: true }))
      .toThrow("between 0 and 366");
    expect(selectMirrorExport(["C:\\explicit", "366"], null)).toEqual({ folder: "C:\\explicit", rangeDays: 366 });
  });
});

describe("mirror export files and status", () => {
  it("reads manual activities with the desktop parser and ignores missing or invalid files", async () => {
    const dir = await tempDir();
    const path = join(dir, "manual-activity-entries.json");
    await expect(readMirrorExportManualActivities(path)).resolves.toEqual([]);
    await writeFile(path, JSON.stringify([{
      id: "example-1", activity: "  Example  ", category: ["Work"], hours: 1.5,
      timestamp: "2026-12-16T10:00:00.000Z", device: "phone"
    }]));
    await expect(readMirrorExportManualActivities(path)).resolves.toEqual([{
      id: "example-1", activity: "Example", category: ["Work"], hours: 1.5,
      timestamp: "2026-12-16T10:00:00.000Z", device: "phone"
    }]);
    await writeFile(path, JSON.stringify([{ id: "broken" }]));
    await expect(readMirrorExportManualActivities(path)).resolves.toEqual([]);
  });

  it("copies category rules atomically and tolerates a missing source", async () => {
    const dir = await tempDir();
    const source = join(dir, "activity-category-rules.json");
    const target = join(dir, "sync");
    await mkdir(target, { recursive: true });
    await writeFile(source, "{\"rules\":[]}");
    await copyMirrorCategoryRules(source, target);
    await expect(readFile(join(target, "activity-category-rules.json"), "utf8")).resolves.toBe("{\"rules\":[]}");
    await rm(source);
    await copyMirrorCategoryRules(source, target);
    await expect(readFile(join(target, "activity-category-rules.json"), "utf8")).resolves.toBe("{\"rules\":[]}");
  });

  it("updates only last-export status fields and ignores a missing settings file", async () => {
    const dir = await tempDir();
    const settingsPath = join(dir, "activity-mirror.json");
    await expect(updateMirrorExportStatus(settingsPath, { lastExportError: "x" })).resolves.toBeUndefined();
    expect(existsSync(settingsPath)).toBe(false);
    await writeFile(settingsPath, JSON.stringify({ folder: "sync", enabled: true, intervalMinutes: 5, rangeDays: 30, extra: "keep" }));
    await updateMirrorExportStatus(settingsPath, { lastExportAt: "2026-12-17T12:00:00.000Z", lastExportError: null, lastSizeBytes: 42 });
    await expect(JSON.parse(await readFile(settingsPath, "utf8"))).toEqual({
      folder: "sync", enabled: true, intervalMinutes: 5, rangeDays: 30, extra: "keep",
      lastExportAt: "2026-12-17T12:00:00.000Z", lastExportError: null, lastSizeBytes: 42
    });
  });
});

describe("runMirrorExport", () => {
  it("exports from live settings, copies rules, and records last-export status", async () => {
    const dir = await tempDir();
    const syncDir = join(dir, "sync");
    const now = new Date("2026-12-17T12:00:00.000Z");
    await writeFile(join(dir, "activity-mirror.json"), JSON.stringify({
      folder: syncDir, enabled: true, intervalMinutes: 5, rangeDays: 30,
      lastExportAt: null, lastExportError: "old error", lastSizeBytes: null, lastDurationMs: null
    }));
    await writeFile(join(dir, "activity-category-rules.json"), "{\"rules\":[]}");
    stubActivityWatchFetch();

    const result = await runMirrorExport([], { userDataDir: dir, now: () => now });

    expect(result).toMatchObject({ status: "exported", folder: syncDir, rangeDays: 30 });
    const mirror = JSON.parse(gunzipSync(await readFile(join(syncDir, "activityusage-history.json.gz"))).toString("utf8"));
    expect(mirror).toMatchObject({ version: 1, exportedAt: now.toISOString(), rangeDays: 30 });
    expect(mirror.snapshot.events).toHaveLength(1);
    await expect(readFile(join(syncDir, "activity-category-rules.json"), "utf8")).resolves.toBe("{\"rules\":[]}");
    const settings = JSON.parse(await readFile(join(dir, "activity-mirror.json"), "utf8"));
    expect(settings).toMatchObject({
      folder: syncDir, enabled: true, intervalMinutes: 5, rangeDays: 30,
      lastExportAt: now.toISOString(), lastExportError: null
    });
    expect(settings.lastSizeBytes).toBeGreaterThan(0);
    expect(settings.lastDurationMs).toBeGreaterThanOrEqual(0);
  });

  it("records the error when a settings-driven export fails", async () => {
    const dir = await tempDir();
    await writeFile(join(dir, "activity-mirror.json"), JSON.stringify({
      folder: join(dir, "sync"), enabled: true, rangeDays: 30, lastExportError: null
    }));
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("ActivityWatch offline"); }));

    await expect(runMirrorExport([], { userDataDir: dir })).rejects.toThrow("ActivityWatch offline");
    const settings = JSON.parse(await readFile(join(dir, "activity-mirror.json"), "utf8"));
    expect(settings.lastExportError).toBe("ActivityWatch offline");
    expect(typeof settings.lastDurationMs).toBe("number");
  });

  it("skips disabled settings and missing settings without touching the network", async () => {
    const dir = await tempDir();
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await expect(runMirrorExport([], { userDataDir: dir }))
      .resolves.toMatchObject({ status: "settings-missing", settingsPath: join(dir, "activity-mirror.json") });
    await writeFile(join(dir, "activity-mirror.json"), JSON.stringify({ folder: join(dir, "sync"), enabled: false, rangeDays: 30 }));
    await expect(runMirrorExport([], { userDataDir: dir }))
      .resolves.toMatchObject({ status: "disabled", settingsPath: join(dir, "activity-mirror.json") });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("keeps explicit folder arguments working without creating desktop settings", async () => {
    const dir = await tempDir();
    const syncDir = join(dir, "explicit");
    stubActivityWatchFetch();

    const result = await runMirrorExport([syncDir, "30"], { userDataDir: join(dir, "userdata") });

    expect(result).toMatchObject({ status: "exported", folder: syncDir, rangeDays: 30 });
    expect(existsSync(join(syncDir, "activityusage-history.json.gz"))).toBe(true);
    expect(existsSync(join(dir, "userdata", "activity-mirror.json"))).toBe(false);
  });
});

describe("runMirrorExportCli", () => {
  it("reports missing settings and disabled exports instead of exiting silently", async () => {
    const dir = await tempDir();
    const messages: string[] = [];
    await expect(runMirrorExportCli([], { userDataDir: dir, stderr: message => messages.push(message) })).resolves.toBe(1);
    expect(messages[0]).toContain("settings were not found");
    await writeFile(join(dir, "activity-mirror.json"), JSON.stringify({ folder: "", enabled: false, rangeDays: 0 }));
    await expect(runMirrorExportCli([], { userDataDir: dir, stderr: message => messages.push(message) })).resolves.toBe(0);
    expect(messages[1]).toContain("disabled");
    await expect(runMirrorExportCli(["sync", "999"], { userDataDir: dir, stderr: message => messages.push(message) })).resolves.toBe(1);
    expect(messages[2]).toContain("between 0 and 366");
  });
});
