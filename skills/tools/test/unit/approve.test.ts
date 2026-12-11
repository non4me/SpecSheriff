import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { approve, inForce } from "../../src/approvals.ts";
import { loadSpecification } from "../../src/spec-files.ts";
import { fingerprint, FIXTURES_RULE, LEVELS_RULE } from "../../src/model.ts";
import { loadSchema } from "../../src/schema.ts";
import { file, node, NONE, OWNER, repo, SCHEMA_VERSION, sid, table, taking, writing } from "../fixture.ts";
import { REPO } from "../repo.ts";

const OTHER = "other@example.org";

test("@spec s-upkur92ry6332y5 refuses a node of the SpecSheriff guidelines or of a chosen extension outside the repository where they are written, and writes nothing", () => {
  const root = taking();
  const before = readFileSync(join(root, "specs", "_guidelines", "project.json"), "utf8");
  assert.throws(() => approve(root, [LEVELS_RULE], { me: OWNER }), /no node in the files that the repository keeps holds this sid: .*SpecSheriff guidelines or of a chosen extension/);
  assert.throws(() => approve(root, [FIXTURES_RULE], { me: OWNER }), /SpecSheriff guidelines/);
  assert.equal(readFileSync(join(root, "specs", "_guidelines", "project.json"), "utf8"), before);
  assert.ok(!existsSync(join(root, "specs", "_guidelines", "spec.json")));
});

test("@spec s-xybjqp2rxh8gszf refuses to withdraw the approval of a node of the SpecSheriff guidelines or of a chosen extension outside the repository where they are written", () => {
  const root = taking();
  assert.throws(() => approve(root, [LEVELS_RULE], { me: OWNER, withdraw: true }), /SpecSheriff guidelines or of a chosen extension/);
  assert.ok(!existsSync(join(root, "specs", "_guidelines", "spec.json")));
});

function project() {
  return repo({
    "specs/_guidelines/project.json": file("_guidelines", "project", node("project", { kind: "section", owners: [OWNER, OTHER], children: [node("levels")] })),
    "specs/bank/00-bank.json": file("bank", "00-bank", node("header", { kind: "header", owners: ["bank@example.org"], level: "core", sections: [] })),
    "specs/bank/a.json": file("bank", "a", node("a", { kind: "section", children: [node("open")] })),
  });
}
const PROJECT = (root: string) => join(root, "specs", "_guidelines", "project.json");
const nodeOf = (root: string, name: string) => loadSpecification(root).nodes.get(sid(name))!.node;
const statusOf = (root: string, name: string) => nodeOf(root, name).status;
/** Sets the node's status in its file by hand, as an edit would. */
const setStatus = (root: string, status: string) => writeFileSync(PROJECT(root), readFileSync(PROJECT(root), "utf8").replace(/"status": "(approved|draft)"(?=,\n\s*"approval")/, `"status": "${status}"`));

/**
 * Asserts that the time is an RFC 3339 timestamp in UTC, precise to the second and ending with Z. It must be no earlier than
 * the start of the second in which `since` falls, and no later than the moment of the check.
 */
