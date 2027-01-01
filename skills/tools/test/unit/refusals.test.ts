import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { approve } from "../../src/approvals.ts";
import { reindex } from "../../src/reindex.ts";
import { recordAnalysis, refusalsFile, refusalsReport } from "../../src/refusals.ts";
import { requestApproval, type RequestCase } from "../../src/request-approval.ts";
import { review, type RunResult, type Runner } from "../../src/review.ts";
import { approveSpecification, codeProject, commitAll, editSpec, git, markStep, nodeIn, OPEN, put, whileAmending } from "../code-project.ts";
import { file, node, OWNER, sid } from "../fixture.ts";

const LOG = join(".git", "specsheriff", "refusals.jsonl");
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const linesOf = (root: string): string[] => (existsSync(join(root, LOG)) ? readFileSync(join(root, LOG), "utf8").split("\n").filter(Boolean) : []);
const logOf = (root: string): any[] => linesOf(root).map((l) => JSON.parse(l));
const writeLog = (root: string, lines: object[]) => put(root, LOG, lines.map((l) => JSON.stringify(l) + "\n").join(""));

const MESSAGE = `Accounts: opening doubles the amount (${sid("open")})\n\nMore about it.\n`;
const CODE = { nodes: [sid("open")], judgement: "code", file: "src/open.ts", line: 3, problem: "doubles the amount" };
const TESTS = { nodes: [sid("open"), sid("states")], judgement: "tests", file: null, line: null, problem: "no test opens an account" };
const COMMENT = { nodes: [sid("open")], judgement: "comments", file: "src/open.ts", line: 2, problem: "the comment says it halves" };
const STATEMENT = { nodes: [sid("states")], judgement: "statement", file: null, line: null, problem: "the states change" };
const answering = (verdict: string, ...findings: object[]): Runner => () => ({ status: "ok", out: JSON.stringify({ verdict, findings }) });

/** What the projects below hold in src/open.ts before a test changes it: `open` with the SpecTag of another rule. So a commit that puts the usual SpecTag back changes a SpecTag, and a review has to judge that commit. */
const BOUND_ELSEWHERE = OPEN.replace(sid("open"), sid("states"));

/** A project with a change to its code that a review has to judge. */
function changed(): string {
  const root = codeProject();
  put(root, "src/open.ts", BOUND_ELSEWHERE);
  commitAll(root, "bound elsewhere");
  put(root, "src/open.ts", OPEN.replace("return amount;", "return amount * 2;"));
  return root;
}

/** A project in which two approved nodes, "open" and "states", have been reworded, so that an agent can ask for approvals with --replacement. A third approved node, "built", implements "open". */
function reworded(): string {
  const root = codeProject();
  put(root, "specs/tech/base.json", JSON.stringify(file("tech", "base", node("base tech", { kind: "section", text: "Built.", children: [node("built", { refs: [{ type: "implements", to: sid("open") }] })] })), null, 2) + "\n");
  put(root, "src/open.ts", BOUND_ELSEWHERE);
  reindex(root);
  approve(root, [sid("built")], { me: OWNER });
  reindex(root);
  git(root, "add", "-A");
  git(root, "commit", "-qm", "approved");
  editSpec(root, (d) => {
    for (const name of ["open", "states"]) Object.assign(nodeIn(d, name), { text: `${nodeIn(d, name).text} Reworded.`, status: "draft" });
  });
  return root;
}

/** Asks for approvals of nodes. The stand-in for the reviewer refuses to approve each node that `refused` lists, with the reasons listed for it, and approves every other node. */
function asking(root: string, names: string[], refused: Record<string, string[]>, { request = { kind: "replacement" } as RequestCase, notice = (_: string) => {} } = {}) {
  const run: Runner = () => ({ status: "ok", out: JSON.stringify({ nodes: names.map((n) => ({ sid: sid(n), falls: !(n in refused), reasons: refused[n] ?? [] })) }) });
  return requestApproval(root, names.map((n) => sid(n)), request, { me: OWNER, run, env: {}, configDir: mkdtempSync(join(tmpdir(), "sheriff-no-sessions-")), notice });
}

