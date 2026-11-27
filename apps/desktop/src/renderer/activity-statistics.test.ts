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
  { path: ["Reading"], color: "#36a", rule: null },
  { path: ["Reading", "Books"], color: null, rule: { pattern: "Novel", ignoreCase: true, fields: ["title"], priority: 20 } },
  { path: ["Games"], color: null, rule: { pattern: "^Game$", ignoreCase: false, fields: ["app"], priority: 30 } },
  { path: ["Invalid"], color: null, rule: { pattern: "(", ignoreCase: false, fields: ["title"], priority: 40 } }
];

it("uses the highest matching rule and rolls times and rankings up the category tree", () => {
  const stats = buildActivityStatistics([
    event(0, 120, "Reader", "A novel"),
    event(2, 60, "Game", "A novel"),
    event(3, 30, "Novel", "Other"),
    event(4, 20, "Reader", "Another novel"),
    event(5, 10, "Reader", "Game"),
  ], rules, period, true, true);
  const [reading, games, uncategorized] = stats.categories;
  expect(stats.total).toBe(240);
  expect(stats.unsupportedRules).toBe(1);
  expect(reading).toMatchObject({ path: ["Reading"], seconds: 140, color: PALETTE.blue.fill, children: [{ path: ["Reading", "Books"], seconds: 140 }] });
  expect(games).toMatchObject({ path: ["Games"], seconds: 60 });
  expect(uncategorized).toMatchObject({ path: ["Uncategorized"], seconds: 40 });
  expect(rankActivity(stats, [reading])).toEqual({
    apps: [{ label: "Reader", seconds: 140 }],
    titles: [{ label: "A novel", app: "Reader", seconds: 120 }, { label: "Another novel", app: "Reader", seconds: 20 }]
  });
});

it("files a manual activity under the direct child category it names", () => {
  const categories: ActivityWatchCategory[] = [
    { path: ["Study"], color: null, rule: null },
    { path: ["Study", "German"], color: null, rule: { pattern: "^German$", ignoreCase: true, fields: ["app"], priority: 10 } }
  ];
  const manual: ActivityWatchRecord = { ...event(0, 60, "german", "german"), manualCategory: ["Study"] };
  const stats = buildActivityStatistics([manual], categories, period, false, false);
  expect(stats.categoriesById.get(JSON.stringify(["Study", "German"]))?.seconds).toBe(60);
  expect(stats.categoriesById.get(JSON.stringify(["Study"]))?.seconds).toBe(60);
});

it("lets a manual entry replace the exact interval it covers", () => {
  const categories: ActivityWatchCategory[] = [
    { path: ["Study"], color: null, rule: null },
    { path: ["Study", "German"], color: null, rule: null }
  ];
  const manual: ActivityWatchRecord = { ...event(0, 3600, "German", "German"), manualCategory: ["Study"] };
  const stats = buildActivityStatistics([
    event(0, 1800, "Reader", "A novel"),
    event(30, 1800, "Game", "Game"),
    event(60, 1800, "brave.exe", "Other page"),
    manual
  ], categories, period, false, false);

  expect(stats.categoriesById.get('["Study","German"]')?.seconds).toBe(3600);
  expect(stats.categoriesById.get('["Uncategorized"]')).toBeUndefined();
  expect(stats.categoriesById.get('["Web Browsing"]')?.seconds).toBe(1800);
  expect(stats.total).toBe(5400);
});

it("filters window title rankings by app while retaining app totals", () => {
  const stats = buildActivityStatistics([
    event(0, 120, "Reader", "A novel"),
    event(3, 60, "Another reader", "Another novel"),
    event(5, 30, "Game", "Game")
  ], rules, period, true, true);
  const reading = stats.categoriesById.get('["Reading"]')!;
  const allReading = rankActivity(stats, [reading]);
  expect(rankActivity(stats, [reading], "Reader")).toEqual({
    apps: allReading.apps,
    titles: [{ label: "A novel", app: "Reader", seconds: 120 }]
  });
  expect(rankActivity(stats, [reading], "Game")).toEqual(allReading);
});

