// This file tests the limits that the official plugin directories run by Anthropic and by OpenAI set on the files in a
// plugin. It checks the plugin for Claude Code and the plugin for Codex CLI in the form in which the build
// (`npm run build -w specsheriff-tools`) lays them out.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { BUILT } from "./release-publish.mjs";

const plugin = fileURLToPath(new URL("../skills/claude-code/", import.meta.url));
const tools = join(plugin, "node_modules", "specsheriff");

/**
 * The files of a plugin as a plugin directory receives them. The SpecSheriff tools are installed on the user's machine, into
 * node_modules/ at the plugin's root, and the plugin for Codex CLI then copies them into tools/. So these files include neither
 * folder. In this repository the build fills both so that the tests can run the plugins, and git ignores them.
 */
function files(dir, root = dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.isDirectory()) return dir === root && ["node_modules", "tools"].includes(e.name) ? [] : files(join(dir, e.name), root);
    return [join(dir, e.name)];
  });
}

test("the release commit contains neither node_modules/ nor tools/ of a plugin", () => {
  assert.deepEqual(BUILT.filter((path) => /^skills\/[^/]+\/(node_modules|tools)$/.test(path)), []);
});

test("the plugin for Claude Code holds no node_modules folder and no source map", () => {
  const found = files(plugin)
    .map((f) => relative(plugin, f).replaceAll("\\", "/"))
    .filter((f) => f.includes("node_modules/") || f.endsWith(".map"));
  assert.deepEqual(found, []);
});

// Anthropic's automatic check of a plugin flagged the WebAssembly files and the minified scripts that release 1.10.1 held.
for (const [name, dir] of [["Claude Code", plugin], ["Codex CLI", fileURLToPath(new URL("../skills/codex/", import.meta.url))]]) {
  test(`the plugin for ${name} holds no WebAssembly file and no script with a line of more than 5,000 characters`, () => {
    const found = files(dir)
      .filter((f) => f.endsWith(".wasm") || (/\.(c|m)?js$/.test(f) && readFileSync(f, "utf8").split("\n").some((line) => line.length > 5000)))
      .map((f) => relative(dir, f).replaceAll("\\", "/"));
    assert.deepEqual(found, []);
  });
}

test("the SpecSheriff tools that the plugin for Claude Code installs contain every module that a hook or a skill of the plugin or a git hook runs", () => {
  const named = new Set(
    [...files(plugin), ...files(join(tools, "hooks"))].flatMap((f) => [...readFileSync(f, "utf8").matchAll(/\bdist\/([\w-]+\.js)\b/g)].map((m) => m[1])),
  );
  assert.ok(named.has("cli.js"), "the hooks run dist/cli.js");
  const missing = [...named, "viewer-session.js", "own-tools.js", "push-commits.js", "push-mode.js", "push-tasks.js", "place-ignored.js"].filter((name) => !existsSync(join(tools, "dist", name)));
  assert.deepEqual(missing, []);
});

test("the SpecSheriff tools installed in the root of the plugin for Claude Code check this repository as the built tools do", () => {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const env = { ...process.env, SPECSHERIFF_GUIDELINES_REPO: root };
  for (const command of ["validate", "binding"]) {
    const shipped = spawnSync(process.execPath, [join(plugin, "hooks", "sheriff.mjs"), command], { cwd: root, env, encoding: "utf8" });
    const built = spawnSync(process.execPath, [join(root, "skills", "tools", "dist", "cli.js"), command], { cwd: root, env, encoding: "utf8" });
    assert.deepEqual([shipped.status, shipped.stdout], [built.status, built.stdout], `sheriff ${command}: ${shipped.stderr}`);
  }
});

// Anthropic's plugin directory holds a plugin with a larger file for a reviewer.
test("each file in the plugin for Claude Code is smaller than 256 KiB", () => {
  const large = files(plugin)
    .filter((f) => statSync(f).size >= 256 * 1024)
    .map((f) => relative(plugin, f).replaceAll("\\", "/"));
  assert.deepEqual(large, []);
});

// OpenAI's plugin directory, which serves ChatGPT and Codex, sets the limits below on a plugin's ZIP file and its
// manifest (https://developers.openai.com/plugins/deploy/submission, read on 2026-12-20). The release writes that ZIP
// from the plugin for Codex CLI as the build lays it out.
const codex = fileURLToPath(new URL("../skills/codex/", import.meta.url));
const CATEGORIES = ["Productivity", "Creativity", "Developer Tools", "Business & Operations", "Data & Analytics", "Communication", "Education & Research", "Security", "Finance", "Healthcare", "Travel", "Entertainment", "Other"];

test("the plugin for Codex CLI holds at most 5,000 files, 512 MiB in all, and no path of more than 20 segments", () => {
  const all = files(codex);
  assert.ok(all.length <= 5000, `${all.length} files`);
  assert.ok(all.reduce((sum, f) => sum + statSync(f).size, 0) <= 512 * 1024 * 1024);
  assert.deepEqual(all.map((f) => relative(codex, f).replaceAll("\\", "/")).filter((f) => f.split("/").length > 20), []);
});

test("the plugin for Codex CLI holds no lifecycle hooks and no app references, which OpenAI's plugin directory refuses", () => {
  const manifest = JSON.parse(readFileSync(join(codex, ".codex-plugin", "plugin.json"), "utf8"));
  assert.equal("hooks" in manifest, false);
  assert.equal("apps" in manifest, false);
  for (const path of ["hooks/hooks.json", "hooks.json", ".app.json"]) assert.equal(existsSync(join(codex, path)), false, path);
});

test("the manifest of the plugin for Codex CLI holds every field that OpenAI's plugin directory requires, within its limits", () => {
  const manifest = JSON.parse(readFileSync(join(codex, ".codex-plugin", "plugin.json"), "utf8"));
  assert.match(manifest.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  assert.ok(manifest.name.length <= 64);
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  assert.ok(manifest.description.length <= 4000);
  assert.ok(manifest.keywords.length <= 25);
  assert.equal(manifest.requires_local_executor, true);
  const ui = manifest.interface;
  assert.ok(ui.displayName.length > 0 && ui.displayName.length <= 30, ui.displayName);
  assert.ok(ui.shortDescription.length > 0 && ui.shortDescription.length <= 30, ui.shortDescription);
  assert.ok(ui.longDescription.length > 0 && ui.longDescription.length <= 4000);
  assert.ok(ui.developerName.length > 0);
  assert.ok(CATEGORIES.includes(ui.category), ui.category);
  assert.ok(ui.capabilities.length <= 20 && ui.capabilities.every((c) => c.length > 0 && c.length <= 120 && !c.includes("\n")));
  for (const url of [manifest.homepage, ui.websiteURL, ui.supportURL, ui.privacyPolicyURL]) assert.match(url, /^https:\/\//);
});

test("the icons that the manifest of the plugin for Codex CLI names are square SVG files of the plugin, at most 5 MiB each", () => {
  const ui = JSON.parse(readFileSync(join(codex, ".codex-plugin", "plugin.json"), "utf8")).interface;
  for (const icon of [ui.logo, ui.composerIcon]) {
    assert.match(icon, /^\.\/.+\.svg$/);
    const path = join(codex, icon);
    assert.ok(statSync(path).size <= 5 * 1024 * 1024, icon);
    const [, width, height] = readFileSync(path, "utf8").match(/<svg[^>]*\bviewBox="0 0 ([\d.]+) ([\d.]+)"/) ?? [];
    assert.ok(width && width === height, `${icon} is not square`);
    assert.ok(Number(width) >= 48, icon);
  }
});
