// The review of a task on a push: which tasks the push finishes, what the reviewer is given, and how its verdict is read.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { approve } from "../../src/approvals.ts";
import { refusalsFile } from "../../src/refusals.ts";
import { reindex } from "../../src/reindex.ts";
import { reviewTask, taskReviewInput, TASK_FILES_PROMPT, TASK_PROMPT, TASK_VERDICT_SCHEMA, VERDICT_SCHEMA, type RunResult, type Runner } from "../../src/review.ts";
import { finishedTasks } from "../../src/task.ts";
import { writeTypes } from "../../src/types.ts";
import { cite, codeProject, commitAll, editSpec, git, nodeIn, OPEN, put, stepText, taskText, withGenerator } from "../code-project.ts";
import { file, node, OWNER, sid } from "../fixture.ts";

const TASK = "sheriff.task.md";
const DOUBLED = OPEN.replace("return amount;", "return amount * 2;");
const doubling = stepText("Doubling the amount.", cite("open"));
const listing = (done: boolean) => stepText("Listing the states.", cite("states"), { done, considered: cite("opening") });
const FIRST = taskText("Amounts", doubling, listing(false), stepText("Telling the user.", cite("draft"), { done: false }));
/** The task file just before the last commit of the task. The step "Telling the user." has been removed from it. */
const FINAL = taskText("Amounts", doubling, listing(true));
const MESSAGES = [
  `Accounts: the amount is doubled (${sid("open")})\n\nThe limit in ${sid("limit")} stays.`,
  "Docs: notes on the amounts",
  `Accounts: the states are listed (${sid("states")})`,
  "Accounts: the task is finished",
];

interface Finished {
  root: string;
  /** The last commit of the task. */
  last: string;
  /** The commit whose files the reviewer judges. */
  judged: string;
}

/**
 * A project whose history contains the four commits of a finished task, "Amounts", and one later commit, whose files the reviewer judges. In the technical appendix,
 * "opening" implements "open", "counting" implements "opening", and "limit" and "other" implement no rule.
 */
function finished(): Finished {
  const root = codeProject();
  put(root, "specs/tech/opening.json", JSON.stringify(file("tech", "opening", node("opening section", { kind: "section", text: "How it is built.", children: [
    node("opening", { refs: [{ type: "implements", to: sid("open") }] }),
    node("counting", { refs: [{ type: "implements", to: sid("opening") }] }),
    node("limit"),
    node("other"),
  ] })), null, 2) + "\n");
  put(root, "src/opening.ts", `/** @spec ${sid("opening")} */\nexport function opening() {\n  return "opened";\n}\n`);
  put(root, "test/counting.test.ts", `test("@spec ${sid("counting")} counts the openings", () => {\n  opening();\n});\n`);
  put(root, "docs/old.md", "Old.\n");
  reindex(root);
  commitAll(root, "Before the task");

  put(root, TASK, FIRST);
  put(root, "src/open.ts", DOUBLED);
  commitAll(root, MESSAGES[0]!);
  put(root, "docs/notes.md", "Notes.\n");
  commitAll(root, MESSAGES[1]!);
  put(root, TASK, FINAL);
  put(root, "src/states.ts", `/** @spec ${sid("states")} */\nexport type State = "closed" | "open";\n`);
  rmSync(join(root, "docs/old.md"));
  commitAll(root, MESSAGES[2]!);
  rmSync(join(root, TASK));
  const last = commitAll(root, MESSAGES[3]!);

  editSpec(root, (d) => Object.assign(nodeIn(d, "open"), { text: "What open requires, as of the push.", reason: "People open accounts." }));
  put(root, "src/open.ts", OPEN.replace("return amount;", "return amount * 3;"));
  put(root, "docs/later.md", "Later.\n");
  return { root, last, judged: commitAll(root, `Another change (${sid("other")})`) };
}
let shared: Finished | undefined;
/** The project that `finished` makes, for the tests that change nothing in it but the log of refusals. Each call of `project` empties the log, so the task of the project has not been refused before. */
function project(): Finished {
  shared ??= finished();
  rmSync(refusalsFile(shared.root), { force: true });
  return shared;
}

