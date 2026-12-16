import type { ActivityTitleCleanupConfig, ActivityWatchCategory, ActivityWatchRecord, ActivityWatchSnapshot, ActivityWatchTab } from "../shared/desktop-api";
import { classifyActivity, compileActivityCategories, type CompiledActivityCategoryRule } from "./activity-categories";
import { appLabel } from "./app-label";
import { browserOf, createBrowserTabMatcher, splitActivitySpan } from "./browser-activity";
import { titleGroupLabel } from "./activity-title-groups";
import { indexPhonePdfs } from "./pdf-reading";
import { PALETTE, type Rgb } from "./components/dither-kit/palette";

const UNCATEGORIZED_COLOR: Rgb = [174, 179, 189];
// Siblings are ranked by usage: the first four get red, blue, green, and yellow in that order.
// Later categories fall back to the remaining distinct hues.
const PREFERRED_COLORS: Rgb[] = [
  PALETTE.red.fill, PALETTE.blue.fill, PALETTE.green.fill, [248, 229, 46], PALETTE.orange.fill,
  [146, 101, 240], [0, 220, 219], [230, 102, 176], [176, 136, 102], [164, 233, 95]
];
// Subcategories get their own hue instead of a tint of the parent. Drilling into a parent used to
// paint every child the same hue because the candidates were limited to the parent's color family.
const CHILD_COLORS: Rgb[] = [
  ...PREFERRED_COLORS,
  ...[0, 40, 80, 120, 160, 200, 240, 280, 320].flatMap(hue =>
    [0.58, 0.66, 0.74].flatMap(lightness => [0.6, 0.72].map(saturation => hslColor(hue, saturation, lightness))))
];
const CHANNELS = [48, 80, 112, 144, 176, 208, 240];
const ADDITIONAL_COLORS: Rgb[] = CHANNELS.flatMap(red => CHANNELS.flatMap(green =>
  CHANNELS.map((blue): Rgb => [red, green, blue])
)).filter(color => Math.max(...color) >= 144 && Math.max(...color) - Math.min(...color) >= 80);
const dayLabel = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const hourLabel = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", timeZone: "UTC" });

export interface CategoryTotal {
  id: string;
  path: string[];
  color: Rgb;
  seconds: number;
  children: CategoryTotal[];
}

interface TimelinePeriod {
  start: number;
  end: number;
  label: string;
  totals: Map<string, number>;
  applicationTotals: Map<string, Map<string, number>>;
}

interface Rank {
  label: string;
  seconds: number;
  app?: string;
  unrecordedTitle?: true;
}

interface CategoryRanks {
  path: string[];
  apps: Map<string, Rank>;
  titles: Map<string, Rank>;
}

export interface ActivityStatistics {
  total: number;
  categories: CategoryTotal[];
  categoriesById: Map<string, CategoryTotal>;
  periods: TimelinePeriod[];
  ranks: CategoryRanks[];
  unsupportedRules: number;
}

