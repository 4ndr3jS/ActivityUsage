import { expect, it } from "vitest";
import type { ActivityWatchSnapshot } from "../shared/desktop-api";
import { describeActivitySync, formatSyncAge } from "./activity-sync-status";

const now = Date.parse("2026-12-08T21:00:00Z");
const snapshot = (overrides: Partial<ActivityWatchSnapshot>): ActivityWatchSnapshot => ({
  connected: true,
  fetchedAt: "2026-12-08T20:59:00Z",
  buckets: [],
  events: [],
  tabs: [],
  ...overrides
});

it("formats sync ages compactly", () => {
  expect(formatSyncAge(20_000)).toBe("just now");
  expect(formatSyncAge(5 * 60_000)).toBe("5m ago");
  expect(formatSyncAge(3 * 3_600_000)).toBe("3h ago");
  expect(formatSyncAge(2 * 86_400_000)).toBe("2d ago");
});

it("describes a phone-only day with an old desktop mirror", () => {
  expect(describeActivitySync(snapshot({
    source: "desktop-mirror",
    mirrorExportedAt: "2026-12-07T08:00:00Z",
    phoneLive: true
  }), { android: true, hasSyncFolder: true, computerSeconds: 0, now }))
    .toEqual({ label: "Phone only today", detail: "PC data 1d ago", tone: "warn" });
});

it("describes fresh mirror data when the computer contributed time", () => {
  expect(describeActivitySync(snapshot({
    source: "desktop-mirror",
    mirrorExportedAt: "2026-12-08T20:45:00Z",
    phoneLive: true
  }), { android: true, hasSyncFolder: true, computerSeconds: 3_600, now }))
    .toEqual({ label: "PC synced · phone live", detail: "PC data 15m ago", tone: "ok" });
});

it("shows phone-first and waiting states", () => {
  expect(describeActivitySync(snapshot({ mirrorPending: true }), {
    android: true, hasSyncFolder: true, computerSeconds: 0, now
  })).toEqual({ label: "Phone live", detail: "Loading PC data…", tone: "idle" });
  expect(describeActivitySync(snapshot({ source: "android-local", phoneLive: true }), {
    android: true, hasSyncFolder: true, computerSeconds: 0, now
  })).toEqual({ label: "Waiting for desktop sync", detail: "Showing phone activity", tone: "warn" });
});

it("does not show an Android badge on desktop", () => {
  expect(describeActivitySync(snapshot({}), {
    android: false, hasSyncFolder: false, computerSeconds: 0, now
  })).toBeNull();
});
