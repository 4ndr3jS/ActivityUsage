import type { ActivityWatchCategory, ActivityWatchRecord, ActivityWatchTab } from "../shared/desktop-api";
import { isPdfReader } from "./pdf-reading";

const EXAMPLE_BOOK = ["Reading", "Example Book"];
const OTHER_READING = ["Reading", "Other reading"];
const DIGITAL_BOOKS = ["Study", "Digital Books & PDFs"];
const SAMPLE_BOOKS = ["Browsing", "Sample Books"];
const MUSIC = ["Music"];
const WEB = ["Web Browsing"];
const UNCATEGORIZED = ["Uncategorized"];

const EXAMPLE_BOOK_PATTERN = /^(?:examplebook[\s_+]+of[\s_+]+the[\s_+]+elite|examplebook)(?:[\s_.,:–—-]*(?:(?:year|y)[\s_]*\d+[\s_.,:–—-]*)?(?:volume|vol\.?|v|chapter|ch\.?)[\s_]*\d+(?:\.\d+)?(?:-dark)?)?(?:\.(?:pdf|epub))?$/i;
const EXAMPLE_READER_VOLUME_PAGE = /^example-reader\.test\/y(\d+)v(\d+(?:\.\d+)?)(?:\/|$)/i;
const EXAMPLE_READER_VOLUME_TITLE = /^(?:(?:chapter\s+\d+(?:\.\d+)?|prologue|epilogue|interlude|afterword)\s*\|\s*)?year\s+(\d+)\s+volume\s+(\d+(?:\.\d+)?)\s*\|\s*example reader$/i;
const SPOTIFY_SITE = /(?:^|\.)spotify\.com$/i;
const SPOTIFY_TITLE = /^(?:spotify(?:\s+premium|\s+free)?|open\.spotify\.com)$|^spotify\s*[-–—]\s*web player\b|\|\s*spotify$/i;
const SAMPLE_SITE = /(?:^|\.)(?:samplereader|samplelibrary)\.to$/i;
const GAME_NAMES = new Map([
  ["sample game", "Sample Game"],
  ["sample shooter", "Sample Shooter"],
  ["sample shooter", "Sample Shooter"],
  ["sample battle", "Sample Battle"],
  ["sample survival", "SAMPLE SURVIVAL"],
  ["sample blocks", "Sample Blocks"]
]);

export function compileActivityCategories(categories: ActivityWatchCategory[]) {
  const rules = [];
  let unsupported = 0;
  for (const { path, rule } of categories) {
    if (!rule) continue;
    try {
      const inlineCaseFlag = rule.pattern.startsWith("(?i)");
      const pattern = inlineCaseFlag ? rule.pattern.slice(4) : rule.pattern;
      rules.push({ path, rule, regex: new RegExp(pattern, rule.ignoreCase || inlineCaseFlag ? "im" : "m") });
    } catch {
      unsupported++;
    }
  }
  rules.sort((left, right) => right.rule.priority - left.rule.priority);
  return { rules, unsupported };
}

function statisticsCategoryPath(path: string[]): string[] {
  const game = GAME_NAMES.get(path[0].toLowerCase());
  if (game) return ["Games", game, ...path.slice(1)];
  return path[0] === "Browsing" ? [...WEB, ...path.slice(1)] : path;
}

function exampleReaderVolume(tab: ActivityWatchTab | undefined, titles: string[]): string | undefined {
  const pageMatch = EXAMPLE_READER_VOLUME_PAGE.exec(tab?.page ?? "");
  const match = pageMatch ?? ((!tab?.site || tab.site === "example-reader.test")
    ? titles.map(title => EXAMPLE_READER_VOLUME_TITLE.exec(title)).find(Boolean) : undefined);
  return match ? `${EXAMPLE_BOOK[1]}: Year ${match[1]} Volume ${match[2]}` : undefined;
}

export function classifyActivity(
  { event, app, title, browser, tab, filename }: {
    event: ActivityWatchRecord;
    app: string;
    title: string | null;
    browser: string | undefined;
    tab: ActivityWatchTab | undefined;
    filename: string | undefined;
  },
  rules: ReturnType<typeof compileActivityCategories>["rules"]
): { path: string[]; app: string; volumeTitle?: string } {
  const site = tab?.site ?? "";
  const titles = [title, tab?.title, tab?.pdfFilename, filename].filter((value): value is string => Boolean(value));
  if (app === "Spotify" || (browser && (site ? SPOTIFY_SITE.test(site) : titles.some(value => SPOTIFY_TITLE.test(value))))) {
    return { path: MUSIC, app: "Spotify" };
  }
  const appName = app.toLowerCase();
  const game = GAME_NAMES.get(appName) ??
    (appName === "samplesurvival" && /^sample\s+survival(?:\s+\(|$)/i.test(title ?? "") ? "SAMPLE SURVIVAL" : undefined);
  if (game) return { path: ["Games", game], app: game };

  const phoneFiles = event.device === "phone" && app === "My Files";
  const reader = isPdfReader(event.app);
  const volumeTitle = browser ? exampleReaderVolume(tab, titles) : undefined;
  // Android Chrome can report just the domain, with no path or page title.
  const exampleReaderPhone = event.device === "phone" && browser === "chrome" &&
    site === "example-reader.test" && tab?.page === site && !titles.length;
  if (volumeTitle || exampleReaderPhone || /(?:^|\.)examplebook.test$/i.test(site) ||
    ((browser || reader || phoneFiles || filename) && titles.some(value => EXAMPLE_BOOK_PATTERN.test(value)))) {
    return { path: EXAMPLE_BOOK, app, volumeTitle };
  }

  const fields: Record<string, (string | null | undefined)[]> = {
    app: [event.app],
    title: [event.title, title, tab?.title],
    url: [tab?.page, tab?.page && `https://${tab.page}`],
    "$domain": [tab?.site]
  };
  const matched = rules.find(({ rule, regex }) => rule.fields.some(field =>
    fields[field]?.some(value => value && regex.test(value))));
  const web = browser || app === "Google";

  // A specific series rule should beat the generic SampleReader/Comix site bucket.
  if (app === "SampleReader" || SAMPLE_SITE.test(site)) {
    if (!matched) {
      // The phone's SampleReader wrapper reports no page title, so the series is unknown.
      // Desktop pages always carry a title and fall back to the reading bucket.
      return { path: statisticsCategoryPath(event.device === "phone" && !titles.length ? SAMPLE_BOOKS : OTHER_READING), app };
    }
    const path = matched.path[0] === "Browsing" && !web
      ? ["Utilities", ...matched.path.slice(1)]
      : statisticsCategoryPath(matched.path);
    return { path, app };
  }
  if (filename || tab?.pdfFilename || ((browser || reader || phoneFiles) && /\.(?:pdf|epub)$/i.test(title ?? ""))) {
    return { path: DIGITAL_BOOKS, app };
  }

  if (matched) {
    // The legacy Browsing rule also covers desktop utilities.
    const path = matched.path[0] === "Browsing" && !web ? ["Utilities", ...matched.path.slice(1)] : statisticsCategoryPath(matched.path);
    return { path, app };
  }
  return { path: web ? WEB : UNCATEGORIZED, app };
}