export function buildActivityStatistics(
  events: ActivityWatchRecord[],
  categories: ActivityWatchCategory[],
  period: { start: Date; end: Date },
  hourly: boolean,
  showTitles: boolean,
  context?: Pick<ActivityWatchSnapshot, "buckets" | "tabs" | "pdfs">,
  configuredRules: CompiledActivityCategoryRule[] = [],
  colorOverrides: Record<string, string> = {},
  titleCategories: readonly string[][] = [],
  titleCleanup?: ActivityTitleCleanupConfig
): ActivityStatistics {
  const { rules, unsupported } = compileActivityCategories(categories);
  const categoryPaths = new Map(categories.map(category => [
    JSON.stringify(category.path.map(part => part.toLowerCase())),
    category.path
  ]));
  const activityWatchColors = new Map<string, Rgb>();
  for (const category of categories) {
    const color = parseHexColor(category.color);
    if (color) activityWatchColors.set(JSON.stringify(category.path), color);
  }
  const localColors = new Map<string, Rgb>();
  for (const [path, value] of Object.entries(colorOverrides)) {
    const color = parseHexColor(value);
    const parts = path.split(">").map(part => part.trim()).filter(Boolean);
    if (color && parts.length) localColors.set(JSON.stringify(parts), color);
  }
  // A manual activity named after a direct child category belongs in that child,
  // e.g. "Writing" logged under Work should count as Work > Writing.
  function resolveManualCategory(path: string[], activity: string): string[] {
    const key = JSON.stringify([...path.map(part => part.toLowerCase()), activity.trim().toLowerCase()]);
    return categoryPaths.get(key) ?? path;
  }
  const periods = buildTimelinePeriods(period, hourly);
  const categoriesById = new Map<string, CategoryTotal>();
  const roots: CategoryTotal[] = [];
  const ranks = new Map<string, CategoryRanks>();
  const classified = new Map<string, ReturnType<typeof classifyActivity>>();
  const matchTabs = context?.tabs.length ? createBrowserTabMatcher(events, context.tabs, context.buckets) : undefined;
  const matchPdfs = indexPhonePdfs(context?.pdfs ?? []);
  const titleLabels = new Map<string, string>();
  let total = 0;

  function titleCategoryFor(path: string[]): string[] | undefined {
    let match: string[] | undefined;
    for (const category of titleCategories) {
      if (category.length > path.length || (match && category.length <= match.length)) continue;
      if (category.every((part, index) => part.toLowerCase() === path[index].toLowerCase())) match = category;
    }
    return match;
  }

  function applyTitleCategory(path: string[], title: string | null, tab: ActivityWatchTab | undefined): string[] {
    const category = titleCategoryFor(path);
    if (!category) return path;
    const label = titleGroupLabel(title || tab?.title, titleCleanup);
    if (!label) return path;
    const prefix = path.slice(0, category.length);
    const key = `${JSON.stringify(prefix)}\u0000${normalizeTitleKey(label)}`;
    const canonical = titleLabels.get(key);
    if (canonical) return [...prefix, canonical];
    titleLabels.set(key, label);
    return [...prefix, label];
  }

  function getCategory(path: string[]): CategoryTotal {
    const id = JSON.stringify(path);
    const existing = categoriesById.get(id);
    if (existing) return existing;
    const parent = path.length > 1 ? getCategory(path.slice(0, -1)) : undefined;
    const node: CategoryTotal = { id, path, color: PALETTE.grey.fill, seconds: 0, children: [] };
    categoriesById.set(id, node);
    (parent?.children ?? roots).push(node);
    return node;
  }

  function addActivity(
    info: {
      event: ActivityWatchRecord;
      app: string;
      title: string | null;
      browser: string | undefined;
      tab: ActivityWatchTab | undefined;
      filename: string | undefined;
    },
    start: number,
    end: number
  ): void {
    const seconds = (end - start) / 1000;
    if (seconds <= 0) return;
    total += seconds;
    const { event, app: rawApp, title, browser, tab, filename } = info;
    const matchKey = JSON.stringify([event.device, event.app, event.title, event.manualCategory, tab?.site, tab?.page, tab?.title, tab?.pdfFilename, filename]);
    let classification = classified.get(matchKey);
    if (!classification) {
      const base = event.manualCategory?.length
        ? { app: rawApp, path: resolveManualCategory(event.manualCategory, rawApp) }
        : classifyActivity({ event, app: rawApp, title, browser, tab, filename }, rules, configuredRules);
      classification = { app: base.app, path: applyTitleCategory(base.path, title, tab) };
      classified.set(matchKey, classification);
    }
    const { app, path } = classification;

    const ancestors = path.map((_, index) => getCategory(path.slice(0, index + 1)));
    const leaf = ancestors.at(-1)!;
    for (const category of ancestors) category.seconds += seconds;

    if (periods.length) {
      for (let index = 0; index < periods.length && periods[index].start < end; index++) {
        const bin = periods[index];
        if (bin.end <= start) continue;
        const overlap = Math.min(end, bin.end) - Math.max(start, bin.start);
        if (overlap <= 0) continue;
        const secondsInBin = overlap / 1000;
        for (const category of ancestors) {
          bin.totals.set(category.id, (bin.totals.get(category.id) ?? 0) + secondsInBin);
        }
        let byApp = bin.applicationTotals.get(leaf.id);
        if (!byApp) {
          byApp = new Map();
          bin.applicationTotals.set(leaf.id, byApp);
        }
        byApp.set(app, (byApp.get(app) ?? 0) + secondsInBin);
      }
    }

    let group = ranks.get(leaf.id);
    if (!group) {
      group = { path, apps: new Map(), titles: new Map() };
      ranks.set(leaf.id, group);
    }
    addRank(group.apps, app, { label: app, seconds });
    if (showTitles) {
      const windowTitle = title ? windowTitleLabel(title, app) : null;
      const recorded = filename ?? windowTitle ?? tab?.title ?? tab?.pdfFilename;
      const label = recorded ?? "No window title recorded";
      const unrecordedTitle = !recorded;
      addRank(group.titles, JSON.stringify([app, label, unrecordedTitle]), {
        label, app, seconds, ...(unrecordedTitle ? { unrecordedTitle: true } : {})
      });
    }
  }

  for (const device of ["computer", "phone"] as const) {
    const deviceEvents = events.filter(event => event.device === device);
    const recordedEvents = deviceEvents.filter(event => !event.manualCategory?.length);
    const manualEvents = deviceEvents.filter(event => event.manualCategory?.length);
    const manualIntervals = mergeRanges(manualEvents.map(event => {
      const start = Date.parse(event.timestamp);
      return { start, end: start + event.duration * 1000 };
    }));
    for (const segment of activitySegments(recordedEvents, period, matchTabs, matchPdfs)) {
      for (const [start, end] of subtractRanges(segment.start, segment.end, manualIntervals)) {
        addActivity(segment, start, end);
      }
    }
    // A manual entry owns its exact interval: it replaces whatever was recorded there instead of
    // shaving time off another category.
    for (const event of manualEvents) {
      const start = Date.parse(event.timestamp);
      const from = Math.max(start, +period.start);
      const to = Math.min(start + event.duration * 1000, +period.end);
      if (to <= from) continue;
      addActivity({ event, app: event.app ?? "", title: event.title, browser: undefined, tab: undefined, filename: undefined }, from, to);
    }
  }

  roots.sort(byTime);
  for (const category of categoriesById.values()) category.children.sort(byTime);
  assignCategoryColors(roots, categoriesById, activityWatchColors, localColors);
  return {
    total,
    categories: roots,
    categoriesById,
    periods,
    ranks: [...ranks.values()],
    unsupportedRules: unsupported
  };
}

