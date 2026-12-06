import { expect, it } from "vitest";
import type { ActivityWatchSnapshot } from "../shared/desktop-api";
import { selectActivityStatisticsSource } from "./activity-statistics-period";

const snapshot = (): ActivityWatchSnapshot => ({
  connected: true, fetchedAt: "2026-12-03T22:00:00.000Z", buckets: [], events: [], tabs: []
});
const period = (start: string, end: string) => ({ start: new Date(start), end: new Date(end) });
const day = 24 * 60 * 60 * 1000;

it("does not show 30-day history while a 90-day selection is loading", () => {
  const selected = period("2026-09-05T00:00:00.000Z", "2026-12-04T00:00:00.000Z");
  const history = snapshot();
  const source = selectActivityStatisticsSource({
    timelinePeriod: null,
    period: selected,
    range: 90,
    snapshot: undefined,
    historySnapshot: history,
    historyPeriod: period("2026-11-04T00:00:00.000Z", "2026-12-04T00:00:00.000Z")
  });

  expect(source.period).toBe(selected);
  expect(source.snapshot).toBeUndefined();
});

it("uses history as a loading stand-in only when it covers the selection", () => {
  const selected = period("2026-11-04T00:00:00.000Z", "2026-12-04T00:00:00.000Z");
  const history = snapshot();
  const source = selectActivityStatisticsSource({
    timelinePeriod: null,
    period: selected,
    range: 30,
    snapshot: undefined,
    historySnapshot: history,
    historyPeriod: selected
  });

  expect(source.snapshot).toBe(history);
});

it("does not borrow history from a period that has no overlap", () => {
  const history = snapshot();
  const source = selectActivityStatisticsSource({
    timelinePeriod: null,
    period: period("2026-10-05T00:00:00.000Z", "2026-11-04T00:00:00.000Z"),
    range: 30,
    snapshot: undefined,
    historySnapshot: history,
    historyPeriod: period("2026-11-04T00:00:00.000Z", "2026-12-04T00:00:00.000Z")
  });

  expect(source.snapshot).toBeUndefined();
});

it("uses the timeline range and its sliced snapshot after selecting a candle", () => {
  const start = new Date("2026-11-20T00:00:00.000Z");
  const timeline = { start, end: new Date(start.getTime() + day) };
  const selected = snapshot();
  const source = selectActivityStatisticsSource({
    timelinePeriod: timeline,
    period: period("2026-11-04T00:00:00.000Z", "2026-12-04T00:00:00.000Z"),
    range: 30,
    snapshot: selected,
    historySnapshot: snapshot(),
    historyPeriod: period("2026-11-04T00:00:00.000Z", "2026-12-04T00:00:00.000Z")
  });

  expect(source.period).toBe(timeline);
  expect(source.snapshot).toBe(selected);
});

it("starts All available from cached history until the full range arrives", () => {
  const historyPeriod = period("2026-11-04T00:00:00.000Z", "2026-12-04T00:00:00.000Z");
  const source = selectActivityStatisticsSource({
    timelinePeriod: null,
    period: period("2026-12-03T00:00:00.000Z", "2026-12-04T00:00:00.000Z"),
    range: "all",
    snapshot: undefined,
    historySnapshot: snapshot(),
    historyPeriod
  });

  expect(source.period).toBe(historyPeriod);
  expect(source.snapshot).toBeDefined();
});