it("assigns the primary colors by usage rather than by the first event", () => {
  const names = ["Study", "AI", "Programming", "Utilities"];
  const categories = names.map(name => ({
    path: [name], color: "#aaa", rule: { pattern: `^${name}$`, ignoreCase: false, fields: ["app"], priority: 10 }
  }));
  const stats = buildActivityStatistics([
    event(0, 5, "Utilities", null),
    event(1, 20, "Programming", null),
    event(2, 40, "Study", null),
    event(3, 30, "AI", null)
  ], categories, period, true, false);

  expect(stats.categories.map(category => category.path[0])).toEqual(names);
  expect(stats.categories.slice(0, 3).map(category => category.color)).toEqual([
    PALETTE.red.fill, PALETTE.green.fill, PALETTE.blue.fill
  ]);
});

it("gives every child its own color and preserves named color overrides", () => {
  const categories: ActivityWatchCategory[] = [
    ...rules,
    { path: ["Video, Social & Communication"], color: "#fff", rule: { pattern: "^Video$", ignoreCase: false, fields: ["app"], priority: 10 } },
    { path: ["Shows"], color: "#fff", rule: { pattern: "^Shows$", ignoreCase: false, fields: ["app"], priority: 10 } },
    { path: ["Shows", "Sample Show"], color: null, rule: { pattern: "^Sample Show$", ignoreCase: false, fields: ["app"], priority: 20 } }
  ];
  const stats = buildActivityStatistics([
    event(0, 30, "Spotify", null),
    event(0.5, 5, "SampleReader", null),
    event(1, 25, "Reader", "Novel"),
    event(2, 20, "Sample Battle", null),
    event(3, 15, "Video", null),
    event(4, 10, "Shows", null),
    event(5, 40, "Sample Show", null),
  ], categories, period, true, false);
  const color = (name: string) => stats.categoriesById.get(JSON.stringify([name]))?.color;
  expect(color("Reading")).toEqual(PALETTE.blue.fill);
  expect(color("Video, Social & Communication")).toEqual(PALETTE.red.fill);
  expect(color("Games")).toEqual(PALETTE.orange.fill);
  expect(color("Shows")).toEqual(PALETTE.green.fill);
  const reading = stats.categoriesById.get('["Reading"]')!;
  expect(reading.children[0].color).not.toEqual(reading.color);
  expect(reading.children[1].color).not.toEqual(reading.color);
  expect(reading.children[0].color).not.toEqual(reading.children[1].color);
  expect(stats.categoriesById.get('["Shows","Sample Show"]')?.color).toEqual([120, 252, 241]);
});

it("clips overlapping foreground events per device and splits time at hourly boundaries", () => {
  const stats = buildActivityStatistics([
    event(58, 360, "Reader", "Novel"),
    event(59, 180, "Game", "Game"),
    event(59, 180, "Game", null, "phone"),
  ], rules, period, true, false);
  const reading = stats.categoriesById.get(JSON.stringify(["Reading"]))!;
  const games = stats.categoriesById.get(JSON.stringify(["Games"]))!;
  expect(stats.total).toBe(540);
  expect(stats.periods).toHaveLength(24);
  expect(reading.seconds).toBe(180);
  expect(games.seconds).toBe(360);
  expect(stats.periods[0].totals.get(reading.id)).toBe(60);
  expect(stats.periods[0].totals.get(games.id)).toBe(120);
  expect(stats.periods[1].totals.get(reading.id)).toBe(120);
  expect(stats.periods[1].totals.get(games.id)).toBe(240);
  expect(rankActivity(stats).titles).toEqual([]);
});

it("limits subcategory timeline bins and rankings to that branch", () => {
  const additionalRules: ActivityWatchCategory[] = [
    ...rules,
    { path: ["Reading", "Documents"], color: "#f96", rule: { pattern: "Manual", ignoreCase: false, fields: ["title"], priority: 20 } }
  ];
  const stats = buildActivityStatistics([
    event(0, 60, "Reader", "Novel"),
    event(1, 90, "PDF viewer", "Manual"),
    event(3, 120, "Another reader", "Untitled", "phone"),
    event(5, 30, "Game", "Game")
  ], additionalRules, period, true, true);
  const reading = stats.categoriesById.get(JSON.stringify(["Reading"]))!;
  const books = stats.categoriesById.get(JSON.stringify(["Reading", "Books"]))!;
  const uncategorized = stats.categoriesById.get(JSON.stringify(["Uncategorized"]))!;

  expect(stats.periods[0].totals.get(reading.id)).toBe(150);
  expect(stats.periods[0].totals.get(books.id)).toBe(60);
  expect(rankActivity(stats, [books]).titles).toEqual([{ app: "Reader", label: "Novel", seconds: 60 }]);
  expect(rankActivity(stats, [uncategorized]).apps).toEqual([{ label: "Another Reader", seconds: 120 }]);
  expect(rankActivity(stats, [books, uncategorized]).apps.map(row => row.label)).toEqual(["Another Reader", "Reader"]);
});

