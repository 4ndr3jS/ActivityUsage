import { gzipSync } from "node:zlib";
import { afterEach, expect, it, vi } from "vitest";
import {
  ANDROID_LOCAL_READY_EVENT,
  ANDROID_REFRESH_EVENT,
  installAndroidAPI,
  mergeWithLocalPhone,
  type ActivityUsageAndroid
} from "./android-api";
import type { ActivityMirror } from "../shared/activity-mirror";
import type { ActivityWatchBucket, ActivityWatchRange, ActivityWatchRecord, ActivityWatchSnapshot } from "../shared/desktop-api";

afterEach(() => vi.unstubAllGlobals());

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
    event("2026-12-01T10:01:00Z", "phone", "Example App")
  ], "2026-12-01T11:34:00Z");
  const local = snapshot([
    event("2026-12-01T16:00:00Z", "phone", "Example App"),
    event("2026-12-01T16:30:00Z", "phone", "Activity Usage")
  ], "2026-12-01T17:28:00Z");

  const merged = mergeWithLocalPhone(mirrored, local);

  expect(merged.events.map(e => e.app)).toEqual(["brave.exe", "Example App", "Activity Usage"]);
  expect(merged.events.filter(e => e.device === "phone")).toHaveLength(2);
  expect(merged.events.filter(e => e.device === "computer")).toHaveLength(1);
  expect(merged.fetchedAt).toBe("2026-12-01T17:28:00Z");
  expect(merged.source).toBe("desktop-mirror");
  expect(merged.buckets.map(b => b.device)).toEqual(["computer", "phone"]);
});

it("does not duplicate events already present in the mirror", () => {
  const mirrored = snapshot([
    event("2026-12-01T10:00:00Z", "computer", "brave.exe"),
    event("2026-12-01T10:01:00Z", "phone", "Example App")
  ], "2026-12-01T11:34:00Z");
  const local = snapshot([
    event("2026-12-01T10:01:00Z", "phone", "Example App"),
    event("2026-12-01T17:00:00Z", "phone", "Example App")
  ], "2026-12-01T17:28:00Z");

  const merged = mergeWithLocalPhone(mirrored, local);

  expect(merged.events).toHaveLength(3);
  expect(merged.events.filter(e => e.app === "Example App")).toHaveLength(2);
});

const PHONE_BUCKET_ID = "aw-watcher-android_phone-synced-from-phonehost";
const phoneBucket = { id: PHONE_BUCKET_ID, type: "currentwindow", hostname: "phone", last_updated: "2026-12-16T12:00:00Z" };
const mirror: ActivityMirror = {
  version: 1,
  exportedAt: "2026-12-16T11:00:00.000Z",
  snapshot: { connected: true, fetchedAt: "2026-12-16T11:00:00.000Z", buckets: [], events: [], tabs: [] },
  categories: []
};

interface Deferred {
  promise: Promise<void>;
  resolve: () => void;
}

