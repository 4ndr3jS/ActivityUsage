import type { ActivityWatchRange, ActivityWatchSnapshot } from "../shared/desktop-api";
import { sliceActivitySnapshot } from "../shared/activity-mirror";

const FRESH_MS = 60_000;
const MAX_SNAPSHOTS = 6;
// Auto-refresh still polls every 15 seconds; identical refreshes reuse the cached snapshot identity.

function sameRow(previous: object, next: object): boolean {
  if (previous === next) return true;
  const left = previous as Record<string, unknown>;
  const right = next as Record<string, unknown>;
  const keys = Object.keys(left);
  if (keys.length !== Object.keys(right).length) return false;
  for (const key of keys) {
    const leftValue = left[key];
    const rightValue = right[key];
    if (Object.is(leftValue, rightValue)) continue;
    if (Array.isArray(leftValue) && Array.isArray(rightValue)) {
      if (leftValue.length !== rightValue.length ||
        leftValue.some((value, index) => !Object.is(value, rightValue[index]))) return false;
      continue;
    }
    return false;
  }
  return true;
}

function sameRows(previous: readonly object[], next: readonly object[]): boolean {
  return previous.length === next.length && previous.every((row, index) => sameRow(row, next[index]));
}

/**
 * Refreshes poll every 15 seconds, but unchanged ActivityWatch data should not
 * recreate snapshot objects or rebuild heavy statistics/rankings in the renderer.
 */
export function sameActivitySnapshotData(previous: ActivityWatchSnapshot, next: ActivityWatchSnapshot): boolean {
  return previous.connected === next.connected &&
    previous.source === next.source &&
    previous.mirrorExportedAt === next.mirrorExportedAt &&
    previous.mirrorVersion === next.mirrorVersion &&
    previous.mirrorPending === next.mirrorPending &&
    previous.mirrorError === next.mirrorError &&
    previous.phoneLive === next.phoneLive &&
    sameRows(previous.buckets, next.buckets) &&
    sameRows(previous.events, next.events) &&
    sameRows(previous.tabs, next.tabs) &&
    sameRows(previous.pdfs ?? [], next.pdfs ?? []);
}

export function activitySnapshotKey({ start, end, includeBrowserTabs }: ActivityWatchRange): string {
  return JSON.stringify([start, end, includeBrowserTabs === true]);
}

export function coveringActivitySnapshot(
  snapshots: ReadonlyMap<string, ActivityWatchSnapshot>,
  range: ActivityWatchRange
): ActivityWatchSnapshot | null {
  const from = range.start === null ? -Infinity : Date.parse(range.start);
  const to = Date.parse(range.end);
  let latest: ActivityWatchSnapshot | undefined;
  for (const [key, snapshot] of snapshots) {
    const [start, end, includesTabs] = JSON.parse(key) as [string | null, string, boolean];
    if (range.includeBrowserTabs && !includesTabs) continue;
    if ((start !== null && Date.parse(start) > from) || Date.parse(end) < to) continue;
    if (!latest || Date.parse(snapshot.fetchedAt) > Date.parse(latest.fetchedAt)) latest = snapshot;
  }
  return latest ? sliceActivitySnapshot(latest, range) : null;
}

export function createActivitySnapshotCache(
  fetchSnapshot: (range: ActivityWatchRange) => Promise<ActivityWatchSnapshot>,
  publish: (snapshots: ReadonlyMap<string, ActivityWatchSnapshot>) => void
) {
  let snapshots = new Map<string, ActivityWatchSnapshot>();
  const pending = new Map<string, Promise<ActivityWatchSnapshot>>();
  const lastRead = new Map<string, number>();
  let reads = 0;

  return function read(range: ActivityWatchRange, refresh = false): Promise<ActivityWatchSnapshot> {
    const key = activitySnapshotKey(range);
    lastRead.set(key, ++reads);
    const request = pending.get(key);
    if (request) return request;

    const cached = snapshots.get(key);
    if (!refresh && cached && Date.now() - Date.parse(cached.fetchedAt) < FRESH_MS) {
      return Promise.resolve(cached);
    }

    const next = fetchSnapshot(range).then(snapshot => {
      const previous = snapshots.get(key);
      const current = previous && sameActivitySnapshotData(previous, snapshot) ? previous : snapshot;
      if (current !== previous) {
        const updated = new Map(snapshots);
        updated.set(key, current);
        if (updated.size > MAX_SNAPSHOTS) {
          const [oldest] = [...updated.keys()].sort((a, b) => lastRead.get(a)! - lastRead.get(b)!);
          updated.delete(oldest);
          if (!pending.has(oldest)) lastRead.delete(oldest);
        }
        snapshots = updated;
        publish(snapshots);
      }
      return current;
    }).finally(() => {
      pending.delete(key);
      if (!snapshots.has(key)) lastRead.delete(key);
    });
    pending.set(key, next);
    return next;
  };
}
