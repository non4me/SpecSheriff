// Tests setup-project.mjs, which sets up the neutral project in which the test cases of the SpecSheriff skills run. The
// script uses the SpecSheriff tools that the build installs in the root of the plugin for Claude Code, so `npm run build -w specsheriff-tools`
// must have run first.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setupProject, withoutPlugin } from "./setup-project.mjs";

const TOOLS = fileURLToPath(new URL("../../skills/claude-code/node_modules/specsheriff", import.meta.url));
const git = (cwd, ...args) => spawnSync("git", args, { cwd, encoding: "utf8" }).stdout.trim();

/** Sets up the neutral project in a temporary folder that the test removes, with SPECSHERIFF_GUIDELINES_REPO unset for the duration of the test. */
function setUp(t) {
  const target = join(mkdtempSync(join(tmpdir(), "skill-evals-")), "records");
  t.after(() => rmSync(join(target, ".."), { recursive: true, force: true }));
  const saved = process.env.SPECSHERIFF_GUIDELINES_REPO;
  delete process.env.SPECSHERIFF_GUIDELINES_REPO;
  t.after(() => { if (saved !== undefined) process.env.SPECSHERIFF_GUIDELINES_REPO = saved; });
  return { target, ...setupProject(TOOLS, target) };
}

test("sets up the neutral project as sheriff init leaves it: every rule approved, every SpecTag filled, the plugin declared, SpecSheriff's block in CLAUDE.md, one clean commit", (t) => {
  const { target, sids, rules } = setUp(t);

  assert.equal(rules.length, 4);
  assert.equal(git(target, "rev-list", "--count", "HEAD"), "1");
  assert.equal(git(target, "status", "--porcelain"), "");
  for (const dir of ["src", "test"]) {
    for (const name of readdirSync(join(target, dir))) {
      const text = readFileSync(join(target, dir, name), "utf8");
      assert.doesNotMatch(text, /\{\{/, `${dir}/${name} keeps a SpecTag that names a title`);
    }
  }
  assert.match(readFileSync(join(target, "src", "records.mjs"), "utf8"), new RegExp(`@spec ${sids["The title of a record"]}`));
  const settings = JSON.parse(readFileSync(join(target, ".claude", "settings.json"), "utf8"));
  assert.ok("specsheriff@specsheriff-marketplace" in settings.enabledPlugins);
  assert.ok("specsheriff-marketplace" in settings.extraKnownMarketplaces);
  assert.match(readFileSync(join(target, "CLAUDE.md"), "utf8"), /<!-- specsheriff:begin/);
  const approved = spawnSync(process.execPath, [join(TOOLS, "dist", "cli.js"), "settings"], { cwd: target, encoding: "utf8" }).stdout;
  assert.match(approved, /^status: approved$/m);
  assert.ok(existsSync(join(target, ".githooks", "pre-commit")));
});

test("makes the copy of the neutral project for the arm without the plugin: no declaration of the plugin, no CLAUDE.md, the same sids, one clean commit", (t) => {
  const { target, sids } = setUp(t);
  const bare = join(target, "..", "records-without-plugin");

  withoutPlugin(target, bare);

  const settings = JSON.parse(readFileSync(join(bare, ".claude", "settings.json"), "utf8"));
  assert.equal(settings.enabledPlugins, undefined);
  assert.equal(settings.extraKnownMarketplaces, undefined);
  assert.equal(existsSync(join(bare, "CLAUDE.md")), false);
  assert.equal(git(bare, "rev-list", "--count", "HEAD"), "1");
  assert.equal(git(bare, "status", "--porcelain"), "");
  assert.match(readFileSync(join(bare, "src", "records.mjs"), "utf8"), new RegExp(`@spec ${sids["The title of a record"]}`));
  assert.ok(existsSync(join(bare, ".githooks", "pre-commit")));
  assert.ok("specsheriff@specsheriff-marketplace" in JSON.parse(readFileSync(join(target, ".claude", "settings.json"), "utf8")).enabledPlugins);
  assert.ok(existsSync(join(target, "CLAUDE.md")));
});