test("@spec s-ha5knz6fw2kcemj the log holds the refusal of a commit and the refusal of a request for an approval, each with the reviewer's findings: the problem, the nodes that it concerns and, where it lies in a piece of code, the place", async () => {
  const root = reworded();
  asking(root, ["open"], { open: ["it says more than before"] });
  put(root, "src/open.ts", OPEN.replace("return amount;", "return amount * 2;"));
  await review(root, MESSAGE, { run: answering("refuse", CODE) });
  const [request, commit] = logOf(root);
  assert.deepEqual(request.findings, [{ nodes: [sid("open")], problem: "it says more than before" }]);
  assert.deepEqual(commit.findings, [CODE]);
});

test("@spec s-ha5knz6fw2kcemj the log keeps a refusal after the reviewer has passed the corrected work", async () => {
  const root = changed();
  await review(root, MESSAGE, { run: answering("refuse", CODE) });
  const before = linesOf(root);
  assert.equal(before.length, 1);
  assert.deepEqual(await review(root, MESSAGE, { run: answering("pass") }), []);
  assert.deepEqual(linesOf(root), before);
});

test("@spec s-ha5knz6fw2kcemj no commit contains the log, and a clone made from the repository lacks it", async () => {
  const root = changed();
  await review(root, MESSAGE, { run: answering("refuse", CODE) });
  assert.ok(existsSync(join(root, LOG)));
  git(root, "add", "-A", "-f");
  git(root, "commit", "-qm", "everything");
  assert.doesNotMatch(git(root, "ls-files").stdout, /refusals/);
  const clone = join(mkdtempSync(join(tmpdir(), "sheriff-clone-")), "clone");
  assert.equal(git(root, "clone", "-q", root, clone).status, 0);
  assert.equal(existsSync(join(clone, LOG)), false);
});

test("@spec s-33ayhgzqvqcf8qu the log is specsheriff/refusals.jsonl in the git directory that all the working trees of a clone share", async () => {
  const root = changed();
  const linked = join(mkdtempSync(join(tmpdir(), "sheriff-worktree-")), "linked");
  git(root, "worktree", "add", "-q", linked);
  put(linked, "src/open.ts", OPEN.replace("return amount;", "return amount * 3;"));
  await review(root, "From the main working tree\n", { run: answering("refuse", CODE) });
  await review(linked, "From the linked working tree\n", { run: answering("refuse", CODE) });
  assert.deepEqual(logOf(root).map((l) => l.subject), ["From the main working tree", "From the linked working tree"]);
  assert.equal(realpathSync(refusalsFile(linked)), realpathSync(join(root, LOG)));
});

test("@spec s-33ayhgzqvqcf8qu sheriff review adds one line for a refused commit: the time in UTC, the first line of the message, and each finding that led to the refusal with every property that the verdict gives it", async () => {
  const root = changed();
  const started = Date.now();
  await review(root, `# a comment line of git\n\n${MESSAGE}`, { run: answering("refuse", CODE, COMMENT, TESTS) });
  const ended = Date.now();
  const log = logOf(root);
  assert.equal(log.length, 1);
  assert.deepEqual(Object.keys(log[0]), ["at", "subject", "findings"]);
  assert.match(log[0].at, TIME);
  // The time is precise to the second, so it can be up to a second earlier than the start of the review.
  assert.ok(Date.parse(log[0].at) > started - 1000 && Date.parse(log[0].at) <= ended);
  assert.equal(log[0].subject, `Accounts: opening doubles the amount (${sid("open")})`);
  assert.deepEqual(log[0].findings, [CODE, TESTS], "the finding on a comment did not lead to the refusal");
});

