// This file tests the limits that the official plugin directory run by Anthropic sets on the files in a plugin. It
// checks the plugin for Claude Code in the form in which the build (`npm run build -w specsheriff-tools`) lays it out.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const plugin = fileURLToPath(new URL("../skills/claude-code/", import.meta.url));

function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)],
  );
}

test("no file in the plugin for Claude Code is 5 MiB or larger", () => {
  const large = files(plugin)
    .filter((f) => statSync(f).size >= 5 * 1024 * 1024)
    .map((f) => relative(plugin, f).replaceAll("\\", "/"));
  assert.deepEqual(large, []);
});
