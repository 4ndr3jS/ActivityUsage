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
