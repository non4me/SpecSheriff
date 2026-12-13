// Does on Linux what a teammate does first when joining a project that was set up on another system.
// `linux-clone.test.mjs` runs this script in the Linux container and gives it the path at which that project is mounted.
// The script:
// - installs the plugin for Claude Code from the release under test;
// - clones the project and starts a session in the clone;
// - commits a new file with a function that has no SpecTag.
// It prints the outcome of the commit as JSON on the last line of its standard output.
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { git } from "./agent.mjs";
import { installPlugin } from "./install.mjs";
import { publishRelease } from "./release.mjs";
import { must, sheriff, startSession, withStandIns } from "./setup.mjs";

const source = process.argv[2];

await withStandIns({ agent: [], reviewer: [] }, async (profile, github) => {
  await publishRelease(profile, github);
  await installPlugin(profile);
  const dir = join(profile.dir, "clone");
  await must(git(profile, profile.dir, "clone", "-q", source, dir), "git clone");
  await startSession(profile, dir);
  const sid = JSON.parse(readFileSync(join(dir, "specs", "base", "records.json"), "utf8")).nodes[0].children[0].sid;
  mkdirSync(join(dir, "src"));
  mkdirSync(join(dir, "test"));
  writeFileSync(join(dir, "src", "records.js"), "export function keep(records, record) {\n  records.push(record);\n}\n");
  writeFileSync(join(dir, "test", "records.test.js"), [
    'import { test } from "node:test";',
    'import assert from "node:assert/strict";',
    'import { keep } from "../src/records.js";',
    "",
    `test("@spec ${sid} keeps each record that a user sends", () => {`,
    "  const records = [];",
    "  keep(records, { id: 1 });",
    "  assert.deepEqual(records, [{ id: 1 }]);",
    "});",
    "",
  ].join("\n"));
  await must(sheriff(profile, dir, "reindex"), "sheriff reindex");
  await must(git(profile, dir, "add", "-A"), "git add");
  const before = (await git(profile, dir, "rev-parse", "HEAD")).stdout.trim();
  const commit = await git(profile, dir, "commit", "-q", "-m", `Records: keep each record that a user sends\n\nImplements ${sid}.`);
  const after = (await git(profile, dir, "rev-parse", "HEAD")).stdout.trim();
  const executable = (statSync(join(dir, ".githooks", "pre-commit")).mode & 0o111) !== 0;
  console.log(JSON.stringify({ status: commit.status, output: commit.stdout + commit.stderr, committed: before !== after, executable }));
});
