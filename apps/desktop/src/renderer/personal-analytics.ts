export type AnalyticsRange = 7 | 30 | 90 | "all";

export function todayDay(now = new Date()): string {
  return calendarDay(now);
}

export function shiftDay(day: string, offset: number): string {
  const date = parseDay(day);
  date.setDate(date.getDate() + offset);
  return calendarDay(date);
}

export function inclusiveDayCount(startDay: string, endDay: string): number {
  const start = parseDay(startDay).valueOf();
  const end = parseDay(endDay).valueOf();
  return Math.max(1, Math.round((end - start) / 86_400_000) + 1);
}

export function formatPeriodLabel(range: AnalyticsRange): string {
  if (range === "all") return "All available";
  if (range === 7) return "Last 7 days";
  if (range === 30) return "Last 30 days";
  return "Last 90 days";
}

function parseDay(day: string): Date {
  return new Date(`${day}T12:00:00`);
}

function calendarDay(value: Date): string {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
