import { inclusiveDayCount, shiftDay, todayDay, type AnalyticsRange } from "./personal-analytics";

/** Calendar-day boundaries keep rolling ranges in the past, including across DST. */
export function createActivityPeriod(days: number, offset: number, now = new Date()): { start: Date; end: Date } {
  const end = new Date(now);
  end.setHours(0, 0, 0, 0);
  end.setDate(end.getDate() + 1 + Math.min(0, offset) * days);
  const start = new Date(end);
  start.setDate(start.getDate() - days);
  return { start, end };
}

export interface CustomDateRange {
  startDay: string;
  endDay: string;
}

/** ActivityWatch accepts at most 366 days; 365 inclusive days stay safely inside it across DST. */
export const MAX_CUSTOM_RANGE_DAYS = 365;

export function isCalendarDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00`);
  if (!Number.isFinite(date.getTime())) return false;
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}` === value;
}

export function customRangeDayCount(range: CustomDateRange): number {
  return inclusiveDayCount(range.startDay, range.endDay);
}

export function validateCustomDateRange(range: CustomDateRange, today = todayDay()): string | null {
  if (!isCalendarDay(range.startDay) || !isCalendarDay(range.endDay)) {
    return "Choose valid start and end dates.";
  }
  if (range.startDay > range.endDay) return "Start date must be on or before end date.";
  if (range.endDay > today) return "End date cannot be after today.";
  if (customRangeDayCount(range) > MAX_CUSTOM_RANGE_DAYS) {
    return `Choose a range of ${MAX_CUSTOM_RANGE_DAYS} days or fewer.`;
  }
  return null;
}

/** Both dates are inclusive; the returned end is the exclusive next midnight. */
export function createCustomActivityPeriod(range: CustomDateRange): { start: Date; end: Date } {
  const start = new Date(`${range.startDay}T00:00:00`);
  const end = new Date(`${range.endDay}T00:00:00`);
  end.setDate(end.getDate() + 1);
  return { start, end };
}

export function shiftCustomDateRange(range: CustomDateRange, offsetDays: number): CustomDateRange {
  return {
    startDay: shiftDay(range.startDay, offsetDays),
    endDay: shiftDay(range.endDay, offsetDays)
  };
}

/** "All available" has no prior period to compare against; custom ranges always do. */
export function canCompareActivityPeriod(range: 1 | AnalyticsRange, customActive: boolean): boolean {
  return customActive || range !== "all";
}

/** Shift a custom range by its own length, landing on today when the next full step would pass it. */
export function moveCustomDateRange(range: CustomDateRange, direction: -1 | 1, today = todayDay()): CustomDateRange | null {
  const days = customRangeDayCount(range);
  if (direction < 0) {
    const previous = shiftCustomDateRange(range, -days);
    return validateCustomDateRange(previous, today) ? null : previous;
  }
  if (range.endDay >= today) return null;
  const next = shiftCustomDateRange(range, days);
  if (next.endDay <= today) return validateCustomDateRange(next, today) ? null : next;
  const endingToday = { startDay: shiftDay(today, -(days - 1)), endDay: today };
  return validateCustomDateRange(endingToday, today) ? null : endingToday;
}

export function canMoveCustomDateRangeForward(range: CustomDateRange, today = todayDay()): boolean {
  return range.endDay < today;
}
