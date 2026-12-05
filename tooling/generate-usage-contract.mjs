import { existsSync, readFileSync, writeFileSync, mkdirSync, copyFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const require = createRequire(new URL("../packages/contracts/package.json", import.meta.url));
const Ajv = require("ajv/dist/2020.js");
const addFormats = require("ajv-formats");
const standalone = require("ajv/dist/standalone/index.js");
const root = new URL("../packages/contracts/", import.meta.url);
const check = process.argv.includes("--check");
const copyCloud = process.argv.includes("--copy-cloud");
const ajv = new Ajv({ strict: true, code: { source: true, esm: false }, allErrors: true });
addFormats(ajv);
function emit(name, text) {
  const target = new URL(`src/${name}`, root);
  if (!check) {
    writeFileSync(target, text);
    return;
  }
  if (!existsSync(target) || readFileSync(target, "utf8") !== text)
    throw new Error(`Generated contract is stale: ${name}`);
}
const validate = ajv.compile(JSON.parse(readFileSync(new URL("usage-record-v1.schema.json", root), "utf8")));
emit("usage-validator.cjs", standalone(ajv, validate));
emit("usage-validator.d.cts", 'import type { UsageRecord } from "./usage";\nexport default function validate(value: unknown): value is UsageRecord;\n');
const statistics = ajv.compile(JSON.parse(readFileSync(new URL("statistics-v1.schema.json", root), "utf8")));
emit("statistics-validator.cjs", standalone(ajv, statistics));
emit("statistics-validator.d.cts", 'import type { UsageFact } from "./statistics";\nexport default function validate(value: unknown): value is UsageFact;\n');
if (check) {
  console.log("Generated contract validators are current.");
} else if (copyCloud) {
  const cloud = new URL("../../cloud/apps/cloudflare/src/usage/contracts/", import.meta.url);
  mkdirSync(cloud, { recursive: true });
  for (const name of ["usage.ts", "usage-validator.cjs", "usage-validator.d.cts", "statistics.ts", "statistics-validator.cjs", "statistics-validator.d.cts"]) {
    copyFileSync(new URL(`src/${name}`, root), new URL(name, cloud));
  }
  console.log(`Updated usage validation and cloud contracts at ${fileURLToPath(cloud)}`);
} else {
  console.log("Updated usage validators.");
}

