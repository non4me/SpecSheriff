import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { writeTypes } from "../../src/types.ts";
import { approve } from "../../src/approvals.ts";
import { reindex } from "../../src/reindex.ts";
import { OWNER, sid } from "../fixture.ts";
import { codeProject, editSpec, git, nodeIn, titlesOf, withGenerator } from "../code-project.ts";

/** What `sheriff types` reports where it writes nothing and names nothing. */
const NOTHING = { written: [], refusals: [], waiting: [], named: [], said: [] };

/** A project whose generator prints the title of the node "open" as the text of gen/titles.txt, everything committed. */
function generating(): string {
  const root = codeProject();
  withGenerator(root);
  commit(root, "the generator");
  return root;
}

function commit(root: string, message: string): void {
  git(root, "add", "-A");
  git(root, "commit", "-qm", message);
}

/** Gives the node "open" the given title and reindexes. */
const retitle = (root: string, title: string) => editSpec(root, (d) => (nodeIn(d, "open").title = title));

// ---- s-a8fn72xa782wvbk: from which wording the generators' files are written, and when a file is written.

test("@spec s-a8fn72xa782wvbk sheriff types writes only a file that is missing or whose content, line endings aside, differs from what a project's generator prints, and names each file it writes", () => {
  const root = generating();
  assert.deepEqual(writeTypes(root).written, ["gen/titles.txt"]);
  assert.deepEqual(writeTypes(root), NOTHING, "run again, it writes nothing");
  const titles = join(root, "gen", "titles.txt");
  writeFileSync(titles, readFileSync(titles, "utf8").replace(/\n/g, "\r\n"));
  assert.deepEqual(writeTypes(root).written, [], "line endings aside");
  writeFileSync(titles, "edited by hand\n");
  assert.deepEqual(writeTypes(root).written, ["gen/titles.txt"]);
  assert.equal(readFileSync(titles, "utf8"), titlesOf());
  rmSync(titles);
  assert.deepEqual(writeTypes(root).written, ["gen/titles.txt"]);
});

test("@spec s-a8fn72xa782wvbk hands a project's generator a draft node in its last approved wording, taken from the latest commit on the current branch whose files hold it", () => {
  const root = generating();
  retitle(root, "open now");
  assert.deepEqual(writeTypes(root).named, []);
  assert.equal(readFileSync(join(root, "gen", "titles.txt"), "utf8"), titlesOf("open", "open"));
});

test("@spec s-a8fn72xa782wvbk names a node whose last approved wording is found neither in the files nor on the current branch, and hands a project's generator the latest wording that the node's approval covered in a commit of the current branch", () => {
  const root = generating();
  retitle(root, "open again");
  approve(root, [sid("open")], { me: OWNER });
  reindex(root);
  retitle(root, "open once more");
  const report = writeTypes(root);
  assert.deepEqual(report.named, [sid("open")]);
  assert.equal(readFileSync(join(root, "gen", "titles.txt"), "utf8"), titlesOf("open", "open"));
});

// ---- A project's own generators.

test("@spec s-f5rz6b7dhxejjts sheriff types writes the files a project's own generator prints, and refuses a path under specs/", () => {
  const root = codeProject();
  withGenerator(root);
  const written = writeTypes(root);
  assert.deepEqual(written.written, ["gen/titles.txt"]);
  assert.equal(readFileSync(join(root, "gen", "titles.txt"), "utf8"), titlesOf());
  const inside = codeProject();
  withGenerator(inside, "specs/forged.json");
  assert.ok(writeTypes(inside).refusals.some((f) => /specs\/forged\.json/.test(f.where + f.message)));
});

test("@spec s-kh8qcd5kxgh9z3j each generated file waits only for the approval of the nodes it is generated from: a generator's file for the approval of its nodes and of its rule", () => {
  // The project contains the node "draft", which has never been approved and from which the generator's file is not generated.
  const root = codeProject();
  withGenerator(root);
  const report = writeTypes(root);
  assert.deepEqual(report.written, ["gen/titles.txt"]);
  assert.deepEqual(report.waiting, []);

  const withdrawn = codeProject();
  withGenerator(withdrawn);
  approve(withdrawn, [sid("our generators")], { me: OWNER, withdraw: true });
  const again = writeTypes(withdrawn);
  assert.deepEqual(again.written, []);
  assert.deepEqual(again.waiting, [sid("our generators")]);
  assert.ok(!existsSync(join(withdrawn, "gen", "titles.txt")));
});

test("@spec s-f5rz6b7dhxejjts sheriff types refuses a path a project's generator prints into git's own directory, or naming the repository itself, and then writes no file", () => {
  for (const path of [".git/hooks/pre-commit", "."]) {
    const root = codeProject();
    withGenerator(root, path);
    const report = writeTypes(root);
    assert.deepEqual(report.written, [], path);
    assert.ok(report.refusals.some((f) => f.message.includes(`prints ${path}`)), `${path}: ${report.refusals.map((f) => f.message).join("; ")}`);
  }
});
