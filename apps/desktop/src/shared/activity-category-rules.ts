import type { ActivityCategoryConfig, ActivityCategoryRule, ActivityTitleCleanupConfig } from "./desktop-api";

const ALLOWED_FIELDS = new Set(["app", "title", "url", "domain", "$domain", "filename"]);
const MAX_RULES = 100;
const MAX_CATEGORY_DEPTH = 8;
const MAX_PART_LENGTH = 60;
const MAX_PATTERN_LENGTH = 500;
const MAX_TITLE_CLEANUP_ITEMS = 100;
const MAX_TITLE_CLEANUP_LENGTH = 120;

export const CATEGORY_RULES_READ_ERROR = "Category rules could not be read. Fix or remove activity-category-rules.json.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** Parse a rules file while distinguishing real corruption from valid config shapes. */
export function parseCategoryRulesDocument(text: string): Record<string, unknown> | unknown[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(CATEGORY_RULES_READ_ERROR);
  }
  if (!parsed || typeof parsed !== "object") throw new Error(CATEGORY_RULES_READ_ERROR);
  return parsed as Record<string, unknown> | unknown[];
}

/**
 * Accepts either the full config file ({ "rules": [...] }) or the bare rules
 * array, so the file can stay simple while still being easy to extend.
 */
export function parseActivityCategoryRules(value: unknown): ActivityCategoryRule[] {
  const source = Array.isArray(value)
    ? value
    : isRecord(value) && Array.isArray(value.rules)
      ? value.rules
      : [];
  const rules: ActivityCategoryRule[] = [];
  for (const entry of source.slice(0, MAX_RULES)) {
    if (!isRecord(entry)) continue;
    const category = Array.isArray(entry.category)
      ? entry.category.filter((part): part is string => typeof part === "string" && Boolean(part.trim()))
      : [];
    const fields = Array.isArray(entry.fields)
      ? entry.fields.filter((field): field is string => typeof field === "string" && ALLOWED_FIELDS.has(field))
      : [];
    const pattern = typeof entry.pattern === "string" ? entry.pattern : "";
    if (!category.length || category.length > MAX_CATEGORY_DEPTH ||
      category.some(part => part.length > MAX_PART_LENGTH) ||
      !fields.length || !pattern || pattern.length > MAX_PATTERN_LENGTH) continue;
    rules.push({
      ...(typeof entry.name === "string" && entry.name.trim() ? { name: entry.name.trim().slice(0, 80) } : {}),
      category: category.map(part => part.trim()),
      fields,
      pattern,
      ...(typeof entry.ignoreCase === "boolean" ? { ignoreCase: entry.ignoreCase } : {})
    });
  }
  return rules;
}

function parseCategoryPathList(value: unknown, key: "flat" | "leaf" | "titles"): string[][] {
  if (!isRecord(value) || !Array.isArray(value[key])) return [];
  const paths: string[][] = [];
  const seen = new Set<string>();
  for (const entry of value[key].slice(0, MAX_RULES)) {
    const path = Array.isArray(entry)
      ? entry.filter((part): part is string => typeof part === "string" && Boolean(part.trim())).map(part => part.trim())
      : typeof entry === "string"
        ? entry.split(">").map(part => part.trim()).filter(Boolean)
        : [];
    if (!path.length || path.length > MAX_CATEGORY_DEPTH ||
      path.some(part => part.length > MAX_PART_LENGTH)) continue;
    const pathKey = JSON.stringify(path);
    if (seen.has(pathKey)) continue;
    seen.add(pathKey);
    paths.push(path);
  }
  return paths;
}

/** User-local flat categories: their children stay visible but cannot be selected. */
export function parseActivityCategoryFlatCategories(value: unknown): string[][] {
  return parseCategoryPathList(value, "flat");
}

/** User-local leaf categories: their children are ignored and apps are shown instead. */
export function parseActivityCategoryLeafCategories(value: unknown): string[][] {
  return parseCategoryPathList(value, "leaf");
}

/** User-local title categories: their children are replaced with recorded window or tab titles. */
export function parseActivityCategoryTitleCategories(value: unknown): string[][] {
  return parseCategoryPathList(value, "titles");
}

function parseTitleCleanupList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const items: string[] = [];
  for (const entry of value.slice(0, MAX_TITLE_CLEANUP_ITEMS)) {
    if (typeof entry !== "string") continue;
    const trimmed = entry.trim();
    const key = trimmed.toLowerCase();
    if (!trimmed || trimmed.length > MAX_TITLE_CLEANUP_LENGTH || seen.has(key)) continue;
    seen.add(key);
    items.push(trimmed);
  }
  return items;
}

/** User-local cleanup hints for title categories. */
export function parseActivityCategoryTitleCleanup(value: unknown): ActivityTitleCleanupConfig {
  const cleanup = isRecord(value) && isRecord(value.titleCleanup) ? value.titleCleanup : {};
  return {
    sites: parseTitleCleanupList(cleanup.sites),
    markers: parseTitleCleanupList(cleanup.markers),
    genericTitles: parseTitleCleanupList(cleanup.genericTitles),
    rejectedPhrases: parseTitleCleanupList(cleanup.rejectedPhrases)
  };
}

/** User-local color overrides keyed by category path, e.g. "Games > Sample Game". */
export function parseActivityCategoryColors(value: unknown): Record<string, string> {
  if (!isRecord(value) || !isRecord(value.colors)) return {};
  const colors: Record<string, string> = {};
  for (const [rawPath, rawColor] of Object.entries(value.colors).slice(0, MAX_RULES)) {
    if (typeof rawColor !== "string") continue;
    const color = rawColor.trim();
    if (!/^#?(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(color)) continue;
    const path = rawPath.split(">").map(part => part.trim()).filter(Boolean);
    if (!path.length || path.length > MAX_CATEGORY_DEPTH ||
      path.some(part => part.length > MAX_PART_LENGTH)) continue;
    colors[path.join(" > ")] = color.startsWith("#") ? color : `#${color}`;
  }
  return colors;
}

export function parseActivityCategoryConfig(value: unknown): ActivityCategoryConfig {
  return {
    rules: parseActivityCategoryRules(value),
    colors: parseActivityCategoryColors(value),
    flat: parseActivityCategoryFlatCategories(value),
    leaf: parseActivityCategoryLeafCategories(value),
    titles: parseActivityCategoryTitleCategories(value),
    titleCleanup: parseActivityCategoryTitleCleanup(value)
  };
}
