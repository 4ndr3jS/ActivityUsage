const BROWSER_SUFFIX = /\s+[-–—|·•]\s+(?:Brave(?: Browser)?|Google Chrome|Mozilla Firefox|Firefox|Safari|Chromium|Microsoft[\u200b ]*Edge|Arc|Vivaldi|Opera)\s*$/iu;
const SITE_PREFIX = /^(?:ExampleStream|SampleStream|SampleFlix|SampleTV|DemoFlix|example\.tv)\s*[-–—|·•]\s*(?:Watch\s+)?/iu;
const SITE_SUFFIX = /^(?:www\.)?[a-z0-9][a-z0-9-]*(?:\.[a-z]{2,24})+$/iu;
const KNOWN_SITES = /^(?:Re:?SHOWS|DemoFlix|example\.tv|ExampleStream|SampleStream|SampleFlix|ExampleCinema|SampleCinema|Sample Player|Demo Streaming|SamplePlus|ExampleVideo)$/iu;
const SITE_PHRASE = /^(?:Watch Shows|Watch Latest Shows|Free Shows|Shows Streaming|Shows Online|Watch Cartoons)/iu;
const WIKI_MARKER = /(?:ExampleList|ExampleIndex|ExamplePedia|example\.moe|Shows Tracker|Shows Community|Shows Scene Search|Example Wiki)/iu;
const PAGE_MARKER = /^(?:Search|Sign up|Login|Log in|Register|Settings|Community|Profile)\b/iu;
const PROFILE_LABEL = /^@?[\w.-]+\s+\(@[\w.-]+\)$/u;
const LANGUAGE_SUFFIX = /(?:\s*[-–—|·•]\s*|\s+)(?:English\s+)?(?:Sub(?:titles?)?|Dub(?:bed)?)(?:\s*(?:&|\/|and)\s*(?:Sub(?:titles?)?|Dub(?:bed)?))?(?:\s+Online Free)?(?:\s*&)?\s*$/iu;
const GENERIC_TITLES = new Set([
  "shows",
  "example.tv",
  "examplestream",
  "exampleindex",
  "shows scene search engine",
  "shows streaming",
  "shows tracker",
  "browser",
  "chatgpt",
  "claude",
  "community",
  "examplecinema",
  "sampleplus",
  "free shows streaming",
  "google",
  "home",
  "demo streaming",
  "library",
  "login",
  "demoflix",
  "examplelist",
  "examplelist.net",
  "samplecinema",
  "new tab",
  "sample player",
  "profile",
  "program manager",
  "sampletv",
  "register",
  "search",
  "settings",
  "sign up",
  "the shows community",
  "untitled",
  "video",
  "watch shows online",
  "watch shows online free",
  "examplevideo"
]);

/**
 * Turn a recorded page or window title into the title-category label it belongs to.
 * Streaming pages often decorate the show name with the site, episode number, and browser,
 * so those decorations are peeled off until only the show remains.
 */
export function titleGroupLabel(title: string | null | undefined): string | null {
  if (!title) return null;
  let label = decodeEntities(title).normalize("NFC").replace(BROWSER_SUFFIX, "");
  if (WIKI_MARKER.test(label)) return null;
  label = label.replace(SITE_PREFIX, "");
  for (let previous = ""; previous !== label;) {
    previous = label;
    label = stripLeadingWatch(stripEpisodeSuffix(stripLanguageSuffix(stripSitePhraseSuffix(stripSiteSuffix(label)))));
  }
  label = label
    .replace(/\s+/g, " ")
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, "")
    .replace(/[|¦¬·•—–\s]+$/u, "")
    .trim();
  if (label.length < 2 || label.length > 140 || !/\p{L}/u.test(label)) return null;
  if (/^(?:Episode|Ep\.?)\s*\d/iu.test(label)) return null;
  if (PAGE_MARKER.test(label) || PROFILE_LABEL.test(label)) return null;
  if (/\b(?:watch shows|shows episodes|free shows|online free)\b/iu.test(label)) return null;
  const lower = label.toLowerCase();
  if (GENERIC_TITLES.has(lower) || SITE_SUFFIX.test(label)) return null;
  return label;
}

function stripSiteSuffix(value: string): string {
  const match = /^(.*?)\s+(?:[|¦¬·•—–]\s*|\s+-\s+)([^|¦¬·•—–]+?)\s*$/u.exec(value);
  if (!match?.[1].trim()) return value;
  const suffix = match[2].trim();
  return isSiteSuffix(suffix) ? match[1].trim() : value;
}

function isSiteSuffix(value: string): boolean {
  const firstWord = value.split(/\s+/)[0];
  return KNOWN_SITES.test(firstWord) || SITE_PHRASE.test(value) || SITE_SUFFIX.test(firstWord);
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

function decodeEntities(value: string): string {
  return value
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 16)))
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