it("splits app time by category and hour using the same foreground intervals as app rankings", () => {
  const video = ["Video, Social & Communication"];
  const stats = buildActivityStatistics([
    event(58, 180, "Brave", "Watch"),
    event(59, 120, "SampleVideoApp", "Watch", "phone"),
    event(61, 120, "Brave", "Other page"),
    event(65, 30, "SampleVideoApp", "Watch", "phone")
  ], [{ path: video, color: null, rule: { pattern: "^Watch$", ignoreCase: false, fields: ["title"], priority: 10 } }],
  period, true, false);
  const category = stats.categoriesById.get(JSON.stringify(video))!;
  const browsing = stats.categoriesById.get('["Web Browsing"]')!;

  expect(stats.periods[0].applicationTotals.get(category.id)).toEqual(new Map([["Brave", 120], ["SampleVideoApp", 60]]));
  expect(stats.periods[1].applicationTotals.get(category.id)).toEqual(new Map([["Brave", 60], ["SampleVideoApp", 90]]));
  expect(stats.periods[1].applicationTotals.get(browsing.id)).toEqual(new Map([["Brave", 120]]));
  expect(rankActivity(stats, [category]).apps).toEqual([{ label: "Brave", seconds: 180 }, { label: "SampleVideoApp", seconds: 150 }]);
});

it("keeps directly assigned activity separate from child totals in the breakdown", () => {
  const categories: ActivityWatchCategory[] = [
    ...rules,
    { path: ["Reading"], color: null, rule: { pattern: "^Library$", ignoreCase: false, fields: ["app"], priority: 10 } }
  ];
  const stats = buildActivityStatistics([
    event(58, 90, "Reader", "Novel"),
    event(59.5, 90, "Library", null)
  ], categories, period, true, false);
  const reading = stats.categoriesById.get('["Reading"]')!;

  expect(reading.seconds).toBe(180);
  expect(reading.children[0].seconds).toBe(90);
  expect(directCategoryTime(reading)).toBe(90);
  expect(directCategoryColor(reading)).not.toEqual(reading.children[0].color);
  expect(stats.periods.slice(0, 2).map(bin => directCategoryTime(reading, bin.totals))).toEqual([30, 60]);
});

it("groups game variants and keeps specific activities ahead of generic web browsing", () => {
  const stats = buildActivityStatistics([
    event(0, 30, "SampleGame_EAC.exe", "Sample Game"),
    event(1, 30, "sampleshooter.exe", "Sample Shooter"),
    event(2, 30, "SampleBattleClient-Win64-Shipping.exe", "Sample Battle"),
    event(3, 30, "SAMPLESURVIVAL.exe", "SAMPLE SURVIVAL (64-bit Development PCD3D_SM6)"),
    event(3.5, 30, "Sample Blocks.exe", "Sample Blocks"),
    event(4, 30, "brave.exe", "Example Book – Year 3, Volume 1 - Brave"),
    event(5, 30, "brave.exe", "Some web page"),
    event(6, 30, "com.android.chrome", null, "phone"),
    event(7, 30, "com.google.android.googlequicksearchbox", null, "phone"),
    event(8, 30, "SampleReader", null, "phone"),
  ], [], period, true, false);
  const category = (path: string[]) => stats.categoriesById.get(JSON.stringify(path))!;
  expect(category(["Games"]).children.map(row => row.path.at(-1))).toEqual(["Sample Game", "Sample Shooter", "Sample Battle", "SAMPLE SURVIVAL", "Sample Blocks"]);
  expect(category(["Games", "Sample Game"]).color).toEqual(PALETTE.red.fill);
  expect(category(["Games", "Sample Shooter"]).color).toEqual([249, 197, 76]);
  expect(category(["Games", "Sample Battle"]).color).toEqual([52, 197, 155]);
  expect(category(["Games", "SAMPLE SURVIVAL"]).color).toEqual([165, 108, 72]);
  expect(category(["Games", "Sample Blocks"]).color).toEqual([121, 205, 58]);
  expect(category(["Reading", "Example Book"]).seconds).toBe(30);
  expect(category(["Web Browsing", "Sample Books"]).seconds).toBe(30);
  expect(category(["Reading", "Sample sites"])).toBeUndefined();
  expect(category(["Web Browsing"]).seconds).toBe(120);
  expect(rankActivity(stats).titles).toEqual([]);
});

