import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { approve } from "../../src/approvals.ts";
import { fingerprint, LEVELS_RULE } from "../../src/model.ts";
import { reindex } from "../../src/reindex.ts";
import { checkRequest, parseRequest, REQUEST_PROMPT, REQUEST_SCHEMA, REQUEST_TASK, requestApproval, type CheckedRequest, type RequestCase } from "../../src/request-approval.ts";
import { claudeRunner, codexRunner, type Runner } from "../../src/review.ts";
import { loadSpecification } from "../../src/spec-files.ts";
import { projectFolderName } from "../../src/transcripts.ts";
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

test("@spec s-m76xuqwahcmak4r refuses every node while the specification's strict flag is on", () => {
  const { root, config } = project({ strict: true });
  typed(root, config, "Agreed.", LATER());
  const checked = check(root, config, [sid("drafted rule")], decision("Agreed."));
  assert.deepEqual(checked.due, []);
  assert.match(reasons(checked, "drafted rule"), /strict flag is on/);
});

test("@spec s-m76xuqwahcmak4r refuses a node whose owners do not include the person that the agent is working with, and one whose last approval someone has withdrawn", () => {
  const { root, config } = project();
  const checked = check(root, config, [sid("their rule"), sid("withdrawn")], { kind: "replacement" });
  assert.deepEqual(checked.due, []);
  assert.match(reasons(checked, "their rule"), new RegExp(`its owners are ${OTHER}, not ${OWNER}`));
  assert.match(reasons(checked, "withdrawn"), new RegExp(`${OWNER} withdrew its last approval`));
});

