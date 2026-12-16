import { expect, it } from "vitest";
import type { ActivityWatchRecord, ActivityWatchCategory } from "../shared/desktop-api";
import { buildActivityStatistics, directCategoryColor, directCategoryTime, rankActivity } from "./activity-statistics";
import { PALETTE } from "./components/dither-kit/palette";

const start = new Date(2026, 0, 1);
const period = { start, end: new Date(2026, 0, 2) };
function event(minute: number, duration: number, app: string, title: string | null, device: "computer" | "phone" = "computer"): ActivityWatchRecord {
  return { timestamp: new Date(+start + minute * 60_000).toISOString(), duration, app, title, device, bucketId: device };
}

const rules: ActivityWatchCategory[] = [
  { path: ["Work"], color: "#3366aa", rule: { pattern: "^(?:Editor|Another reader|PDF viewer)$", ignoreCase: true, fields: ["app"], priority: 10 } },
  { path: ["Work", "Writing"], color: null, rule: { pattern: "Novel", ignoreCase: true, fields: ["title"], priority: 20 } },
  { path: ["Play"], color: "#aa3333", rule: { pattern: "^Play$", ignoreCase: false, fields: ["app"], priority: 30 } },
  { path: ["Invalid"], color: null, rule: { pattern: "(", ignoreCase: false, fields: ["title"], priority: 40 } }
];

it("uses the highest matching rule and rolls times and rankings up the category tree", () => {
  const stats = buildActivityStatistics([
    event(0, 120, "Editor", "A novel"),
    event(2, 60, "Play", "A novel"),
    event(3, 30, "Novel", "Other"),
    event(4, 20, "Editor", "Another novel"),
    event(5, 10, "Editor", "Unrelated"),
  ], rules, period, true, true);
  const work = stats.categoriesById.get('["Work"]')!;
  const play = stats.categoriesById.get('["Play"]')!;
  const uncategorized = stats.categoriesById.get('["Uncategorized"]')!;
  expect(stats.total).toBe(240);
  expect(stats.unsupportedRules).toBe(1);
  expect(work).toMatchObject({ path: ["Work"], seconds: 150, children: [{ path: ["Work", "Writing"], seconds: 140 }] });
  expect(play).toMatchObject({ path: ["Play"], seconds: 60 });
  expect(uncategorized).toMatchObject({ path: ["Uncategorized"], seconds: 30 });
  expect(rankActivity(stats, [work])).toEqual({
    apps: [{ label: "Editor", seconds: 150 }],
    titles: [{ label: "A novel", app: "Editor", seconds: 120 }, { label: "Another novel", app: "Editor", seconds: 20 }, { label: "Unrelated", app: "Editor", seconds: 10 }]
  });
  expect(work.color).toEqual([51, 102, 170]);
  expect(play.color).toEqual([170, 51, 51]);
  expect(uncategorized.color).toEqual([174, 179, 189]);
});

it("files a manual activity under the direct child category it names", () => {
  const categories: ActivityWatchCategory[] = [
    { path: ["Work"], color: null, rule: null },
    { path: ["Work", "Focus"], color: null, rule: { pattern: "^Focus$", ignoreCase: true, fields: ["app"], priority: 10 } }
  ];
  const manual: ActivityWatchRecord = { ...event(0, 60, "focus", "focus"), manualCategory: ["Work"] };
  const stats = buildActivityStatistics([manual], categories, period, false, false);
  expect(stats.categoriesById.get(JSON.stringify(["Work", "Focus"]))?.seconds).toBe(60);
  expect(stats.categoriesById.get(JSON.stringify(["Work"]))?.seconds).toBe(60);
});

