import type { ActivityWatchRecord, ManualActivityEntry } from "../shared/desktop-api";

interface TimeRange {
  start: number;
  end: number;
}

interface Period {
  start: Date;
  end: Date;
}

function mergeRanges(ranges: TimeRange[]): TimeRange[] {
  const sorted = ranges.filter(range => range.end > range.start).sort((left, right) => left.start - right.start);
  const merged: TimeRange[] = [];
  for (const range of sorted) {
    const last = merged.at(-1);
    if (last && range.start <= last.end) last.end = Math.max(last.end, range.end);
    else merged.push({ ...range });
  }
  return merged;
}

function subtractRanges(start: number, end: number, ranges: TimeRange[]): TimeRange[] {
  const parts: TimeRange[] = [];
  let cursor = start;
  for (const range of ranges) {
    if (range.end <= cursor) continue;
    if (range.start >= end) break;
    if (range.start > cursor) parts.push({ start: cursor, end: Math.min(range.start, end) });
    cursor = Math.max(cursor, range.end);
    if (cursor >= end) break;
  }
  if (cursor < end) parts.push({ start: cursor, end });
  return parts;
}

function clipRecord(event: ActivityWatchRecord, start: number, end: number): ActivityWatchRecord | null {
  const timestamp = Date.parse(event.timestamp);
  if (!Number.isFinite(timestamp) || event.duration <= 0) return null;
  const from = Math.max(timestamp, start);
  const to = Math.min(timestamp + event.duration * 1000, end);
  if (to <= from) return null;
  if (from === timestamp && to === timestamp + event.duration * 1000) return event;
  return { ...event, timestamp: new Date(from).toISOString(), duration: (to - from) / 1000 };
}

export function manualActivityInterval(entry: ManualActivityEntry): TimeRange | null {
  const start = Date.parse(entry.timestamp);
  if (!Number.isFinite(start) || !Number.isFinite(entry.hours) || entry.hours <= 0) return null;
  return { start, end: start + entry.hours * 3_600_000 };
}

/**
 * Place a manual entry so it ends now and can spill backward into the previous
 * day. The entry owns its exact interval, so existing manual entries push it
 * further back instead of being overwritten.
 */
export function placeManualActivity(
  entries: ManualActivityEntry[],
  device: "computer" | "phone",
  hours: number,
  now = Date.now()
): { start: number; end: number } | { error: string } {
  const durationMs = hours * 3_600_000;
  if (!Number.isFinite(now) || !Number.isFinite(durationMs) || hours <= 0 || hours > 24) {
    return { error: "Choose a duration between 0 and 24 hours." };
  }
  const existing = entries
    .filter(entry => (entry.device ?? "computer") === device)
    .flatMap(entry => {
      const interval = manualActivityInterval(entry);
      return interval ? [interval] : [];
    });
  let end = now;
  for (;;) {
    const start = end - durationMs;
    const conflict = existing.find(range => range.start < end && start < range.end);
    if (!conflict) return { start, end };
    end = conflict.start;
  }
}

export function overlapsManualActivity(entries: ManualActivityEntry[], candidate: ManualActivityEntry): boolean {
  const interval = manualActivityInterval(candidate);
  if (!interval) return true;
  return entries.some(entry => {
    if (entry.id === candidate.id || (entry.device ?? "computer") !== (candidate.device ?? "computer")) return false;
    const existing = manualActivityInterval(entry);
    return existing ? existing.start < interval.end && interval.start < existing.end : false;
  });
}

export function manualRecordKey(record: ActivityWatchRecord): string {
  return JSON.stringify([record.device, Date.parse(record.timestamp), record.duration, record.app, record.manualCategory, record.manualId]);
}

export function manualActivityRecords(entries: ManualActivityEntry[]): ActivityWatchRecord[] {
  return entries.map(entry => ({
    timestamp: entry.timestamp,
    duration: entry.hours * 3600,
    device: entry.device ?? "computer",
    bucketId: "manual-activity",
    app: entry.activity,
    title: entry.activity,
    manualCategory: entry.category,
    manualId: entry.id
  }));
}

/** Manual entries own their interval: recorded computer time inside it is replaced, not added. */
export function withManualActivities(
  events: ActivityWatchRecord[],
  entries: ManualActivityEntry[],
  period: Period,
  hiddenManualIds: ReadonlySet<string> = new Set()
): ActivityWatchRecord[] {
  const start = +period.start;
  const end = +period.end;
  if (!(end > start)) return events;
  const manualIds = new Set(entries.map(entry => entry.id));
  const existingManual = events.filter(event => event.manualCategory?.length
    && (!event.manualId || (!manualIds.has(event.manualId) && !hiddenManualIds.has(event.manualId))));
  const existingKeys = new Set(existingManual.map(manualRecordKey));
  const manual = [
    ...existingManual,
    ...manualActivityRecords(entries)
      .filter(record => !existingKeys.has(manualRecordKey(record)))
      .map(record => clipRecord(record, start, end))
      .filter((record): record is ActivityWatchRecord => Boolean(record))
  ];
  const manualIntervals = new Map<"computer" | "phone", TimeRange[]>();
  for (const device of ["computer", "phone"] as const) {
    manualIntervals.set(device, mergeRanges(manual
      .filter(record => record.device === device)
      .map(record => {
        const recordStart = Date.parse(record.timestamp);
        return { start: recordStart, end: recordStart + record.duration * 1000 };
      })));
  }
  const recorded = events
    .filter(event => !event.manualCategory?.length)
    .flatMap(event => {
      const clipped = clipRecord(event, start, end);
      if (!clipped) return [];
      const intervals = manualIntervals.get(clipped.device) ?? [];
      if (!intervals.length) return [clipped];
      const eventStart = Date.parse(clipped.timestamp);
      return subtractRanges(eventStart, eventStart + clipped.duration * 1000, intervals).map(part => ({
        ...clipped,
        timestamp: new Date(part.start).toISOString(),
        duration: (part.end - part.start) / 1000
      }));
    });
  return [...recorded, ...manual].sort((left, right) => Date.parse(left.timestamp) - Date.parse(right.timestamp));
}
