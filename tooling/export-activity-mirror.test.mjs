import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../", import.meta.url));
const script = fileURLToPath(new URL("./export-activity-mirror.ts", import.meta.url));

async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), "activityusage-export-cli-"));
  t.after(async () => { await rm(root, { recursive: true, force: true }); });
  const env = {
    ...process.env,
    APPDATA: path.join(root, "appdata"),
    XDG_CONFIG_HOME: path.join(root, "xdg"),
    HOME: root
  };
  const userData = process.platform === "win32"
    ? path.join(env.APPDATA, "Activity Usage")
    : process.platform === "darwin"
      ? path.join(root, "Library", "Application Support", "Activity Usage")
      : path.join(env.XDG_CONFIG_HOME, "Activity Usage");
  return { root, env, userData };
}

function runCli(args, env) {
  return spawnSync("bun", [script, ...args], { cwd: repo, env, encoding: "utf8", timeout: 30_000 });
}

test("reports missing mirror settings instead of exiting silently", async (t) => {
  const { env } = await fixture(t);
  const result = runCli([], env);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /settings were not found/);
});

test("reports a disabled mirror export and exits cleanly", async (t) => {
  const { env, userData } = await fixture(t);
  await mkdir(userData, { recursive: true });
  await writeFile(path.join(userData, "activity-mirror.json"), JSON.stringify({ folder: "", enabled: false, rangeDays: 0 }));
  const result = runCli([], env);
  assert.equal(result.status, 0);
  assert.match(result.stderr, /disabled/);
});

test("rejects export day limits above the ActivityWatch cap", async (t) => {
  const { env } = await fixture(t);
  const result = runCli(["sync-folder", "999"], env);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /between 0 and 366/);
});
