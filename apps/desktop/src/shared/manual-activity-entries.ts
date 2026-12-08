import type { ManualActivityEntry } from "./desktop-api";

export function parseManualActivityEntries(value: unknown): ManualActivityEntry[] {
  if (!Array.isArray(value) || value.length > 10_000) throw new Error("Invalid manual activity entries.");
  return value.map(entry => {
    if (!entry || typeof entry !== "object") throw new Error("Invalid manual activity entry.");
    const candidate = entry as Partial<ManualActivityEntry>;
    if (typeof candidate.id !== "string" || !candidate.id || candidate.id.length > 100 ||
      typeof candidate.activity !== "string" || !candidate.activity.trim() || candidate.activity.length > 100 ||
      !Array.isArray(candidate.category) || candidate.category.length === 0 || candidate.category.length > 8 ||
      !candidate.category.every(part => typeof part === "string" && part.trim().length > 0 && part.length <= 60) ||
      typeof candidate.hours !== "number" || !Number.isFinite(candidate.hours) || candidate.hours <= 0 || candidate.hours > 24 ||
      typeof candidate.timestamp !== "string" || !Number.isFinite(Date.parse(candidate.timestamp)) ||
      (candidate.device !== undefined && candidate.device !== "computer" && candidate.device !== "phone")) {
      throw new Error("Invalid manual activity entry.");
    }
    return {
      id: candidate.id,
      activity: candidate.activity.trim(),
      category: [...candidate.category] as string[],
      hours: candidate.hours,
      timestamp: candidate.timestamp,
      ...(candidate.device ? { device: candidate.device } : {})
    };
  });
}