function normalizeTitleKey(title: string): string {
  return title.normalize("NFC").toLocaleLowerCase()
    .replace(/[’‘]/g, "'").replace(/[“”]/g, "\"")
    .replace(/\s+/g, " ").trim();
}

function windowTitleLabel(title: string, app: string): string {
  const comparable = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const suffix = /^(.*)\s+[-–—|]\s+(.+)$/u.exec(title);
  const label = suffix && comparable(suffix[2]) === comparable(app)
    ? suffix[1].trim()
    : title;
  const build = /^(.+?)(?:\s+\(([^()]*)\)|,\s+([^()]+))$/u.exec(label);
  const details = build?.[2] ?? build?.[3];
  if (!build || !details) return label;
  if (comparable(build[1]) !== comparable(app)) return label;
  const buildFlag = /^(?:32-bit|64-bit|x86|x64|win32|win64|dx\d+|vulkan|opengl|cooked|shipping|release|debug|development|pcd3d_sm\d+)$/i;
  return details.trim().split(/[\s,]+/).every(flag => buildFlag.test(flag)) ? build[1].trim() : label;
}

export function rankActivity(statistics: ActivityStatistics, selected: readonly CategoryTotal[] = [], selectedApp?: string | null): {
  apps: Rank[];
  titles: Rank[];
} {
  const apps = new Map<string, Rank>();
  const titles = new Map<string, Rank>();
  const groups = selected.length ? statistics.ranks.filter(group =>
    selected.some(category => category.path.every((part, index) => part === group.path[index]))) : statistics.ranks;
  for (const group of groups) {
    for (const [key, value] of group.apps) addRank(apps, key, value);
  }
  const app = selectedApp && apps.has(selectedApp) ? selectedApp : null;
  for (const group of groups) {
    for (const [key, value] of group.titles) {
      if (app && value.app !== app) continue;
      const rankKey = key;
      const existing = titles.get(rankKey);
      if (existing && existing.app !== value.app) delete existing.app;
      addRank(titles, rankKey, value);
    }
  }
  return { apps: [...apps.values()].sort(byTime), titles: [...titles.values()].sort(byTime) };
}