function recordedSince(time: string | undefined, since: number): void {
  assert.match(time ?? "", /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  const at = Date.parse(time!);
  assert.ok(at >= Math.floor(since / 1000) * 1000 && at <= Date.now(), `${time} is not the time of the run`);
}

test("@spec s-v4qus7raqnwzneb records the approval in the node's approval field: the fingerprint of the approved wording, the email address of whoever approved it, then the time at which the approval was recorded", () => {
  const root = project();
  const since = Date.now();
  approve(root, [sid("levels")], { me: OWNER });
  const at = nodeOf(root, "levels");
  assert.equal(at.status, "approved");
  assert.deepEqual(Object.keys(at.approval!), ["fingerprint", "by", "updatedAt"]);
  assert.equal(at.approval!.fingerprint, fingerprint(at));
  assert.equal(at.approval!.by, OWNER);
  recordedSince(at.approval!.updatedAt, since);
});

/** Records the node "levels" as approved by the independent reviewer on OWNER's behalf, as `sheriff request-approval` records such an approval. */
function approvedByReviewer(root: string): void {
  const data = JSON.parse(readFileSync(PROJECT(root), "utf8"));
  const levels = data.nodes[0].children[0];
  levels.status = "approved";
  levels.approval = { fingerprint: fingerprint(nodeOf(root, "levels")), by: OWNER, byReviewer: true, updatedAt: "2026-12-01T10:00:00Z" };
  writeFileSync(PROJECT(root), JSON.stringify(data, null, 2) + "\n");
}

test("@spec s-v4qus7raqnwzneb keeps byReviewer, between by and withdrawnBy, when an approval that the reviewer gave is withdrawn", () => {
  const root = project();
  approvedByReviewer(root);
  approve(root, [sid("levels")], { me: OTHER, withdraw: true });
  const approval = nodeOf(root, "levels").approval!;
  assert.deepEqual(Object.keys(approval), ["fingerprint", "by", "byReviewer", "withdrawnBy", "updatedAt"]);
  assert.equal(approval.byReviewer, true);
  assert.equal(approval.by, OWNER);
});

test("@spec s-v4qus7raqnwzneb the schema of a node accepts byReviewer only as true, and an approval that the reviewer gave is in force", () => {
  const was = process.env.SPECSHERIFF_GUIDELINES_REPO;
  writing(REPO);
  const schema = loadSchema(REPO);
  writing(was ?? null);
  const rule = (byReviewer: unknown) => ({
    schemaVersion: SCHEMA_VERSION,
    scope: "x",
    section: "x",
    nodes: [{ location: "x/1", sid: sid("ok"), kind: "TextRule", title: "t", status: "approved", approval: { fingerprint: "0".repeat(64), by: OWNER, byReviewer, updatedAt: "2026-12-01T10:00:00Z" }, text: "", refs: [] }],
  });
  assert.deepEqual(schema.check(rule(true)), []);
  for (const wrong of [false, "true", 1]) assert.notDeepEqual(schema.check(rule(wrong)), [], String(wrong));
  const n = node("rule");
  assert.equal(inForce({ ...n, approval: { fingerprint: fingerprint(n), by: OWNER, byReviewer: true } }, fingerprint(n)), true);
});

test("@spec s-upkur92ry6332y5 replaces an approval that the reviewer gave with the owner's own approval, even where the reviewer's approval is of the current wording", () => {
  const root = project();
  approvedByReviewer(root);
  const since = Date.now();
  approve(root, [sid("levels")], { me: OTHER });
  const at = nodeOf(root, "levels");
  assert.deepEqual(Object.keys(at.approval!), ["fingerprint", "by", "updatedAt"]);
  assert.equal(at.approval!.fingerprint, fingerprint(at));
  assert.equal(at.approval!.by, OTHER);
  recordedSince(at.approval!.updatedAt, since);
  assert.equal(at.status, "approved");
});

test("@spec s-v4qus7raqnwzneb an approval that an earlier release recorded holds no updatedAt until sheriff approve --withdraw changes it", () => {
  const root = project();
  approve(root, [sid("levels")], { me: OWNER });
  // The approval as a release before 0.9.0 wrote it, without the time.
  writeFileSync(PROJECT(root), readFileSync(PROJECT(root), "utf8").replace(/,\n\s*"updatedAt": "[^"]+"/, ""));
  assert.deepEqual(Object.keys(nodeOf(root, "levels").approval!), ["fingerprint", "by"]);
  const since = Date.now();
  approve(root, [sid("levels")], { me: OTHER, withdraw: true });
  const approval = nodeOf(root, "levels").approval!;
  assert.deepEqual(Object.keys(approval), ["fingerprint", "by", "withdrawnBy", "updatedAt"]);
  recordedSince(approval.updatedAt, since);
});

test("@spec s-v4qus7raqnwzneb the schema of a node accepts updatedAt only as an RFC 3339 timestamp in UTC, precise to the second and ending with Z", () => {
  // The SpecSheriff guidelines are written in this repository, so its own schema is the one that the tools apply here.
  const was = process.env.SPECSHERIFF_GUIDELINES_REPO;
  writing(REPO);
  const schema = loadSchema(REPO);
  writing(was ?? null);
  const rule = (updatedAt: string) => ({
    schemaVersion: SCHEMA_VERSION,
    scope: "x",
    section: "x",
    nodes: [{ location: "x/1", sid: sid("ok"), kind: "TextRule", title: "t", status: "approved", approval: { fingerprint: "0".repeat(64), by: OWNER, updatedAt }, text: "", refs: [] }],
  });
  assert.deepEqual(schema.check(rule("2026-11-30T15:42:07Z")), []);
  for (const wrong of ["2026-11-30T15:42:07.123Z", "2026-11-30T15:42:07+00:00", "2026-11-30 15:42:07Z", "2026-11-30"]) {
    assert.notDeepEqual(schema.check(rule(wrong)), [], wrong);
  }
});

test("@spec s-v4qus7raqnwzneb counts an approval as in force where the node's approval holds the fingerprint of its current wording and no withdrawnBy", () => {
  const n = node("rule");
  const print = fingerprint(n);
  assert.equal(inForce(n, print), false, "a node that has never been approved");
  assert.equal(inForce({ ...n, approval: { fingerprint: print, by: OWNER } }, print), true);
  assert.equal(inForce({ ...n, approval: { fingerprint: "0".repeat(64), by: OWNER } }, print), false, "an approval of another wording");
  assert.equal(inForce({ ...n, approval: { fingerprint: print, by: OWNER, withdrawnBy: OTHER } }, print), false, "a withdrawn approval");
});

test("@spec s-f5brvuuu6xmkj6t leaves the node's approval out of the fingerprint of its wording", () => {
  const n = node("rule");
  assert.equal(fingerprint({ ...n, approval: { fingerprint: "0".repeat(64), by: OWNER, withdrawnBy: OTHER } }), fingerprint(n));
});

test("@spec s-67vekyup7y8smap lets any one of a node's owners approve it, the approval naming which", () => {
  const root = project();
  approve(root, [sid("levels")], { me: OTHER });
  assert.equal(statusOf(root, "levels"), "approved");
  assert.equal(nodeOf(root, "levels").approval!.by, OTHER);
});

test("@spec s-upkur92ry6332y5 leaves the node's approval as it is where an approval of its current wording is already in force, and only sets the status", () => {
  const root = project();
  approve(root, [sid("levels")], { me: OWNER });
  const first = nodeOf(root, "levels").approval;
  setStatus(root, "draft");
  approve(root, [sid("levels")], { me: OTHER });
  assert.deepEqual(nodeOf(root, "levels").approval, first, "the approval, its time included, as the first run wrote it");
  assert.equal(statusOf(root, "levels"), "approved");
});

test("@spec s-upkur92ry6332y5 writes the fingerprint of the current wording, the email address of whoever approves it and the time at which the command runs, in place of whatever the approval held", () => {
  const root = project();
  approve(root, [sid("levels")], { me: OWNER });
  approve(root, [sid("levels")], { me: OWNER, withdraw: true });
  writeFileSync(PROJECT(root), readFileSync(PROJECT(root), "utf8").replace("What levels requires.", "What levels requires now."));
  const since = Date.now();
  approve(root, [sid("levels")], { me: OTHER });
  const at = nodeOf(root, "levels");
  const { updatedAt, ...rest } = at.approval!;
  assert.deepEqual(rest, { fingerprint: fingerprint(at), by: OTHER });
  recordedSince(updatedAt, since);
});

test("@spec s-upkur92ry6332y5 refuses to approve a section and a domain's header, whose approval status is derived", () => {
  const root = project();
  assert.throws(() => approve(root, [sid("project")], { me: OWNER }), /section/);
  assert.throws(() => approve(root, [sid("header")], { me: "bank@example.org" }), /header/);
  assert.equal(nodeOf(root, "project").approval, undefined);
  assert.equal(nodeOf(root, "header").approval, undefined);
});

test("@spec s-xybjqp2rxh8gszf refuses to withdraw the approval of a section and of a domain's header, whose approval status is derived", () => {
  const root = project();
  assert.throws(() => approve(root, [sid("project")], { me: OWNER, withdraw: true }), /section/);
  assert.throws(() => approve(root, [sid("header")], { me: "bank@example.org", withdraw: true }), /header/);
  assert.equal(nodeOf(root, "project").approval, undefined);
});

test("@spec s-67vekyup7y8smap refuses a node none of whose owners is the one approving, naming its owners, and approves none of those named", () => {
  const root = project();
  assert.throws(() => approve(root, [sid("levels"), sid("open")], { me: OWNER }), /bank@example\.org/);
  assert.equal(statusOf(root, "levels"), "draft");
  assert.equal(nodeOf(root, "levels").approval, undefined);
});

test("@spec s-upkur92ry6332y5 refuses a sid no node holds, and a node no owner is named for", () => {
  assert.throws(() => approve(project(), [NONE], { me: OWNER }), new RegExp(NONE));
  const lone = repo({ "specs/contracts/c.json": file("contracts", "c", node("lone")) });
  assert.throws(() => approve(lone, [sid("lone")], { me: OWNER }), /no owner/);
});

test("@spec s-xybjqp2rxh8gszf withdraws an approval on behalf of whoever runs it: writes withdrawnBy with that person's email address and updatedAt with the time at which the command runs, and makes the node a draft", () => {
  const root = project();
  approve(root, [sid("levels")], { me: OWNER });
  const since = Date.now();
  approve(root, [sid("levels")], { me: "someone@example.org", withdraw: true });
  const at = nodeOf(root, "levels");
  assert.equal(at.status, "draft");
  const { updatedAt, ...rest } = at.approval!;
  assert.deepEqual(rest, { fingerprint: fingerprint(at), by: OWNER, withdrawnBy: "someone@example.org" });
  assert.deepEqual(Object.keys(at.approval!), ["fingerprint", "by", "withdrawnBy", "updatedAt"]);
  recordedSince(updatedAt, since);
  approve(root, [sid("levels")], { me: OWNER });
  assert.deepEqual(Object.keys(nodeOf(root, "levels").approval!), ["fingerprint", "by", "updatedAt"]);
  assert.equal(statusOf(root, "levels"), "approved");
});

test("@spec s-xybjqp2rxh8gszf withdraws the approval whether or not it is of the node's current wording, and leaves the approval as it is where it holds withdrawnBy, and changes nothing where the node has no approval", () => {
  const root = project();
  approve(root, [sid("levels")], { me: OWNER });
  const earlier = fingerprint(nodeOf(root, "levels"));
  writeFileSync(PROJECT(root), readFileSync(PROJECT(root), "utf8").replace("What levels requires.", "What levels requires now."));
  approve(root, [sid("levels")], { me: OTHER, withdraw: true });
  const withdrawn = nodeOf(root, "levels").approval!;
  const { updatedAt: _, ...rest } = withdrawn;
  assert.deepEqual(rest, { fingerprint: earlier, by: OWNER, withdrawnBy: OTHER });
  approve(root, [sid("levels")], { me: OWNER, withdraw: true });
  assert.deepEqual(nodeOf(root, "levels").approval, withdrawn, "the first withdrawal, its time included");
  approve(root, [sid("open")], { me: OWNER, withdraw: true });
  assert.equal(nodeOf(root, "open").approval, undefined);
  assert.equal(statusOf(root, "open"), "draft");
});

/** A project with one TableRule that has two rows, each with a node in its first cell. */
const tableProject = () => repo({
  "specs/_guidelines/project.json": file("_guidelines", "project", node("project", { kind: "section", owners: [OWNER], children: [node("levels")] })),
  "specs/contracts/c.json": file("contracts", "c", node("rules", { kind: "section", children: [table("checks", [["first check", "refused"], ["second check", "reported"]])] })),
});

test("@spec s-upkur92ry6332y5 approves each node in the cells of a TableRule together with the table", () => {
  const root = tableProject();
  approve(root, [sid("checks")], { me: OWNER });
  assert.deepEqual(["checks", "first check", "second check"].map((n) => statusOf(root, n)), ["approved", "approved", "approved"]);
  for (const n of ["checks", "first check", "second check"]) assert.equal(nodeOf(root, n).approval!.by, OWNER, n);
});

test("@spec s-xybjqp2rxh8gszf withdraws only the approval of a TableRule itself and leaves the nodes in its cells approved", () => {
  const root = tableProject();
  approve(root, [sid("checks")], { me: OWNER });
  approve(root, [sid("checks")], { me: OWNER, withdraw: true });
  assert.deepEqual(["checks", "first check", "second check"].map((n) => statusOf(root, n)), ["draft", "approved", "approved"]);
  assert.equal(nodeOf(root, "checks").approval!.withdrawnBy, OWNER);
  assert.equal(nodeOf(root, "first check").approval!.withdrawnBy, undefined);
});