test("@spec s-33ayhgzqvqcf8qu where the refused commit marks a step of a task as done and has a parent, the line in the log also contains the title of the step, the hash of the commit's parent and the hash of the git tree with the files of the refused commit", async () => {
  const root = changed();
  const parent = git(root, "rev-parse", "HEAD").stdout.trim();
  const refused = async () => {
    git(root, "add", "-A");
    await review(root, MESSAGE, { run: answering("refuse", CODE) });
    return logOf(root).at(-1);
  };
  markStep(root, "open");
  const line = await refused();
  assert.deepEqual(Object.keys(line), ["at", "subject", "step", "parent", "tree", "findings"]);
  assert.deepEqual([line.subject, line.step, line.parent, line.findings], [MESSAGE.split("\n")[0], "The step of this commit.", parent, [CODE]]);
  assert.equal(git(root, "cat-file", "-t", line.tree).stdout.trim(), "tree");
  assert.equal(git(root, "diff", "--cached", "--name-only", line.tree).stdout, "", "the tree holds what is staged");
  // The parent of a commit that git commit --amend makes is that of the commit that it replaces.
  commitAll(root, "the step");
  put(root, "README.md", "Accounts.\n");
  assert.equal((await whileAmending(root, refused)).parent, parent);
});

test("@spec s-33ayhgzqvqcf8qu the line in the log contains none of the step, the parent and the tree where the refused commit marks no step as done or has no parent", async () => {
  const keys = async (root: string) => {
    await review(root, MESSAGE, { run: answering("refuse", CODE) });
    return Object.keys(logOf(root).at(-1));
  };
  const root = changed();
  assert.deepEqual(await keys(root), ["at", "subject", "findings"]);
  markStep(root, "open");
  git(root, "update-ref", "-d", "HEAD");
  assert.deepEqual(await keys(root), ["at", "subject", "findings"]);
});

test("@spec s-33ayhgzqvqcf8qu a finding that sheriff review disregards is not in the log, and adds no line where the verdict lists no other", async () => {
  const root = changed();
  const message = `${MESSAGE}\nImplementation-Needs-No-Change: ${sid("states")}\n`;
  await review(root, message, { run: answering("refuse", STATEMENT) });
  await review(root, message, { run: answering("refuse", STATEMENT, COMMENT) });
  assert.deepEqual(linesOf(root), []);
  await review(root, message, { run: answering("refuse", STATEMENT, CODE) });
  assert.deepEqual(logOf(root).map((l) => l.findings), [[CODE]]);
  approveSpecification(root);
  await review(root, message, { run: answering("refuse", STATEMENT) });
  assert.deepEqual(logOf(root).map((l) => l.findings), [[CODE], [STATEMENT]], "once the specification is approved, such a finding refuses the commit");
});

test("@spec s-33ayhgzqvqcf8qu sheriff review adds no line for a commit that the reviewer passes or whose review gives no verdict", async () => {
  const root = changed();
  const results: RunResult[] = [
    { status: "ok", out: JSON.stringify({ verdict: "pass", findings: [] }) },
    { status: "ok", out: JSON.stringify({ verdict: "pass", findings: [COMMENT] }) },
    { status: "ok", out: "I think it is fine." },
    { status: "missing", detail: "claude" },
    { status: "timeout", detail: "20 minutes" },
    { status: "failed", detail: "the service is overloaded" },
  ];
  for (const result of results) {
    await review(root, MESSAGE, { run: () => result });
    assert.deepEqual(linesOf(root), [], JSON.stringify(result));
  }
});

test("@spec s-33ayhgzqvqcf8qu sheriff request-approval adds one line for a request, however many of its nodes the reviewer refuses to approve, with each of the reviewer's reasons as a finding on the node that it concerns", () => {
  const root = reworded();
  const outcomes = asking(root, ["open", "states"], { open: ["it says more", "it names another limit"], states: [] });
  assert.deepEqual(outcomes.map((o) => o.approved), [false, false]);
  const log = logOf(root);
  assert.equal(log.length, 1);
  assert.deepEqual(Object.keys(log[0]), ["at", "subject", "findings"]);
  assert.match(log[0].at, TIME);
  assert.deepEqual(log[0].findings.slice(0, 2), [
    { nodes: [sid("open")], problem: "it says more" },
    { nodes: [sid("open")], problem: "it names another limit" },
  ]);
  assert.equal(log[0].findings.length, 3, "one finding for the node that the reviewer refuses without a reason");
  assert.deepEqual(log[0].findings[2].nodes, [sid("states")]);
  assert.match(log[0].findings[2].problem, /gave no reason/);
});

