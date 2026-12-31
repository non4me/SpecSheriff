import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { approve } from "../../src/approvals.ts";
import { fingerprint, LEVELS_RULE } from "../../src/model.ts";
import { reindex } from "../../src/reindex.ts";
import { checkRequest, parseRequest, REQUEST_PROMPT, REQUEST_SCHEMA, REQUEST_TASK, requestApproval, type CheckedRequest, type RequestCase } from "../../src/request-approval.ts";
import { agyRunner, claudeRunner, codexRunner, geminiRunner, qwenRunner, reviewInput, taskReviewInput, type Runner } from "../../src/review.ts";
import { loadSpecification } from "../../src/spec-files.ts";
import { findQuoted, projectFolderName } from "../../src/transcripts.ts";
import { agentWrote, typedIntoAntigravity } from "../antigravity-sessions.ts";
import { cite, commitAll, stepText, taskText } from "../code-project.ts";
import { geminiTranscript, logs, qwenTranscript, typedIntoGemini } from "../gemini-qwen-sessions.ts";
import { fakeRunners } from "../fake-runners.ts";
import { BASE, file, node, NONE, OWNER, repo, sid, table, taking } from "../fixture.ts";
import { gitConfig } from "../repo.ts";

const OTHER = "other@example.org";
const A_FILE = join("specs", "base", "a.json");

/** Runs git in the repository, with the given variables added to its environment. */
const git = (root: string, args: string[], env: Record<string, string> = {}) => spawnSync("git", args, { cwd: root, encoding: "utf8", env: { ...process.env, ...env } });

/** Changes the nodes of the base specification's file and reindexes the specification. */
function editBase(root: string, change: (nodes: any[]) => void): void {
  const path = join(root, A_FILE);
  const data = JSON.parse(readFileSync(path, "utf8"));
  change(data.nodes);
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
  reindex(root);
}
const named = (nodes: any[], name: string) => nodes.find((n) => n.sid === sid(name));
/** Turns nodes of the base specification into drafts without changing their wording, so that each approval of that wording stays in force. */
const redraft = (root: string, ...names: string[]) => editBase(root, (nodes) => {
  for (const name of names) named(nodes.flatMap((n) => n.children), name).status = "draft";
});

/**
 * A git repository with a base specification and a technical appendix, all committed. The owner approved "idle limit",
 * "renamed" and "withdrawn"; the approval of the node "withdrawn" has been withdrawn, and "renamed" has been reworded since its approval.
 * "their rule" belongs to a section that names another owner, who approved it. The approved wordings are committed before
 * "renamed" is reworded, so that the history of its file holds its wording at its last approval.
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
  git(root, ["init", "-q"]);
  git(root, ["config", "user.email", OWNER]);
  git(root, ["config", "user.name", "Owner"]);
  git(root, ["add", "-A"]);
  git(root, ["commit", "-qm", "approved"]);
  editBase(root, (nodes) => {
    const renamed = named(nodes[0].children, "renamed");
    renamed.text = "What renamed requires, with the term renamed.";
    renamed.status = "draft";
  });
  git(root, ["add", "-A"]);
  git(root, ["commit", "-qm", "renamed"]);
  return { root, config: join(root, "..", `claude-${Math.random().toString(36).slice(2)}`) };
}

/** Writes a transcript of a session started in the project's root folder, in which the user typed the given message at the given time. */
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

