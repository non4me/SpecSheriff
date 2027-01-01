// The review of a task that the reviewer has refused before: how the refusal is found in the log, and what the reviewer is given because of it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { approve } from "../../src/approvals.ts";
import { addRefusal, refusalsFile } from "../../src/refusals.ts";
import { REFUSED_TASK_FILES_PROMPT, REFUSED_TASK_PROMPT, reviewTask, TASK_FILES_PROMPT, TASK_PROMPT } from "../../src/review.ts";
import { writeTypes } from "../../src/types.ts";
import { cite, codeProject, commitAll, editSpec, forget, generatingMany, git, nodeIn, put, stageSubmodule, stepText, SUBMODULE_SETTINGS, taskText, withGenerator } from "../code-project.ts";
import { OWNER, sid } from "../fixture.ts";

const TASK = "sheriff.task.md";
const TITLE = "Amounts";
const UNTESTED = { nodes: [sid("open"), sid("states")], problem: "No test checks a cancelled request", judgement: "tests", file: null, line: null };
const WRONG = { nodes: [sid("open")], problem: "The amount is doubled twice", judgement: "code", file: "src/open.ts", line: 3 };

const head = (root: string) => git(root, "rev-parse", "HEAD").stdout.trim();
const document = (root: string, name: string) => (put(root, `docs/${name}.md`, `The text of ${name}.\n`), commitAll(root, `Docs: ${name}`));
/**
 * Makes two commits of a task with the given steps, and returns the last commit. Where there are several steps, the two commits continue the
 * task that the earlier steps belong to. The first of the two adds a document named after the last step.
 */
