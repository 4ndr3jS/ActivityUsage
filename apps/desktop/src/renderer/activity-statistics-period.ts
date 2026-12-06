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
  // A cached history snapshot may only be used as a loading stand-in when it
  // covers the whole selected period. A 30-day history snapshot must not be
  // rendered under a 90-day selection: that produces a chart with 30 days of
  // bars, a 90-day header, and the wrong total.
  const historyCovers = Boolean(input.historySnapshot
    && input.historyPeriod.start <= period.start
    && input.historyPeriod.end >= period.end);
  return {
    period,
    snapshot: input.timelinePeriod
      ? input.snapshot ?? undefined
      : input.snapshot ?? (historyCovers ? input.historySnapshot : undefined)
  };
}