export function directCategoryTime(category: CategoryTotal, totals?: ReadonlyMap<string, number>): number {
  const time = (node: CategoryTotal) => totals ? totals.get(node.id) ?? 0 : node.seconds;
  const remainder = time(category) - category.children.reduce((sum, child) => sum + time(child), 0);
  // Parent and child totals accumulate independently, so subtraction can leave rounding noise.
  return remainder > 1e-6 ? remainder : 0;
}

export function directCategoryColor(category: CategoryTotal): Rgb {
  const colors = category.children.map(child => child.color);
  return colors.includes(category.color) ? distinctColor(colors, colorFamily(category.color)) : category.color;
}

export function applicationRankColors(categoryColor: Rgb, count: number): Rgb[] {
  const categoryKey = categoryColor.join(",");
  const colors = [categoryColor, ...PREFERRED_COLORS.filter(color => color.join(",") !== categoryKey)].slice(0, count);
  const taken = new Set(colors.map(color => color.join(",")));
  while (colors.length < count) {
    const next = distinctColor(colors, ADDITIONAL_COLORS, taken);
    colors.push(next);
    taken.add(next.join(","));
  }
  return colors;
}

function assignCategoryColors(
  roots: CategoryTotal[],
  categories: ReadonlyMap<string, CategoryTotal>,
  activityWatchColors: ReadonlyMap<string, Rgb>,
  localColors: ReadonlyMap<string, Rgb>
): void {
  const configured = (id: string) => localColors.get(id) ?? activityWatchColors.get(id);
  const used = [...activityWatchColors.entries(), ...localColors.entries()]
    .filter(([id]) => categories.has(id))
    .map(([, color]) => color);
  const usedKeys = new Set(used.map(color => color.join(",")));

  for (const root of roots) {
    const color = configured(root.id);
    if (color) root.color = color;
  }

  const uncategorized = roots.find(root => root.path[0] === "Uncategorized" && !configured(root.id));
  if (uncategorized) {
    uncategorized.color = UNCATEGORIZED_COLOR;
    used.push(UNCATEGORIZED_COLOR);
    usedKeys.add(UNCATEGORIZED_COLOR.join(","));
  }

  const preferred = PREFERRED_COLORS.filter(color => !usedKeys.has(color.join(","))).values();
  const otherRoots = roots.filter(root => !configured(root.id) && root !== uncategorized)
    .sort((left, right) => byTime(left, right) || left.id.localeCompare(right.id));
  for (const category of otherRoots) {
    category.color = preferred.next().value ?? distinctColor(used, ADDITIONAL_COLORS);
    used.push(category.color);
    usedKeys.add(category.color.join(","));
  }

  function colorChildren(parent: CategoryTotal): void {
    if (!parent.children.length) return;
    // Children are already sorted by usage. Local overrides keep their color; the rest take the
    // ranked palette in order, skipping any hue an override already used in this sibling group.
    const siblingColors: Rgb[] = [];
    const siblingKeys = new Set<string>();
    let rankedIndex = 0;
    for (const child of parent.children) {
      let color = localColors.get(child.id);
      if (!color) {
        while (rankedIndex < PREFERRED_COLORS.length) {
          const candidate = PREFERRED_COLORS[rankedIndex++];
          if (siblingKeys.has(candidate.join(","))) continue;
          color = candidate;
          break;
        }
        color ??= distinctColor(siblingColors, CHILD_COLORS);
      }
      child.color = color;
      siblingColors.push(color);
      siblingKeys.add(color.join(","));
    }
    for (const child of parent.children) colorChildren(child);
  }
  for (const root of roots) colorChildren(root);
}

function parseHexColor(value: string | null): Rgb | null {
  if (!value) return null;
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
  if (!match) return null;
  const hex = match[1].length === 3
    ? match[1].split("").map(part => part + part).join("")
    : match[1];
  return [
    Number.parseInt(hex.slice(0, 2), 16),
    Number.parseInt(hex.slice(2, 4), 16),
    Number.parseInt(hex.slice(4, 6), 16)
  ];
}

