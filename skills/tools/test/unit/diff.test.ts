import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import childProcess, { spawnSync } from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import "../repo.ts";
import { changes, git as toolsGit, trackedFiles } from "../../src/diff.ts";
import { cachedGit } from "../../src/history-cache.ts";

const git = (root: string, ...args: string[]) => spawnSync("git", args, { cwd: root, encoding: "utf8" });

/** A repository with a single commit that contains the given files. */
function committed(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "sheriff-diff-"));
  git(root, "init", "-q");
  git(root, "config", "user.email", "owner@example.org");
  git(root, "config", "user.name", "Owner");
  for (const [path, text] of Object.entries(files)) writeFileSync(join(root, path), text);
  git(root, "add", "-A");
  git(root, "commit", "-qm", "first");
  return root;
}

test("@spec s-2x58az67bm6cxq2 reads a removed line that starts with -- and an added line that starts with ++ as lines of the file, not as the names of files", () => {
  const root = committed({ "schema.sql": "-- the accounts\nCREATE TABLE accounts (id INT);\n" });
  writeFileSync(join(root, "schema.sql"), "++ counted\nCREATE TABLE accounts (id INT);\n");
  const [change, ...others] = changes(root);
  assert.deepEqual(others, []);
  assert.equal(change!.path, "schema.sql");
  assert.equal(change!.before, undefined);
  assert.deepEqual(change!.removed, [{ line: 1, text: "-- the accounts" }]);
  assert.deepEqual(change!.added, [{ line: 1, text: "++ counted" }]);
});

/** Whether this machine lets a test create symbolic links, which Windows allows only in developer mode or to an administrator. */
function canLink(): boolean {
  const dir = mkdtempSync(join(tmpdir(), "sheriff-link-"));
  try {
    symlinkSync("missing", join(dir, "link"), "file");
    return true;
  } catch {
    return false;
  }
}

test("@spec s-2x58az67bm6cxq2 reads, of the files that git does not track, only the regular ones: a symbolic link to a directory, or a dangling one, is not read", { skip: !canLink() }, () => {
  const root = committed({ "a.ts": "export const a = 1;\n" });
  mkdirSync(join(root, "shared"));
  writeFileSync(join(root, "shared", "c.ts"), "export const c = 1;\n");
  symlinkSync("shared", join(root, "linked"), "dir");
  symlinkSync("missing.ts", join(root, "dangling"), "file");
  writeFileSync(join(root, "b.ts"), "export const b = 1;\n");
  assert.deepEqual(changes(root).map((c) => c.path).sort(), ["b.ts", "shared/c.ts"]);
});

test("@spec s-2x58az67bm6cxq2 reads the path of a file whose name contains non-ASCII characters as the file system stores it, whether git tracks the file or not", () => {
  const root = committed({ "übersicht.ts": "export const a = 1;\n" });
  writeFileSync(join(root, "übersicht.ts"), "export const a = 2;\n");
  writeFileSync(join(root, "préférences.ts"), "export const b = 1;\n");
  assert.deepEqual(changes(root).map((c) => c.path).sort(), ["préférences.ts", "übersicht.ts"]);
  assert.deepEqual(trackedFiles(root), ["préférences.ts", "übersicht.ts"]);
});

test("@spec s-ecbzxstef64ddzu the SpecSheriff tools start git with the `windowsHide` option, both directly and through their cache of what they read from git's history", () => {
  const root = committed({ "a.txt": "a\n" });
  const head = git(root, "rev-parse", "HEAD").stdout.trim();
  const options: Array<{ windowsHide?: boolean } | undefined> = [];
  const original = childProcess.spawnSync;
  childProcess.spawnSync = ((command: string, args: string[], opts: { windowsHide?: boolean }) => {
    options.push(opts);
    return original(command, args, opts);
  }) as typeof childProcess.spawnSync;
  syncBuiltinESMExports();
  try {
    assert.equal(toolsGit(root, "rev-parse", "HEAD").out.trim(), head);
    // The cache of what the SpecSheriff tools read from git's history first asks git for the clone's git directory. It then runs the git command that the test requested.
    assert.equal(cachedGit(root, head, "show", `${head}:a.txt`).out, "a\n");
  } finally {
    childProcess.spawnSync = original;
    syncBuiltinESMExports();
  }
  // On Windows, when a process with no console starts a console program without the `windowsHide` option, Windows creates a new
  // console for that program. On 2026-12-12, creating that console made each start of git take about 200 ms, whereas a start
  // with the option took about 30 ms.
  assert.deepEqual(options.map((o) => o?.windowsHide), [true, true, true]);
});
