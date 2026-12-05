import { expect, it } from "vitest";
import type { ActivityWatchCategory, ActivityWatchRecord } from "../shared/desktop-api";
import { classifyActivity, compileActivityCategories, compileConfiguredCategoryRules } from "./activity-categories";

function event(app: string, title: string | null = null, device: "computer" | "phone" = "computer"): ActivityWatchRecord {
  return {
    timestamp: "2026-12-04T10:00:00.000Z",
    duration: 60,
    device,
    bucketId: "window",
    app,
    title
  };
}

function classify(app: string, title: string | null, configured: ActivityWatchCategory[] = []): string[] {
  const { rules } = compileActivityCategories(configured);
  return classifyActivity({
    event: event(app, title, "phone"),
    app,
    title,
    browser: undefined,
    tab: undefined,
    filename: undefined
  }, rules).path;
}

it("uses ActivityWatch category rules without hardcoded app or site names", () => {
  const mediaCategory: ActivityWatchCategory[] = [{
    path: ["Example", "Media"],
    color: null,
    rule: { pattern: "^(?:Viewer|Player)$", ignoreCase: true, priority: 10, fields: ["app"] }
  }];
  expect(classify("Viewer", "A clip", mediaCategory)).toEqual(["Example", "Media"]);
  expect(classify("Player", "A video", mediaCategory)).toEqual(["Example", "Media"]);
});

it("falls back to Uncategorized instead of a personal taxonomy", () => {
  expect(classify("Unknown App", "Unknown page")).toEqual(["Uncategorized"]);
});

it("supports manually configured rules before ActivityWatch categories", () => {
  const configured = compileConfiguredCategoryRules([
    { category: ["Example", "News"], fields: ["title"], pattern: "daily briefing", ignoreCase: true }
  ]);
  expect(classifyActivity({
    event: event("Browser", "Daily Briefing"),
    app: "Browser",
    title: "Daily Briefing",
    browser: "browser",
    tab: undefined,
    filename: undefined
  }, [], configured).path).toEqual(["Example", "News"]);
});