function colorFamily([red, green, blue]: Rgb): Rgb[] {
  const max = Math.max(red, green, blue);
  const spread = max - Math.min(red, green, blue);
  const hue = spread === 0 ? 0 : 60 * (max === red ? (green - blue) / spread
    : max === green ? 2 + (blue - red) / spread : 4 + (red - green) / spread);
  const hues = [-30, -20, -10, 0, 10, 20, 30].map(offset => hue + offset);
  const saturations = spread < 40 ? [0, 0.12, 0.25] : [0.64, 0.8, 0.96];
  return hues.flatMap(hue => saturations.flatMap(saturation =>
    [0.43, 0.49, 0.55, 0.61, 0.67, 0.73].map(lightness => hslColor(hue, saturation, lightness))
  ));
}

function hslColor(hue: number, saturation: number, lightness: number): Rgb {
  const amplitude = saturation * Math.min(lightness, 1 - lightness);
  function channel(offset: number): number {
    const phase = (offset + hue / 30 + 12) % 12;
    const wave = Math.max(-1, Math.min(phase - 3, 9 - phase, 1));
    return Math.round(255 * (lightness - amplitude * wave));
  }
  return [channel(0), channel(8), channel(4)];
}

function distinctColor(used: Rgb[], candidates: Rgb[], taken = new Set(used.map(color => color.join(",")))): Rgb {
  let best: Rgb | undefined;
  let bestDistance = 0;
  for (const color of candidates) {
    if (taken.has(color.join(","))) continue;
    let distance = Infinity;
    for (const other of used) {
      const gap = (color[0] - other[0]) ** 2 + (color[1] - other[1]) ** 2 + (color[2] - other[2]) ** 2;
      distance = Math.min(distance, gap);
      if (distance <= bestDistance) break;
    }
    if (distance <= bestDistance) continue;
    best = color;
    bestDistance = distance;
  }
  if (best) return best;

  // Keep swatches unique even if a custom rule set exhausts the chart palette.
  for (let index = 0; index < 0x1000000; index++) {
    const color: Rgb = [index & 255, (index >> 8) & 255, 240 ^ (index >> 16)];
    if (!taken.has(color.join(","))) return color;
  }
  return PALETTE.grey.fill;
}

function addRank(ranks: Map<string, Rank>, key: string, row: Rank): void {
  const existing = ranks.get(key);
  if (existing) existing.seconds += row.seconds;
  else ranks.set(key, { ...row });
}

function byTime(left: { seconds: number }, right: { seconds: number }): number {
  return right.seconds - left.seconds;
}

interface TimeRange {
  start: number;
  end: number;
}

function mergeRanges(ranges: TimeRange[]): TimeRange[] {
  const sorted = ranges.filter(range => range.end > range.start).sort((left, right) => left.start - right.start);
  const merged: TimeRange[] = [];
  for (const range of sorted) {
    const last = merged.at(-1);
    if (last && range.start <= last.end) last.end = Math.max(last.end, range.end);
    else merged.push({ ...range });
  }
  return merged;
}

function subtractRanges(start: number, end: number, ranges: TimeRange[]): Array<[number, number]> {
  const parts: Array<[number, number]> = [];
  let cursor = start;
  for (const range of ranges) {
    if (range.end <= cursor) continue;
    if (range.start >= end) break;
    if (range.start > cursor) parts.push([cursor, Math.min(range.start, end)]);
    cursor = Math.max(cursor, range.end);
    if (cursor >= end) break;
  }
  if (cursor < end) parts.push([cursor, end]);
  return parts;
}

function buildTimelinePeriods(period: { start: Date; end: Date }, hourly: boolean): TimelinePeriod[] {
  if (hourly) {
    // Keep one slot per clock hour. Across DST, an absent hour is empty and a repeated hour is combined.
    const boundaries = Array.from({ length: 25 }, (_, hour) => new Date(period.start).setHours(hour, 0, 0, 0));
    return boundaries.slice(0, 24).map((start, hour) => ({
      start: Math.max(start, +period.start),
      end: Math.min(boundaries[hour + 1], +period.end),
      label: hourLabel.format(Date.UTC(2000, 0, 1, hour)),
      totals: new Map<string, number>(),
      applicationTotals: new Map<string, Map<string, number>>()
    }));
  }
  const boundaries = [+period.start];
  const date = new Date(period.start);
  date.setDate(date.getDate() + 1);
  date.setHours(0, 0, 0, 0);
  while (date < period.end) {
    boundaries.push(+date);
    date.setDate(date.getDate() + 1);
    date.setHours(0, 0, 0, 0);
  }
  const stride = Math.max(1, Math.ceil(boundaries.length / 31));
  const periods = [];
  for (let index = 0; index < boundaries.length; index += stride) {
    const start = boundaries[index];
    const end = boundaries[index + stride] ?? +period.end;
    if (start >= end) break;
    const label = dayLabel.format(start);
    const last = Math.min(boundaries.length - 1, index + stride - 1);
    periods.push({
      start, end,
      label: last === index ? label : `${label} – ${dayLabel.format(boundaries[last])}`,
      totals: new Map<string, number>(),
      applicationTotals: new Map<string, Map<string, number>>()
    });
  }
  return periods;
}

