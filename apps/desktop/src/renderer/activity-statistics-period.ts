import type { ActivityWatchSnapshot } from "../shared/desktop-api";

interface Period {
  start: Date;
  end: Date;
}

export interface ActivityStatisticsSourceInput {
  timelinePeriod: Period | null;
  period: Period;
  range: number | "all";
  snapshot?: ActivityWatchSnapshot | null;
  historySnapshot?: ActivityWatchSnapshot;
  historyPeriod: Period;
}

export interface ActivityStatisticsSource {
  period: Period;
  snapshot?: ActivityWatchSnapshot;
}

/**
 * Statistics must always describe the period selected in the toolbar. Older code
 * fell back to the 30-day history period whenever the requested snapshot was
 * still loading, which left the chart showing different dates than the header.
 */
export function selectActivityStatisticsSource(input: ActivityStatisticsSourceInput): ActivityStatisticsSource {
  const period = input.timelinePeriod
    ?? (input.range === "all" && !input.snapshot && input.historySnapshot ? input.historyPeriod : input.period);
  const historyOverlaps = Boolean(input.historySnapshot
    && input.historyPeriod.start < period.end
    && input.historyPeriod.end > period.start);
  return {
    period,
    snapshot: input.timelinePeriod
      ? input.snapshot ?? undefined
      : input.snapshot ?? (historyOverlaps ? input.historySnapshot : undefined)
  };
}
