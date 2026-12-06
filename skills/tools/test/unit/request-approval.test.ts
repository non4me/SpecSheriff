import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { approve } from "../../src/approvals.ts";
import { fingerprint, LEVELS_RULE } from "../../src/model.ts";
import { reindex } from "../../src/reindex.ts";
import { checkRequest, parseRequest, type CheckedRequest, type RequestCase } from "../../src/request-approval.ts";
import { projectFolderName } from "../../src/transcripts.ts";
import { BASE, file, node, NONE, OWNER, repo, sid, table, taking } from "../fixture.ts";

const OTHER = "other@example.org";
const A_FILE = join("specs", "base", "a.json");

/** Runs git in the repository, with the given variables added to its environment. */
const git = (root: string, args: string[], env: Record<string, string> = {}) => spawnSync("git", args, { cwd: root, encoding: "utf8", env: { ...process.env, ...env } });

/** Changes the nodes of the base specification's file and reindexes. */
function editBase(root: string, change: (nodes: any[]) => void): void {
  const path = join(root, A_FILE);
  const data = JSON.parse(readFileSync(path, "utf8"));
  change(data.nodes);
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
  reindex(root);
}
const named = (nodes: any[], name: string) => nodes.find((n) => n.sid === sid(name));

/**
 * A git repository with a base specification and a technical appendix, committed. The owner approved "idle limit",
 * "renamed" and "withdrawn"; the approval of "withdrawn" is withdrawn, and "renamed" has been reworded since its approval.
 * "their rule" belongs to a section that names another owner, who approved it.
 */
function project({ strict = false } = {}): { root: string; config: string } {
  const root = repo({
    "sheriff.config.json": { code: [], tests: [], ...(strict ? { strict: [{ on: true, by: OWNER }] } : {}) },
    "specs/_guidelines/spec.json": BASE,
    "specs/_guidelines/project.json": file("_guidelines", "project", node("project", { kind: "section", owners: [OWNER], text: "Ours.", children: [node("ours")] })),
    "specs/base/a.json": file("base", "a",
      node("sessions", { kind: "section", text: "Sessions.", children: [
        node("idle limit"), node("drafted rule"), node("renamed"), node("never approved"), node("withdrawn"), table("checks", [["first check", "refused"]]),
      ] }),
      node("theirs", { kind: "section", owners: [OTHER], text: "Theirs.", children: [node("their rule")] }),
    ),
    "specs/tech/base.json": file("tech", "base", node("base tech", { kind: "section", text: "Built.", children: [
      node("sessions built", { kind: "section", title: "sessions", text: "Built.", children: [
        node("timeout", { refs: [{ type: "implements", to: sid("idle limit") }] }),
        node("stack note"),
      ] }),
    ] })),
  });
  reindex(root);
  approve(root, [sid("idle limit"), sid("renamed"), sid("withdrawn")], { me: OWNER });
  approve(root, [sid("their rule")], { me: OTHER });
  approve(root, [sid("withdrawn")], { me: OWNER, withdraw: true });
  reindex(root);
  editBase(root, (nodes) => {
    const renamed = named(nodes[0].children, "renamed");
    renamed.text = "What renamed requires, with the term renamed.";
    renamed.status = "draft";
  });
  git(root, ["init", "-q"]);
  git(root, ["config", "user.email", OWNER]);
  git(root, ["config", "user.name", "Owner"]);
  git(root, ["add", "-A"]);
  git(root, ["commit", "-qm", "first"]);
  return { root, config: join(root, "..", `claude-${Math.random().toString(36).slice(2)}`) };
}

/** Writes a transcript in which the person typed the message at the given time, in the project's root folder. */
function typed(root: string, config: string, text: string, timestamp: string): void {
  const dir = join(config, "projects", projectFolderName(root));
  mkdirSync(dir, { recursive: true });
  const line = { type: "user", message: { role: "user", content: text }, timestamp, origin: { kind: "human" }, promptSource: "typed", cwd: root, sessionId: "s1" };
  writeFileSync(join(dir, "s1.jsonl"), JSON.stringify(line) + "\n", { flag: "a" });
}