it("groups Example Reader chapters by volume across browsers while preserving app filters", () => {
  const tabBucket = "aw-watcher-web-brave_pc";
  const bucket = (id: string, type: string) =>
    ({ id, type, hostname: "pc", device: "computer" as const, lastUpdated: null, eventCount: 0, error: null });
  const onSite = "example-reader.test";
  const context = {
    buckets: [bucket("computer", "currentwindow"), bucket(tabBucket, "web.tab.current")],
    tabs: [
      { timestamp: new Date(+start + 120_000).toISOString(), duration: 60, bucketId: tabBucket,
        title: null, browser: null, site: onSite, page: `${onSite}/y3v5/ch2` },
      { timestamp: new Date(+start + 180_000).toISOString(), duration: 60, bucketId: tabBucket,
        title: "SignIn | Example Reader", browser: null, site: onSite, page: `${onSite}/signin` },
      { timestamp: new Date(+start + 240_000).toISOString(), duration: 60, bucketId: tabBucket,
        title: "Example Book Year 3 Volume 5 - Google Search", browser: null, site: "google.com", page: "google.com/search" }
    ]
  };
  const stats = buildActivityStatistics([
    event(0, 60, "brave.exe", "Chapter 1 | Year 3 Volume 5 | Example Reader - Brave"),
    event(1, 60, "brave.exe", "Prologue | Year 3 Volume 5 | Example Reader - Brave"),
    event(2, 60, "brave.exe", "Continue reading - Brave"),
    event(3, 60, "brave.exe", "SignIn | Example Reader - Brave"),
    event(4, 60, "brave.exe", "Example Book Year 3 Volume 5 - Google Search - Brave"),
    event(5, 60, "brave.exe", "Example Reader Translations - Brave"),
    event(6, 90, "com.android.chrome", "Epilogue | Year 3 Volume 5 | Example Reader", "phone"),
    event(8, 20, "brave.exe", "Chapter 1 | Year 2 Volume 12.5 | Example Reader - Brave")
  ], [], period, true, true, context);

  const examplebook = stats.categoriesById.get('["Reading","Example Book"]')!;
  const browsing = stats.categoriesById.get('["Web Browsing"]')!;
  expect(examplebook.seconds).toBe(290);
  expect(browsing.seconds).toBe(180);
  const volume = "Example Book: Year 3 Volume 5";
  const otherVolume = "Example Book: Year 2 Volume 12.5";
  expect(rankActivity(stats, [examplebook]).titles).toEqual([
    { label: volume, seconds: 270 },
    { label: otherVolume, app: "Brave", seconds: 20 }
  ]);
  expect(rankActivity(stats, [examplebook], "Brave").titles).toEqual([
    { label: volume, app: "Brave", seconds: 180 },
    { label: otherVolume, app: "Brave", seconds: 20 }
  ]);
  expect(rankActivity(stats, [examplebook], "Google Chrome").titles).toEqual([
    { label: volume, app: "Google Chrome", seconds: 90 }
  ]);
});

