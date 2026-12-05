import defaultCategoryRules from "../../config/activity-category-rules.example.json";
import { parseActivityCategoryRules } from "../shared/activity-category-rules";

/** The bundled fallback used when no editable file is available. */
export const DEFAULT_ACTIVITY_CATEGORY_RULES = parseActivityCategoryRules(defaultCategoryRules);