it("lets a manual entry replace the exact interval it covers", () => {
  const categories: ActivityWatchCategory[] = [
    { path: ["Work"], color: null, rule: null },
    { path: ["Work", "Focus"], color: null, rule: null }
  ];
  const manual: ActivityWatchRecord = { ...event(0, 3600, "Focus", "Focus"), manualCategory: ["Work"] };
  const stats = buildActivityStatistics([
    event(0, 1800, "Reader", "A novel"),
    event(30, 1800, "Game", "Game"),
    event(60, 1800, "Browser", "Other page"),
    manual
  ], categories, period, false, false);

  expect(stats.categoriesById.get('["Work","Focus"]')?.seconds).toBe(3600);
  expect(stats.categoriesById.get('["Work"]')?.seconds).toBe(3600);
  expect(stats.categoriesById.get('["Web Browsing"]')).toBeUndefined();
  expect(stats.categoriesById.get('["Uncategorized"]')?.seconds).toBe(1800);
  expect(stats.total).toBe(5400);
});

it("filters window title rankings by app while retaining app totals", () => {
  const stats = buildActivityStatistics([
    event(0, 120, "Editor", "A novel"),
    event(3, 60, "Another reader", "Another novel"),
    event(5, 30, "Play", "Game")
  ], rules, period, true, true);
  const work = stats.categoriesById.get('["Work"]')!;
  const allWork = rankActivity(stats, [work]);
  expect(rankActivity(stats, [work], "Editor")).toEqual({
    apps: allWork.apps,
    titles: [{ label: "A novel", app: "Editor", seconds: 120 }]
  });
  expect(rankActivity(stats, [work], "Play")).toEqual(allWork);
});

it("applies user category color overrides", () => {
  const stats = buildActivityStatistics([
    event(0, 60, "Editor", "Unrelated")
  ], rules, period, false, false, undefined, [], { "Work": "#F04646" });
  expect(stats.categoriesById.get('["Work"]')?.color).toEqual([240, 70, 70]);
});

it("assigns the primary colors by usage when categories have no explicit color", () => {
  const names = ["Analysis", "AI", "Programming", "Utilities"];
  const categories = names.map(name => ({
    path: [name], color: null, rule: { pattern: `^${name}$`, ignoreCase: false, fields: ["app"], priority: 10 }
  }));
  const stats = buildActivityStatistics([
    event(0, 5, "Utilities", null),
    event(1, 20, "Programming", null),
    event(2, 40, "Analysis", null),
    event(3, 30, "AI", null)
  ], categories, period, true, false);

  expect(stats.categories.map(category => category.path[0])).toEqual(["Analysis", "AI", "Programming", "Utilities"]);
  expect(stats.categories.map(category => category.color)).toEqual([
    PALETTE.red.fill, PALETTE.blue.fill, PALETTE.green.fill, [248, 229, 46]
  ]);
});

it("ranks subcategory colors by usage while keeping local overrides", () => {
  const names = ["Alpha", "Beta", "Gamma", "Delta", "Epsilon", "Zeta"];
  const categories: ActivityWatchCategory[] = [
    { path: ["Media"], color: "#ffffff", rule: { pattern: "^Media$", ignoreCase: false, fields: ["app"], priority: 10 } },
    ...names.map((name, index) => ({
      path: ["Media", name], color: index === 1 ? "#123456" : null,
      rule: { pattern: `^${name}$`, ignoreCase: false, fields: ["app"], priority: 20 }
    }))
  ];
  const stats = buildActivityStatistics([
    event(0, 60, "Alpha", null),
    event(1, 50, "Beta", null),
    event(2, 40, "Gamma", null),
    event(3, 30, "Delta", null),
    event(4, 20, "Epsilon", null),
    event(5, 10, "Zeta", null)
  ], categories, period, true, false, undefined, [], { "Media > Gamma": "#010203" });
  const media = stats.categoriesById.get('["Media"]')!;
  const children = Object.fromEntries(media.children.map(child => [child.path.at(-1)!, child.color]));

  expect(media.color).toEqual([255, 255, 255]);
  // ActivityWatch's per-child color is ignored, the local override wins, and the remaining
  // children take the ranked palette in usage order.
  expect(children).toEqual({
    Alpha: PALETTE.red.fill,
    Beta: PALETTE.blue.fill,
    Gamma: [1, 2, 3],
    Delta: PALETTE.green.fill,
    Epsilon: [248, 229, 46],
    Zeta: PALETTE.orange.fill
  });
});

