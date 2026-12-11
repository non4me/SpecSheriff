import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { placeIgnored } from "../../src/ignored.ts";

const git = (cwd: string, args: string[], env: NodeJS.ProcessEnv = process.env) => spawnSync("git", args, { cwd, env, encoding: "utf8" });
const put = (root: string, path: string, text: string) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};
const windows = process.platform === "win32";

/**
 * A repository whose working tree holds files that git ignores, and a directory into which what is staged is written out, as
 * the git hooks write it. The working tree's .gitignore also ignores extra.txt, which the staged .gitignore does not.
 */
function writtenOut(): { root: string; dir: string; env: NodeJS.ProcessEnv } {
  const root = mkdtempSync(join(tmpdir(), "sheriff-ignored-"));
  git(root, ["init", "-q"]);
  put(root, ".gitignore", "node_modules/\nlocal.env\nspecs/gen/\n");
  put(root, "src/a.ts", "export const a = 1;\n");
  git(root, ["add", "-A"]);
  git(root, ["-c", "user.name=t", "-c", "user.email=t@example.org", "commit", "-qm", "first"]);
  put(root, ".gitignore", "node_modules/\nlocal.env\nspecs/gen/\nextra.txt\n");
  put(root, "node_modules/marks/index.js", 'export const mark = "!";\n');
  put(root, "node_modules/top.txt", "top\n");
  put(root, "local.env", "KEY=1\n");
  put(root, "specs/gen/out.json", "{}\n");
  put(root, "extra.txt", "extra\n");
  const dir = mkdtempSync(join(tmpdir(), "sheriff-staged-"));
  git(root, ["checkout-index", "-a", `--prefix=${dir.replaceAll("\\", "/")}/`]);
  const gitDir = git(root, ["rev-parse", "--absolute-git-dir"]).stdout.trim();
  return { root, dir, env: { ...process.env, GIT_DIR: gitDir, GIT_WORK_TREE: dir } };
}

test("@spec s-6xq3kzr8wfm2n7p placeIgnored places each file and each directory outside specs/ that git ignores both in the working tree and in the directory to which what is staged is written out, at the same path as in the working tree", () => {
  const { root, dir } = writtenOut();
  placeIgnored(root, dir);
  const modules = lstatSync(join(dir, "node_modules"));
  assert.ok(modules.isDirectory() && !modules.isSymbolicLink(), "node_modules/ is a directory created in the copy");
  // An entry in the placed directory that is itself a directory is a symbolic link to the working tree's entry or, on Windows, a junction,
  // which Node.js also reports as a symbolic link.
  assert.ok(lstatSync(join(dir, "node_modules", "marks")).isSymbolicLink());
  assert.equal(realpathSync(join(dir, "node_modules", "marks")), realpathSync(join(root, "node_modules", "marks")));
  // A file that placeIgnored placed is a symbolic link to the working tree's file or, on Windows, a copy of that file.
  for (const path of ["node_modules/top.txt", "local.env"]) {
    assert.equal(readFileSync(join(dir, path), "utf8"), readFileSync(join(root, path), "utf8"), path);
    assert.equal(lstatSync(join(dir, path)).isSymbolicLink(), !windows, path);
  }
  assert.ok(!existsSync(join(dir, "specs", "gen")), "nothing under specs/ is placed");
  assert.ok(!existsSync(join(dir, "extra.txt")), "nothing that git would not ignore in the directory is placed");
});

test("@spec s-6xq3kzr8wfm2n7p git lists as untracked none of the files that placeIgnored places in the directory to which what is staged is written out", () => {
  const { root, dir, env } = writtenOut();
  placeIgnored(root, dir);
  const status = git(dir, ["status", "--porcelain", "--untracked-files=all"], env);
  assert.equal(status.status, 0, status.stderr);
  assert.equal(status.stdout, "");
});
