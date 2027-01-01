// The review of a commit that marks a step which the reviewer has refused before: how the refusal is found in the log, and what the reviewer is given because of it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { approve } from "../../src/approvals.ts";
import { addRefusal, readRefusals, refusalsFile } from "../../src/refusals.ts";
import { FILES_PROMPT, REFUSED_STEP_FILES_PROMPT, REFUSED_STEP_PROMPT, review, SYSTEM_PROMPT } from "../../src/review.ts";
import { writeTypes } from "../../src/types.ts";
import { cite, codeProject, commitAll, editSpec, git, nodeIn, OPEN, OPEN_WITH_NEW_TAG, put, stepText, taskText, whileAmending, withGenerator } from "../code-project.ts";
import { OWNER, sid } from "../fixture.ts";

const TASK = "sheriff.task.md";
const KEPT = "The amount is kept.";
const LISTED = "The states are listed.";
const UNTESTED = { nodes: [sid("open"), sid("states")], problem: "No test checks the doubled amount", judgement: "tests", file: null, line: null };
const WRONG = { nodes: [sid("open")], problem: "The amount is doubled twice", judgement: "code", file: "src/open.ts", line: 3 };
const SINCE = "The changes made since the earlier review";

const head = (root: string) => git(root, "rev-parse", "HEAD").stdout.trim();
const returning = (amount: string) => OPEN.replace("return amount;", `return ${amount};`);
/** Writes a task file with the given steps, each marked as done. */
const mark = (root: string, ...titles: string[]) => put(root, TASK, taskText("Opening an account", ...titles.map((title) => stepText(title, cite("open")))));
/** Stages everything, as for a commit, and has the commit reviewed by a stand-in, which refuses it with the given findings, or passes it if there are none. Returns the reviewer's system prompt and what the reviewer is given. */
async function reviewed(root: string, { message = "Accounts\n", findings = [] as object[] } = {}) {
  git(root, "add", "-A");
  let seen = { prompt: "", input: "" };
  await review(root, message, { run: (input, _, task) => {
    seen = { prompt: task!.prompt, input };
    return { status: "ok", out: JSON.stringify({ verdict: findings.length ? "refuse" : "pass", findings }) };
  } });
  return seen;
}
/** A project whose next commit marks the step `KEPT`, which the reviewer has just refused with the given findings. */
async function refusedOnce(...findings: object[]): Promise<string> {
  const root = codeProject();
  mark(root, KEPT);
  put(root, "src/open.ts", returning("amount * 2"));
  await reviewed(root, { findings });
  return root;
}
/** The part with the given title in what the reviewer is given, or nothing if there is no such part. */
const part = (input: string, title: string) => new RegExp(`^# ${title}\n\n([^]*?)(?=\n\n# |\n$(?![^]))`, "m").exec(input)?.[1];
const findingsIn = (input: string) => {
  const given = part(input, "The findings of the earlier review");
  return given === undefined ? null : JSON.parse(given.replace(/^```json\n|\n```$/g, ""));
};
/** The lines that the changes made since the earlier review add and remove, without the headers of the files. */
const linesSince = (input: string) => (part(input, SINCE) ?? "").split("\n").filter((line) => /^[+-](?![+-]{2} )/.test(line));
const filesSince = (input: string) => [...(part(input, SINCE) ?? "").matchAll(/^diff --git a\/(\S+)/gm)].map(([, path]) => path);
/** Checks that the reviewer is asked to judge the whole commit. */
const assertWhole = ({ prompt, input }: { prompt: string; input: string }, name: string) => {
  assert.equal(prompt, SYSTEM_PROMPT, name);
  assert.deepEqual([findingsIn(input), part(input, SINCE)], [null, undefined], name);
};

