import { test } from "node:test";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { approve } from "../../src/approvals.ts";
import { approvedWordings } from "../../src/approved-wording.ts";
import { reindex } from "../../src/reindex.ts";
import { loadSpecification, type SpecNode } from "../../src/spec-files.ts";
import { git } from "../code-project.ts";
import { file, node, OWNER, repo, sid } from "../fixture.ts";

/** A git repository in which the SpecSheriff guidelines are written, and whose own guidelines hold one rule listing two values. */
function listed(): string {
  const root = repo({
    "specs/_guidelines/spec.json": file("_guidelines", "spec", node("base", { kind: "section", text: "The base.", children: [node("listed rule"), node("other rule")] })),
    "specs/_guidelines/project.json": file("_guidelines", "project", node("project", { kind: "section", owners: [OWNER], text: "Ours.", children: [
      node("our list", { refs: [{ type: "refines", to: sid("listed rule") }], list: { of: "the values", members: ["one", "two"] } }),
    ] })),
  });
  reindex(root);
  git(root, "init", "-q");
  git(root, "config", "user.email", OWNER);
  git(root, "config", "user.name", "Owner");
  return root;
}
const commit = (root: string, message: string) => (git(root, "add", "-A"), git(root, "commit", "-qm", message));
const members = (n: SpecNode | undefined) => (n?.list as { members?: unknown[] } | undefined)?.members;
function setMembers(root: string, values: string[]): void {
  const path = join(root, "specs", "_guidelines", "project.json");
  const data = JSON.parse(readFileSync(path, "utf8"));
  data.nodes[0].children[0].list.members = values;
  data.nodes[0].children[0].status = "draft";
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
  reindex(root);
}
const wordings = (root: string) => approvedWordings(root, loadSpecification(root));

test("@spec s-a8fn72xa782wvbk treats a node that has never been approved as having no approved wording", () => {
  const root = listed();
  commit(root, "first");
  assert.equal(wordings(root).wording(sid("our list")), undefined);
});

test("@spec s-a8fn72xa782wvbk takes a node's last approved wording from the files of the specification where they hold it", () => {
  const root = listed();
  approve(root, [sid("our list")], { me: OWNER });
  assert.deepEqual(members(wordings(root).wording(sid("our list"))), ["one", "two"]);
});

test("@spec s-a8fn72xa782wvbk takes a node's last approved wording from the latest commit on the current branch whose files hold it, where the files of the specification hold a different wording", () => {
  const root = listed();
  approve(root, [sid("our list")], { me: OWNER });
  commit(root, "approved");
  setMembers(root, ["one", "two", "three"]);
  commit(root, "a draft");
  const found = wordings(root);
  assert.deepEqual(members(found.wording(sid("our list"))), ["one", "two"]);
  assert.deepEqual(found.named, []);
});

test("@spec s-a8fn72xa782wvbk reports a node whose last approved wording is found neither in the files nor on the branch, and takes the latest wording that the node's approval covered in a commit of the current branch", () => {
  const root = listed();
  approve(root, [sid("our list")], { me: OWNER });
  commit(root, "approved");
  setMembers(root, ["one", "two", "three"]);
  approve(root, [sid("our list")], { me: OWNER });
  setMembers(root, ["four"]);
  const found = wordings(root);
  assert.deepEqual(members(found.wording(sid("our list"))), ["one", "two"]);
  assert.deepEqual(found.named, [sid("our list")]);
});

test("@spec s-t9j29hppag2nren takes a rule's refines links from the latest commit that added its last approval, and from the files until that commit is made", () => {
  const root = listed();
  approve(root, [sid("our list")], { me: OWNER });
  const relink = (to: string) => {
    const path = join(root, "specs", "_guidelines", "project.json");
    const data = JSON.parse(readFileSync(path, "utf8"));
    data.nodes[0].children[0].refs = [{ type: "refines", to }];
    writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
    reindex(root);
  };
  const refined = () => wordings(root).links(sid("our list")).filter((r) => r.type === "refines").map((r) => r.to);
  relink(sid("other rule"));
  assert.deepEqual(refined(), [sid("other rule")]);
  commit(root, "approved, linked to the other rule");
  relink(sid("listed rule"));
  commit(root, "linked back");
  assert.deepEqual(refined(), [sid("other rule")]);
  // The same owner withdraws the approval and approves the same wording again: the commit that adds the approval again becomes the latest commit that added it.
  approve(root, [sid("our list")], { me: OWNER, withdraw: true });
  commit(root, "withdrawn");
  approve(root, [sid("our list")], { me: OWNER });
  assert.deepEqual(refined(), [sid("listed rule")], "the links of the files, until the commit that adds the approval again is made");
  commit(root, "approved again");
  relink(sid("other rule"));
  assert.deepEqual(refined(), [sid("listed rule")]);
});