it("clips overlapping foreground events per device and splits time at hourly boundaries", () => {
  const stats = buildActivityStatistics([
    event(58, 360, "Editor", "Novel"),
    event(59, 180, "Play", "Game"),
    event(59, 180, "Play", null, "phone"),
  ], rules, period, true, false);
  const work = stats.categoriesById.get(JSON.stringify(["Work"]))!;
  const play = stats.categoriesById.get(JSON.stringify(["Play"]))!;
  expect(stats.total).toBe(540);
  expect(stats.periods).toHaveLength(24);
  expect(work.seconds).toBe(180);
  expect(play.seconds).toBe(360);
  expect(stats.periods[0].totals.get(work.id)).toBe(60);
  expect(stats.periods[0].totals.get(play.id)).toBe(120);
  expect(stats.periods[1].totals.get(work.id)).toBe(120);
  expect(stats.periods[1].totals.get(play.id)).toBe(240);
  expect(rankActivity(stats).titles).toEqual([]);
});

it("limits subcategory timeline bins and rankings to that branch", () => {
  const additionalRules: ActivityWatchCategory[] = [
    ...rules,
    { path: ["Work", "Documents"], color: "#f96", rule: { pattern: "Manual", ignoreCase: false, fields: ["title"], priority: 20 } }
  ];
  const stats = buildActivityStatistics([
    event(0, 60, "Editor", "Novel"),
    event(1, 90, "PDF viewer", "Manual"),
    event(3, 120, "Another reader", "Untitled", "phone"),
    event(5, 30, "Play", "Game")
  ], additionalRules, period, true, true);
  const work = stats.categoriesById.get(JSON.stringify(["Work"]))!;
  const writing = stats.categoriesById.get(JSON.stringify(["Work", "Writing"]))!;
  const documents = stats.categoriesById.get(JSON.stringify(["Work", "Documents"]))!;

  expect(stats.periods[0].totals.get(work.id)).toBe(270);
  expect(stats.periods[0].totals.get(writing.id)).toBe(60);
  expect(stats.periods[0].totals.get(documents.id)).toBe(90);
  expect(rankActivity(stats, [writing]).titles).toEqual([{ app: "Editor", label: "Novel", seconds: 60 }]);
  expect(rankActivity(stats, [writing, documents]).apps.map(row => row.label)).toEqual(["PDF Viewer", "Editor"]);
});

it("splits app time by category and hour using the same foreground intervals as app rankings", () => {
  const video = ["Media"];
  const stats = buildActivityStatistics([
    event(58, 180, "Browser", "Watch"),
    event(59, 120, "VLC", "Watch", "phone"),
    event(61, 120, "Browser", "Other page"),
    event(65, 30, "VLC", "Watch", "phone")
  ], [{ path: video, color: null, rule: { pattern: "^Watch$", ignoreCase: false, fields: ["title"], priority: 10 } }],
  period, true, false);
  const category = stats.categoriesById.get(JSON.stringify(video))!;
  const browsing = stats.categoriesById.get('["Uncategorized"]')!;

  expect(stats.periods[0].applicationTotals.get(category.id)).toEqual(new Map([["Browser", 120], ["VLC", 60]]));
  expect(stats.periods[1].applicationTotals.get(category.id)).toEqual(new Map([["Browser", 60], ["VLC", 90]]));
  expect(stats.periods[1].applicationTotals.get(browsing.id)).toEqual(new Map([["Browser", 120]]));
  expect(rankActivity(stats, [category]).apps).toEqual([{ label: "Browser", seconds: 180 }, { label: "VLC", seconds: 150 }]);
});