function deferred(): Deferred {
  let resolve = (): void => {};
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

function androidBridge(): ActivityUsageAndroid {
  return {
    hasConnection: () => true,
    openActivityWatch: () => {},
    connectActivityWatch: () => {},
    hasSyncFolder: () => true,
    chooseSyncFolder: () => {},
    getManualActivityEntries: () => "[]",
    saveManualActivityEntries: () => {},
    getCategoryRules: () => "",
    openAccessibilitySettings: () => {},
    saveExport: () => {}
  };
}

function androidHarness(options: {
  mirror: boolean;
  slowLocal: boolean;
  events: (url: URL) => unknown[];
}) {
  const win = new EventTarget() as EventTarget & {
    usageAtlas: { getActivityWatchData(range: ActivityWatchRange): Promise<ActivityWatchSnapshot> };
    setTimeout(handler: () => void): number;
  };
  // Resolve the grace race quickly without waiting three real seconds.
  win.setTimeout = handler => setTimeout(handler, 5) as unknown as number;
  vi.stubGlobal("window", win);
  const gates: Deferred[] = [];
  const fetchMock = vi.fn(async (input: string) => {
    const url = new URL(input, "http://localhost");
    if (url.pathname === "/synced-activity") {
      if (!options.mirror) return new Response(null, { status: 204 });
      const body = new Uint8Array(gzipSync(JSON.stringify(mirror)));
      return new Response(body, { status: 200, headers: { "X-Snapshot-Version": "mirror-1" } });
    }
    if (url.pathname === "/activitywatch/buckets/") {
      if (options.slowLocal) {
        const gate = deferred();
        gates.push(gate);
        await gate.promise;
      }
      return Response.json([phoneBucket]);
    }
    if (url.pathname.startsWith("/activitywatch/buckets/")) return Response.json(options.events(url));
    throw new Error(`Unexpected request: ${input}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  installAndroidAPI(androidBridge());
  const localReady = vi.fn();
  win.addEventListener(ANDROID_LOCAL_READY_EVENT, localReady);
  return { win, gates, localReady };
}

const dayRange = (day: string): ActivityWatchRange => ({
  start: `${day}T00:00:00.000Z`,
  end: `${day}T23:59:59.000Z`
});

const phoneEvent = (timestamp: string): unknown => ({
  timestamp, duration: 30, data: { app: "Example App", title: "Sample" }
});

it("announces delayed phone data once and again only after it changes", async () => {
  let timestamp = "2026-12-16T10:00:00.000Z";
  const harness = androidHarness({ mirror: true, slowLocal: true, events: () => [phoneEvent(timestamp)] });
  const range = dayRange("2026-12-16");

  const first = await harness.win.usageAtlas.getActivityWatchData(range);
  expect(first.source).toBe("desktop-mirror");
  expect(harness.localReady).not.toHaveBeenCalled();
  harness.gates.shift()!.resolve();
  await vi.waitFor(() => expect(harness.localReady).toHaveBeenCalledTimes(1));

  await harness.win.usageAtlas.getActivityWatchData(range);
  harness.gates.shift()!.resolve();
  await new Promise(resolve => setTimeout(resolve, 25));
  expect(harness.localReady).toHaveBeenCalledTimes(1);

  timestamp = "2026-12-16T11:00:00.000Z";
  await harness.win.usageAtlas.getActivityWatchData(range);
  harness.gates.shift()!.resolve();
  await vi.waitFor(() => expect(harness.localReady).toHaveBeenCalledTimes(2));
});

it("announces alternating compare-range phone snapshots once each", async () => {
  const current = dayRange("2026-12-16");
  const previous = dayRange("2026-12-15");
  const harness = androidHarness({
    mirror: true,
    slowLocal: true,
    events: url => [phoneEvent(url.searchParams.get("start") === current.start
      ? "2026-12-16T10:00:00.000Z"
      : "2026-12-15T10:00:00.000Z")]
  });

  await Promise.all([
    harness.win.usageAtlas.getActivityWatchData(current),
    harness.win.usageAtlas.getActivityWatchData(previous)
  ]);
  const firstGates = harness.gates.splice(0);
  expect(firstGates).toHaveLength(2);
  firstGates[0]!.resolve();
  await vi.waitFor(() => expect(harness.localReady).toHaveBeenCalledTimes(1));
  firstGates[1]!.resolve();
  await vi.waitFor(() => expect(harness.localReady).toHaveBeenCalledTimes(2));

  await Promise.all([
    harness.win.usageAtlas.getActivityWatchData(current),
    harness.win.usageAtlas.getActivityWatchData(previous)
  ]);
  const secondGates = harness.gates.splice(0);
  expect(secondGates).toHaveLength(2);
  for (const gate of secondGates) gate.resolve();
  await new Promise(resolve => setTimeout(resolve, 25));
  expect(harness.localReady).toHaveBeenCalledTimes(2);
});

it("announces a missing desktop mirror only once while phone data loads", async () => {
  const harness = androidHarness({
    mirror: false,
    slowLocal: false,
    events: () => [phoneEvent("2026-12-16T10:00:00.000Z")]
  });
  const refresh = vi.fn();
  harness.win.addEventListener(ANDROID_REFRESH_EVENT, refresh);

  await harness.win.usageAtlas.getActivityWatchData(dayRange("2026-12-16"));
  await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  await harness.win.usageAtlas.getActivityWatchData(dayRange("2026-12-16"));
  await new Promise(resolve => setTimeout(resolve, 25));
  expect(refresh).toHaveBeenCalledTimes(1);
});