test("@spec s-tq39ewyqr8u2wnt reads the sids of the nodes and exactly one of --decision, --implements and --replacement, the file given to --decision holding the quoted message", () => {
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

test("@spec s-tq39ewyqr8u2wnt refuses a sid that sheriff approve refuses for a reason that does not concern the node's owners, and passes a node in a cell of a TableRule to the reviewer only where the request names that node itself", () => {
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

test("@spec s-m76xuqwahcmak4r while the specification's strict flag is on, refuses every node other than one whose owner's own approval of its current wording is in force", () => {
  const { root, config } = project({ strict: true });
  typed(root, config, "Agreed.", LATER());
  const checked = check(root, config, [sid("drafted rule")], decision("Agreed."));
  assert.deepEqual(checked.due, []);
  assert.match(reasons(checked, "drafted rule"), /strict flag is on/);
});

test("@spec s-m76xuqwahcmak4r refuses a node whose owners do not include the person that the agent is working with, and one whose last approval someone has withdrawn", () => {
  const { root, config } = project();
  editBase(root, (nodes) => Object.assign(named(nodes[1].children, "their rule"), { text: "What their rule requires now.", status: "draft" }));
  const checked = check(root, config, [sid("their rule"), sid("withdrawn")], { kind: "replacement" });
  assert.deepEqual(checked.due, []);
  assert.match(reasons(checked, "their rule"), new RegExp(`its owners are ${OTHER}, not ${OWNER}`));
  assert.match(reasons(checked, "withdrawn"), new RegExp(`${OWNER} withdrew its last approval`));
});

test("@spec s-m76xuqwahcmak4r in the case of an owner's decision, refuses every node for which the quoted message is not one that the person that the agent is working with typed, and a node whose last approval was recorded after that person typed the message", () => {
  const { root, config } = project();
  const absent = check(root, config, [sid("drafted rule"), sid("renamed")], decision("The owner chose wording B."));
  assert.deepEqual(absent.due, []);
  for (const name of ["drafted rule", "renamed"]) assert.match(reasons(absent, name), /the quoted message is not a message that was typed into one of the project's sessions in Claude Code, Antigravity CLI, OpenCode, Pi, Gemini CLI or Qwen Code,/);
  typed(root, config, "B", "2020-01-01T00:00:00.000Z");
  const early = check(root, config, [sid("drafted rule"), sid("renamed")], decision("B"));
  assert.deepEqual(early.due, [sid("drafted rule")]);
  assert.match(reasons(early, "renamed"), /its last approval was recorded at .*, after the quoted message was typed at 2020-01-01T00:00:00\.000Z/);
  assert.equal(early.message?.text, "B");
  typed(root, config, "C", LATER());
  assert.deepEqual(check(root, config, [sid("drafted rule"), sid("renamed")], decision("C")).due, [sid("drafted rule"), sid("renamed")]);
});

test("@spec s-tq39ewyqr8u2wnt for an approval that holds no updatedAt, takes its time from the committer date of the latest commit that recorded that approval, and refuses to approve the node where no commit did", () => {
  const { root, config } = project();
  const legacy = () => editBase(root, (nodes) => {
    const n = named(nodes[0].children, "drafted rule");
    n.approval = { fingerprint: fingerprint(n), by: OWNER };
    n.text = "What drafted rule requires, reworded since that approval.";
  });
  legacy();
  typed(root, config, "Before.", "2025-06-01T00:00:00.000Z");
  typed(root, config, "After.", "2026-06-01T00:00:00.000Z");
  assert.match(reasons(check(root, config, [sid("drafted rule")], decision("After.")), "drafted rule"), /no commit records when its last approval was given/);
  git(root, ["add", "-A"]);
  git(root, ["commit", "-qm", "approved by an earlier release"], { GIT_COMMITTER_DATE: "2026-01-01T00:00:00Z" });
  assert.match(reasons(check(root, config, [sid("drafted rule")], decision("Before.")), "drafted rule"), /recorded at 2026-01-01T00:00:00Z, after the quoted message was typed at 2025-06-01/);
  assert.deepEqual(check(root, config, [sid("drafted rule")], decision("After.")).due, [sid("drafted rule")]);
  // A later commit that changes the node but not its approval does not change the time of that approval.
  editBase(root, (nodes) => (named(nodes[0].children, "drafted rule").text = "What drafted rule requires, reworded once more."));
  git(root, ["add", "-A"]);
  git(root, ["commit", "-qm", "reworded"], { GIT_COMMITTER_DATE: "2026-09-01T00:00:00Z" });
  assert.deepEqual(check(root, config, [sid("drafted rule")], decision("After.")).due, [sid("drafted rule")]);
  assert.match(reasons(check(root, config, [sid("drafted rule")], decision("Before.")), "drafted rule"), /recorded at 2026-01-01T00:00:00Z/);
  // Where the approval changed to another one and back, its time is that of the latest commit in which it changed to what it holds now.
  const { fingerprint: first } = approvalOf(root, "drafted rule").approval!;
  for (const [print, date] of [["0".repeat(64), "2026-09-02T00:00:00Z"], [first, "2026-09-03T00:00:00Z"]] as const) {
    editBase(root, (nodes) => (named(nodes[0].children, "drafted rule").approval.fingerprint = print));
    git(root, ["add", "-A"]);
    git(root, ["commit", "-qm", "another approval"], { GIT_COMMITTER_DATE: date });
  }
  assert.match(reasons(check(root, config, [sid("drafted rule")], decision("After.")), "drafted rule"), /recorded at 2026-09-03T00:00:00Z, after the quoted message was typed at 2026-06-01/);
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

/** A runner that records the input and the settings it was given, and answers with the verdict that `nodes` builds from the sids that the runner is given. */
function reviewer(nodes: (given: string[]) => object[]): Runner & { input: string; settings: unknown; task: unknown } {
  const run = ((input: string, settings: unknown, task: unknown) => {
    Object.assign(run, { input, settings, task });
    const given = [...input.matchAll(/^## \S+ .*\((s-[2-9a-hjkmnp-z]{15})\)$/gm)].map((m) => m[1]!);
    return { status: "ok", out: JSON.stringify({ nodes: nodes([...new Set(given)]) }) };
  }) as unknown as Runner & { input: string; settings: unknown; task: unknown };
  return run;
}
const falls = (...names: string[]) => (given: string[]) => given.map((s) => ({ sid: s, falls: names.some((n) => sid(n) === s), reasons: names.some((n) => sid(n) === s) ? [] : ["it states more than the decision settles"] }));
const request = (root: string, config: string, sids: string[], req: RequestCase, run: Runner, notice?: (m: string) => void) =>
  requestApproval(root, sids, req, { me: OWNER, run, configDir: config, env: {}, ...(notice ? { notice } : {}) });
const approvalOf = (root: string, name: string) => loadSpecification(root).nodes.get(sid(name))!.node;

/** Runs `body` with `GIT_CONFIG_GLOBAL` set to the path of a new file that serves as the user's global git configuration and holds the `settings` of the reviewer's runner. */
function withUserConfig<T>(settings: Record<string, string>, body: () => T): T {
  const config = gitConfig();
  for (const [key, value] of Object.entries(settings)) spawnSync("git", ["config", "--file", config, `specsheriff.review.${key}`, value]);
  const saved = process.env.GIT_CONFIG_GLOBAL;
  process.env.GIT_CONFIG_GLOBAL = config;
  try {
    return body();
  } finally {
    process.env.GIT_CONFIG_GLOBAL = saved;
  }
}

test("@spec s-xh3pb9bhmkugvys runs the reviewer on the nodes that pass the checks, other than one whose owner's own approval of its current wording is in force, and records an approval of each node that the verdict finds to fall under the case that the request names", () => {
  const { root, config } = project();
  typed(root, config, "Agreed.", LATER());
  const run = reviewer(falls("drafted rule"));
  const started = Date.now();
  const outcomes = request(root, config, [sid("idle limit"), sid("drafted rule"), sid("never approved"), sid("withdrawn")], decision("Agreed."), run);
  const ended = Date.now();
  for (const leftOut of ["idle limit", "withdrawn"]) assert.doesNotMatch(run.input, new RegExp(`\\(${sid(leftOut)}\\)`), leftOut);
  assert.deepEqual(outcomes.map((o) => [o.sid, o.approved]), [[sid("idle limit"), true], [sid("drafted rule"), true], [sid("never approved"), false], [sid("withdrawn"), false]]);
  assert.match(outcomes[2]!.reasons.join("\n"), /it states more than the decision settles/);
  const drafted = approvalOf(root, "drafted rule");
  assert.equal(drafted.status, "approved");
  assert.deepEqual(Object.keys(drafted.approval!), ["fingerprint", "by", "byReviewer", "updatedAt"]);
  assert.deepEqual([drafted.approval!.fingerprint, drafted.approval!.by, drafted.approval!.byReviewer], [fingerprint(drafted), OWNER, true]);
  assert.match(drafted.approval!.updatedAt!, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  // The time is precise to the second, so it can be up to a second earlier than the start of the run.
  const written = Date.parse(drafted.approval!.updatedAt!);
  assert.ok(written > started - 1000 && written <= ended, "the approval holds the time at which it was written");
  const never = approvalOf(root, "never approved");
  assert.deepEqual([never.status, never.approval], ["draft", undefined]);
});

test("@spec s-epaw9sgyaajzn8g when an agent requests an approval, the checks that can refuse the request run before the reviewer judges it, and the reviewer judges only the nodes that have passed them", () => {
  const { root, config } = project();
  const none = reviewer(falls("never approved"));
  const refused = request(root, config, [sid("never approved")], { kind: "replacement" }, none);
  assert.deepEqual(refused.map((o) => o.approved), [false]);
  assert.equal(none.input, undefined, "the reviewer does not run where the checks refuse every node");
  const run = reviewer(falls("never approved", "renamed"));
  const outcomes = request(root, config, [sid("never approved"), sid("renamed")], { kind: "replacement" }, run);
  assert.ok(run.input.includes(sid("renamed")), "the reviewer judges the node that has passed the checks");
  assert.ok(!run.input.includes(sid("never approved")), "the reviewer is not given the node that the checks refuse");
  assert.deepEqual(outcomes.map((o) => o.approved), [false, true]);
});

test("@spec s-33ayhgzqvqcf8qu a request that names an owner's decision and that the reviewer refuses is in the log as request-approval --decision, and a node that a check refuses is not among its findings", () => {
  const { root, config } = project();
  typed(root, config, "Agreed.", LATER());
  request(root, config, [sid("drafted rule"), sid("withdrawn")], decision("Agreed."), reviewer(falls()));
  const log = readFileSync(join(root, ".git", "specsheriff", "refusals.jsonl"), "utf8").trimEnd().split("\n").map((line) => JSON.parse(line));
  assert.deepEqual(log.map(({ subject, findings }) => ({ subject, findings })), [
    { subject: "request-approval --decision", findings: [{ nodes: [sid("drafted rule")], problem: "it states more than the decision settles" }] },
  ]);
});

/** A runner for a request in which no node is left for the reviewer: it fails the test that runs it. */
const unused: Runner = () => assert.fail("the reviewer was run");

test("@spec s-m76xuqwahcmak4r sets to approved the status of a node whose owner's own approval of its current wording is in force and changes nothing else in the node, even where the checks would refuse the node, and applies the checks to the other nodes that the request names", () => {
  // Each request gives the checks a reason to refuse the node: the strict flag, an owner other than the person that the agent is
  // working with, a message that nobody typed, a message older than the approval, and a node outside the technical appendix.
  const requests: Array<{ name: string; strict?: boolean; case: RequestCase }> = [
    { name: "idle limit", strict: true, case: { kind: "replacement" } },
    { name: "their rule", case: { kind: "replacement" } },
    { name: "idle limit", case: decision("Nobody typed this.") },
    { name: "idle limit", case: decision("Early.") },
    { name: "idle limit", case: { kind: "implements", rule: sid("idle limit") } },
  ];
  for (const { name, strict = false, case: named } of requests) {
    const { root, config } = project({ strict });
    typed(root, config, "Early.", "2020-01-01T00:00:00.000Z");
    redraft(root, name);
    const before = approvalOf(root, name);
    assert.equal(before.status, "draft");
    const outcomes = request(root, config, [sid(name), sid("withdrawn")], named, unused);
    assert.deepEqual(outcomes.map((o) => [o.sid, o.approved]), [[sid(name), true], [sid("withdrawn"), false]], JSON.stringify(named));
    assert.match(outcomes[1]!.reasons.join("\n"), /withdrew its last approval/);
    assert.deepEqual(approvalOf(root, name), { ...before, status: "approved" }, "nothing but the status changes");
  }
});

test("@spec s-m76xuqwahcmak4r leaves unchanged the status of each node that the checks or the reviewer refuse, whether the node is a draft or approved", () => {
  const { root, config } = project();
  typed(root, config, "Agreed.", LATER());
  request(root, config, [sid("drafted rule")], decision("Agreed."), reviewer(falls("drafted rule")));
  const statuses = () => ["drafted rule", "never approved"].map((name) => approvalOf(root, name).status);
  assert.deepEqual(statuses(), ["approved", "draft"]);
  const both = [sid("drafted rule"), sid("never approved")];
  const refusedByChecks = request(root, config, both, decision("Nobody typed this."), unused);
  assert.deepEqual(refusedByChecks.map((o) => o.approved), [false, false]);
  assert.deepEqual(statuses(), ["approved", "draft"]);
  const refusedByReviewer = request(root, config, both, decision("Agreed."), reviewer(falls()));
  assert.deepEqual(refusedByReviewer.map((o) => o.approved), [false, false]);
  assert.deepEqual(statuses(), ["approved", "draft"]);
});

test("@spec s-xh3pb9bhmkugvys sheriff request-approval sets to approved the status of each node whose approval it records and of each node whose owner's own approval is already in force, and then runs sheriff reindex", () => {
  const { root, config } = project();
  typed(root, config, "Agreed.", LATER());
  redraft(root, "their rule");
  // The status of a section is written by sheriff reindex, from the nodes under it.
  const statuses = () => ["their rule", "theirs", "timeout", "stack note", "sessions built"].map((name) => approvalOf(root, name).status);
  assert.deepEqual(statuses(), ["draft", "draft", "draft", "draft", "draft"]);
  request(root, config, [sid("their rule")], decision("Agreed."), unused);
  assert.deepEqual(statuses(), ["approved", "approved", "draft", "draft", "draft"]);
  redraft(root, "their rule");
  request(root, config, [sid("their rule"), sid("timeout"), sid("stack note")], decision("Agreed."), reviewer(falls("timeout", "stack note")));
  assert.deepEqual(statuses(), ["approved", "approved", "approved", "approved", "approved"]);
});

test("@spec s-xh3pb9bhmkugvys sets to approved the status of a node whose owner's own approval is already in force even where the reviewer's run on the other nodes ends in an error", () => {
  const { root, config } = project();
  typed(root, config, "Agreed.", LATER());
  redraft(root, "idle limit");
  const outcomes = request(root, config, [sid("idle limit"), sid("drafted rule")], decision("Agreed."), () => ({ status: "failed", detail: "no answer" }));
  assert.deepEqual(outcomes.map((o) => o.approved), [true, false]);
  assert.deepEqual(["idle limit", "drafted rule"].map((name) => approvalOf(root, name).status), ["approved", "draft"]);
});

test("@spec s-xh3pb9bhmkugvys runs the reviewer on a draft whose current wording the reviewer, not an owner, approved", () => {
  const { root, config } = project();
  typed(root, config, "Agreed.", LATER());
  request(root, config, [sid("drafted rule")], decision("Agreed."), reviewer(falls("drafted rule")));
  redraft(root, "drafted rule");
  const run = reviewer(falls());
  assert.deepEqual(request(root, config, [sid("drafted rule")], decision("Agreed."), run).map((o) => o.approved), [false]);
  assert.match(run.input, new RegExp(`\\(${sid("drafted rule")}\\)`));
  assert.equal(approvalOf(root, "drafted rule").status, "draft");
});

test("@spec s-xh3pb9bhmkugvys records no approval from a verdict that does not conform to its schema, that leaves out a node that the reviewer was given, that lists a node twice or that lists a node that the reviewer was not given", () => {
  const { root, config } = project();
  typed(root, config, "Agreed.", LATER());
  const answers: Array<(given: string[]) => object[]> = [
    (given) => given.map((s) => ({ sid: s, falls: "yes", reasons: [] })),
    (given) => given.slice(1).map((s) => ({ sid: s, falls: true, reasons: [] })),
    (given) => [...given, given[0]!].map((s) => ({ sid: s, falls: true, reasons: [] })),
    (given) => [...given, sid("timeout")].map((s) => ({ sid: s, falls: true, reasons: [] })),
  ];
  for (const nodes of answers) {
    const outcomes = request(root, config, [sid("drafted rule"), sid("never approved")], decision("Agreed."), reviewer(nodes));
    assert.deepEqual(outcomes.map((o) => o.approved), [false, false]);
    assert.match(outcomes[0]!.reasons.join("\n"), /the reviewer's answer cannot be read/);
    assert.equal(approvalOf(root, "drafted rule").approval, undefined);
  }
  const failed = request(root, config, [sid("drafted rule")], decision("Agreed."), () => ({ status: "missing", detail: "the Claude Code CLI, claude, is not installed" }));
  assert.match(failed[0]!.reasons.join("\n"), /no reviewer to run/);
});

test("@spec s-xh3pb9bhmkugvys records no approval of a node whose wording changed after the reviewer was given it, and says so", () => {
  const { root, config } = project();
  typed(root, config, "Agreed.", LATER());
  const verdict = reviewer(falls("drafted rule", "never approved"));
  const run: Runner = (input, settings, task) => {
    editBase(root, (nodes) => (named(nodes[0].children, "drafted rule").text = "What drafted rule requires, changed while the reviewer ran."));
    return verdict(input, settings, task);
  };
  const outcomes = request(root, config, [sid("drafted rule"), sid("never approved")], decision("Agreed."), run);
  assert.deepEqual(outcomes.map((o) => o.approved), [false, true]);
  assert.match(outcomes[0]!.reasons.join("\n"), /its wording changed after the reviewer was given it/);
  assert.equal(approvalOf(root, "drafted rule").approval, undefined);
});

test("@spec s-xh3pb9bhmkugvys uses the runner, the settings of that runner and the time limit that sheriff review uses, and names each setting for which it used the default value", () => {
  const { root, config } = project();
  typed(root, config, "Agreed.", LATER());
  const run = reviewer(falls("drafted rule"));
  const notices: string[] = [];
  withUserConfig({ claudeModel: "sonnet" }, () => request(root, config, [sid("drafted rule")], decision("Agreed."), run, (m) => notices.push(m)));
  assert.deepEqual(run.settings, { minutes: 20, values: { claudeModel: "sonnet", claudeFallbackModel: "sonnet", claudeEffort: "high" } });
  assert.equal(run.task, REQUEST_TASK);
  assert.equal(notices.length, 1);
  assert.match(notices[0]!, /^sheriff request-approval: /);
  for (const key of ["claudeFallbackModel", "claudeEffort"]) assert.match(notices[0]!, new RegExp(`specsheriff\\.review\\.${key}`));
});

/** Runs `body` with the given variables in this process's environment, and then restores their earlier values. */
function withEnv<T>(env: NodeJS.ProcessEnv, body: () => T): T {
  const saved = Object.keys(env).map((key) => [key, process.env[key]] as const);
  Object.assign(process.env, env);
  try {
    return body();
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test("@spec s-xh3pb9bhmkugvys starts each runner as sheriff review does, with the system prompt and the schema of the verdict that sheriff request-approval writes", () => {
  const { env, ran } = fakeRunners();
  withEnv({ PATH: env.PATH, CODEX_HOME: env.CODEX_HOME }, () => {
    for (const run of [
      () => claudeRunner("input\n", { minutes: 20, values: { claudeModel: "", claudeFallbackModel: "", claudeEffort: "" } }, REQUEST_TASK),
      () => codexRunner("input\n", { minutes: 20, values: { codexModel: "", codexEffort: "" } }, REQUEST_TASK),
      () => agyRunner("input\n", { minutes: 20, values: { agyModel: "", agyEffort: "" } }, REQUEST_TASK),
      () => geminiRunner("input\n", { minutes: 20, values: { geminiModel: "", geminiEffort: "" } }, REQUEST_TASK),
      () => qwenRunner("input\n", { minutes: 20, values: { qwenModel: "", qwenEffort: "" } }, REQUEST_TASK),
    ]) {
      assert.equal(run().status, "ok");
      const { prompt, schema, input } = ran();
      assert.deepEqual({ prompt, schema, input }, { prompt: REQUEST_PROMPT, schema: REQUEST_SCHEMA, input: "input\n" });
    }
  });
});

test("@spec s-xh3pb9bhmkugvys uses the runner and the time limit that the project's reviewer settings specify", () => {
  for (const runner of ["claude", "codex", "agy", "gemini", "qwen"] as const) {
    const { root, config } = project();
    const settings = join(root, "sheriff.config.json");
    writeFileSync(settings, JSON.stringify({ ...JSON.parse(readFileSync(settings, "utf8")), review: { runner, minutes: 7 } }));
    typed(root, config, "Agreed.", LATER());
    const limited = reviewer(falls());
    request(root, config, [sid("drafted rule")], decision("Agreed."), limited);
    assert.equal((limited.settings as { minutes: number }).minutes, 7);
    const { env, ran } = fakeRunners([sid("drafted rule")]);
    const outcomes = withEnv({ PATH: env.PATH, CODEX_HOME: env.CODEX_HOME }, () =>
      requestApproval(root, [sid("drafted rule")], decision("Agreed."), { me: OWNER, configDir: config, env: {} }));
    assert.deepEqual(outcomes, [{ sid: sid("drafted rule"), approved: true, reasons: [] }]);
    assert.equal(ran().runner, runner);
  }
});

test("@spec s-xh3pb9bhmkugvys the schema of the verdict requires, for each node, its sid, a flag that says whether the node falls under the case that the request names, and the reasons for the verdict on the node", () => {
  const schema = JSON.parse(REQUEST_SCHEMA);
  assert.deepEqual(schema.required, ["nodes"]);
  assert.deepEqual(schema.properties.nodes.items.required, ["sid", "falls", "reasons"]);
  assert.equal(schema.properties.nodes.items.properties.falls.type, "boolean");
});

/** Writes the transcript of the session `session`, started in the project's root folder, with the given lines. Their timestamps are a minute apart, and the first is a minute from now. */
function conversation(root: string, config: string, lines: object[], session = "s2"): void {
  const dir = join(config, "projects", projectFolderName(root));
  mkdirSync(dir, { recursive: true });
  const start = Date.now() + 60_000;
  const text = lines.map((l, i) => JSON.stringify({ timestamp: new Date(start + i * 60_000).toISOString(), cwd: root, sessionId: session, ...l })).join("\n");
  writeFileSync(join(dir, `${session}.jsonl`), text + "\n");
}
const human = (text: string) => ({ type: "user", message: { role: "user", content: text }, origin: { kind: "human" }, promptSource: "typed" });
const agent = (...content: object[]) => ({ type: "assistant", message: { role: "assistant", content } });
const said = (text: string) => ({ type: "text", text });
const channel = (user: string, id: string, text: string) => ({
  type: "user", origin: { kind: "channel", server: "plugin:telegram:telegram" },
  message: { role: "user", content: `<channel source="plugin:telegram:telegram" chat_id="1" message_id="5" user="${user}" user_id="${id}" ts="2026-12-06T10:00:00.000Z">\n${text}\n</channel>` },
});

test("@spec s-nyh9yk22ba6g77q gives the reviewer, for an owner's decision, the quoted message, what the agent wrote to the owner between the owner's preceding message and the quoted message, what the owner and the agent wrote after the quoted message, the messages that reached the session through a channel after the quoted message, with their senders, and each approved node's wording at its last approval", () => {
  const { root, config } = project();
  conversation(root, config, [
    human("An earlier answer."),
    agent(said("Old talk.")),
    human("What about the limit?"),
    agent(said("Proposed wording: 30 minutes. Agree?"), { type: "tool_use", id: "t1", name: "mcp__plugin_telegram_telegram__reply", input: { chat_id: "1", text: "Sent to the chat." } }),
    { type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "A tool's result." }] } },
    channel("alice", "42", "A message before the decision."),
    human("Agreed."),
    agent(said("Recorded."), { type: "tool_use", id: "t2", name: "Bash", input: { command: "echo a command" } }),
    human("Thanks."),
    channel("bob", "7", "Wait, revert that."),
  ]);
  const run = reviewer(falls());
  request(root, config, [sid("drafted rule"), sid("renamed")], decision("Agreed."), run);
  for (const seen of ["Agreed.", "Proposed wording: 30 minutes. Agree?", "Sent to the chat.", "Recorded.", "Thanks.", "Wait, revert that.", "bob", "What renamed requires."]) {
    assert.ok(run.input.includes(seen), seen);
  }
  for (const unseen of ["An earlier answer.", "Old talk.", "A tool's result.", "A message before the decision.", "echo a command"]) assert.ok(!run.input.includes(unseen), unseen);
  assert.ok(run.input.indexOf("Proposed wording") < run.input.indexOf("Agreed.") && run.input.indexOf("Agreed.") < run.input.indexOf("Recorded."));
});

/** A line of a transcript in the form in which Claude Code records a message that reaches a session while the agent is working. */
const queued = (prompt: string, origin: object) => ({ type: "attachment", attachment: { type: "queued_command", prompt, commandMode: "prompt", origin } });

test("@spec s-29zm96b52k276p3 gives the reviewer the messages of the person and of each channel, whether or not Claude Code recorded them as queued_command attachments. It also gives the reviewer the sender of each channel message and what the agent sent through the tools of each channel's server", () => {
  const { root, config } = project();
  conversation(root, config, [
    human("What about the limit?"),
    agent(said("Proposed wording: 30 minutes. Agree?")),
    queued("Agreed while you work.", { kind: "human" }),
    agent(said("Recorded."), { type: "tool_use", id: "t1", name: "mcp__plugin_telegram_telegram__reply", input: { chat_id: "1", text: "Told the chat." } }),
    agent({ type: "tool_use", id: "t2", name: "mcp__notes__add", input: { text: "Sent to a server of no channel." } }, { type: "thinking", thinking: "What the agent only thought." }),
    { type: "user", isMeta: true, message: { role: "user", content: [said("Added by the harness.")] } },
    queued(`<channel source="plugin:telegram:telegram" chat_id="1" message_id="6" user="carol" user_id="90071" ts="2026-12-06T10:00:00.000Z">\nHold on.\n</channel>`, { kind: "channel", server: "plugin:telegram:telegram" }),
    queued("A note from another session.", { kind: "peer", name: "TM" }),
    queued("One more thing.", { kind: "human" }),
    human("Go on."),
    { ...channel("dave", "50312", "Not today."), origin: { kind: "channel", server: "plugin:chat:chat" } },
    agent({ type: "tool_use", id: "t3", name: "mcp__plugin_chat_chat__send", input: { text: "Told the other chat." } }),
  ]);
  conversation(root, config, [human("Typed in another session."), agent(said("Written in another session.")), channel("erin", "60413", "Sent to another session.")], "s3");
  const run = reviewer(falls());
  request(root, config, [sid("drafted rule")], decision("Agreed while you work."), run);
  for (const seen of ["Agreed while you work.", "Proposed wording: 30 minutes. Agree?", "Recorded.", "Told the chat.", "Hold on.", "carol", "90071", "One more thing.", "Go on.", "Not today.", "dave", "50312", "Told the other chat."]) {
    assert.ok(run.input.includes(seen), seen);
  }
  const others = ["Typed in another session.", "Written in another session.", "Sent to another session."];
  for (const unseen of ["A note from another session.", "Sent to a server of no channel.", "What the agent only thought.", "Added by the harness.", ...others]) {
    assert.ok(!run.input.includes(unseen), unseen);
  }
});

test("@spec s-29zm96b52k276p3 orders the session's messages by the timestamp of their lines, so that a message whose line Claude Code wrote after the line of a later message is given to the reviewer in its proper place, and keeps the order of the lines of messages with the same timestamp", () => {
  const { root, config } = project();
  const at = (minutes: number) => new Date(Date.now() + 3_600_000 + minutes * 60_000).toISOString();
  conversation(root, config, [
    { ...human("What about the limit?"), timestamp: at(0) },
    { ...agent(said("Proposed wording: 30 minutes. Agree?")), timestamp: at(1) },
    { ...agent(said("Starting the release.")), timestamp: at(3) },
    { ...agent(said("The release is out.")), timestamp: at(3) },
    { ...queued("Agreed mid-run.", { kind: "human" }), timestamp: at(2) },
  ]);
  const run = reviewer(falls());
  request(root, config, [sid("drafted rule")], decision("Agreed mid-run."), run);
  const quoted = run.input.indexOf("## The owner's message that the request quotes");
  const after = run.input.indexOf("## What the owner and the agent wrote to each other after the quoted message");
  assert.ok(run.input.indexOf("Proposed wording: 30 minutes. Agree?") < quoted);
  assert.ok(run.input.indexOf("Starting the release.") > after);
  assert.ok(run.input.indexOf("The release is out.") > run.input.indexOf("Starting the release."));
});

test("@spec s-ww3xw6dqee2uequ gives the reviewer the messages around a message typed into Antigravity CLI, and tells the reviewer that the time of an agent's message is the time at which the agent began to write it. Where the session has no transcript, it tells the reviewer that the agent's messages are not available", () => {
  const { root, config } = project();
  const data = join(config, "antigravity");
  const time = Date.now() + 60_000;
  typedIntoAntigravity(data, ["with a transcript", "without a transcript"].map((text) => ({ display: `Agreed, ${text}.`, timestamp: time, workspace: root, conversationId: text })));
  agentWrote(data, "with a transcript", [{ source: "MODEL", type: "PLANNER_RESPONSE", created_at: new Date(time - 5_000).toISOString().replace(/\.\d+Z$/, "Z"), content: "Shall drafted rule say ten minutes?" }]);
  const given = (quote: string) => {
    const run = reviewer(falls("drafted rule"));
    const [outcome] = requestApproval(root, [sid("drafted rule")], decision(quote), { me: OWNER, run, configDir: config, env: { ANTIGRAVITY_APP_DATA_DIR: data } });
    assert.equal(outcome!.approved, true, outcome!.reasons.join("\n"));
    return run.input;
  };
  const BEGAN = /The time of an agent's message is the time at which the agent began to write it\./;
  const MISSING = /The agent's messages are not available/;
  const whole = given("Agreed, with a transcript.");
  assert.match(whole, /the agent:\nShall drafted rule say ten minutes\?\n\n## The owner's message that the request quotes\n\n\[[^\]]*\] the owner:\nAgreed, with a transcript\./);
  assert.match(whole, BEGAN);
  assert.doesNotMatch(whole, MISSING);
  const cut = given("Agreed, without a transcript.");
  assert.match(cut, MISSING);
  assert.doesNotMatch(cut, /Shall drafted rule say/);
  typed(root, config, "Agreed in Claude Code.", new Date(time).toISOString());
  const claude = given("Agreed in Claude Code.");
  assert.doesNotMatch(claude, BEGAN);
  assert.doesNotMatch(claude, MISSING);
});

test("@spec s-hkrnp6gsgg9rs27 gives the reviewer the messages around a message typed into Gemini CLI or Qwen Code, and tells the reviewer that the owner may have typed a message earlier than the time recorded for it. Where the transcript of a session of Gemini CLI is missing, it also tells the reviewer that the agent's messages are not available", () => {
  const { root, config } = project();
  const [gemini, qwen] = [join(config, "g", ".gemini"), join(config, "q")];
  const at = (seconds: number) => new Date(Date.now() + 60_000 + seconds * 1000).toISOString();
  const asked = "Shall drafted rule say ten minutes?";
  typedIntoGemini(gemini, "project", root, ["with a transcript", "without a transcript"].map((text) => ({ sessionId: text, message: `Agreed in Gemini CLI, ${text}.`, timestamp: at(5) })));
  geminiTranscript(gemini, "project", "session-a.jsonl", "with a transcript", [{ id: "1", type: "gemini", timestamp: at(0), content: asked }]);
  logs(qwen, "a1b2", [{ sessionId: "q1", message: "Agreed in Qwen Code.", timestamp: at(5) }]);
  qwenTranscript(qwen, "q1", root, [{ type: "assistant", timestamp: at(0), message: { parts: [{ text: asked }] } }]);
  const given = (quote: string) => {
    const run = reviewer(falls("drafted rule"));
    const [outcome] = requestApproval(root, [sid("drafted rule")], decision(quote), { me: OWNER, run, configDir: config, env: { ANTIGRAVITY_APP_DATA_DIR: join(config, "antigravity"), GEMINI_CLI_HOME: join(config, "g"), QWEN_HOME: qwen } });
    assert.equal(outcome!.approved, true, outcome!.reasons.join("\n"));
    return run.input;
  };
  const EARLIER = /The owner may have typed a message earlier than its time/;
  const MISSING = /The agent's messages are not available/;
  for (const quote of ["Agreed in Gemini CLI, with a transcript.", "Agreed in Qwen Code."]) {
    const whole = given(quote);
    assert.ok(new RegExp(`the agent:\\n${asked.replace("?", "[?]")}\\n\\n## The owner's message that the request quotes\\n\\n\\[[^\\]]*\\] the owner:\\n${quote}`).test(whole), whole);
    assert.match(whole, EARLIER);
    assert.doesNotMatch(whole, MISSING);
  }
  const cut = given("Agreed in Gemini CLI, without a transcript.");
  assert.match(cut, EARLIER);
  assert.match(cut, MISSING);
  assert.doesNotMatch(cut, /Shall drafted rule say/);
  typed(root, config, "Agreed in Claude Code.", at(5));
  assert.doesNotMatch(given("Agreed in Claude Code."), EARLIER);
});

test("@spec s-nyh9yk22ba6g77q gives the reviewer, for a node of the technical appendix, the wording of the rule of the base specification that the node implements, of each rule with a link to or from that rule, and of each rule in the same top-level section as that rule. Where the request names a replacement, it gives the node's wording at its last approval", () => {
  const { root, config } = project();
  editBase(root, (nodes) => {
    nodes.push(node("limits", { kind: "section", text: "Limits.", children: [node("linked to"), node("linking", { refs: [{ type: "cites", to: sid("idle limit") }] }), node("unrelated")] }));
    named(nodes[0].children, "idle limit").refs = [{ type: "cites", to: sid("linked to") }];
  });
  const implemented = reviewer(falls());
  request(root, config, [sid("timeout")], { kind: "implements", rule: sid("idle limit") }, implemented);
  assert.match(implemented.input, new RegExp(`\\(${sid("idle limit")}\\)`));
  assert.match(implemented.input, /What timeout requires\./);
  for (const name of ["idle limit", "linked to", "linking", "drafted rule"]) assert.ok(implemented.input.includes(`What ${name} requires.`), name);
  for (const name of ["unrelated", "their rule"]) assert.ok(!implemented.input.includes(`What ${name} requires.`), name);
  const replaced = reviewer(falls());
  request(root, config, [sid("renamed")], { kind: "replacement" }, replaced);
  assert.ok(replaced.input.includes("What renamed requires.") && replaced.input.includes("What renamed requires, with the term renamed."));
});

test("@spec s-nyh9yk22ba6g77q gives the reviewer nothing from the project's sessions for a commit, for a task, or for a request that names any case other than an owner's decision", async () => {
  const { root, config } = project();
  const talk = ["What about the limit?", "Proposed wording: 30 minutes.", "Agreed to the limit.", "Recorded the limit.", "Wait, revert the limit."];
  conversation(root, config, [human(talk[0]!), agent(said(talk[1]!)), human(talk[2]!), agent(said(talk[3]!)), channel("bob", "7", talk[4]!)]);
  const given = (name: string, req: RequestCase) => {
    const run = reviewer(falls());
    request(root, config, [sid(name)], req, run);
    return run.input;
  };
  // The reviewer of a request that names an owner's decision is given these messages, so the SpecSheriff tools can find the session.
  for (const text of talk.slice(1)) assert.ok(given("drafted rule", decision(talk[2]!)).includes(text), text);
  const others = [given("timeout", { kind: "implements", rule: sid("idle limit") }), given("renamed", { kind: "replacement" })];
  writeFileSync(join(root, "notes.txt"), "Notes.\n");
  git(root, ["add", "-A"]);
  const saved = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = config;
  try {
    assert.ok(findQuoted(root, talk[2]!));
    others.push(await reviewInput(root, `Sessions: the limit (${sid("idle limit")})\n`));
    const [task, message] = [join(root, "sheriff.task.md"), `Sessions (${sid("idle limit")})`];
    writeFileSync(task, taskText("Sessions", stepText("Setting the limit.", cite("idle limit"))));
    commitAll(root, message);
    rmSync(task);
    const last = commitAll(root, message);
    others.push(await taskReviewInput(root, last, last));
  } finally {
    if (saved === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = saved;
  }
  for (const input of others) {
    assert.match(input, /^# /m);
    for (const text of [...talk, "bob", "The conversation around the owner's message"]) assert.ok(!input.includes(text), `${text}\n${input}`);
  }
});

/** The part of the reviewer's input that gives the wording of each node at its last approval. */
const lastApproved = (input: string) => input.slice(input.indexOf("# Each node's wording at its last approval"));

test("@spec s-xh3pb9bhmkugvys gives the reviewer, as a node's wording at its last approval, the version whose fingerprint the approval records, taken from the history of the node's file in git, or from the working tree where no commit holds that version", () => {
  const { root, config } = project();
  editBase(root, (nodes) => (named(nodes[0].children, "renamed").text = "What renamed requires, reworded a second time."));
  git(root, ["add", "-A"]);
  git(root, ["commit", "-qm", "reworded a second time"]);
  const history = reviewer(falls());
  request(root, config, [sid("renamed")], { kind: "replacement" }, history);
  const found = lastApproved(history.input);
  assert.match(found, /^What renamed requires\.$/m);
  assert.doesNotMatch(found, /with the term renamed|reworded a second time|No version of/);

  // The reviewer approves a wording that no commit holds, and the node is then made a draft again.
  typed(root, config, "Agreed.", LATER());
  editBase(root, (nodes) => (named(nodes[0].children, "drafted rule").text = "What drafted rule requires, in the working tree alone."));
  request(root, config, [sid("drafted rule")], decision("Agreed."), reviewer(falls("drafted rule")));
  redraft(root, "drafted rule");
  const working = reviewer(falls());
  request(root, config, [sid("drafted rule")], { kind: "replacement" }, working);
  assert.match(lastApproved(working.input), /^What drafted rule requires, in the working tree alone\.$/m);
});

test("@spec s-xh3pb9bhmkugvys gives the reviewer the request, the wording of each node that it judges, and what the case that the request names calls for", () => {
  const { root, config } = project();
  editBase(root, (nodes) => {
    Object.assign(named(nodes[0].children, "drafted rule"), { reason: "Why drafted rule holds.", examples: ["An example of drafted rule."] });
    named(nodes[0].children, "idle limit").refs.push({ type: "cites", to: sid("their rule") });
  });
  conversation(root, config, [
    human("What about the limit?"),
    agent(said("Proposed wording: 30 minutes. Agree?")),
    human("Agreed."),
    agent(said("Recorded.")),
    human("Thanks."),
    channel("bob", "7", "Wait, revert that."),
  ]);
  const given = (names: string[], req: RequestCase) => {
    const run = reviewer(falls());
    request(root, config, names.map((name) => sid(name)), req, run);
    return run.input;
  };
  const cases: Array<{ input: string; holds: string[] }> = [
    { input: given(["drafted rule", "renamed"], decision("Agreed.")), holds: [
      "approve 2 nodes on an owner's behalf", '"decision"',
      "What drafted rule requires.", "Why drafted rule holds.", "An example of drafted rule.", "What renamed requires, with the term renamed.",
      "Agreed.", "Proposed wording: 30 minutes. Agree?", "Recorded.", "Thanks.", "Wait, revert that.", "bob",
      "What renamed requires.\n",
    ] },
    // The rule that the node implements, a rule of the same section of the base specification, and a rule of another section that the implemented rule links to.
    { input: given(["timeout"], { kind: "implements", rule: sid("idle limit") }), holds: ['"implements"', "What timeout requires.", "What idle limit requires.", "What never approved requires.", "What their rule requires."] },
    { input: given(["renamed"], { kind: "replacement" }), holds: ['"replacement"', "What renamed requires, with the term renamed.", "What renamed requires.\n"] },
  ];
  for (const { input, holds } of cases) for (const part of holds) assert.ok(input.includes(part), `${part}\n---\n${input}`);
});

test("@spec s-xh3pb9bhmkugvys tells the reviewer that the wording at a node's last approval is not found where no version of the node has the fingerprint that the approval records", () => {
  const { root, config } = project();
  editBase(root, (nodes) => (named(nodes[0].children, "renamed").approval.fingerprint = "0".repeat(64)));
  const lost = reviewer(falls());
  request(root, config, [sid("renamed")], { kind: "replacement" }, lost);
  assert.match(lost.input, new RegExp(`No version of ${sid("renamed")} has the fingerprint that its last approval records`));
});

test("@spec s-m4h279nbaqkpa3t asks the reviewer to judge, for each node that a request names, whether the node falls under the case that the request names", () => {
  assert.match(REQUEST_PROMPT, /for each node, judge whether the node falls under the case that the request names/i);
});

test("@spec s-t5uw8zfxzhfdg86 tells the reviewer the conditions of each case in which a node is approved on an owner's behalf", () => {
  for (const condition of [/contains no question/, /later messages .* leave the decision in force/, /only what the decision settles/, /refines the rules of the base specification that it implements/, /contradicts no rule of the base specification/, /replacements that do not change its meaning/]) {
    assert.match(REQUEST_PROMPT, condition);
  }
  assert.match(REQUEST_PROMPT, /through a channel .* only to tell whether the decision stays in force/);
});
