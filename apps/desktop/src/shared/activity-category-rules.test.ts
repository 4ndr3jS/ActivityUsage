import { expect, it } from "vitest";
import {
  CATEGORY_RULES_READ_ERROR,
  parseActivityCategoryConfig,
  parseActivityCategoryColors,
  parseActivityCategoryFlatCategories,
  parseActivityCategoryLeafCategories,
  parseActivityCategoryRules,
  parseActivityCategoryTitleCategories,
  parseActivityCategoryTitleCleanup,
  parseCategoryRulesDocument
} from "./activity-category-rules";

it("reads the rules object or a bare rule array", () => {
  const rule = { category: ["Example", "Child"], fields: ["title"], pattern: "sample text", ignoreCase: true };
  expect(parseActivityCategoryRules({ rules: [rule] })).toEqual([rule]);
  expect(parseActivityCategoryRules([rule])).toEqual([rule]);
});

it("reads safe category color overrides", () => {
  const config = {
    colors: {
      "Reading": "#358FF3",
      "Games > Sample Game": "f04646",
      "Invalid": "red",
      "Too > Deep > Bad": "#fff"
    }
  };
  expect(parseActivityCategoryColors(config)).toEqual({
    "Reading": "#358FF3",
    "Games > Sample Game": "#f04646",
    "Too > Deep > Bad": "#fff"
  });
  expect(parseActivityCategoryConfig({ rules: [], colors: config.colors })).toMatchObject({
    rules: [],
    colors: { Reading: "#358FF3" }
  });
});

it("reads flat, leaf and title categories from strings and arrays", () => {
  const malformed = ["Example > Child", ["Example", "Other"], "Example > Child", [], ["Deep"], ["One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"]];
  expect(parseActivityCategoryFlatCategories({ flat: malformed }))
    .toEqual([["Example", "Child"], ["Example", "Other"], ["Deep"]]);
  expect(parseActivityCategoryLeafCategories({ leaf: malformed }))
    .toEqual([["Example", "Child"], ["Example", "Other"], ["Deep"]]);
  expect(parseActivityCategoryTitleCategories({ titles: malformed }))
    .toEqual([["Example", "Child"], ["Example", "Other"], ["Deep"]]);
  expect(parseActivityCategoryConfig({ rules: [], flat: ["Example"], leaf: ["Example > Child"], titles: ["Shows"] })).toMatchObject({
    rules: [],
    flat: [["Example"]],
    leaf: [["Example", "Child"]],
    titles: [["Shows"]]
  });
});

it("reads title cleanup hints and defaults missing fields to empty lists", () => {
  expect(parseActivityCategoryConfig({ rules: [] }).titleCleanup).toEqual({
    sites: [],
    markers: [],
    genericTitles: [],
    rejectedPhrases: []
  });
  expect(parseActivityCategoryTitleCleanup({
    titleCleanup: {
      sites: [" ExampleStream ", "example.tv", "EXAMPLESTREAM", "", 4, "Too ".repeat(80)],
      markers: ["Example Wiki", "Example Wiki"],
      genericTitles: ["Example Home"],
      rejectedPhrases: ["watch shows", "free shows"],
      unknown: ["ignored"]
    }
  })).toEqual({
    sites: ["ExampleStream", "example.tv"],
    markers: ["Example Wiki"],
    genericTitles: ["Example Home"],
    rejectedPhrases: ["watch shows", "free shows"]
  });
  expect(parseActivityCategoryTitleCleanup({ titleCleanup: "bad" })).toEqual({
    sites: [],
    markers: [],
    genericTitles: [],
    rejectedPhrases: []
  });
});

it("parses valid rule documents and reports corrupt files", () => {
  expect(parseCategoryRulesDocument("{\"rules\":[]}")).toEqual({ rules: [] });
  expect(parseCategoryRulesDocument("[{\"category\":[\"Example\"]}]")).toEqual([{ category: ["Example"] }]);
  for (const text of ["", "{bad", "null", "\"text\"", "42"]) {
    expect(() => parseCategoryRulesDocument(text)).toThrow(CATEGORY_RULES_READ_ERROR);
  }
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
