import { describe, expect, it } from "vitest";
import {
  canCompareActivityPeriod,
  createCustomActivityPeriod,
  customRangeDayCount,
  isCalendarDay,
  MAX_CUSTOM_RANGE_DAYS,
  shiftCustomDateRange,
  validateCustomDateRange
} from "./activity-period";

describe("custom activity date ranges", () => {
  it("treats both selected dates as inclusive calendar days", () => {
    const period = createCustomActivityPeriod({ startDay: "2026-12-01", endDay: "2026-12-03" });
    expect(period.start.getFullYear()).toBe(2026);
    expect(period.start.getMonth()).toBe(11);
    expect(period.start.getDate()).toBe(1);
    expect(period.start.getHours()).toBe(0);
    expect(period.end.getDate()).toBe(4);
    expect(period.end.getHours()).toBe(0);
    expect(customRangeDayCount({ startDay: "2026-12-01", endDay: "2026-12-03" })).toBe(3);
  });

  it("accepts a single day and shifts a custom range by whole days", () => {
    expect(validateCustomDateRange({ startDay: "2026-12-15", endDay: "2026-12-15" }, "2026-12-16")).toBeNull();
    expect(shiftCustomDateRange({ startDay: "2026-12-01", endDay: "2026-12-03" }, -3)).toEqual({
      startDay: "2026-11-28",
      endDay: "2026-11-30"
    });
  });

  it("rejects invalid, reversed, future, and overlong custom ranges", () => {
    expect(validateCustomDateRange({ startDay: "2026-12-05", endDay: "2026-12-03" }, "2026-12-16"))
      .toBe("Start date must be on or before end date.");
    expect(validateCustomDateRange({ startDay: "2026-12-01", endDay: "2026-12-17" }, "2026-12-16"))
      .toBe("End date cannot be after today.");
    expect(validateCustomDateRange({ startDay: "2026-02-30", endDay: "2026-03-01" }, "2026-12-16"))
      .toBe("Choose valid start and end dates.");
    expect(validateCustomDateRange({ startDay: "2025-01-01", endDay: "2026-12-16" }, "2026-12-16"))
      .toBe(`Choose a range of ${MAX_CUSTOM_RANGE_DAYS} days or fewer.`);
  });

  it("counts strict calendar days and leap days", () => {
    expect(isCalendarDay("2024-02-29")).toBe(true);
    expect(isCalendarDay("2026-02-29")).toBe(false);
    expect(customRangeDayCount({ startDay: "2024-02-28", endDay: "2024-03-01" })).toBe(3);
  });

  it("allows comparison for custom ranges even while another range is set to all history", () => {
    expect(canCompareActivityPeriod("all", false)).toBe(false);
    expect(canCompareActivityPeriod("all", true)).toBe(true);
    expect(canCompareActivityPeriod(30, false)).toBe(true);
    expect(canCompareActivityPeriod(1, false)).toBe(true);
  });
});
