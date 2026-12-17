import type { ActivityTitleCleanupConfig } from "../shared/desktop-api";

const BROWSER_SUFFIX = /\s+[-–—|·•]\s+(?:Brave(?: Browser)?|Google Chrome|Mozilla Firefox|Firefox|Safari|Chromium|Microsoft[\u200b ]*Edge|Arc|Vivaldi|Opera)\s*$/iu;
const SITE_SUFFIX = /^(?:www\.)?[a-z0-9][a-z0-9-]*(?:\.[a-z]{2,24})+$/iu;
const PAGE_MARKER = /^(?:Search|Sign up|Login|Log in|Register|Settings|Community|Profile)\b/iu;
const PROFILE_LABEL = /^@?[\w.-]+\s+\(@[\w.-]+\)$/u;
const LANGUAGE_SUFFIX = /(?:\s*[-–—|·•]\s*|\s+)(?:English\s+)?(?:Sub(?:titles?)?|Dub(?:bed)?)(?:\s*(?:&|\/|and)\s*(?:Sub(?:titles?)?|Dub(?:bed)?))?(?:\s+Online Free)?(?:\s*&)?\s*$/iu;
const GENERIC_TITLES = new Set([
  "browser",
  "chatgpt",
  "claude",
  "community",
  "google",
  "home",
  "library",
  "login",
  "new tab",
  "profile",
  "program manager",
  "register",
  "search",
  "settings",
  "sign up",
  "untitled",
  "video"
]);

interface NormalizedTitleCleanup {
  sites: string[];
  siteSet: Set<string>;
  sitePrefix: RegExp | null;
  markers: string[];
  genericTitles: Set<string>;
  rejectedPhrases: RegExp[];
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function cleanValues(values: string[] | undefined): string[] {
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const value of values ?? []) {
    const trimmed = value.trim();
    const key = trimmed.toLowerCase();
    if (!trimmed || seen.has(key)) continue;
    seen.add(key);
    cleaned.push(trimmed);
  }
  return cleaned;
}

function normalizeCleanup(cleanup?: ActivityTitleCleanupConfig): NormalizedTitleCleanup {
  const sites = cleanValues(cleanup?.sites).map(value => value.toLowerCase());
  const prefixSites = sites.filter(site => !/\s/.test(site));
  const genericTitles = new Set(GENERIC_TITLES);
  for (const site of sites) genericTitles.add(site);
  for (const title of cleanValues(cleanup?.genericTitles)) genericTitles.add(title.toLowerCase());
  return {
    sites,
    siteSet: new Set(sites),
    sitePrefix: prefixSites.length
      ? new RegExp(`^(?:${prefixSites.slice().sort((left, right) => right.length - left.length).map(escapeRegExp).join("|")})\\s*[-–—|·•]\\s*(?:Watch\\s+)?`, "iu")
      : null,
    markers: cleanValues(cleanup?.markers).map(value => value.toLowerCase()),
    genericTitles,
    rejectedPhrases: cleanValues(cleanup?.rejectedPhrases).map(value =>
      new RegExp(`(?<![\\p{L}\\p{N}])${value.split(/\s+/).map(escapeRegExp).join("\\s+")}(?![\\p{L}\\p{N}])`, "iu"))
  };
}

/**
 * Turn a recorded page or window title into the title-category label it belongs to.
 * Streaming pages often decorate the show name with the site, episode number, and browser,
 * so those decorations are peeled off until only the show remains. Site names and markers
 * come from the user's local category config so the app ships no personal site list.
 */
export function titleGroupLabel(title: string | null | undefined, cleanup?: ActivityTitleCleanupConfig): string | null {
  if (!title) return null;
  const rules = normalizeCleanup(cleanup);
  let label = decodeEntities(title).normalize("NFC").replace(BROWSER_SUFFIX, "");
  const early = label.toLowerCase();
  if (rules.markers.some(marker => early.includes(marker))) return null;
  if (rules.sitePrefix) label = label.replace(rules.sitePrefix, "");
  for (let previous = ""; previous !== label;) {
    previous = label;
    label = stripLeadingWatch(stripEpisodeSuffix(stripLanguageSuffix(stripSitePhraseSuffix(stripSiteSuffix(label, rules)))));
  }
  label = label
    .replace(/\s+/g, " ")
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, "")
    .replace(/[|¦¬·•—–\s]+$/u, "")
    .trim();
  if (label.length < 2 || label.length > 140 || !/\p{L}/u.test(label)) return null;
  if (/^(?:Episode|Ep\.?)\s*\d/iu.test(label)) return null;
  if (PAGE_MARKER.test(label) || PROFILE_LABEL.test(label)) return null;
  if (rules.rejectedPhrases.some(pattern => pattern.test(label))) return null;
  const lower = label.toLowerCase();
  if (rules.genericTitles.has(lower) || SITE_SUFFIX.test(label)) return null;
  return label;
}

function stripSiteSuffix(value: string, rules: NormalizedTitleCleanup): string {
  const match = /^(.*?)\s+(?:[|¦¬·•—–]\s*|\s+-\s+)([^|¦¬·•—–]+?)\s*$/u.exec(value);
  if (!match?.[1].trim()) return value;
  const suffix = match[2].trim();
  return isSiteSuffix(suffix, rules) ? match[1].trim() : value;
}

function isSiteSuffix(value: string, rules: NormalizedTitleCleanup): boolean {
  const firstWord = value.split(/\s+/)[0] ?? "";
  if (SITE_SUFFIX.test(firstWord)) return true;
  if (!rules.sites.length) return false;
  const lower = value.toLowerCase();
  if (rules.siteSet.has(lower) || rules.siteSet.has(firstWord.toLowerCase())) return true;
  return rules.sites.some(site => lower.startsWith(`${site} `));
}

function stripEpisodeSuffix(value: string): string {
  const match = /^(.*?)(?:\s*[-–—|·•]\s*|\s+)(?:Episode|Ep\.?)\s*\d+(?:\.\d+)?(?:\s*[-–—|·•]\s*.*)?$/iu.exec(value);
  return match?.[1].trim() || value;
}

function stripLanguageSuffix(value: string): string {
  return value.replace(LANGUAGE_SUFFIX, "").trim();
}

function stripSitePhraseSuffix(value: string): string {
  return value.replace(/\s*[-–—|·•]\s*(?:Watch(?:\s+Online)?(?:\s+Free)?|Stream(?:ing)?(?:\s+Online)?)\s*$/iu, "").trim();
}

function stripLeadingWatch(value: string): string {
  const next = value.replace(/^Watch\s*[:–—-]?\s+/iu, "").trim();
  return next || value;
}

function decodeCodePoint(value: number): string {
  return Number.isInteger(value) && value > 0 && value <= 0x10ffff && (value < 0xd800 || value > 0xdfff)
    ? String.fromCodePoint(value)
    : "";
}

function decodeEntities(value: string): string {
  return value
    .replace(/&#(\d+);/g, (_, code: string) => decodeCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => decodeCodePoint(Number.parseInt(code, 16)))
    .replace(/&(amp|quot|apos|lt|gt|nbsp);/gi, (_, entity: string) => {
      switch (entity.toLowerCase()) {
        case "amp": return "&";
        case "quot": return "\"";
        case "apos": return "'";
        case "lt": return "<";
        case "gt": return ">";
        default: return " ";
      }
    });
}