test("@spec s-33ayhgzqvqcf8qu sheriff request-approval adds a line where the reviewer approves only some of the nodes, and none where the reviewer approves all of them, where the checks leave no node for the reviewer or where the reviewer gives no verdict", () => {
  const some = reworded();
  assert.deepEqual(asking(some, ["open", "states"], { states: ["it says more"] }).map((o) => o.approved), [true, false]);
  assert.deepEqual(logOf(some).map((l) => l.findings), [[{ nodes: [sid("states")], problem: "it says more" }]]);
  const root = reworded();
  assert.deepEqual(asking(root, ["open"], {}).map((o) => o.approved), [true]);
  assert.deepEqual(asking(root, ["draft"], {}).map((o) => o.approved), [false], "a node that has never been approved cannot be a replacement");
  const none: Runner = () => ({ status: "timeout", detail: "20 minutes" });
  assert.deepEqual(requestApproval(root, [sid("states")], { kind: "replacement" }, { me: OWNER, run: none, env: {} }).map((o) => o.approved), [false]);
  assert.deepEqual(linesOf(root), []);
});

test("@spec s-33ayhgzqvqcf8qu the subject of a refused request is request-approval and the option that selects its case", () => {
  const root = reworded();
  asking(root, ["states"], { states: ["no"] });
  const tech = join(root, "specs", "tech", "base.json");
  const data = JSON.parse(readFileSync(tech, "utf8"));
  Object.assign(data.nodes[0].children[0], { text: "Built otherwise.", status: "draft" });
  writeFileSync(tech, JSON.stringify(data, null, 2) + "\n");
  editSpec(root, (d) => Object.assign(nodeIn(d, "open"), { text: nodeIn(d, "open").text.replace(" Reworded.", ""), status: "approved" }));
  asking(root, ["built"], { built: ["no"] }, { request: { kind: "implements", rule: sid("open") } });
  assert.deepEqual(logOf(root).map((l) => l.subject), ["request-approval --replacement", "request-approval --implements"]);
});

test("@spec s-33ayhgzqvqcf8qu the SpecSheriff tools only add lines: a refusal and the record of a cause leave every earlier line as it was", async () => {
  const root = changed();
  const earlier = `${JSON.stringify({ at: "2026-01-01T00:00:00Z", subject: "Earlier", findings: [TESTS] }, null, 1).replace(/\n/g, "")}\n`;
  put(root, LOG, earlier);
  await review(root, MESSAGE, { run: answering("refuse", CODE) });
  assert.deepEqual(recordAnalysis(root, JSON.stringify([{ cause: "haste", findings: ["1.1"] }])).problems, []);
  const text = readFileSync(join(root, LOG), "utf8");
  assert.ok(text.startsWith(earlier));
  assert.equal(text.slice(earlier.length).split("\n").filter(Boolean).length, 2);
});