it("splits a manual entry across midnight", () => {
  const twoDays = { start: new Date(2026, 0, 1), end: new Date(2026, 0, 3) };
  const manual: ActivityWatchRecord = {
    timestamp: new Date(2026, 0, 1, 23, 40).toISOString(),
    duration: 3600,
    device: "computer",
    bucketId: "manual-activity",
    app: "Focus",
    title: "Focus",
    manualCategory: ["Work"]
  };
  const stats = buildActivityStatistics([manual], [], twoDays, false, false);
  const category = JSON.stringify(["Work"]);
  expect(stats.periods[0].totals.get(category)).toBe(1200);
  expect(stats.periods[1].totals.get(category)).toBe(2400);
});

it("keeps directly assigned activity separate from child totals in the breakdown", () => {
  const categories: ActivityWatchCategory[] = [
    ...rules,
    { path: ["Work", "Library"], color: null, rule: { pattern: "^Library$", ignoreCase: false, fields: ["app"], priority: 10 } }
  ];
  const stats = buildActivityStatistics([
    event(58, 90, "Editor", "Unrelated"),
    event(59.5, 90, "Library", null)
  ], categories, period, true, false);
  const work = stats.categoriesById.get('["Work"]')!;

  expect(work.seconds).toBe(180);
  expect(work.children[0].seconds).toBe(90);
  expect(directCategoryTime(work)).toBe(90);
  expect(directCategoryColor(work)).not.toEqual(work.children[0].color);
  expect(stats.periods.slice(0, 2).map(bin => directCategoryTime(work, bin.totals))).toEqual([90, 0]);
});

it("combines technical title variants without removing meaningful title details", () => {
  const stats = buildActivityStatistics([
    event(0, 60, "Example", "Example (64-bit, DX11, Cooked)"),
    event(1, 60, "Example", "Example, 64-bit DX11 cooked"),
    event(2, 60, "Browser", "Episode 2 - A New Start (Director's cut) - Browser"),
    event(3, 60, "Browser", "Shader Programming (OpenGL)"),
  ], [], period, true, true);
  expect(rankActivity(stats).titles).toEqual([
    { label: "Example", app: "Example", seconds: 120 },
    { label: "Episode 2 - A New Start (Director's cut)", app: "Browser", seconds: 60 },
    { label: "Shader Programming (OpenGL)", app: "Browser", seconds: 60 },
  ]);
});

it("replaces a title category's site groups with the recorded show names", () => {
  const categories: ActivityWatchCategory[] = [
    { path: ["Shows"], color: null, rule: null },
    { path: ["Shows", "Video sites"], color: null, rule: { pattern: "ExampleStream|SampleTV|Sample\\.tv", ignoreCase: true, fields: ["title"], priority: 10 } },
    { path: ["Shows", "Reference pages"], color: null, rule: { pattern: "ExampleList", ignoreCase: true, fields: ["title"], priority: 20 } }
  ];
  const cleanup = {
    sites: ["ExampleStream", "SampleTV", "Sample.tv"],
    markers: ["ExampleList"],
    genericTitles: ["Shows"],
    rejectedPhrases: ["online free"]
  };
  const stats = buildActivityStatistics([
    event(0, 120, "Brave", "Example Show Season 2 · ExampleStream"),
    event(2, 60, "Brave", "Example Show Season 2 - Episode 2 | SampleTV"),
    event(3, 30, "Brave", "Sample Show Season 2 · Sample.tv"),
    event(4, 10, "Brave", "ExampleList.net")
  ], categories, period, false, false, undefined, [], {}, [["shows"]], cleanup);
  const shows = stats.categoriesById.get('["Shows"]')!;
  const exampleShow = stats.categoriesById.get('["Shows","Example Show Season 2"]')!;

  expect(shows.seconds).toBe(220);
  expect(shows.children.map(child => [child.path.at(-1), child.seconds])).toEqual([
    ["Example Show Season 2", 180],
    ["Sample Show Season 2", 30],
    ["Reference pages", 10]
  ]);
  expect(stats.categoriesById.get('["Shows","Video sites"]')).toBeUndefined();
  expect(rankActivity(stats, [exampleShow])).toEqual({
    apps: [{ label: "Brave", seconds: 180 }],
    titles: []
  });
});
