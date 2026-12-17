import { describe, expect, it } from "vitest";
import { formatPeriodLabel, inclusiveDayCount, shiftDay, todayDay } from "./personal-analytics";

describe("activity date helpers", () => {
  it("uses the local calendar date for today", () => {
    expect(todayDay(new Date(2026, 11, 16, 23, 59))).toBe("2026-12-16");
    expect(todayDay(new Date(2026, 0, 5, 0, 1))).toBe("2026-01-05");
  });

  it("shifts calendar days across month, year, and leap-day boundaries", () => {
    expect(shiftDay("2026-12-31", 1)).toBe("2027-01-01");
    expect(shiftDay("2026-03-01", -1)).toBe("2026-02-28");
    expect(shiftDay("2024-02-28", 1)).toBe("2024-02-29");
    expect(shiftDay("2024-03-01", -1)).toBe("2024-02-29");
  });

  it("counts inclusive days and formats fixed period labels", () => {
    expect(inclusiveDayCount("2026-12-01", "2026-12-03")).toBe(3);
    expect(inclusiveDayCount("2026-12-01", "2026-12-01")).toBe(1);
    expect(inclusiveDayCount("2026-12-01", "2026-12-31")).toBe(31);
    expect(formatPeriodLabel(7)).toBe("Last 7 days");
    expect(formatPeriodLabel(30)).toBe("Last 30 days");
    expect(formatPeriodLabel(90)).toBe("Last 90 days");
    expect(formatPeriodLabel("all")).toBe("All available");
  });
});