const LATER = () => new Date(Date.now() + 60_000).toISOString();
const decision = (quote: string): RequestCase => ({ kind: "decision", quote });
const check = (root: string, config: string, sids: string[], request: RequestCase, me = OWNER) => checkRequest(root, sids, request, { me, configDir: config, env: {} });
const reasons = (checked: CheckedRequest, name: string) => (checked.refused.find((r) => r.sid === (name.startsWith("s-") ? name : sid(name)))?.reasons ?? []).join("\n");

test("@spec s-tq39ewyqr8u2wnt reads the sids and exactly one of --decision, --implements and --replacement, the file of --decision holding the quoted message", () => {
  const dir = mkdtempSync(join(tmpdir(), "sheriff-request-"));
  const quote = join(dir, "quote.txt");
  writeFileSync(quote, "Yes, remove the section.\n");
  const [a, b, rule] = [sid("idle limit"), sid("renamed"), sid("drafted rule")];
  assert.deepEqual(parseRequest([a, "--decision", quote, b]), { sids: [a, b], request: { kind: "decision", quote: "Yes, remove the section.\n" } });
  assert.deepEqual(parseRequest(["--implements", rule, a]), { sids: [a], request: { kind: "implements", rule } });
  assert.deepEqual(parseRequest(["--replacement", a]), { sids: [a], request: { kind: "replacement" } });
  for (const args of [[a], ["--replacement", "--implements", rule, a], ["--decision", quote, "--replacement", a]]) {
    assert.throws(() => parseRequest(args), /exactly one of --decision, --implements and --replacement/, args.join(" "));
  }
  assert.throws(() => parseRequest(["--decision"]), /--decision needs the file/);
  assert.throws(() => parseRequest(["--implements"]), /--implements needs the sid/);
  assert.throws(() => parseRequest(["--replacement"]), /name the sid of every node/);
});

test("@spec s-tq39ewyqr8u2wnt refuses to run where git's configuration sets no email address", () => {
  const { root, config } = project();
  assert.throws(() => check(root, config, [sid("renamed")], { kind: "replacement" }, ""), /git config user\.email/);
});

test("@spec s-tq39ewyqr8u2wnt refuses a sid that sheriff approve refuses for a reason that does not concern the node's owners, and approves a node in a cell of a TableRule only where the request names it", () => {
  const { root, config } = project();
  typed(root, config, "Agreed.", LATER());
  const checked = check(root, config, [NONE, sid("sessions"), sid("checks")], decision("Agreed."));
  assert.match(reasons(checked, NONE), /no node in the files that the repository keeps holds this sid/);
  assert.match(reasons(checked, "sessions"), /a section, whose status is built from the nodes under it/);
  assert.deepEqual(checked.due, [sid("checks")]);
  assert.deepEqual(check(root, config, [sid("first check")], decision("Agreed.")).due, [sid("first check")]);
  const taken = taking();
  assert.match(reasons(check(taken, config, [LEVELS_RULE], decision("Agreed.")), LEVELS_RULE), /SpecSheriff guidelines or of a chosen extension/);
});

test("@spec s-m76xuqwahcmak4r refuses every node while the specification's strict flag is on", () => {
  const { root, config } = project({ strict: true });
  typed(root, config, "Agreed.", LATER());
  const checked = check(root, config, [sid("drafted rule")], decision("Agreed."));
  assert.deepEqual(checked.due, []);
  assert.match(reasons(checked, "drafted rule"), /strict flag is on/);
});

test("@spec s-m76xuqwahcmak4r refuses a node of which the person that the agent is working with is not an owner, and one whose last approval someone has withdrawn", () => {
  const { root, config } = project();
  const checked = check(root, config, [sid("their rule"), sid("withdrawn")], { kind: "replacement" });
  assert.deepEqual(checked.due, []);
  assert.match(reasons(checked, "their rule"), new RegExp(`its owners are ${OTHER}, not ${OWNER}`));
  assert.match(reasons(checked, "withdrawn"), new RegExp(`${OWNER} withdrew its last approval`));
});