function work(root: string, ...steps: string[]): string {
  put(root, TASK, taskText(TITLE, ...steps.map((step) => stepText(`Writing ${step}.`, cite("open")))));
  document(root, steps.at(-1)!);
  rmSync(join(root, TASK));
  return commitAll(root, `Docs: the task is finished with ${steps.at(-1)}`);
}
/** Has the task reviewed by a stand-in, which refuses the task with the given findings, or passes it if there are none. Returns the reviewer's system prompt and what the reviewer is given. */
async function reviewed(root: string, last: string, { judged = last, findings = [] as object[] } = {}) {
  let seen = { prompt: "", input: "" };
  await reviewTask(root, last, judged, { run: (input, _, task) => {
    seen = { prompt: task!.prompt, input };
    return { status: "ok", out: JSON.stringify({ verdict: findings.length ? "refuse" : "pass", findings }) };
  } });
  return seen;
}
/** The part with the given title in what the reviewer is given, or nothing if there is no such part. */
const part = (input: string, title: string) => new RegExp(`^# ${title}\n\n([^]*?)(?=\n\n# |\n$(?![^]))`, "m").exec(input)?.[1];
const findingsIn = (input: string) => {
  const given = part(input, "The findings of the earlier review");
  return given === undefined ? null : JSON.parse(given.replace(/^```json\n|\n```$/g, ""));
};
/** The headings of the changes that the reviewer is given, one for each commit. */
const changesIn = (input: string) => [...(part(input, "The changes made since the earlier review") ?? "").matchAll(/^## (.*)$/gm)].map(([, title]) => title);

test("@spec s-jveggrtm8vebprw where the reviewer has refused the task before, gives it the findings of the latest refusal and the changes made since then, in addition to what the reviewer of any task is given", async () => {
  const root = codeProject();
  const first = await reviewed(root, work(root, "one"), { findings: [UNTESTED] });
  await reviewed(root, work(root, "one", "two"), { findings: [WRONG] });
  const { input } = await reviewed(root, work(root, "one", "two", "three"));
  assert.deepEqual(findingsIn(input), [WRONG]);
  assert.deepEqual(changesIn(input), ["Docs: three", "Docs: the task is finished with three"]);
  assert.match(part(input, "The changes made since the earlier review")!, /^\+The text of three\.$/m);
  const titles = (text: string) => [...text.matchAll(/^# (The .*)$/gm)].map(([, title]) => title);
  assert.deepEqual(titles(input).filter((title) => !/earlier review$/.test(title!)), titles(first.input));
});

test("@spec s-jveggrtm8vebprw where the reviewer has refused the task before, tells the reviewer to judge whether each finding of the refusal has been resolved, to repeat each one that has not, and beyond that to judge only the changes made since then", async () => {
  const root = codeProject();
  const first = await reviewed(root, work(root, "one"), { findings: [UNTESTED] });
  const again = await reviewed(root, work(root, "one", "two"));
  assert.deepEqual([first.prompt, again.prompt], [TASK_PROMPT, REFUSED_TASK_PROMPT]);
  for (const [prompt, ordinary] of [[REFUSED_TASK_PROMPT, TASK_PROMPT], [REFUSED_TASK_FILES_PROMPT, TASK_FILES_PROMPT]] as const) {
    assert.match(prompt, /For each of those findings, judge whether it has been resolved/);
    assert.match(prompt, /One that has not been resolved is a finding of this review too/);
    assert.match(prompt, /Beyond these findings, judge only the changes made since the earlier review/);
    // The changes that the same commits made to the task file are in another part of what the reviewer is given.
    assert.match(prompt, /What these commits changed in the task file is also part of these changes/);
    const title = /It is under "(.*?)"/.exec(prompt)![1]!;
    assert.match(part(again.input, title)!, /^\+- \[x\] \*\*Writing two\.\*\*/m);
    // The rest of the prompt is the one for any task.
    const added = prompt.split("\n\n").filter((paragraph) => !ordinary.split("\n\n").includes(paragraph));
    assert.equal(prompt.replace(`${added.join("\n\n")}\n\n`, ""), ordinary);
  }
});

test("@spec s-jveggrtm8vebprw has the reviewer judge the whole task in two cases: the log contains no earlier refusal of the task, or the refused commits are no longer in the history that the push sends", async () => {
  const root = codeProject();
  const before = head(root);
  await reviewed(root, work(root, "one"), { findings: [UNTESTED] });
  const whole = async (last: string) => {
    const { prompt, input } = await reviewed(root, last);
    assert.equal(prompt, TASK_PROMPT);
    assert.deepEqual([findingsIn(input), changesIn(input)], [null, []]);
  };
  git(root, "reset", "-q", "--hard", before);
  document(root, "zero");
  await whole(work(root, "one", "two"));
  await reviewed(root, work(root, "one", "two", "three"), { findings: [WRONG] });
  rmSync(refusalsFile(root));
  await whole(work(root, "one", "two", "three", "four"));
});

test("@spec s-7sawgstferpc5ja finds in the log the latest refusal whose subject is the title of the task and whose commit is an ancestor of the commit whose files the reviewer is to judge", async () => {
  const root = codeProject();
  const main = git(root, "branch", "--show-current").stdout.trim();
  const refused = work(root, "one");
  git(root, "checkout", "-q", "-b", "other");
  const elsewhere = document(root, "elsewhere");
  git(root, "checkout", "-q", main);
  const last = work(root, "one", "two");
  addRefusal(root, TITLE, [UNTESTED], undefined, { commit: refused });
  assert.deepEqual(findingsIn((await reviewed(root, last)).input), [UNTESTED]);
  addRefusal(root, TITLE, [WRONG], undefined, { commit: refused });
  // None of these is a refusal of this task on this branch.
  addRefusal(root, "Limits", [UNTESTED], undefined, { commit: refused });
  addRefusal(root, TITLE, [UNTESTED], undefined, { commit: elsewhere });
  addRefusal(root, TITLE, [UNTESTED], undefined, { step: TITLE, parent: refused, tree: refused });
  addRefusal(root, TITLE, [UNTESTED]);
  const { input } = await reviewed(root, last);
  assert.deepEqual(findingsIn(input), [WRONG]);
  assert.deepEqual(changesIn(input), ["Docs: two", "Docs: the task is finished with two"]);
});

test("@spec s-7sawgstferpc5ja also finds a refusal whose commit is the very commit whose files the reviewer is to judge", async () => {
  const root = codeProject();
  const last = work(root, "one");
  const judged = document(root, "later");
  await reviewed(root, last, { judged, findings: [WRONG] });
  const { input } = await reviewed(root, last, { judged });
  assert.deepEqual(findingsIn(input), [WRONG]);
  assert.equal(part(input, "The changes made since the earlier review"), "(none)");
});

test("@spec s-7sawgstferpc5ja gives the reviewer each finding of the earlier refusal, with everything that the log records about the finding", async () => {
  const root = codeProject();
  const last = work(root, "one");
  await reviewed(root, last, { findings: [UNTESTED, WRONG] });
  assert.deepEqual(findingsIn((await reviewed(root, last)).input), [UNTESTED, WRONG]);
});

test("@spec s-7sawgstferpc5ja gives the reviewer the change made by each commit, other than a merge commit, that has the refused commit among its ancestors and that is reachable from the commit whose files the reviewer is to judge", async () => {
  const root = codeProject();
  const main = git(root, "branch", "--show-current").stdout.trim();
  git(root, "checkout", "-q", "-b", "side");
  document(root, "beside");
  git(root, "checkout", "-q", main);
  const last = work(root, "one");
  await reviewed(root, last, { findings: [WRONG] });
  document(root, "fix");
  git(root, "merge", "-q", "--no-ff", "--no-commit", "side");
  document(root, "merged");
  const judged = document(root, "later");
  document(root, "unpushed");
  const { input } = await reviewed(root, last, { judged });
  assert.deepEqual(changesIn(input), ["Docs: fix", "Docs: later"]);
  const changes = part(input, "The changes made since the earlier review")!;
  assert.deepEqual([...changes.matchAll(/^\+The text of (.*)\.$/gm)].map(([, name]) => name), ["fix", "later"]);
});

test("@spec s-7sawgstferpc5ja leaves the changes to the task file and to the files generated from the specification out of the changes that the reviewer is given", async () => {
  const root = codeProject();
  withGenerator(root);
  writeTypes(root);
  await reviewed(root, work(root, "one"), { findings: [WRONG] });
  editSpec(root, (d) => (nodeIn(d, "open").title = "Opening"));
  approve(root, [sid("open")], { me: OWNER });
  writeTypes(root);
  const last = work(root, "one", "two");
  assert.match(git(root, "show", "--name-only", "--format=", `${last}~1`).stdout, /^gen\/titles\.txt$[^]*^sheriff\.task\.md$/m);
  const { input } = await reviewed(root, last);
  const changes = part(input, "The changes made since the earlier review")!;
  const files = [...changes.matchAll(/^diff --git a\/(\S+)/gm)].map(([, path]) => path);
  assert.deepEqual(files, ["docs/two.md", "specs/contracts/c.json"]);
  // The last commit of the task only deletes the task file. It is named all the same, so the reviewer can find its change to the task file.
  assert.match(changes, /^## Docs: the task is finished with two\n\n\(the commit changes nothing outside the task file and the files generated from the specification\)$/m);
});

test("@spec s-7sawgstferpc5ja gives the reviewer the change made by a commit even where the commit changes so many files generated from the specification that their paths are too long for one command line", async () => {
  const root = codeProject();
  await reviewed(root, work(root, "one"), { findings: [WRONG] });
  withGenerator(root);
  generatingMany(root);
  writeTypes(root);
  const { input } = await reviewed(root, work(root, "one", "two"));
  const changes = part(input, "The changes made since the earlier review")!;
  assert.match(changes, /^\+The text of two\.$/m);
  assert.doesNotMatch(changes, /^diff --git a\/gen\//m);
});

test("@spec s-7sawgstferpc5ja gives the reviewer a commit's change to a submodule whatever the user's git settings on submodules say", async () => {
  for (const [name, value] of SUBMODULE_SETTINGS) {
    const root = codeProject();
    await reviewed(root, work(root, "one"), { findings: [WRONG] });
    git(root, "config", name, value);
    put(root, TASK, taskText(TITLE, stepText("Writing one.", cite("open"))));
    git(root, "add", "-A");
    stageSubmodule(root, "vendor/lib");
    git(root, "commit", "-qnm", "Vendor: the library");
    assert.doesNotMatch(git(root, "show", "--format=", "HEAD").stdout, /^diff --git a\/vendor/m);
    const { input } = await reviewed(root, work(root, "one", "two"));
    assert.match(part(input, "The changes made since the earlier review")!, /^## Vendor: the library\n\n```diff\ndiff --git a\/vendor\/lib b\/vendor\/lib$/m, name);
  }
});

test("@spec s-94k7b6r5kf65udf refuses the push where git cannot read a change that the reviewer is to be given, and says so", async () => {
  const root = codeProject();
  await reviewed(root, work(root, "one"), { findings: [WRONG] });
  const last = work(root, "one", "two");
  forget(root, last, "docs/two.md");
  await assert.rejects(reviewTask(root, last, last, { run: () => assert.fail("the reviewer is run") }), /git show failed/);
});