it("counts untitled phone Example Reader visits and prefers captured chapter titles where available", () => {
  const tabBucket = "aw-watcher-android-web-synced-from-samsung";
  const titleBucket = "aw-watcher-example-reader-android_abc-synced-from-samsung";
  const bucket = (id: string, type: string, hostname = "samsung") =>
    ({ id, type, hostname, device: "phone" as const, lastUpdated: null, eventCount: 0, error: null });
  const chrome = "com.android.chrome";
  const site = "example-reader.test";
  const chapter = "Chapter 1 | Year 3 Volume 5 | Example Reader";
  const tab = (second: number, duration: number, bucketId: string, page: string, title: string | null = null) =>
    ({ timestamp: new Date(+start + second * 1000).toISOString(), duration, bucketId, browser: chrome,
      site: page.split("/")[0], page, title });
  const context = {
    buckets: [bucket("phone", "currentwindow"), bucket(tabBucket, "web.tab.current"),
      bucket(titleBucket, "web.tab.current"), bucket("other-phone", "web.tab.current", "other")],
    tabs: [
      tab(0, 20, tabBucket, site),
      tab(25, 10, tabBucket, site),
      tab(24, 8, titleBucket, site, chapter),
      tab(35, 10, tabBucket, `${site}/signin`),
      tab(45, 10, tabBucket, "example.com"),
      tab(45, 10, "other-phone", site, chapter)
    ]
  };
  const stats = buildActivityStatistics([event(0, 60, chrome, null, "phone")], [], period, true, true, context);
  const examplebook = stats.categoriesById.get('["Reading","Example Book"]')!;
  expect(stats.total).toBe(60);
  expect(examplebook.seconds).toBe(31);
  expect(stats.categoriesById.get('["Web Browsing"]')?.seconds).toBe(29);
  expect(rankActivity(stats, [examplebook]).titles).toEqual([
    { label: "Example Reader · page title unavailable", app: "Google Chrome", seconds: 23 },
    { label: "Example Book: Year 3 Volume 5", app: "Google Chrome", seconds: 8 }
  ]);
});

it("attributes Spotify on both devices and matching browser time to one app with a full title breakdown", () => {
  const bucket = (id: string, type: string) =>
    ({ id, type, hostname: "pc", device: "computer" as const, lastUpdated: null, eventCount: 0, error: null });
  const tabs = [{ timestamp: new Date(+start + 120000).toISOString(), duration: 40, bucketId: "aw-watcher-web-brave_pc",
    title: "A song from the web player", browser: null, site: "open.spotify.com", page: "open.spotify.com/track/test" }];
  const events = [
    event(0, 32, "Spotify.exe", "Spotify Premium"),
    event(1, 20, "com.spotify.music", null, "phone"),
    event(2, 30, "brave.exe", "A song from the web player - Brave"),
    event(2.5, 30, "brave.exe", "Other page - Brave")
  ];
  const context = { buckets: [bucket("computer", "currentwindow"), bucket("aw-watcher-web-brave_pc", "web.tab.current")], tabs };
  const stats = buildActivityStatistics(events, [], period, true, true, context);
  const music = stats.categoriesById.get('["Music"]')!;
  expect(stats.total).toBe(112);
  expect(music.seconds).toBe(82);
  expect(rankActivity(stats, [music])).toEqual({
    apps: [{ label: "Spotify", seconds: 82 }],
    titles: [
      { label: "Spotify Premium · no track title", app: "Spotify", seconds: 32 },
      { label: "A song from the web player", app: "Spotify", seconds: 30 },
      { label: "No window title recorded", app: "Spotify", seconds: 20, unrecordedTitle: true }
    ]
  });
  const hidden = buildActivityStatistics(events, [], period, true, false, context);
  expect(hidden.categoriesById.get(music.id)?.seconds).toBe(82);
  expect(rankActivity(hidden).titles).toEqual([]);
});

it("combines technical title variants without removing meaningful title details", () => {
  const stats = buildActivityStatistics([
    event(0, 60, "SampleGame.exe", "Sample Game (64-bit, DX11, Cooked)"),
    event(1, 60, "SampleGame.exe", "Sample Game, 64-bit DX11 cooked"),
    event(2, 60, "brave.exe", "Episode 2 - A new start (Director’s cut) - Brave"),
    event(3, 60, "brave.exe", "Shader Programming (OpenGL)"),
  ], [], period, true, true);
  expect(rankActivity(stats).titles).toEqual([
    { label: "Sample Game", app: "Sample Game", seconds: 120 },
    { label: "Episode 2 - A new start (Director’s cut)", app: "Brave", seconds: 60 },
    { label: "Shader Programming (OpenGL)", app: "Brave", seconds: 60 },
  ]);
});