test("@spec s-33ayhgzqvqcf8qu where the line cannot be added, sheriff review and sheriff request-approval say why, and their refusals stay the same", async () => {
  const outcome = async (blocked: boolean) => {
    const said: string[] = [];
    const notice = (m: string) => void said.push(m);
    const root = reworded();
    // A file in place of the folder keeps the log from being written.
    if (blocked) writeFileSync(join(root, ".git", "specsheriff"), "");
    const request = asking(root, ["open"], { open: ["it says more"] }, { notice });
    put(root, "src/open.ts", OPEN.replace("return amount;", "return amount * 2;"));
    const commit = await review(root, MESSAGE, { run: answering("refuse", CODE, COMMENT), notice });
    return { request, commit, said: said.filter((m) => /log of the reviewer's refusals/.test(m)) };
  };
  const free = await outcome(false);
  const blocked = await outcome(true);
  assert.deepEqual([blocked.request, blocked.commit], [free.request, free.commit]);
  assert.deepEqual(free.said, []);
  assert.equal(blocked.said.length, 2);
  for (const m of blocked.said) assert.match(m, /could not be added .*(EEXIST|ENOTDIR)/);
});

/** The log's line for a refusal, with one finding for each of `problems`. */
const refusal = (at: string, subject: string, ...problems: string[]) => ({ at, subject, findings: problems.map((problem) => ({ nodes: [sid("open")], problem, judgement: "tests", file: null, line: null })) });
/** A log with four refusals and one cause, for which one corrective action was carried out and a later one only chosen. */
const HISTORY = [
  refusal("2026-03-01T10:00:00Z", "First", "one"),
  { at: "2026-03-02T10:00:00Z", cause: "The tests are written from memory", findings: ["1.1"], correctiveAction: "The rule is read first" },
  refusal("2026-03-03T10:00:00Z", "Second", "two", "three"),
  { at: "2026-03-04T10:00:00Z", cause: 1, findings: ["2.2"], carriedOut: true },
  refusal("2026-03-05T10:00:00Z", "Third", "four"),
  { at: "2026-03-06T10:00:00Z", cause: 1, findings: ["3.1"], correctiveAction: "The requirements are listed first" },
  { ...refusal("2026-03-07T10:00:00Z", "Fourth"), findings: [CODE] },
];
/** A log with three refusals, in which only the finding `1.1` has a recorded cause. */
const THREE = [
  refusal("2026-03-01T10:00:00Z", "First", "one"),
  { at: "2026-03-02T10:00:00Z", cause: "Haste", findings: ["1.1"] },
  refusal("2026-03-03T10:00:00Z", "Second", "two"),
  refusal("2026-03-04T10:00:00Z", "Third", "three", "four"),
];
/** The part of the report under the heading that starts with `heading`, up to the next heading. */
const partOf = (report: string, heading: string) => report.split(/^(?=\S.*:$)/m).find((p) => p.startsWith(heading)) ?? "";

test("@spec s-7exdet2mtdzhsq7 sheriff refusals prints each finding for which no cause is recorded, with its number, under the refusal that it belongs to, and no finding that has a cause", () => {
  const root = codeProject();
  writeLog(root, HISTORY);
  const waiting = partOf(refusalsReport(root), "Findings with no recorded cause");
  assert.match(waiting, /^2\. 2026-03-03T10:00:00Z Second\n {3}2\.1 .*two$/m);
  assert.match(waiting, new RegExp(`^4\\. 2026-03-07T10:00:00Z Fourth\\n {3}4\\.1 .*${sid("open")}.*src/open\\.ts:3.*doubles the amount$`, "m"));
  for (const gone of ["1.1", "2.2", "3.1", "First", "Third"]) assert.ok(!waiting.includes(gone), gone);
});

test("@spec s-7exdet2mtdzhsq7 sheriff refusals prints each recorded cause with its number, the number of its findings and each corrective action and, for one recorded as carried out, when it was recorded as carried out and how many of the findings come from refusals after that time", () => {
  const root = codeProject();
  writeLog(root, [...HISTORY, { at: "2026-03-08T10:00:00Z", cause: "The change went beyond its rule", findings: ["4.1"] }]);
  const causes = partOf(refusalsReport(root), "Recorded causes");
  assert.match(causes, /^1\. The tests are written from memory\n {3}findings: 3$/m);
  assert.match(causes, /^ {3}corrective action: The rule is read first\n {5}carried out: recorded at 2026-03-04T10:00:00Z; findings from later refusals: 1$/m);
  assert.match(causes, /^ {3}corrective action: The requirements are listed first\n {5}not recorded as carried out$/m);
  assert.match(causes, /^2\. The change went beyond its rule\n {3}findings: 1\n {3}corrective action: none$/m);
});

test("@spec s-7exdet2mtdzhsq7 sheriff refusals prints instructions on how to analyse the findings and record the result", () => {
  const root = codeProject();
  writeLog(root, THREE);
  const how = partOf(refusalsReport(root), "How to analyse").replace(/\s+/g, " ");
  for (const step of [
    /find its cause: what in the way the work is done led to the problem or, where the finding is mistaken, what misled the reviewer/,
    /Several findings can have the same cause/,
    /Explain each cause to the person that you are working with, and name the nodes and the places in the code that its findings concern/,
    /corrective action for that cause has already been carried out, say so/,
    /propose corrective actions, that is, actions that keep the cause from leading to further refusals\. The person chooses one of them or none/,
    /--record <file>/,
    /record the finding under that cause: give the number of the cause/,
    /Once a corrective action has been carried out, record that too/,
  ]) assert.match(how, step);
  // Where the log holds the findings and the cause that the examples name, sheriff refusals --record accepts the examples.
  const examples = [...how.matchAll(/\[\{.*?\}\]/g)].map((m) => m[0]);
  assert.deepEqual(examples.map((e) => recordAnalysis(root, e)).map(({ problems, recorded }) => [problems, recorded.map((r) => r.number)]), [[[], [2, 1]], [[], [2]]]);
});

test("@spec s-7exdet2mtdzhsq7 sheriff refusals says when the log holds no refusal or no finding without a cause", () => {
  const root = codeProject();
  assert.match(refusalsReport(root), /The log holds no refusal/);
  writeLog(root, HISTORY.slice(0, 2));
  assert.match(refusalsReport(root), /No finding waits for its cause/);
});

test("@spec s-7exdet2mtdzhsq7 sheriff refusals --record adds a line for each item, with the item's properties and the time, and the findings that the items name then have a cause", () => {
  const root = codeProject();
  writeLog(root, THREE);
  const before = linesOf(root);
  const items = [
    { cause: "The tests of a rule are written without a list of what the rule requires", findings: ["2.1", "3.1"], correctiveAction: "The instructions for agents ask for such a list" },
    { cause: 1, findings: ["3.2"] },
  ];
  const started = Date.now();
  const { problems, recorded } = recordAnalysis(root, JSON.stringify(items));
  assert.deepEqual(problems, []);
  assert.deepEqual(recorded.map((r) => r.number), [2, 1]);
  assert.deepEqual(linesOf(root).slice(0, before.length), before);
  const added = logOf(root).slice(before.length);
  assert.deepEqual(added.map(({ at, ...rest }) => rest), items);
  for (const { at } of added) {
    assert.match(at, TIME);
    assert.ok(Date.parse(at) > started - 1000 && Date.parse(at) <= Date.now());
  }
  assert.match(refusalsReport(root), /No finding waits for its cause/);
  assert.deepEqual(recordAnalysis(root, JSON.stringify([{ cause: 2, carriedOut: true }])).problems, []);
  assert.match(refusalsReport(root), /^ {3}corrective action: The instructions for agents ask for such a list\n {5}carried out: recorded at \S+; findings from later refusals: 0$/m);
});

test("@spec s-7exdet2mtdzhsq7 carriedOut refers to the corrective action of the same item or, where the item has none, to the latest one recorded for the cause", () => {
  const root = codeProject();
  writeLog(root, HISTORY.slice(0, 3));
  assert.deepEqual(recordAnalysis(root, JSON.stringify([{ cause: 1, correctiveAction: "A second one", carriedOut: true }])).problems, []);
  assert.deepEqual(recordAnalysis(root, JSON.stringify([{ cause: 1, correctiveAction: "A third one" }])).problems, []);
  const actions = () => [...partOf(refusalsReport(root), "Recorded causes").matchAll(/corrective action: (.*)\n {5}(carried out|not recorded)/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(actions(), [["The rule is read first", "not recorded"], ["A second one", "carried out"], ["A third one", "not recorded"]]);
  assert.deepEqual(recordAnalysis(root, JSON.stringify([{ cause: 1, carriedOut: true }])).problems, []);
  assert.deepEqual(actions(), [["The rule is read first", "not recorded"], ["A second one", "carried out"], ["A third one", "carried out"]]);
});

test("@spec s-7exdet2mtdzhsq7 where more than one cause is recorded for a finding, the last one applies", () => {
  const root = codeProject();
  writeLog(root, HISTORY.slice(0, 3));
  assert.deepEqual(recordAnalysis(root, JSON.stringify([{ cause: "The rule can be read in two ways", findings: ["1.1"] }])).problems, []);
  const causes = partOf(refusalsReport(root), "Recorded causes");
  assert.match(causes, /^1\. The tests are written from memory\n {3}findings: 0$/m);
  assert.match(causes, /^2\. The rule can be read in two ways\n {3}findings: 1$/m);
});

test("@spec s-7exdet2mtdzhsq7 sheriff refusals --record adds no line at all if any item does not have the required form or refers to a finding, a cause or a corrective action that the log does not hold, and says what is wrong with that item", () => {
  const root = codeProject();
  writeLog(root, [...HISTORY, { at: "2026-03-08T10:00:00Z", cause: "Haste", findings: ["4.1"] }]);
  const before = linesOf(root);
  const good = { cause: "A good one", findings: ["2.1"] };
  const wrong: Array<[unknown, RegExp]> = [
    [null, /object/],
    ["2.1", /object/],
    [[], /object/],
    [{ findings: ["2.1"] }, /cause/],
    [{ cause: "", findings: ["2.1"] }, /cause/],
    [{ cause: 1.5, findings: ["2.1"] }, /cause/],
    [{ cause: true, findings: ["2.1"] }, /cause/],
    [{ cause: 3, findings: ["2.1"] }, /cause 3/],
    [{ cause: 0, findings: ["2.1"] }, /cause 0/],
    [{ cause: "New" }, /findings/],
    [{ cause: "New", correctiveAction: "A list" }, /findings/],
    [{ cause: 1 }, /findings/],
    [{ cause: 1, findings: [] }, /findings/],
    [{ cause: 1, findings: "2.1" }, /findings/],
    [{ cause: 1, findings: [2.1] }, /findings/],
    [{ cause: 1, findings: ["2.3"] }, /finding 2\.3/],
    [{ cause: 1, findings: ["5.1"] }, /finding 5\.1/],
    [{ cause: 1, findings: ["2.1"], correctiveAction: "" }, /correctiveAction/],
    [{ cause: 1, findings: ["2.1"], correctiveAction: 2 }, /correctiveAction/],
    [{ cause: 1, carriedOut: false }, /carriedOut/],
    [{ cause: 1, carriedOut: "true" }, /carriedOut/],
    [{ cause: 2, carriedOut: true }, /no corrective action/],
    [{ cause: "New", findings: ["2.1"], carriedOut: true }, /no corrective action/],
    [{ cause: 1, findings: ["2.1"], solution: "A list" }, /solution/],
  ];
  for (const [item, says] of wrong) {
    const { problems, recorded } = recordAnalysis(root, JSON.stringify([good, item]));
    assert.equal(problems.length, 1, JSON.stringify(item));
    assert.match(problems[0]!, /^item 2: /);
    assert.match(problems[0]!, says);
    assert.deepEqual(recorded, []);
    assert.deepEqual(linesOf(root), before, JSON.stringify(item));
  }
  for (const text of ["not JSON", '{"cause": 1}', "3"]) {
    assert.match(recordAnalysis(root, text).problems.join("\n"), /JSON array/, text);
    assert.deepEqual(linesOf(root), before);
  }
});
