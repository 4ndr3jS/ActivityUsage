import { validateRange } from "./activitywatch";
import type { ActivityWatchCategory, ActivityWatchRange, ActivityWatchSnapshot, ManualActivityEntry } from "./desktop-api";

export function createActivityMirror(
  snapshot: ActivityWatchSnapshot,
  categories: ActivityWatchCategory[],
  manualActivities: ManualActivityEntry[],
  exportedAt: string,
  rangeDays: number
): ActivityMirror {
  return {
    version: 1,
    exportedAt,
    ...(rangeDays > 0 ? { rangeDays } : {}),
    snapshot,
    categories,
    manualActivities
  };
}

export interface ActivityMirror {
  version: 1;
  /** When the desktop exporter wrote this file. Older mirrors do not have it. */
  exportedAt?: string;
  /** 0 or omitted means all history; otherwise only the most recent days. */
  rangeDays?: number;
  snapshot: ActivityWatchSnapshot;
  categories: ActivityWatchCategory[];
  manualActivities?: ManualActivityEntry[];
}

export function selectMirrorRange(mirror: ActivityMirror, input: ActivityWatchRange, version?: string): ActivityWatchSnapshot {
  const snapshot = sliceActivitySnapshot(mirror.snapshot, input);
  return {
    ...snapshot,
    source: "desktop-mirror",
    mirrorExportedAt: mirror.exportedAt ?? mirror.snapshot.mirrorExportedAt ?? mirror.snapshot.fetchedAt,
    ...(version ? { mirrorVersion: version } : {})
  };
}

export function sliceActivitySnapshot(snapshot: ActivityWatchSnapshot, input: ActivityWatchRange): ActivityWatchSnapshot {
  const range = validateRange(input);
  const start = range.start === null ? -Infinity : Date.parse(range.start);
  const end = Date.parse(range.end);
  const counts = new Map<string, number>();
  function clip<T extends { timestamp: string; duration: number; bucketId: string }>(rows: T[]): T[] {
    return rows.flatMap(row => {
      const timestamp = Date.parse(row.timestamp);
      const from = Math.max(timestamp, start);
      const duration = (Math.min(timestamp + row.duration * 1000, end) - from) / 1000;
      if (duration <= 0) return [];
      counts.set(row.bucketId, (counts.get(row.bucketId) ?? 0) + 1);
      return from === timestamp && duration === row.duration ? [row] : [{ ...row, timestamp: new Date(from).toISOString(), duration }];
    });
  }
  const tabBuckets = new Set(snapshot.buckets.filter(bucket => bucket.type === "web.tab.current").map(bucket => bucket.id));
  const events = clip(snapshot.events.filter(event => !tabBuckets.has(event.bucketId)));
  const tabs = range.includeBrowserTabs ? clip(snapshot.tabs) : [];
  const pdfs = range.includeBrowserTabs ? clip(snapshot.pdfs ?? []) : undefined;
  const buckets = snapshot.buckets
    .filter(bucket => range.includeBrowserTabs || (bucket.type !== "document.pdf.current" && !tabBuckets.has(bucket.id)))
    .map(bucket => ({ ...bucket, eventCount: counts.get(bucket.id) ?? 0 }));
  return { ...snapshot, buckets, events, tabs, pdfs };
}
