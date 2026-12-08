import type { ActivityWatchSnapshot } from "../shared/desktop-api";

export type ActivitySyncTone = "ok" | "warn" | "idle";

export interface ActivitySyncStatus {
  label: string;
  detail?: string;
  tone: ActivitySyncTone;
}

const SIX_HOURS = 6 * 60 * 60 * 1_000;
const DAY = 24 * 60 * 60 * 1_000;

export function formatSyncAge(milliseconds: number): string {
  const seconds = Math.max(0, Math.round(milliseconds / 1_000));
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export function describeActivitySync(
  snapshot: ActivityWatchSnapshot | null,
  { android, hasSyncFolder, computerSeconds, now = Date.now() }:
    { android: boolean; hasSyncFolder: boolean; computerSeconds: number; now?: number }
): ActivitySyncStatus | null {
  if (!android) return null;
  if (!snapshot) return { label: "Loading activity", tone: "idle" };
  if (snapshot.mirrorError) {
    return { label: "PC sync unavailable", detail: snapshot.mirrorError, tone: "warn" };
  }
  if (snapshot.mirrorPending) {
    return { label: "Phone live", detail: "Loading PC data…", tone: "idle" };
  }

  if (snapshot.source === "desktop-mirror") {
    const exportedAt = Date.parse(snapshot.mirrorExportedAt ?? snapshot.fetchedAt);
    const age = Number.isFinite(exportedAt) ? formatSyncAge(now - exportedAt) : "at an unknown time";
    if (computerSeconds <= 0) {
      return {
        label: "Phone only today",
        detail: `PC data ${age}`,
        tone: now - exportedAt > SIX_HOURS || !Number.isFinite(exportedAt) ? "warn" : "idle"
      };
    }
    return {
      label: snapshot.phoneLive ? "PC synced · phone live" : "PC and phone synced",
      detail: `PC data ${age}`,
      tone: now - exportedAt > DAY ? "warn" : "ok"
    };
  }

  if (snapshot.source === "android-local") {
    return hasSyncFolder
      ? { label: "Waiting for desktop sync", detail: "Showing phone activity", tone: "warn" }
      : { label: "Phone activity", tone: "idle" };
  }

  return null;
}