const TITLES = [
  "The task file",
  "How the commits of the task changed the task file",
  "The messages of the task's commits",
  "The nodes that the task file and the messages name",
  "The code and the tests of the rules that the task implements",
  "The files that the task changed",
];
/** Divides what the reviewer of a task is given into its parts, in the order of TITLES. */
function partsOf(input: string): [string, string, string, string, string, string] {
  const starts = TITLES.map((title) => input.indexOf(`# ${title}\n\n`));
  assert.ok(starts.every((at, i) => at >= 0 && (i === 0 ? at === 0 : at > starts[i - 1]!)), input);
  return TITLES.map((title, i) => input.slice(starts[i]! + title.length + 4, starts[i + 1]).trim()) as ReturnType<typeof partsOf>;
}
const given = async ({ root, last, judged }: Finished, opens = false) => partsOf(await taskReviewInput(root, last, judged, opens));
/** The passages of a part that have a second-level heading, each keyed by its heading. */
const under = (part: string) => Object.fromEntries(part.split(/^## /m).slice(1).map((p) => [p.slice(0, p.indexOf("\n")), p.slice(p.indexOf("\n")).trim()]));

test("@spec s-4uatwmdqxdvef94 gives the reviewer the task file as it was just before the last commit of the task deleted it", async () => {
  const [text] = await given(project());
  assert.equal(text, `\`\`\`\n${FINAL}\`\`\``);
});

test("@spec s-4uatwmdqxdvef94 gives the reviewer each change that a commit of the task made to the task file, so that a step that a commit removed is still seen", async () => {
  const [, changes] = await given(project());
  const by = under(changes);
  assert.deepEqual(Object.keys(by), ["Commit 1", "Commit 2", "Commit 3", "Commit 4"]);
  for (const line of FIRST.trim().split("\n")) assert.ok(by["Commit 1"]!.includes(`\n+${line}\n`), line);
  assert.equal(by["Commit 2"], "(the commit leaves the task file as it was)");
  for (const line of ["-- [ ] **Telling the user.** The step is carried out.", `-  Rules: ${cite("draft")}`, "-- [ ] **Listing the states.** The step is carried out.", "+- [x] **Listing the states.** The step is carried out."]) {
    assert.ok(by["Commit 3"]!.includes(`\n${line}\n`), `${line}\n${by["Commit 3"]}`);
  }
  assert.equal(by["Commit 4"], "(the commit deletes the task file)");
});

test("@spec s-4uatwmdqxdvef94 gives the reviewer the whole message of each commit of the task", async () => {
  const [, , messages] = await given(project());
  assert.deepEqual(under(messages), Object.fromEntries(MESSAGES.map((message, i) => [`Commit ${i + 1}`, message])));
});

test("@spec s-4uatwmdqxdvef94 gives the reviewer the wording, as it is after the push, of each node that the task file or the message of one of the task's commits names", async () => {
  const [, , , nodes] = await given(project());
  const named = [...nodes.matchAll(/^## .*\((s-\w+)\)$/gm)].map((m) => m[1]);
  // "open" and "states" are the rules of the steps, "opening" is taken into account, and only a message names "limit". The later commit names "other".
  assert.deepEqual(named.sort(), ["open", "states", "opening", "limit"].map(sid).sort());
  assert.match(nodes, /What open requires, as of the push\./);
  assert.match(nodes, /Why: People open accounts\./);
});

test("@spec s-4uatwmdqxdvef94 gives the reviewer the path of each file that the commits of the task add, change or remove", async () => {
  const [, , , , , files] = await given(project());
  assert.deepEqual(files.split("\n"), ["docs/notes.md", "docs/old.md", TASK, "src/open.ts", "src/states.ts"].map((path) => `- ${path}`));
});

test("@spec s-4uatwmdqxdvef94 leaves the files generated from the specification out of the list of the files that the task changed", async () => {
  const root = codeProject();
  withGenerator(root);
  writeTypes(root);
  put(root, TASK, taskText("Titles", stepText("Renaming.", cite("open"))));
  commitAll(root, "Accounts: a generator");
  editSpec(root, (d) => (nodeIn(d, "open").title = "Opening"));
  approve(root, [sid("open")], { me: OWNER });
  writeTypes(root);
  const renamed = commitAll(root, "Accounts: renamed");
  assert.match(git(root, "show", "--name-only", "--format=", renamed).stdout, /^gen\/titles\.txt$/m);
  rmSync(join(root, TASK));
  const last = commitAll(root, "Accounts: finished");
  const [, , , , , files] = await given({ root, last, judged: last });
  assert.ok(!files.includes("gen/titles.txt"), files);
  assert.ok(files.includes("- specs/contracts/c.json"), files);
});

test("@spec s-4uatwmdqxdvef94 shows the reviewer the code and the tests that are bound, directly or through a chain of implements links, to each rule that the task implements, as they are after the push", async () => {
  const [, , , , code] = await given(project());
  const by = under(code);
  const shown = (rule: string) => [...by[sid(rule)]!.matchAll(/^### (.*)$/gm)].map((m) => m[1]);
  assert.deepEqual(shown("open"), [
    `src/open.ts:2-4 open (SpecTags: ${sid("open")})`,
    `src/opening.ts:2-4 opening (SpecTags: ${sid("opening")})`,
    `test/counting.test.ts:1-3 the test "@spec ${sid("counting")} counts the openings" (SpecTags: ${sid("counting")})`,
    `test/open.test.ts:1 the test "@spec ${sid("open")} opens an account" (SpecTags: ${sid("open")})`,
  ]);
  assert.deepEqual(shown("states"), [`src/states.ts:2 State (SpecTags: ${sid("states")})`]);
  assert.match(by[sid("open")]!, /return amount \* 3;/);
  assert.doesNotMatch(code, /return amount \* 2;/);
});

test("@spec s-3bupkra3tg7wd6c the rules that the task implements are those that the Rules lines of its steps cite in the task file as it was just before the task's last commit", async () => {
  const [, , , , code] = await given(project());
  // The rule "draft" belongs to a step that was removed, and the step that lists the states only takes "opening" into account.
  assert.deepEqual(Object.keys(under(code)).sort(), [sid("open"), sid("states")].sort());
});

test("@spec s-m4h279nbaqkpa3t asks the reviewer of a task whether the task has achieved what its task file says that it is to achieve, whether each of its rules is implemented and tested in full, and whether its steps are consistent with one another", () => {
  for (const prompt of [TASK_PROMPT, TASK_FILES_PROMPT]) {
    const asked = prompt.replace(/\s+/g, " ");
    assert.match(asked, /Is the result what the task file says\? Everything that the task file sets out to solve is there, and so is everything that its steps promise\./);
    assert.match(asked, /Where a commit removed or weakened a step, find out whether what the step promised is still needed\. If it is needed and nothing provides it, that is a finding, unless the section "What the task leaves out" names that very thing\. A more general statement in that section does not excuse the removal\./);
    assert.match(asked, /Is each rule that the task implements implemented in full\?/);
    assert.match(asked, /A requirement that no code implements is a finding .* unless the section "What the task leaves out" of the task file names that very part of the rule\./);
    assert.match(asked, /Such a part may be left out only if it depends on something that the system does not have yet and that the rule itself does not ask for\./);
    assert.match(asked, /Are the tests of each of these rules complete\? For each requirement on your list, apart from a part that may be left out, at least one test bound to the rule must fail if the code broke that requirement\./);
    assert.match(asked, /Do the steps agree with one another\? Where the code or a test of one step uses what another step writes, returns or names, .*compare/);
  }
});

const CODE = { nodes: [sid("open")], judgement: "code", file: "src/open.ts", line: 3, problem: "triples the amount" };
const TESTS = { nodes: [sid("open"), sid("states")], judgement: "tests", file: null, line: null, problem: "no test opens an account" };
const NO_LINE = { nodes: [sid("states")], judgement: "code", file: "src/states.ts", line: null, problem: "a state is missing" };
const answering = (verdict: string, ...findings: object[]): Runner => () => ({ status: "ok", out: JSON.stringify({ verdict, findings }) });
const reviewed = async (run: Runner, { root, last, judged } = project()) => (await reviewTask(root, last, judged, { run })).map((f) => ({ said: `${f.where}: ${f.message}`, warning: Boolean(f.reported) }));

test("@spec s-3bupkra3tg7wd6c refuses the push where the verdict refuses the task. The refusal names the task by its title and lists each finding", async () => {
  assert.deepEqual(await reviewed(answering("pass")), []);
  assert.deepEqual(await reviewed(answering("refuse", CODE, TESTS, NO_LINE)), [
    `the task "Amounts": src/open.ts:3: ${sid("open")}: triples the amount`,
    `the task "Amounts": ${sid("open")}, ${sid("states")}: no test opens an account`,
    `the task "Amounts": src/states.ts: ${sid("states")}: a state is missing`,
  ].map((said) => ({ said, warning: false })));
});

test("@spec s-3bupkra3tg7wd6c where the runner ends with an error, the refusal names each part of what the reviewer was given, with its length in characters", async () => {
  let input = "";
  const [refusal, ...others] = await reviewed((given) => ((input = given), { status: "failed", detail: "Prompt is too long" }));
  assert.deepEqual(others, []);
  assert.match(refusal!.said, /the reviewer failed: Prompt is too long$/m);
  const lengths = TITLES.map((title, i) => {
    const [start, end] = [title, TITLES[i + 1]].map((t) => (t === undefined ? input.length - 1 : input.indexOf(`# ${t}\n\n`)));
    return `- ${title}: ${[...input.slice(start, i + 1 < TITLES.length ? end! - 2 : end)].length.toLocaleString("en-US")} characters`;
  });
  assert.deepEqual(refusal!.said.split("\n").filter((line) => line.startsWith("- ")), lengths);
});

test("@spec s-94k7b6r5kf65udf refuses the push where the review of a task cannot be carried out, and says why", async () => {
  const failures: Array<[RunResult, RegExp]> = [
    [{ status: "missing", detail: "claude" }, /no reviewer to run/],
    [{ status: "timeout", detail: "20 minutes" }, /did not end within 20 minutes/],
    [{ status: "failed", detail: "the service is overloaded" }, /the service is overloaded/],
    [{ status: "ok", out: "I think it is fine." }, /cannot be read: I think it is fine\./],
  ];
  for (const [result, why] of failures) {
    const [refusal, ...others] = await reviewed(() => result);
    assert.deepEqual(others, []);
    assert.match(refusal!.said, why);
    assert.equal(refusal!.warning, false);
  }
});

test("@spec s-68ds99w8wd67aae reads a verdict on a task only from an answer that passes the task with no finding or refuses it with at least one, and otherwise refuses the push", async () => {
  assert.deepEqual(await reviewed(answering("pass")), []);
  for (const finding of [CODE, TESTS]) assert.match((await reviewed(answering("refuse", finding)))[0]!.said, new RegExp(finding.problem));
  // A finding on a task belongs to the judgement on code or to the one on the tests of a rule.
  const others = ["comments", "statement", "appendix"].map((judgement) => answering("refuse", CODE, { ...CODE, judgement }));
  for (const run of [answering("pass", CODE), answering("pass", TESTS), answering("refuse"), ...others]) {
    const [refusal, ...more] = await reviewed(run);
    assert.deepEqual(more, []);
    assert.match(refusal!.said, /cannot be read/);
    assert.equal(refusal!.warning, false);
  }
});

test("@spec s-68ds99w8wd67aae the verdict on a task has the form of the verdict on a commit. A finding on what the tests of a rule leave out belongs to the judgement on tests, and every other finding to the judgement on code", () => {
  const [task, commit] = [TASK_VERDICT_SCHEMA, VERDICT_SCHEMA].map((schema) => JSON.parse(schema));
  assert.deepEqual(task.properties.findings.items.properties.judgement.enum, ["code", "tests"]);
  commit.properties.findings.items.properties.judgement.enum = ["code", "tests"];
  assert.deepEqual(task, commit);
  for (const prompt of [TASK_PROMPT, TASK_FILES_PROMPT]) {
    const questions = [...prompt.matchAll(/^\d\. .*$/gm)].map(([question]) => question);
    assert.deepEqual(questions.map((q) => [...new Set([...q.matchAll(/judgement "(\w+)"/g)].map((m) => m[1]))]), [["code"], ["code"], ["tests"], ["code"]]);
  }
});

test("@spec s-tnz9zgqx8c629a7 runs the reviewer of a task with the settings of the user who pushes, and names each setting for which it used the default", async () => {
  const { root, last, judged } = finished();
  git(root, "config", "specsheriff.review.claudeModel", "the-user-s-model");
  let values: Record<string, string> = {};
  const said: string[] = [];
  await reviewTask(root, last, judged, { run: (_, settings) => ((values = settings.values), { status: "ok", out: "" }), notice: (m) => said.push(m) });
  assert.equal(values.claudeModel, "the-user-s-model");
  assert.equal(values.claudeEffort, "high");
  const notice = said.join("");
  assert.match(notice, /git config --global specsheriff\.review\.claudeEffort high/);
  assert.doesNotMatch(notice, /specsheriff\.review\.claudeModel/);
});

test("@spec s-33ayhgzqvqcf8qu sheriff review adds one line for a refused task: the time, the title of the task, the commit whose files the reviewer judged, and each finding with every property that the verdict gives it", async () => {
  const { root, last, judged } = project();
  const log = join(root, ".git", "specsheriff", "refusals.jsonl");
  const lines = () => (existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)) : []);
  const before = lines().length;
  assert.notEqual(judged, last);
  for (const run of [answering("pass"), answering("refuse"), () => ({ status: "failed" as const, detail: "overloaded" })]) await reviewTask(root, last, judged, { run });
  assert.equal(lines().length, before, "only a verdict that refuses the task adds a line");
  await reviewTask(root, last, judged, { run: answering("refuse", CODE, TESTS) });
  const [line, ...others] = lines().slice(before);
  assert.deepEqual(others, []);
  assert.deepEqual(Object.keys(line), ["at", "subject", "commit", "findings"]);
  assert.match(line.at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  assert.deepEqual([line.subject, line.commit, line.findings], ["Amounts", judged, [CODE, TESTS]]);
});

/** Commits a task file, and returns the commit. */
function begin(root: string, title: string, steps = [stepText("Doubling the amount.", cite("open"))]): string {
  put(root, TASK, taskText(title, ...steps));
  return commitAll(root, `Accounts: ${title}`);
}
/** Commits a task file, then commits its deletion, and returns the second commit. */
function finish(root: string, title: string, steps?: string[]): string {
  begin(root, title, steps);
  rmSync(join(root, TASK));
  return commitAll(root, `Accounts: ${title} is finished`);
}
const head = (root: string) => git(root, "rev-parse", "HEAD").stdout.trim();
const later = (root: string, name: string) => (put(root, `docs/${name}.md`, `${name}\n`), commitAll(root, `Docs: ${name}`));

test("@spec s-3bupkra3tg7wd6c reviews a task only where its last commit is reachable from a ref that the push creates or updates and no remote-tracking branch contains that commit", () => {
  const root = codeProject();
  const last = finish(root, "Amounts");
  const judged = later(root, "later");
  assert.deepEqual(finishedTasks(root, [judged]), [{ last, judged }]);
  assert.deepEqual(finishedTasks(root, [`${last}~1`]), [], "the push stops before the last commit of the task");
  const contains = (branch: string, commit: string) => git(root, "update-ref", `refs/remotes/${branch}`, commit);
  contains("origin/main", `${last}~1`);
  assert.deepEqual(finishedTasks(root, [judged]), [{ last, judged }]);
  // Any remote-tracking branch counts, not only the one that the push updates.
  contains("backup/other", last);
  assert.deepEqual(finishedTasks(root, [judged]), []);
});

test("@spec s-3bupkra3tg7wd6c does not review a task that has no step marked as done", () => {
  const root = codeProject();
  const [done, open] = [true, false].map((marked) => stepText(marked ? "Doubling." : "Halving.", cite("open"), { done: marked })) as [string, string];
  finish(root, "Abandoned", [open]);
  assert.deepEqual(finishedTasks(root, [head(root)]), []);
  const last = finish(root, "Given up halfway", [done, open]);
  assert.deepEqual(finishedTasks(root, [last]), [{ last, judged: last }]);
});

test("@spec s-3bupkra3tg7wd6c reviews each task only once per push, on the files of the first commit, in the order of the refs, from which the last commit of the task is reachable", () => {
  const root = codeProject();
  const main = git(root, "branch", "--show-current").stdout.trim();
  const before = head(root);
  const amounts = finish(root, "Amounts");
  git(root, "checkout", "-q", "-b", "other");
  const records = finish(root, "Records");
  const other = later(root, "on the other branch");
  git(root, "checkout", "-q", main);
  const onMain = later(root, "on the main branch");
  const tasks = (...commits: string[]) => Object.fromEntries(finishedTasks(root, commits).map(({ last, judged }) => [last, judged]));
  assert.equal(finishedTasks(root, [before, onMain, other]).length, 2);
  assert.deepEqual(tasks(before, onMain, other), { [amounts]: onMain, [records]: other });
  assert.deepEqual(tasks(other, onMain), { [amounts]: other, [records]: other });
});

test("@spec s-3bupkra3tg7wd6c reviews a continued task only on its last commit, even where another ref of the push contains only the commit that first deleted its file", () => {
  const root = codeProject();
  const first = finish(root, "Amounts");
  const last = finish(root, "Amounts", [stepText("Doubling the amount.", cite("open")), stepText("Listing the states.", cite("states"))]);
  assert.deepEqual(finishedTasks(root, [first, last]), [{ last, judged: last }]);
  assert.deepEqual(finishedTasks(root, [first]), [{ last: first, judged: first }]);
});

test("@spec s-3bupkra3tg7wd6c does not review a task that the push continues but does not finish again", () => {
  const root = codeProject();
  const first = finish(root, "Amounts");
  const records = begin(root, "Records");
  assert.deepEqual(finishedTasks(root, [records]), [{ last: first, judged: records }], "a new task does not continue the finished one");
  git(root, "reset", "-q", "--hard", first);
  const continued = begin(root, "Amounts");
  assert.deepEqual(finishedTasks(root, [continued]), []);
  assert.deepEqual(finishedTasks(root, [first, continued]), [], "another ref of the push contains only the commit that first deleted the file");
  rmSync(join(root, TASK));
  const second = commitAll(root, "Accounts: finished again");
  assert.deepEqual(finishedTasks(root, [second]), [{ last: second, judged: second }]);
  assert.deepEqual(finishedTasks(root, [begin(root, "Amounts")]), [], "the task is continued for the second time");
});
