import { expect, it } from "vitest";
import type { ActivityWatchRecord, ManualActivityEntry } from "../shared/desktop-api";
import { manualActivityInterval, manualRecordKey, overlapsManualActivity, placeManualActivity, withManualActivities } from "./manual-activity";

const start = new Date(2026, 0, 1);
const period = { start, end: new Date(2026, 0, 2) };

function event(minute: number, duration: number, device: "computer" | "phone" = "computer"): ActivityWatchRecord {
  return {
    timestamp: new Date(+start + minute * 60_000).toISOString(),
    duration,
    device,
    bucketId: device,
    app: "Editor",
    title: "A file"
  };
}

function manual(hours: number, minute = 0): ManualActivityEntry {
  return {
    id: `manual-${minute}-${hours}`,
    activity: "Focus",
    category: ["Work"],
    hours,
    timestamp: new Date(+start + minute * 60_000).toISOString()
  };
}

function recorded(rows: ActivityWatchRecord[]): ActivityWatchRecord[] {
  return rows.filter(row => row.bucketId !== "manual-activity");
}

it("replaces recorded computer time during the manual interval", () => {
  const rows = withManualActivities([event(0, 7200), event(0, 1800, "phone")], [manual(1)], period);
  expect(recorded(rows)).toMatchObject([{
    timestamp: start.toISOString(),
    duration: 1800,
    device: "phone"
  }, {
    timestamp: new Date(+start + 3_600_000).toISOString(),
    duration: 3600,
    device: "computer"
  }]);
  expect(rows.find(row => row.bucketId === "manual-activity")).toMatchObject({
    timestamp: start.toISOString(),
    duration: 3600,
    device: "computer",
    app: "Focus",
    title: "Focus",
    manualCategory: ["Work"]
  });
});

it("adds manual time that has no recorded time underneath it", () => {
  const rows = withManualActivities([event(90, 1800)], [manual(1)], period);
  expect(recorded(rows)).toHaveLength(1);
  expect(rows.find(row => row.bucketId === "manual-activity")?.duration).toBe(3600);
});

it("clips manual entries to the displayed period", () => {
  const rows = withManualActivities([], [manual(2, -60)], period);
  expect(rows).toMatchObject([{
    timestamp: start.toISOString(),
    duration: 3600,
    bucketId: "manual-activity"
  }]);
});

it("ignores manual entries outside the displayed period", () => {
  const rows = withManualActivities([event(0, 1800)], [manual(1, -60)], period);
  expect(rows).toEqual([event(0, 1800)]);
});

it("never subtracts a computer manual entry from phone records", () => {
  const rows = withManualActivities([event(0, 7200, "phone")], [manual(1)], period);
  expect(recorded(rows)).toMatchObject([{ device: "phone", duration: 7200 }]);
  expect(rows.find(row => row.bucketId === "manual-activity")?.duration).toBe(3600);
});

it("subtracts a phone manual entry from phone records", () => {
  const entry = { ...manual(1), device: "phone" as const };
  const rows = withManualActivities([event(0, 7200, "phone")], [entry], period);
  expect(recorded(rows)).toMatchObject([{ device: "phone", duration: 3600 }]);
});

it("detects overlapping manual activities and ignores the entry being edited", () => {
  const first = manual(1);
  const overlap = { ...manual(1), id: "second" };
  expect(manualActivityInterval(first)).toEqual({ start: +start, end: +start + 3_600_000 });
  expect(overlapsManualActivity([first], overlap)).toBe(true);
  expect(overlapsManualActivity([first], { ...first, hours: 0.5 })).toBe(false);
});

it("deduplicates a native manual entry against its ActivityWatch event", () => {
  const entry = manual(1);
  const manualEvent = { ...event(0, 3600), manualCategory: entry.category, manualId: entry.id, app: entry.activity, title: entry.activity };
  const rows = withManualActivities([manualEvent], [entry], period);
  expect(rows.filter(row => row.bucketId === "manual-activity")).toHaveLength(1);
  expect(manualRecordKey(manualEvent)).toBe(manualRecordKey(rows.find(row => row.bucketId === "manual-activity")!));
});

it("spills a manual entry backward across midnight", () => {
  const now = new Date(2026, 11, 4, 0, 40).getTime();
  expect(placeManualActivity([], "computer", 1, now)).toEqual({
    start: new Date(2026, 11, 3, 23, 40).getTime(),
    end: now
  });
});

it("places a manual entry before existing entries that cross midnight", () => {
  const now = new Date(2026, 11, 4, 0, 40).getTime();
  const existing = [{
    id: "late-night",
    activity: "Focus",
    category: ["Work"],
    hours: 50 / 60,
    timestamp: new Date(2026, 11, 3, 23, 0).toISOString(),
    device: "computer" as const
  }];
  expect(placeManualActivity(existing, "computer", 1, now)).toEqual({
    start: new Date(2026, 11, 3, 22, 0).getTime(),
    end: new Date(2026, 11, 3, 23, 0).getTime()
  });
});

it("accepts arbitrary fractional hours", () => {
  const now = new Date(2026, 11, 4, 12, 0).getTime();
  expect(placeManualActivity([], "computer", 1.137, now)).toEqual({
    start: now - 1.137 * 3_600_000,
    end: now
  });
});