test("@spec s-m76xuqwahcmak4r in the case of an owner's decision, refuses every node for which the quoted message is not one that the person that the agent is working with typed, and a node whose last approval was recorded after that person typed the message", () => {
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

test("@spec s-tq39ewyqr8u2wnt for an approval that holds no updatedAt, takes its time from the committer date of the latest commit that recorded that approval, and refuses to approve the node where no commit did", () => {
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
  const outcomes = request(root, config, [sid("idle limit"), sid("drafted rule"), sid("never approved")], decision("Agreed."), run);
  assert.doesNotMatch(run.input, new RegExp(`\\(${sid("idle limit")}\\)`));
  assert.deepEqual(outcomes.map((o) => [o.sid, o.approved]), [[sid("idle limit"), true], [sid("drafted rule"), true], [sid("never approved"), false]]);
  assert.match(outcomes[2]!.reasons.join("\n"), /it states more than the decision settles/);
  const drafted = approvalOf(root, "drafted rule");
  assert.equal(drafted.status, "approved");
  assert.deepEqual(Object.keys(drafted.approval!), ["fingerprint", "by", "byReviewer", "updatedAt"]);
  assert.deepEqual([drafted.approval!.fingerprint, drafted.approval!.by, drafted.approval!.byReviewer], [fingerprint(drafted), OWNER, true]);
  assert.match(drafted.approval!.updatedAt!, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  const never = approvalOf(root, "never approved");
  assert.deepEqual([never.status, never.approval], ["draft", undefined]);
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

test("@spec s-xh3pb9bhmkugvys starts each runner as sheriff review does, with the system prompt and the schema of the verdict that sheriff request-approval writes", () => {
  const bin = mkdtempSync(join(tmpdir(), "sheriff-fake-runners-"));
  const log = join(bin, "log.json");
  // Stand-ins for the CLIs of both runners: each records the system prompt and the schema of the answer that it was given.
  writeFileSync(join(bin, "fake.mjs"), [
    'import { readFileSync, writeFileSync } from "node:fs";',
    "const args = process.argv.slice(2);",
    'const codex = args.includes("exec");',
    "const prompt = codex ? args.find((a) => a.startsWith(\"model_instructions_file='\")).slice(25, -1) : args[args.indexOf(\"--system-prompt-file\") + 1];",
    'const schema = codex ? readFileSync(args[args.indexOf("--output-schema") + 1], "utf8") : args[args.indexOf("--json-schema") + 1];',
    `writeFileSync(${JSON.stringify(log)}, JSON.stringify({ prompt: readFileSync(prompt, "utf8"), schema }));`,
    'if (codex) writeFileSync(args[args.indexOf("-o") + 1], JSON.stringify({ nodes: [] }));',
    'else process.stdout.write(JSON.stringify({ structured_output: { nodes: [] } }));',
  ].join("\n"));
  for (const name of ["claude", "codex"]) {
    writeFileSync(join(bin, name), '#!/bin/sh\nexec node "$(dirname "$0")/fake.mjs" "$@"\n', { mode: 0o755 });
    writeFileSync(join(bin, `${name}.cmd`), '@node "%~dp0fake.mjs" %*\r\n');
  }
  const saved = { PATH: process.env.PATH, CODEX_HOME: process.env.CODEX_HOME };
  process.env.PATH = [bin, process.env.PATH].join(delimiter);
  process.env.CODEX_HOME = bin;
  try {
    for (const run of [() => claudeRunner("input\n", { minutes: 20, values: { claudeModel: "", claudeFallbackModel: "", claudeEffort: "" } }, REQUEST_TASK), () => codexRunner("input\n", { minutes: 20, values: { codexModel: "", codexEffort: "" } }, REQUEST_TASK)]) {
      assert.equal(run().status, "ok");
      assert.deepEqual(JSON.parse(readFileSync(log, "utf8")), { prompt: REQUEST_PROMPT, schema: REQUEST_SCHEMA });
    }
  } finally {
    process.env.PATH = saved.PATH;
    if (saved.CODEX_HOME === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = saved.CODEX_HOME;
  }
});

test("@spec s-xh3pb9bhmkugvys the schema of the verdict requires, for each node, its sid, a flag that says whether the node falls under the case that the request names, and the reasons for the verdict on the node", () => {
  const schema = JSON.parse(REQUEST_SCHEMA);
  assert.deepEqual(schema.required, ["nodes"]);
  assert.deepEqual(schema.properties.nodes.items.required, ["sid", "falls", "reasons"]);
  assert.equal(schema.properties.nodes.items.properties.falls.type, "boolean");
});

/** Writes the lines of the transcript of the session `s2`, started in the project's root folder, with timestamps a minute apart, the first a minute from now. */
function conversation(root: string, config: string, lines: object[]): void {
  const dir = join(config, "projects", projectFolderName(root));
  mkdirSync(dir, { recursive: true });
  const start = Date.now() + 60_000;
  const text = lines.map((l, i) => JSON.stringify({ timestamp: new Date(start + i * 60_000).toISOString(), cwd: root, sessionId: "s2", ...l })).join("\n");
  writeFileSync(join(dir, "s2.jsonl"), text + "\n");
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

test("@spec s-29zm96b52k276p3 gives the reviewer the person's messages and a channel's messages that Claude Code recorded as queued_command attachments while the agent was working, the sender of each channel message, and what the agent sent through the tools of that channel's server", () => {
  const { root, config } = project();
  conversation(root, config, [
    human("What about the limit?"),
    agent(said("Proposed wording: 30 minutes. Agree?")),
    queued("Agreed while you work.", { kind: "human" }),
    agent(said("Recorded."), { type: "tool_use", id: "t1", name: "mcp__plugin_telegram_telegram__reply", input: { chat_id: "1", text: "Told the chat." } }),
    queued(`<channel source="plugin:telegram:telegram" chat_id="1" message_id="6" user="carol" user_id="9" ts="2026-12-06T10:00:00.000Z">\nHold on.\n</channel>`, { kind: "channel", server: "plugin:telegram:telegram" }),
    queued("A note from another session.", { kind: "peer", name: "TM" }),
    queued("One more thing.", { kind: "human" }),
  ]);
  const run = reviewer(falls());
  request(root, config, [sid("drafted rule")], decision("Agreed while you work."), run);
  for (const seen of ["Agreed while you work.", "Proposed wording: 30 minutes. Agree?", "Recorded.", "Told the chat.", "Hold on.", "carol", "One more thing."]) {
    assert.ok(run.input.includes(seen), seen);
  }
  assert.ok(!run.input.includes("A note from another session."));
});

test("@spec s-29zm96b52k276p3 orders the session's messages by the timestamp of their lines, so that a message whose line Claude Code wrote after the line of a later message is given to the reviewer in its proper place", () => {
  const { root, config } = project();
  const at = (minutes: number) => new Date(Date.now() + 3_600_000 + minutes * 60_000).toISOString();
  conversation(root, config, [
    { ...human("What about the limit?"), timestamp: at(0) },
    { ...agent(said("Proposed wording: 30 minutes. Agree?")), timestamp: at(1) },
    { ...agent(said("Starting the release.")), timestamp: at(3) },
    { ...queued("Agreed mid-run.", { kind: "human" }), timestamp: at(2) },
  ]);
  const run = reviewer(falls());
  request(root, config, [sid("drafted rule")], decision("Agreed mid-run."), run);
  const quoted = run.input.indexOf("## The owner's message that the request quotes");
  const after = run.input.indexOf("## What the owner and the agent wrote to each other after the quoted message");
  assert.ok(run.input.indexOf("Proposed wording: 30 minutes. Agree?") < quoted);
  assert.ok(run.input.indexOf("Starting the release.") > after);
});

test("@spec s-nyh9yk22ba6g77q gives the reviewer the rules of the base specification that bear on a node of the technical appendix, and a node's wording at its last approval for a replacement", () => {
  const { root, config } = project();
  const implemented = reviewer(falls());
  request(root, config, [sid("timeout")], { kind: "implements", rule: sid("idle limit") }, implemented);
  assert.match(implemented.input, new RegExp(`\\(${sid("idle limit")}\\)`));
  assert.match(implemented.input, /What timeout requires\./);
  const replaced = reviewer(falls());
  request(root, config, [sid("renamed")], { kind: "replacement" }, replaced);
  assert.ok(replaced.input.includes("What renamed requires.") && replaced.input.includes("What renamed requires, with the term renamed."));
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