test("@spec s-m76xuqwahcmak4r in the case of an owner's decision, refuses every node where the quoted message is not one that the person typed, and a node whose last approval was recorded after the person typed it", () => {
  const { root, config } = project();
  const absent = check(root, config, [sid("drafted rule"), sid("renamed")], decision("The owner chose wording B."));
  assert.deepEqual(absent.due, []);
  for (const name of ["drafted rule", "renamed"]) assert.match(reasons(absent, name), /the quoted message is not a message that was typed into one of the project's sessions/);
  typed(root, config, "B", "2020-01-01T00:00:00.000Z");
  const early = check(root, config, [sid("drafted rule"), sid("renamed")], decision("B"));
  assert.deepEqual(early.due, [sid("drafted rule")]);
  assert.match(reasons(early, "renamed"), /its last approval was recorded at .*, after the quoted message was typed at 2020-01-01T00:00:00\.000Z/);
  assert.equal(early.message?.text, "B");
  typed(root, config, "C", LATER());
  assert.deepEqual(check(root, config, [sid("drafted rule"), sid("renamed")], decision("C")).due, [sid("drafted rule"), sid("renamed")]);
});

test("@spec s-tq39ewyqr8u2wnt takes the time of an approval that holds no updatedAt from the committer date of the latest commit that recorded it, and refuses the node where no commit did", () => {
  const { root, config } = project();
  const legacy = () => editBase(root, (nodes) => {
    const n = named(nodes[0].children, "drafted rule");
    n.status = "approved";
    n.approval = { fingerprint: fingerprint(n), by: OWNER };
  });
  legacy();
  typed(root, config, "Before.", "2025-06-01T00:00:00.000Z");
  typed(root, config, "After.", "2026-06-01T00:00:00.000Z");
  assert.match(reasons(check(root, config, [sid("drafted rule")], decision("After.")), "drafted rule"), /no commit records when its last approval was given/);
  git(root, ["add", "-A"]);
  git(root, ["commit", "-qm", "approved by an earlier release"], { GIT_COMMITTER_DATE: "2026-01-01T00:00:00Z" });
  assert.match(reasons(check(root, config, [sid("drafted rule")], decision("Before.")), "drafted rule"), /recorded at 2026-01-01T00:00:00Z, after the quoted message was typed at 2025-06-01/);
  assert.deepEqual(check(root, config, [sid("drafted rule")], decision("After.")).due, [sid("drafted rule")]);
});

test("@spec s-m76xuqwahcmak4r in the case of a node of the technical appendix, refuses a node outside the appendix, a rule that is not an approved rule of the base specification, and a node with no implements link to the rule", () => {
  const { root, config } = project();
  const implementing = (rule: string, ...names: string[]) => check(root, config, names.map((n) => sid(n)), { kind: "implements", rule: sid(rule) });
  const good = implementing("idle limit", "timeout", "stack note", "drafted rule");
  assert.deepEqual(good.due, [sid("timeout")]);
  assert.match(reasons(good, "stack note"), new RegExp(`no implements link to ${sid("idle limit")}`));
  assert.match(reasons(good, "drafted rule"), /not a node of the technical appendix/);
  assert.match(reasons(implementing("drafted rule", "timeout"), "timeout"), new RegExp(`${sid("drafted rule")} .*is a draft`));
  assert.match(reasons(implementing("ours", "timeout"), "timeout"), new RegExp(`${sid("ours")} .*is not a rule of the base specification`));
});

test("@spec s-m76xuqwahcmak4r in the case of a replacement that keeps a node's meaning, refuses a node that has never been approved", () => {
  const { root, config } = project();
  const checked = check(root, config, [sid("never approved"), sid("renamed")], { kind: "replacement" });
  assert.deepEqual(checked.due, [sid("renamed")]);
  assert.match(reasons(checked, "never approved"), /has never been approved/);
});
