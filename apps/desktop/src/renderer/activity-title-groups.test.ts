import { expect, it } from "vitest";
import { titleGroupLabel } from "./activity-title-groups";

it("keeps the show name and removes streaming-site decorations", () => {
  expect(titleGroupLabel("Example Show Season 2 · example.tv")).toBe("Example Show Season 2");
  expect(titleGroupLabel("Example Show Season 2 · example.tv - Brave")).toBe("Example Show Season 2");
  expect(titleGroupLabel("Sample Show Season 2 · DemoFlix")).toBe("Sample Show Season 2");
  expect(titleGroupLabel("Another Show Season 2 - Episode 12 | SampleTV")).toBe("Another Show Season 2");
});

it("removes episode numbers, language markers, and site prefixes", () => {
  expect(titleGroupLabel("Example Book - Episode 6 | SampleTV")).toBe("Example Book");
  expect(titleGroupLabel("ExampleStream - Watch Example Action Show Episode 12")).toBe("Example Action Show");
  expect(titleGroupLabel("Example Show Season 4 - Episode 14 | SampleTV"))
    .toBe("Example Show Season 4");
  expect(titleGroupLabel("Example Action Show Episode 12 English Sub")).toBe("Example Action Show");
  expect(titleGroupLabel("Watch Example Show Season 2 · DemoFlix")).toBe("Example Show Season 2");
  expect(titleGroupLabel("Watch Sample Show Season 2 English Sub & Dub Online Free · example.tv")).toBe("Sample Show Season 2");
  expect(titleGroupLabel("Example Show (2015) - Watch Online Free | SampleTV")).toBe("Example Show (2015)");
});

it("decodes page-title entities", () => {
  expect(titleGroupLabel("Example&#39;s New Game+ · example.tv")).toBe("Example's New Game+");
});

it("rejects site chrome and page titles that are not shows", () => {
  expect(titleGroupLabel("ExampleList.net")).toBeNull();
  expect(titleGroupLabel("The Shows Community")).toBeNull();
  expect(titleGroupLabel("Free Shows Streaming · example.tv")).toBeNull();
  expect(titleGroupLabel("New Tab - Brave")).toBeNull();
  expect(titleGroupLabel("Episode 2 - A New Start")).toBeNull();
  expect(titleGroupLabel("Search Example.tv · example.tv")).toBeNull();
  expect(titleGroupLabel("Settings · SampleTV")).toBeNull();
  expect(titleGroupLabel("Community - DemoFlix")).toBeNull();
  expect(titleGroupLabel("Example Light Novel Title | Light Novel - ExampleList.net")).toBeNull();
  expect(titleGroupLabel("Watch Latest Shows Episodes Free in HD | SampleTV")).toBeNull();
  expect(titleGroupLabel(null)).toBeNull();
});