function* activitySegments(
  events: ActivityWatchRecord[],
  period: { start: Date; end: Date },
  matchTabs: ReturnType<typeof createBrowserTabMatcher> | undefined,
  matchPdfs: ReturnType<typeof indexPhonePdfs>
) {
  for (const event of events) {
    if (!event.manualCategory?.length) continue;
    const timestamp = Date.parse(event.timestamp);
    const start = Math.max(timestamp, +period.start);
    const end = Math.min(timestamp + event.duration * 1000, +period.end);
    if (end > start) {
      yield {
        event, start, end, app: appLabel(event.app), title: event.title,
        browser: undefined, tab: undefined, filename: undefined
      };
    }
  }

  const trackedEvents = events.filter(event => !event.manualCategory?.length);
  const applications = new Map<string | null, { app: string; browser: string | undefined }>();
  for (const segment of foregroundSegments(trackedEvents, +period.start, +period.end)) {
    const { event, start, end } = segment;
    let application = applications.get(event.app);
    if (!application) {
      application = { app: appLabel(event.app), browser: browserOf(event.app ?? "") };
      applications.set(event.app, application);
    }
    const { app, browser } = application;
    const title = event.title && windowTitleLabel(event.title, app);
    const info = { ...segment, app, title, browser, tab: undefined, filename: undefined };
    // Phone PDFs are matched by time; any reader app can be the foreground app.
    const pdfs = event.device === "phone" ? matchPdfs(start, end) : [];
    if (pdfs.length) {
      for (const part of splitActivitySpan(start, end, pdfs)) {
        yield { ...info, start: part.start, end: part.end, filename: part.match?.filename };
      }
      continue;
    }
    const tabs = browser ? matchTabs?.(event, start, end) : undefined;
    const compatibleTabs = tabs?.filter(tab => !title || !tab.title || sameTitle(title, tab));
    if (!compatibleTabs?.length) {
      yield info;
      continue;
    }
    for (const part of splitActivitySpan(start, end, compatibleTabs)) {
      yield { ...info, start: part.start, end: part.end, tab: part.match };
    }
  }
}

function sameTitle(title: string, tab: ActivityWatchTab): boolean {
  return title.normalize("NFC").trim().toLowerCase() === tab.title?.normalize("NFC").trim().toLowerCase();
}

/** Attribute overlaps on one device to its latest foreground event. */
function* foregroundSegments(events: ActivityWatchRecord[], periodStart: number, periodEnd: number) {
  const edges = events.flatMap(event => {
    const timestamp = Date.parse(event.timestamp);
    const start = Math.max(timestamp, periodStart);
    const end = Math.min(timestamp + event.duration * 1000, periodEnd);
    if (!(end > start)) return [];
    const span = { event, timestamp };
    return [{ time: start, starts: true, span }, { time: end, starts: false, span }];
  });
  edges.sort((left, right) => left.time - right.time || left.span.timestamp - right.span.timestamp);
  const active = new Set<(typeof edges)[number]["span"]>();
  const stack: (typeof edges)[number]["span"][] = [];
  let cursor = periodStart;
  for (const { time, starts, span } of edges) {
    const foreground = stack.at(-1);
    if (foreground && cursor < time) yield { event: foreground.event, start: cursor, end: time };
    if (starts) {
      active.add(span);
      stack.push(span);
    } else {
      active.delete(span);
      while (stack.length && !active.has(stack.at(-1)!)) stack.pop();
    }
    cursor = time;
  }
}