/** Points the refines link of the rule "our list" at the given node, and reindexes the specification. */
function relink(root: string, to: string): void {
  const path = join(root, "specs", "_guidelines", "project.json");
  const data = JSON.parse(readFileSync(path, "utf8"));
  data.nodes[0].children[0].refs = [{ type: "refines", to }];
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
  reindex(root);
}

/**
 * The nodes that the rule "our list" refines, as a new run of the SpecSheriff tools finds them. The run is a separate
 * process, so that it holds nothing in memory that an earlier run read from git's history.
 */
function refinedInNewRun(root: string): string[] {
  const src = (name: string) => JSON.stringify(new URL(`../../src/${name}`, import.meta.url).href);
  const script = [
    `import { approvedWordings } from ${src("approved-wording.ts")};`,
    `import { loadSpecification } from ${src("spec-files.ts")};`,
    `const links = approvedWordings(process.argv[1], loadSpecification(process.argv[1])).links(process.argv[2]);`,
    `process.stdout.write(JSON.stringify(links.filter((r) => r.type === "refines").map((r) => r.to)));`,
  ].join("\n");
  const run = spawnSync(process.execPath, ["--input-type=module", "-e", script, root, sid("our list")], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  return JSON.parse(run.stdout);
}

test("@spec s-t9j29hppag2nren takes a rule's refines links from the latest commit that added its last approval in each new run, as commits withdraw the approval and add it again", () => {
  const root = listed();
  approve(root, [sid("our list")], { me: OWNER });
  relink(root, sid("other rule"));
  commit(root, "approved, linked to the other rule");
  assert.deepEqual(refinedInNewRun(root), [sid("other rule")]);
  relink(root, sid("listed rule"));
  commit(root, "linked back");
  assert.deepEqual(refinedInNewRun(root), [sid("other rule")]);
  approve(root, [sid("our list")], { me: OWNER, withdraw: true });
  commit(root, "withdrawn");
  approve(root, [sid("our list")], { me: OWNER });
  commit(root, "approved again");
  assert.deepEqual(refinedInNewRun(root), [sid("listed rule")]);
  relink(root, sid("other rule"));
  commit(root, "linked to the other rule again");
  assert.deepEqual(refinedInNewRun(root), [sid("listed rule")]);
});

test("@spec s-t9j29hppag2nren takes a rule's refines links from a commit of the current branch in a new run after the branch is reset to an earlier commit", () => {
  const root = listed();
  approve(root, [sid("our list")], { me: OWNER });
  relink(root, sid("other rule"));
  commit(root, "approved, linked to the other rule");
  const first = git(root, "rev-parse", "HEAD").stdout.trim();
  relink(root, sid("listed rule"));
  approve(root, [sid("our list")], { me: OWNER, withdraw: true });
  commit(root, "linked back, withdrawn");
  approve(root, [sid("our list")], { me: OWNER });
  commit(root, "approved again");
  assert.deepEqual(refinedInNewRun(root), [sid("listed rule")]);
  git(root, "reset", "-q", "--hard", first);
  assert.deepEqual(refinedInNewRun(root), [sid("other rule")]);
});

test("@spec s-t9j29hppag2nren takes a rule's refines links in a new run from a commit that a merge brings into the current branch, where that commit added the rule's last approval", () => {
  const root = listed();
  approve(root, [sid("our list")], { me: OWNER });
  relink(root, sid("other rule"));
  commit(root, "approved, linked to the other rule");
  assert.deepEqual(refinedInNewRun(root), [sid("other rule")]);
  git(root, "checkout", "-q", "-b", "side");
  relink(root, sid("listed rule"));
  approve(root, [sid("our list")], { me: OWNER, withdraw: true });
  commit(root, "linked back, withdrawn");
  approve(root, [sid("our list")], { me: OWNER });
  commit(root, "approved again");
  git(root, "checkout", "-q", "-");
  writeFileSync(join(root, "notes.txt"), "A change outside the specification.\n");
  commit(root, "notes");
  assert.equal(git(root, "merge", "-q", "--no-ff", "-m", "merge side", "side").status, 0);
  assert.deepEqual(refinedInNewRun(root), [sid("listed rule")]);
});
