import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);

// dist/ignored.js
import { spawnSync } from "node:child_process";
import { copyFileSync, lstatSync, mkdirSync, readdirSync, statSync, symlinkSync } from "node:fs";
import { dirname, join } from "node:path";
function unpointed(env = process.env) {
  const { GIT_DIR: _dir, GIT_WORK_TREE: _tree, ...rest } = env;
  return rest;
}
function paths(cwd, env, args, input) {
  const run = spawnSync("git", args, { cwd, env, input, encoding: "utf8", maxBuffer: 1 << 28 });
  return (run.stdout ?? "").split("\0").filter(Boolean);
}
function link(from, to) {
  if (process.platform !== "win32")
    return symlinkSync(from, to);
  if (statSync(from, { throwIfNoEntry: false })?.isDirectory())
    symlinkSync(from, to, "junction");
  else
    copyFileSync(from, to);
}
function placeIgnored(root, dir, env) {
  const listed = paths(root, unpointed(), ["ls-files", "-z", "-o", "-i", "--exclude-standard", "--directory"]).filter((p) => !p.startsWith("specs/"));
  if (!listed.length)
    return [];
  const gitDir = spawnSync("git", ["rev-parse", "--absolute-git-dir"], { cwd: root, env: unpointed(), encoding: "utf8" }).stdout.trim();
  const there = env ?? { ...unpointed(), GIT_DIR: gitDir, GIT_WORK_TREE: dir };
  const ignoredThere = new Set(paths(dir, there, ["check-ignore", "-z", "--no-index", "--stdin"], listed.join("\0") + "\0"));
  const placed = [];
  for (const entry of listed.sort()) {
    const path = entry.replace(/\/$/, "");
    if (!ignoredThere.has(entry) || placed.some((p) => path.startsWith(`${p}/`)))
      continue;
    const from = join(root, path);
    const to = join(dir, path);
    if (lstatSync(to, { throwIfNoEntry: false }))
      continue;
    try {
      mkdirSync(dirname(to), { recursive: true });
      if (entry.endsWith("/")) {
        mkdirSync(to);
        for (const name of readdirSync(from))
          link(join(from, name), join(to, name));
      } else
        link(from, to);
      placed.push(path);
    } catch {
    }
  }
  return placed;
}

export {
  placeIgnored
};
