// This file tests the limits that the official plugin directory run by Anthropic sets on the files in a plugin. It
// checks the plugin for Claude Code in the form in which the build (`npm run build -w specsheriff-tools`) lays it out.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const plugin = fileURLToPath(new URL("../skills/claude-code/", import.meta.url));

function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)],
  );
}

test("the plugin for Claude Code holds no node_modules folder and no source map", () => {
  const found = files(plugin)
    .map((f) => relative(plugin, f).replaceAll("\\", "/"))
    .filter((f) => f.includes("node_modules/") || f.endsWith(".map"));
  assert.deepEqual(found, []);
});

test("tools/dist/ of the plugin for Claude Code contains every module that a hook or a skill of the plugin runs", () => {
  const bundled = ["tools/dist/", "tools/grammars/", "tools/map/"];
  const named = new Set(
    files(plugin)
      .filter((f) => !bundled.some((dir) => relative(plugin, f).replaceAll("\\", "/").startsWith(dir)))
      .flatMap((f) => [...readFileSync(f, "utf8").matchAll(/\bdist\/([\w-]+\.js)\b/g)].map((m) => m[1])),
  );
  assert.ok(named.has("cli.js"), "the hooks run dist/cli.js");
  const missing = [...named].filter((name) => !existsSync(join(plugin, "tools", "dist", name)));
  assert.deepEqual(missing, []);
});

test("the bundled tools of the plugin for Claude Code check this repository as the built tools do", () => {
  for (const entry of ["cli.js", "viewer-session.js", "before-command.js", "own-tools.js", "push-mode.js", "place-ignored.js"]) {
    assert.ok(existsSync(join(plugin, "tools", "dist", entry)), `tools/dist/${entry}`);
  }
  const root = fileURLToPath(new URL("..", import.meta.url));
  const env = { ...process.env, SPECSHERIFF_GUIDELINES_REPO: root };
  for (const command of ["validate", "binding"]) {
    const bundled = spawnSync(process.execPath, [join(plugin, "tools", "dist", "cli.js"), command], { cwd: root, env, encoding: "utf8" });
    const built = spawnSync(process.execPath, [join(root, "skills", "tools", "dist", "cli.js"), command], { cwd: root, env, encoding: "utf8" });
    assert.deepEqual([bundled.status, bundled.stdout], [built.status, built.stdout], `sheriff ${command}: ${bundled.stderr}`);
  }
});

test("no file in the plugin for Claude Code is 5 MiB or larger", () => {
  const large = files(plugin)
    .filter((f) => statSync(f).size >= 5 * 1024 * 1024)
    .map((f) => relative(plugin, f).replaceAll("\\", "/"));
  assert.deepEqual(large, []);
});
