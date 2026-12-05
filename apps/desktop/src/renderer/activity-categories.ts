import type { ActivityCategoryRule, ActivityWatchCategory, ActivityWatchRecord, ActivityWatchTab } from "../shared/desktop-api";

/**
 * Fallback only. Real category names and hierarchy come from the ActivityWatch
 * category API or the user's optional rule file; do not hardcode personal
 * taxonomies here.
 */
const UNCATEGORIZED = ["Uncategorized"];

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

export type CompiledActivityCategoryRule = ReturnType<typeof compileActivityCategories>["rules"][number];

/** Compile manually edited config rules in file order (first match wins). */
export function compileConfiguredCategoryRules(configs: ActivityCategoryRule[]): CompiledActivityCategoryRule[] {
  return compileActivityCategories(configs.map((config, index) => ({
    path: config.category,
    color: null,
    rule: {
      pattern: config.pattern,
      ignoreCase: config.ignoreCase !== false,
      priority: 1_000_000 - index,
      fields: config.fields
    }
  }))).rules;
}

export function classifyActivity(
  { event, app, title, tab, filename }: {
    event: ActivityWatchRecord;
    app: string;
    title: string | null;
    browser: string | undefined;
    tab: ActivityWatchTab | undefined;
    filename: string | undefined;
  },
  rules: ReturnType<typeof compileActivityCategories>["rules"],
  configuredRules: CompiledActivityCategoryRule[] = []
): { path: string[]; app: string } {
  const ruleFields: Record<string, (string | null | undefined)[]> = {
    app: [event.app, app],
    title: [event.title, title, tab?.title],
    url: [tab?.page, tab?.page && `https://${tab.page}`],
    "$domain": [tab?.site]
  };
  const configuredFields: Record<string, (string | null | undefined)[]> = {
    ...ruleFields,
    title: [...ruleFields.title, tab?.pdfFilename, filename],
    domain: [tab?.site],
    filename: [filename]
  };

  // The user's explicit file rules win over ActivityWatch categories, which win
  // over the generic fallback. No app, site, game, or series gets a hardcoded
  // category here.
  const custom = configuredRules.find(({ rule, regex }) => rule.fields.some(field =>
    configuredFields[field]?.some(value => value && regex.test(value))));
  if (custom) return { path: custom.path, app };

  const matched = rules.find(({ rule, regex }) => rule.fields.some(field =>
    ruleFields[field]?.some(value => value && regex.test(value))));
  if (matched) return { path: matched.path, app };

  return { path: UNCATEGORIZED, app };
}
