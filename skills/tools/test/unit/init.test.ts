import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { init, remove } from "../../src/init.ts";

/** An assets folder whose subfolder `earlier/` contains the given files. */
function assetsWith(files: Record<string, string>): URL {
  const dir = mkdtempSync(join(tmpdir(), "sheriff-assets-"));
  mkdirSync(join(dir, "earlier"));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, "earlier", name), text);
  return pathToFileURL(`${dir}/`);
}

test("@spec s-7unxytshhc4md54 init replaces a declaration in .claude/settings.json that the assets folder records as written by an earlier release, and names the declaration", () => {
  const root = mkdtempSync(join(tmpdir(), "sheriff-init-unit-"));
  spawnSync("git", ["init", "-q"], { cwd: root });
  spawnSync("git", ["config", "user.email", "owner@example.org"], { cwd: root });
  const earlier = { source: { source: "github", repo: "non4me/SpecSheriff" } };
  mkdirSync(join(root, ".claude"));
  writeFileSync(join(root, ".claude", "settings.json"), JSON.stringify({ extraKnownMarketplaces: { "specsheriff-marketplace": earlier } }, null, 2) + "\n");
  const report = init(root, "claude", assetsWith({ "claude-extraKnownMarketplaces-0.1.0": JSON.stringify(earlier) }));
  assert.deepEqual(report.replaced, ['the declaration "specsheriff-marketplace" under extraKnownMarketplaces in .claude/settings.json']);
  assert.deepEqual(report.left, []);
  const settings = JSON.parse(readFileSync(join(root, ".claude", "settings.json"), "utf8"));
  assert.equal(settings.extraKnownMarketplaces["specsheriff-marketplace"].source.ref, "release");
  assert.equal(settings.enabledPlugins["specsheriff@specsheriff-marketplace"], true);
});

test("@spec s-7unxytshhc4md54 remove takes out the marketplace and the plugin in .claude/settings.json where they contain what an earlier release wrote, as the assets folder records it", () => {
  const root = mkdtempSync(join(tmpdir(), "sheriff-remove-unit-"));
  spawnSync("git", ["init", "-q"], { cwd: root });
  const marketplace = { source: { source: "github", repo: "non4me/SpecSheriff" } };
  const settings = { extraKnownMarketplaces: { "specsheriff-marketplace": marketplace }, enabledPlugins: { "specsheriff@specsheriff-marketplace": true }, model: "opus" };
  mkdirSync(join(root, ".claude"));
  writeFileSync(join(root, ".claude", "settings.json"), JSON.stringify(settings, null, 2) + "\n");
  const report = remove(root, assetsWith({ "claude-extraKnownMarketplaces-0.1.0": JSON.stringify(marketplace) }));
  assert.deepEqual(report.left, []);
  assert.deepEqual(JSON.parse(readFileSync(join(root, ".claude", "settings.json"), "utf8")), { model: "opus" });
});
