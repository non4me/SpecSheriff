import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import "../repo.ts";
import { changes, trackedFiles } from "../../src/diff.ts";

const git = (root: string, ...args: string[]) => spawnSync("git", args, { cwd: root, encoding: "utf8" });

/** A repository whose one commit contains the given files. */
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

test("@spec s-2x58az67bm6cxq2 reads the path of a file whose name has characters outside ASCII as the file system spells it, whether git tracks the file or not", () => {
  const root = committed({ "übersicht.ts": "export const a = 1;\n" });
  writeFileSync(join(root, "übersicht.ts"), "export const a = 2;\n");
  writeFileSync(join(root, "préférences.ts"), "export const b = 1;\n");
  assert.deepEqual(changes(root).map((c) => c.path).sort(), ["préférences.ts", "übersicht.ts"]);
  assert.deepEqual(trackedFiles(root), ["préférences.ts", "übersicht.ts"]);
});
