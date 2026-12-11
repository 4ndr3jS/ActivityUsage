# Activity category rules

Categories come from ActivityWatch first. Optional custom rules in a local JSON
file can override or extend them. The repository ships only an empty example;
never commit your personal rules.

## Edit locations

- **Desktop:** `%APPDATA%\Activity Usage\activity-category-rules.json`
  - The app creates this file automatically on first launch.
  - Restart the app after editing it.
- **Android:** put `activity-category-rules.json` in the phone's selected sync folder.
  - If the file is missing, the bundled example is used.
- **Bundled example:** this folder's `activity-category-rules.example.json`.
  - It is a schema example, not your personal taxonomy.

## Rule format

Rules are checked from top to bottom. The first match wins.

```json
{
  "rules": [
    {
      "name": "Example",
      "category": ["Example", "Child"],
      "fields": ["app", "title", "url", "domain", "filename"],
      "pattern": "example|sample",
      "ignoreCase": true
    }
  ]
}
```

- `category`: the category path to assign.
- `fields`: any of `app`, `title`, `url`, `domain`, `filename`.
- `pattern`: a JavaScript regular expression.
- `ignoreCase`: optional; defaults to `true`.

Put more specific rules above broader ones. An empty `rules` array leaves all
categories to ActivityWatch.

## Colors

Add an optional `colors` object to override ActivityWatch category colors
locally. Keys are category paths; nested categories use `Parent > Child`.

```json
{
  "rules": [],
  "colors": {
    "Reading": "#358FF3",
    "Video, Social & Communication": "#F04646",
    "Games > Sample Game": "#F04646"
  }
}
```

Local colors win at every level. Without an override, subcategory colors
follow usage rank: the four most-used subcategories are red, blue, green, and
yellow, in that order, and later ones use other distinct colors. Top-level
categories keep their ActivityWatch colors unless overridden here.

## Flat categories

Add a `flat` array when a category's children should stay visible but not be
drilled into. Children remain in the share legend and tree, but clicking them
does nothing.

```json
{
  "rules": [],
  "flat": ["Example", "Example > Child"]
}
```

Entries can be strings using `Parent > Child` or arrays such as
`["Example", "Child"]`.

## Leaf categories

Add a `leaf` array when a category's children should be ignored entirely. The
category behaves as a leaf, so its Category share panel lists the actual apps
instead of subcategories.

```json
{
  "rules": [],
  "leaf": ["Example"]
}
```

`flat` keeps children visible but inert. `leaf` hides them from the tree and
share legend and switches the category to the app breakdown.

## Title categories

Add a `titles` array when a category should be split by the actual window or
tab title instead of its ActivityWatch children. This is useful when a rule
groups many shows, videos, or documents under one child category. The category
share, timeline, tree, and filter then list the cleaned titles as children.

```json
{
  "rules": [],
  "titles": ["Shows"]
}
```

Entries can use strings such as `Parent > Child` or arrays such as
`["Video", "Example Video"]`. Site names, episode numbers, browser suffixes, and
common page-title decorations are removed when the label is built. Titles that
only identify a site or landing page stay in their original child category.

For example, this rule assigns any PDF filename or title to a generic
`Documents` category:

```json
{
  "rules": [
    {
      "category": ["Documents"],
      "fields": ["filename", "title"],
      "pattern": "\\.pdf$"
    }
  ]
}
```
