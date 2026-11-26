import { expect, it } from "vitest";
import { mergeWithLocalPhone } from "./android-api";
import type { ActivityWatchBucket, ActivityWatchRecord, ActivityWatchSnapshot } from "../shared/desktop-api";

const bucket = (id: string, device: "computer" | "phone"): ActivityWatchBucket => ({
  id, type: "currentwindow", hostname: id, device, lastUpdated: null, eventCount: 0, error: null
});
const event = (timestamp: string, device: "computer" | "phone", app: string): ActivityWatchRecord => ({
  timestamp, duration: 30, device, bucketId: device, app, title: app
});
const snapshot = (events: ActivityWatchRecord[], fetchedAt: string): ActivityWatchSnapshot => ({
  connected: true,
  fetchedAt,
  buckets: [...new Set(events.map(e => e.device))].map(device => bucket(device, device)),
  events,
  tabs: []
});

it("keeps desktop events from the mirror and phone events from the fresher local server", () => {
  const mirrored = snapshot([
    event("2026-12-01T10:00:00Z", "computer", "brave.exe"),
    event("2026-12-01T10:01:00Z", "phone", "SampleVideoApp")
  ], "2026-12-01T11:34:00Z");
  const local = snapshot([
    event("2026-12-01T16:00:00Z", "phone", "SampleVideoApp"),
    event("2026-12-01T16:30:00Z", "phone", "Activity Usage")
  ], "2026-12-01T17:28:00Z");

  const merged = mergeWithLocalPhone(mirrored, local);

  expect(merged.events.map(e => e.app)).toEqual(["brave.exe", "SampleVideoApp", "Activity Usage"]);
  expect(merged.events.filter(e => e.device === "phone")).toHaveLength(2);
  expect(merged.events.filter(e => e.device === "computer")).toHaveLength(1);
  expect(merged.fetchedAt).toBe("2026-12-01T17:28:00Z");
  expect(merged.source).toBe("desktop-mirror");
  expect(merged.buckets.map(b => b.device)).toEqual(["computer", "phone"]);
});

it("does not duplicate events already present in the mirror", () => {
  const mirrored = snapshot([
    event("2026-12-01T10:00:00Z", "computer", "brave.exe"),
    event("2026-12-01T10:01:00Z", "phone", "SampleVideoApp")
  ], "2026-12-01T11:34:00Z");
  const local = snapshot([
    event("2026-12-01T10:01:00Z", "phone", "SampleVideoApp"),
    event("2026-12-01T17:00:00Z", "phone", "SampleVideoApp")
  ], "2026-12-01T17:28:00Z");

  const merged = mergeWithLocalPhone(mirrored, local);

  expect(merged.events).toHaveLength(3);
  expect(merged.events.filter(e => e.app === "SampleVideoApp")).toHaveLength(2);
});