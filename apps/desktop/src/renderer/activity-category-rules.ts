import defaultCategoryConfig from "../../config/activity-category-rules.example.json";
import { parseActivityCategoryConfig } from "../shared/activity-category-rules";

/** The bundled fallback used when no editable file is available. */
export const DEFAULT_ACTIVITY_CATEGORY_CONFIG = parseActivityCategoryConfig(defaultCategoryConfig);