test("@spec s-jveggrtm8vebprw where the reviewer has refused a commit that marks the same step, gives it the findings of the latest refusal and the differences between the files of the refused commit and those of the new one, in addition to what the reviewer of any commit is given", async () => {
  const root = codeProject();
  mark(root, KEPT);
  put(root, "src/open.ts", returning("amount * 2"));
  const first = await reviewed(root, { findings: [UNTESTED] });
  put(root, "src/open.ts", returning("amount * 3"));
  const second = await reviewed(root, { findings: [WRONG] });
  assert.deepEqual(findingsIn(second.input), [UNTESTED]);
  assert.deepEqual(linesSince(second.input), ["-  return amount * 2;", "+  return amount * 3;"]);
  put(root, "src/open.ts", returning("amount"));
  put(root, "README.md", "Accounts.\n");
  const third = await reviewed(root);
  assert.deepEqual(findingsIn(third.input), [WRONG]);
  assert.deepEqual(linesSince(third.input), [`-See §${sid("open")}.`, "+Accounts.", "-  return amount * 3;", "+  return amount;"]);
  const titles = (text: string) => [...text.matchAll(/^# (The .*)$/gm)].map(([, title]) => title);
  assert.deepEqual(titles(second.input).filter((title) => !/earlier review$/.test(title!)), titles(first.input));
});

test("@spec s-jveggrtm8vebprw where the reviewer has refused the step before, tells the reviewer to judge whether each finding of the refusal has been resolved, to repeat each one that has not been, and beyond that to judge only the changes made since then and each statement in the message that a rule's implementation needs no change", async () => {
  const root = await refusedOnce(UNTESTED);
  const message = `Accounts\n\nImplementation-Needs-No-Change: ${sid("states")}\n`;
  const again = await reviewed(root, { message });
  assert.equal(again.prompt, REFUSED_STEP_PROMPT);
  for (const [prompt, ordinary] of [[REFUSED_STEP_PROMPT, SYSTEM_PROMPT], [REFUSED_STEP_FILES_PROMPT, FILES_PROMPT]] as const) {
    assert.match(prompt, /For each of those findings, judge whether it has been resolved/);
    assert.match(prompt, /One that has not been resolved is a finding of this review too/);
    assert.match(prompt, /Beyond these findings, judge only the following/);
    assert.match(prompt, /^- the changes made since the earlier review: report a problem only if these changes cause it or make it worse;$/m);
    const title = /^- each statement under "(.*?)", whether or not it was there before\.$/m.exec(prompt)![1]!;
    assert.match(part(again.input, title)!, new RegExp(`^## ${sid("states")}$`, "m"));
    // The rest of the prompt is the one for any commit.
    const added = prompt.split("\n\n").filter((paragraph) => !ordinary.split("\n\n").includes(paragraph));
    assert.equal(added.length, 1);
    assert.equal(added[0]!.match(/^- /gm)!.length, 2, "the reviewer judges nothing else");
    assert.match(added[0]!, /\nYou have already judged everything else\. Use the rest of the input to understand the changes\.$/);
    assert.equal(prompt.replace(`${added.join("\n\n")}\n\n`, ""), ordinary);
  }
});

test("@spec s-jveggrtm8vebprw has the reviewer judge the whole commit in two cases: the log does not hold the earlier refusal, or another commit has been made since that refusal", async () => {
  const unlogged = await refusedOnce(UNTESTED);
  rmSync(refusalsFile(unlogged));
  assertWhole(await reviewed(unlogged), "the log does not hold the refusal");
  const later = await refusedOnce(UNTESTED);
  git(later, "stash", "-q");
  put(later, "docs/beside.md", "Beside.\n");
  commitAll(later, "Docs: beside");
  git(later, "stash", "pop", "-q");
  assertWhole(await reviewed(later), "another commit has been made");
});

test("@spec s-syq7zumxwe573jt finds in the log the latest refusal whose `step` is the title of the step and whose `parent` is the hash of the commit's parent, whatever the message of the commit says", async () => {
  const root = codeProject();
  put(root, "docs/beside.md", "Beside.\n");
  const before = head(root);
  commitAll(root, "Docs: beside");
  mark(root, KEPT);
  put(root, "src/open.ts", returning("amount * 2"));
  await reviewed(root, { message: "Accounts: the first wording\n", findings: [UNTESTED] });
  const { step, parent, tree } = readRefusals(root).refusals.at(-1)!;
  assert.deepEqual([step, parent], [KEPT, head(root)]);
  await reviewed(root, { message: "Accounts: the second wording\n", findings: [WRONG] });
  // None of these is a refusal of this step on this parent.
  addRefusal(root, "Accounts", [UNTESTED], undefined, { step: LISTED, parent, tree });
  addRefusal(root, "Accounts", [UNTESTED], undefined, { step: KEPT, parent: before, tree });
  addRefusal(root, KEPT, [UNTESTED], undefined, { commit: parent });
  addRefusal(root, KEPT, [UNTESTED]);
  const { prompt, input } = await reviewed(root, { message: "Accounts: the third wording\n" });
  assert.equal(prompt, REFUSED_STEP_PROMPT);
  assert.deepEqual(findingsIn(input), [WRONG]);
});

test("@spec s-syq7zumxwe573jt passes over a refusal whose tree the repository no longer holds", async () => {
  const root = await refusedOnce(UNTESTED);
  addRefusal(root, "Accounts", [WRONG], undefined, { step: KEPT, parent: head(root), tree: "1".repeat(40) });
  assert.deepEqual(findingsIn((await reviewed(root)).input), [UNTESTED]);
  rmSync(refusalsFile(root));
  addRefusal(root, "Accounts", [WRONG], undefined, { step: KEPT, parent: head(root), tree: "1".repeat(40) });
  assertWhole(await reviewed(root), "the log holds no other refusal");
});

test("@spec s-syq7zumxwe573jt gives the reviewer no earlier refusal where the commit marks a step other than the refused one, marks no step or has no parent", async () => {
  const root = await refusedOnce(UNTESTED);
  mark(root, LISTED);
  assertWhole(await reviewed(root), "another step");
  // The commit is reviewed because of its new SpecTag.
  rmSync(join(root, TASK));
  put(root, "src/open.ts", OPEN_WITH_NEW_TAG);
  await reviewed(root, { findings: [WRONG] });
  assertWhole(await reviewed(root), "no step");
  const unborn = codeProject();
  git(unborn, "update-ref", "-d", "HEAD");
  mark(unborn, KEPT);
  await reviewed(unborn, { findings: [UNTESTED] });
  assertWhole(await reviewed(unborn), "no parent");
});

test("@spec s-syq7zumxwe573jt finds the earlier refusal of a commit that git commit --amend makes by the parent of the commit that it replaces", async () => {
  const root = codeProject();
  mark(root, KEPT);
  put(root, "src/open.ts", returning("amount * 2"));
  await reviewed(root, { findings: [UNTESTED] });
  put(root, "src/open.ts", returning("amount * 3"));
  commitAll(root, "the step");
  put(root, "src/open.ts", returning("amount * 4"));
  const { input } = await whileAmending(root, () => reviewed(root, { findings: [WRONG] }));
  assert.deepEqual(findingsIn(input), [UNTESTED]);
  assert.deepEqual(linesSince(input), ["-  return amount * 2;", "+  return amount * 4;"]);
  put(root, "src/open.ts", returning("amount * 5"));
  const again = await whileAmending(root, () => reviewed(root));
  assert.deepEqual(findingsIn(again.input), [WRONG]);
  assert.deepEqual(linesSince(again.input), ["-  return amount * 4;", "+  return amount * 5;"]);
});

test("@spec s-syq7zumxwe573jt gives the reviewer each finding of the earlier refusal, with everything that the log records about the finding", async () => {
  const root = await refusedOnce(UNTESTED, WRONG);
  assert.deepEqual(findingsIn((await reviewed(root)).input), [UNTESTED, WRONG]);
});

test("@spec s-syq7zumxwe573jt gives the reviewer every difference between the files of the refused commit and those of the new one: a changed, an added and a deleted file, and the task file, but not the files generated from the specification", async () => {
  const root = codeProject();
  withGenerator(root);
  writeTypes(root);
  commitAll(root, "the generator");
  mark(root, KEPT);
  put(root, "src/open.ts", returning("amount * 2"));
  put(root, "docs/dropped.md", "Dropped.\n");
  put(root, "docs/kept.md", "Kept.\n");
  await reviewed(root, { findings: [WRONG] });
  assert.deepEqual(filesSince((await reviewed(root)).input), [], "nothing has changed yet");
  put(root, TASK, taskText("Opening an account", stepText(KEPT, cite("open"), { considered: cite("states") })));
  put(root, "src/open.ts", returning("amount * 3"));
  rmSync(join(root, "docs/dropped.md"));
  put(root, "docs/added.md", "Added.\n");
  editSpec(root, (d) => (nodeIn(d, "open").title = "Opening"));
  approve(root, [sid("open")], { me: OWNER });
  writeTypes(root);
  const { input } = await reviewed(root);
  assert.match(git(root, "diff", "--cached", "--name-only").stdout, /^gen\/titles\.txt$/m);
  assert.deepEqual(filesSince(input), ["docs/added.md", "docs/dropped.md", TASK, "specs/contracts/c.json", "src/open.ts"]);
  for (const line of ["+Added.", "-Dropped.", "+  return amount * 3;"]) assert.ok(linesSince(input).includes(line), line);
});
