import type { ActivityCategoryRule } from "./desktop-api";

const ALLOWED_FIELDS = new Set(["app", "title", "url", "domain", "$domain", "filename"]);
const MAX_RULES = 100;
const MAX_CATEGORY_DEPTH = 8;
const MAX_PART_LENGTH = 60;
const MAX_PATTERN_LENGTH = 500;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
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
