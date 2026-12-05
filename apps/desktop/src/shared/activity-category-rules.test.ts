import { expect, it } from "vitest";
import { parseActivityCategoryRules } from "./activity-category-rules";

it("reads the rules object or a bare rule array", () => {
  const rule = { category: ["Example", "Child"], fields: ["title"], pattern: "sample text", ignoreCase: true };
  expect(parseActivityCategoryRules({ rules: [rule] })).toEqual([rule]);
  expect(parseActivityCategoryRules([rule])).toEqual([rule]);
});

it("skips malformed rules and unsupported fields", () => {
  expect(parseActivityCategoryRules({
    rules: [
      { category: [], fields: ["title"], pattern: "x" },
      { category: ["Example"], fields: ["unknown"], pattern: "x" },
      { category: ["Example"], fields: ["title"], pattern: "" },
      { category: ["Example"], fields: ["title", "filename"], pattern: "x" }
    ]
  })).toEqual([{ category: ["Example"], fields: ["title", "filename"], pattern: "x" }]);
});
