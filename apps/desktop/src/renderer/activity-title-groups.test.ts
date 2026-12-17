import { expect, it } from "vitest";
import { titleGroupLabel } from "./activity-title-groups";

const cleanup = {
  sites: ["ExampleStream", "Sample.tv", "SampleTV", "DemoFlix", "Watch Shows"],
  markers: ["Example Wiki", "Sample Community"],
  genericTitles: ["Shows", "Example Home", "Watch Shows Online"],
  rejectedPhrases: ["watch shows", "free shows", "online free"]
};

it("keeps the show name and removes configured site decorations", () => {
  expect(titleGroupLabel("Example Show Season 2 · ExampleStream", cleanup)).toBe("Example Show Season 2");
  expect(titleGroupLabel("Example Show Season 2 · ExampleStream - Brave", cleanup)).toBe("Example Show Season 2");
  expect(titleGroupLabel("Sample Show Season 2 · Sample.tv", cleanup)).toBe("Sample Show Season 2");
  expect(titleGroupLabel("Another Show Season 2 - Episode 12 | SampleTV", cleanup)).toBe("Another Show Season 2");
});

it("removes episode numbers, language markers, and configured site prefixes", () => {
  expect(titleGroupLabel("ExampleStream - Watch Example Show Episode 12", cleanup)).toBe("Example Show");
  expect(titleGroupLabel("SampleTV - Watch Sample Show Episode 4", cleanup)).toBe("Sample Show");
  expect(titleGroupLabel("Watch Example Show Season 2 English Sub & Dub Online Free · ExampleStream", cleanup)).toBe("Example Show Season 2");
  expect(titleGroupLabel("Example Show Episode 12 English Sub", cleanup)).toBe("Example Show");
  expect(titleGroupLabel("Watch Another Show Season 2 · DemoFlix", cleanup)).toBe("Another Show Season 2");
  expect(titleGroupLabel("Example Show (2024) - Watch Online Free | SampleTV", cleanup)).toBe("Example Show (2024)");
});

it("decodes page-title entities and keeps meaningful title details", () => {
  expect(titleGroupLabel("Example&#39;s Second Show · ExampleStream", cleanup)).toBe("Example's Second Show");
  expect(titleGroupLabel("Example Show (Director's cut) · ExampleStream", cleanup)).toBe("Example Show (Director's cut)");
  expect(titleGroupLabel("Example &#9999999; Show · ExampleStream", cleanup)).toBe("Example Show");
  expect(titleGroupLabel("Example &#x110000; Show · ExampleStream", cleanup)).toBe("Example Show");
});

it("rejects configured markers, generic titles, phrases, and page chrome", () => {
  expect(titleGroupLabel("Example Wiki Page | Example Wiki", cleanup)).toBeNull();
  expect(titleGroupLabel("Sample Community Thread", cleanup)).toBeNull();
  expect(titleGroupLabel("Example Home · ExampleStream", cleanup)).toBeNull();
  expect(titleGroupLabel("ExampleStream", cleanup)).toBeNull();
  expect(titleGroupLabel("Shows", cleanup)).toBeNull();
  expect(titleGroupLabel("Free Shows · ExampleStream", cleanup)).toBeNull();
  expect(titleGroupLabel("New Tab - Brave")).toBeNull();
  expect(titleGroupLabel("Settings · SampleTV", cleanup)).toBeNull();
  expect(titleGroupLabel("Episode 2 - A New Start", cleanup)).toBeNull();
  expect(titleGroupLabel(null)).toBeNull();
});

it("requires local cleanup config for non-domain site names", () => {
  expect(titleGroupLabel("Example Show · ExampleStream")).toBe("Example Show · ExampleStream");
  expect(titleGroupLabel("Example Show · example.tv")).toBe("Example Show");
});
