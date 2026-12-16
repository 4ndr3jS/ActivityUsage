import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  copyMirrorCategoryRules,
  MAX_MIRROR_EXPORT_DAYS,
  readMirrorExportManualActivities,
  readMirrorExportSettings,
  selectMirrorExport
} from "./activity-mirror-export";

const scratch: string[] = [];
async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "activityusage-mirror-export-"));
  scratch.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(scratch.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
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

  it("rejects invalid day limits from arguments or settings", () => {
    expect(() => selectMirrorExport(["C:\\explicit", "4000"], null)).toThrow("between 0 and 3650");
    expect(() => selectMirrorExport(["C:\\explicit", "-1"], null)).toThrow("between 0 and 3650");
    expect(() => selectMirrorExport(["C:\\explicit", "1.5"], null)).toThrow("between 0 and 3650");
    expect(() => selectMirrorExport([], { folder: "C:\\sync", rangeDays: MAX_MIRROR_EXPORT_DAYS + 1, enabled: true }))
      .toThrow("between 0 and 3650");
  });
});

describe("mirror export files", () => {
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
});
