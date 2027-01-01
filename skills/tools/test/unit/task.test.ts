import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { binding, citationsOutside } from "../../src/binding.ts";
import { message } from "../../src/message.ts";
import { reindex } from "../../src/reindex.ts";
import { finishedTask } from "../../src/task.ts";
import { NONE, OWNER, sid } from "../fixture.ts";
import { codeProject, editSpec, git, nodeIn, OPEN, OPEN_TEST, put, withGenerator } from "../code-project.ts";

const TASK = "sheriff.task.md";
const step = (title: string, { done = false, rules = `§${sid("open")}`, account = "none", what = "The system does it." } = {}) =>
  `- [${done ? "x" : " "}] **${title}** ${what}\n  Rules: ${rules}\n  Takes into account: ${account}\n`;
/** The text of a task file that lacks nothing, with the given steps. */
const task = (steps: string, { title = "Accounts can be opened", leaves = "" } = {}) =>
  `# ${title}\n\n## What is to be solved\nNobody can open an account.\n\n## Why\nPeople wait.\n\n${leaves && `## What the task leaves out\n${leaves}\n`}## Steps\n${steps}`;

/** The refusals of `sheriff binding` that concern the task file, each as the command prints it. */
const refused = async (root: string, env: NodeJS.ProcessEnv = {}) =>
  (await binding(root, env)).filter((f) => !f.reported && f.where.startsWith(TASK)).map((f) => `${f.where}: ${f.message}`);
/** The refusals of `sheriff binding` that concern a task file with the given text, in a project whose last commit contains no task file. */
async function refusedIn(text: string, change?: (root: string) => void): Promise<string[]> {
  const root = codeProject();
  change?.(root);
  put(root, TASK, text);
  return refused(root);
}
async function onlyRefusal(text: string, pattern: RegExp, change?: (root: string) => void): Promise<void> {
  const found = await refusedIn(text, change);
  assert.equal(found.length, 1, `one refusal among:\n${found.join("\n")}`);
  assert.match(found[0]!, pattern);
}
const commitAll = (root: string, message: string, env: NodeJS.ProcessEnv = {}) => {
  git(root, "add", "-A");
  git(root, "commit", "-qm", message, ...(env.GIT_AUTHOR_DATE ? [`--date=${env.GIT_AUTHOR_DATE}`] : []));
};
const todo = (name: string, text: string) => (root: string) => editSpec(root, (d) => {
  const node = nodeIn(d, name);
  node.meta = { ...node.meta, todos: [{ date: "2026-12-29", by: "owner@example.org", text }] };
});

test("@spec s-zefk589ykh37b8u finds the task file only at sheriff.task.md in the root of the repository", async () => {
  const root = codeProject();
  put(root, `docs/${TASK}`, "Not a task file.\n");
  assert.deepEqual((await binding(root, {})).filter((f) => f.where.includes(TASK)), []);
  put(root, TASK, "Nothing of a task.\n");
  assert.notDeepEqual(await refused(root), []);
});

test("@spec s-x29efvyv77tv3qc accepts a task file with a title, the sections and steps in the form that the rule describes", async () => {
  assert.deepEqual(await refusedIn(task(step("Opening an account.") + step("Listing the states", { rules: `§${sid("open")}, §${sid("states")}` }))), []);
  // A checkbox can contain a capital X, and a step that implements no rule says why it is needed.
  assert.deepEqual(await refusedIn(task(`- [X] **Opening an account.** The system opens it.\n  Rules: §${sid("open")}\n  Takes into account: none\n${step("Moving the store", { rules: "none, because the next step stops the processing from outside" })}`)), []);
  // A step can run over several lines, contain a list of its own and an example in a fence, and the list can be numbered.
  const long = `1. [ ] **Opening\n   an account** The system opens the account:\n\n   - with its owner;\n   - with its amount.\n\n   \`\`\`\n   ## Steps\n   \`\`\`\n\n   Rules: §${sid("open")}\n   Takes into account: §${sid("states")}\n2. [ ] **Listing** The states are listed.\n   Rules: §${sid("states")}\n   Takes into account: none\n`;
  assert.deepEqual(await refusedIn(task(long)), []);
  assert.deepEqual(await refusedIn(task(step("Opening an account.")).replaceAll("\n", "\r\n")), []);
  // A step can take several nodes into account, and a node that is not a rule, such as a section.
  assert.deepEqual(await refusedIn(task(step("Opening an account.", { account: `§${sid("states")}, §${sid("accounts")}` }))), []);
});

test("@spec s-x29efvyv77tv3qc accepts the section on what the task leaves out where each of its items cites a rule and says what is left out", async () => {
  const leaves = `- §${sid("open")}: the name of the external system. The system does not store it yet. The task on\n  external systems implements this part.\n`;
  assert.deepEqual(await refusedIn(task(step("Opening an account."), { leaves }), todo("open", "Show the name of the external system.")), []);
});

test("@spec s-x29efvyv77tv3qc finds a step only in a list item with a checkbox, and takes the step to be marked as done where the checkbox contains x or X", async () => {
  const item = (box: string, title: string) => step(title).replace("[ ]", box);
  for (const box of ["[x]", "[X]"]) {
    assert.deepEqual(await refusedIn(task(item(box, "Opening an account."))), [], box);
    await onlyRefusal(task(item(box, "Opening an account.") + item("[ ]", "Listing the states.") + item("[x]", "Closing an account.")), /marks 2 steps as done, "Opening an account\." and "Closing an account\."/);
  }
  for (const box of ["", "[]", "(x)", "[y]"]) await onlyRefusal(task(item(box, "Opening an account.")), /^sheriff\.task\.md:9: the section "## Steps" contains no step/);
});

test("@spec s-x29efvyv77tv3qc finds the rules of a step only in its Rules: line, each cited by § followed by its sid", async () => {
  await onlyRefusal(task(`- [ ] **Opening an account.** The system opens it (§${sid("open")}).\n  Takes into account: none\n`), /^sheriff\.task\.md:10: the step "Opening an account\." lacks the line "Rules:"/);
  for (const before of [" ", "\n  It follows these "]) {
    await onlyRefusal(task(`- [ ] **Opening an account.** The system opens it.${before}Rules: §${sid("open")}\n  Takes into account: none\n`), /lacks the line "Rules:"/);
  }
  await onlyRefusal(task(step("Opening an account.", { rules: sid("open") })), /^sheriff\.task\.md:11: .*neither cites a rule, .* nor says why the step is needed/);
});

test("@spec s-x29efvyv77tv3qc finds the nodes that a step takes into account only in its Takes into account: line, each cited by § followed by its sid", async () => {
  const opening = (rest: string) => task(`- [ ] **Opening an account.** The system opens it.${rest}\n  Rules: §${sid("open")}\n`);
  for (const rest of [` It lists the states (§${sid("states")}).`, ` Takes into account: §${sid("states")}`, `\n  It Takes into account: §${sid("states")}`]) {
    await onlyRefusal(opening(rest), /^sheriff\.task\.md:10: the step "Opening an account\." lacks the line "Takes into account:"/);
  }
  await onlyRefusal(task(step("Opening an account.", { account: sid("states") })), /^sheriff\.task\.md:12: .*"Takes into account:".*neither cites a node/);
});

test("@spec s-kbb9uqt5pthmgar refuses a task file that lacks the title of the task", async () => {
  await onlyRefusal(task(step("Opening an account.")).replace("# Accounts can be opened\n", ""), /^sheriff\.task\.md: .*title of the task/);
  await onlyRefusal(task(step("Opening an account.")).replace("# Accounts can be opened\n", "#\n"), /^sheriff\.task\.md.*title of the task/);
});

test("@spec s-kbb9uqt5pthmgar refuses a task file that lacks the section ## What is to be solved or the section ## Why, or in which one of these sections is empty", async () => {
  const whole = task(step("Opening an account."));
  await onlyRefusal(whole.replace("## What is to be solved\nNobody can open an account.\n", ""), /^sheriff\.task\.md: .*lacks the section "## What is to be solved"/);
  await onlyRefusal(whole.replace("## Why\nPeople wait.\n", ""), /^sheriff\.task\.md: .*lacks the section "## Why"/);
  await onlyRefusal(whole.replace("Nobody can open an account.\n", ""), /^sheriff\.task\.md:3: the section "## What is to be solved" is empty/);
  await onlyRefusal(whole.replace("People wait.\n", "\n"), /^sheriff\.task\.md:6: the section "## Why" is empty/);
});

test("@spec s-kbb9uqt5pthmgar refuses a task file that lacks the section on the steps, or whose section on the steps contains no step", async () => {
  await onlyRefusal(task("").replace("## Steps\n", ""), /^sheriff\.task\.md: .*lacks the section "## Steps"/);
  await onlyRefusal(task(""), /^sheriff\.task\.md:9: the section "## Steps" contains no step/);
  await onlyRefusal(task("The steps come later.\n"), /^sheriff\.task\.md:9: the section "## Steps" contains no step/);
});

test("@spec s-kbb9uqt5pthmgar refuses the section ## What the task leaves out where it is empty or contains anything but list items that each cite a rule and contain text besides the citation", async () => {
  const withLeaves = (leaves: string) => task(step("Opening an account."), { leaves });
  const has = todo("open", "Show the name of the external system.");
  await onlyRefusal(withLeaves("\n"), /^sheriff\.task\.md:9: the section "## What the task leaves out" is empty/, has);
  await onlyRefusal(withLeaves("The user interface comes later.\n"), /^sheriff\.task\.md:10: .*What the task leaves out.*list/, has);
  await onlyRefusal(withLeaves("- The user interface comes later.\n"), /^sheriff\.task\.md:10: .*cites no rule/, has);
  await onlyRefusal(withLeaves(`- §${sid("open")}.\n`), /^sheriff\.task\.md:10: .*only cites a rule/, has);
  await onlyRefusal(withLeaves(`- §${sid("open")}: the external name.\n\nThe rest comes later.\n`), /^sheriff\.task\.md:12: .*What the task leaves out.*list/, has);
});

test("@spec s-kbb9uqt5pthmgar refuses a step that lacks a title, and two steps with the same title", async () => {
  await onlyRefusal(task(`- [ ] The system opens an account.\n  Rules: §${sid("open")}\n  Takes into account: none\n`), /^sheriff\.task\.md:10: .*lacks a title/);
  await onlyRefusal(task(step("Opening an account.") + step("Listing the states.") + step("Opening an account.")), /^sheriff\.task\.md:16: .*"Opening an account\.".*line 10/);
});

test("@spec s-kbb9uqt5pthmgar refuses a step that does not say what is to be done in it", async () => {
  await onlyRefusal(task(step("Opening an account.", { what: "" })), /^sheriff\.task\.md:10: the step "Opening an account\." does not say what is to be done/);
});

test("@spec s-kbb9uqt5pthmgar refuses a step without a Rules: line, and a Rules: line that neither cites a rule nor says why the step is needed", async () => {
  await onlyRefusal(task("- [ ] **Opening an account.** The system opens it.\n  Takes into account: none\n"), /^sheriff\.task\.md:10: the step "Opening an account\." lacks the line "Rules:"/);
  for (const rules of ["", "none", "none, because", "to be found"]) {
    await onlyRefusal(task(step("Opening an account.", { rules })), /^sheriff\.task\.md:11: .*neither cites a rule, .* nor says why the step is needed/);
  }
});

test("@spec s-kbb9uqt5pthmgar refuses a step without a Takes into account: line, and such a line that neither cites a node nor is Takes into account: none", async () => {
  await onlyRefusal(task(`- [ ] **Opening an account.** The system opens it.\n  Rules: §${sid("open")}\n`), /^sheriff\.task\.md:10: the step "Opening an account\." lacks the line "Takes into account:"/);
  for (const account of ["", "nothing", "none, because the step is small", "to be found"]) {
    await onlyRefusal(task(step("Opening an account.", { account })), /^sheriff\.task\.md:12: the line "Takes into account:" of the step "Opening an account\." neither cites a node, .* nor is "Takes into account: none"/);
  }
});

test("@spec s-kbb9uqt5pthmgar refuses, in the Rules: line of a step and in an item of the section ## What the task leaves out, a citation of a node that is not a rule", async () => {
  await onlyRefusal(task(step("Opening an account.", { rules: `§${sid("open")}, §${sid("accounts")}` })), new RegExp(`^sheriff\\.task\\.md:11: .*${sid("accounts")}.*not a rule`));
  await onlyRefusal(task(step("Opening an account."), { leaves: `- §${sid("accounts")}: the external name.\n` }), new RegExp(`^sheriff\\.task\\.md:10: .*${sid("accounts")}.*not a rule`));
});

test("@spec s-kbb9uqt5pthmgar refuses an item of the section ## What the task leaves out where the rule that the item cites neither has a todo nor is cited in one", async () => {
  const text = task(step("Opening an account."), { leaves: `- §${sid("open")}: the external name.\n` });
  await onlyRefusal(text, new RegExp(`^sheriff\\.task\\.md:10: .*${sid("open")}.*todo`));
  await onlyRefusal(text, new RegExp(`${sid("open")}.*todo`), todo("states", "Another todo."));
  assert.deepEqual(await refusedIn(text, todo("open", "Show the external name.")), []);
  assert.deepEqual(await refusedIn(text, todo("states", `Show the external name (§${sid("open")}).`)), []);
});

test("@spec s-kbb9uqt5pthmgar leaves it to sheriff citations to refuse a sid that names no node", async () => {
  const root = codeProject();
  put(root, TASK, task(step("Opening an account.", { rules: `§${NONE}`, account: `§${NONE}` }), { leaves: `- §${NONE}: the external name.\n` }));
  assert.deepEqual(await refused(root), []);
  assert.deepEqual((await citationsOutside(root)).map((f) => f.where), [`${TASK}:10`, `${TASK}:14`, `${TASK}:15`]);
});

test("@spec s-kbb9uqt5pthmgar refuses nothing where the repository holds no task file", async () => {
  assert.deepEqual(await refused(codeProject()), []);
});

const A = "Opening an account.";
const B = "Listing the states.";
const C = "Closing an account.";
const ticked = (...titles: string[]) => titles.map((t) => step(t, { done: true })).join("");
const open = (...titles: string[]) => titles.map((t) => step(t)).join("");

/** A project whose last commit contains a task file with the given text. */
function planned(text: string): string {
  const root = codeProject();
  put(root, TASK, text);
  commitAll(root, "planned");
  return root;
}

test("@spec s-7yxhhxff68hbedh refuses a commit that marks more than one step as done, naming each of them, and accepts a commit that marks one step", async () => {
  const root = planned(task(ticked(A) + open(B, C)));
  put(root, TASK, task(ticked(A, B) + open(C)));
  assert.deepEqual(await refused(root), []);
  put(root, TASK, task(ticked(A, B, C)));
  const found = await refused(root);
  assert.equal(found.length, 1, found.join("\n"));
  assert.match(found[0]!, /marks 2 steps.*"Listing the states\.".*"Closing an account\."/);
  assert.doesNotMatch(found[0]!, /Opening/);
});

test("@spec s-7yxhhxff68hbedh counts every ticked step of a task file that no earlier version is compared with", async () => {
  const root = codeProject();
  put(root, TASK, task(ticked(A) + open(B)));
  assert.deepEqual(await refused(root), []);
  put(root, TASK, task(ticked(A, B)));
  assert.match((await refused(root)).join("\n"), /marks 2 steps/);
  // A capital X ticks a step too.
  put(root, TASK, task(ticked(A) + ticked(B).replace("[x]", "[X]")));
  assert.match((await refused(root)).join("\n"), /marks 2 steps/);
});

test("@spec s-7yxhhxff68hbedh refuses a commit that changes, unticks or removes a step that was marked as done before it, naming the step, and accepts changes to the other steps", async () => {
  const root = planned(task(ticked(A) + open(B, C)));
  put(root, TASK, task(ticked(A) + step(C, { what: "Another text." }) + open("Yet another step.")));
  assert.deepEqual(await refused(root), []);
  for (const [steps, what] of [
    [step(A, { done: true, what: "Another text." }) + open(B, C), /^sheriff\.task\.md:10: .*"Opening an account\.".*marked as done.*changed/],
    [step(A, { done: true, rules: `§${sid("states")}` }) + open(B, C), /"Opening an account\.".*changed/],
    [step(A, { done: true, account: `§${sid("states")}` }) + open(B, C), /"Opening an account\.".*changed/],
    [open(A, B, C), /^sheriff\.task\.md:10: .*"Opening an account\."/],
    [open(B, C), /^sheriff\.task\.md: .*"Opening an account\.".*removed/],
  ] as const) {
    put(root, TASK, task(steps));
    const found = await refused(root);
    assert.equal(found.length, 1, found.join("\n"));
    assert.match(found[0]!, what);
  }
});

test("@spec s-7yxhhxff68hbedh tells the steps apart by their titles, and names each step that was marked as done before the commit and that the commit changes", async () => {
  const root = planned(task(ticked(A, B) + open(C)));
  // A step that was marked as done keeps its mark when its place in the file or its text changes, so only C is newly marked.
  put(root, TASK, task(ticked(C, B, A)));
  assert.deepEqual(await refused(root), []);
  put(root, TASK, task(ticked(A) + step(B, { done: true, what: "Another text." }) + ticked(C)));
  const one = await refused(root);
  assert.equal(one.length, 1, one.join("\n"));
  assert.match(one[0]!, /"Listing the states\.".*changed/);
  const both = task(step(A, { done: true, what: "Another text." }) + open(B, C));
  put(root, TASK, both);
  const two = await refused(root);
  assert.equal(two.length, 2, two.join("\n"));
  assert.match(two[0]!, /"Opening an account\.".*changed/);
  assert.match(two[1]!, /"Listing the states\.".*no longer marked as done/);
  // Under a new title, a ticked step is a newly marked one, and the step with the old title is removed.
  put(root, TASK, task(ticked(A, "Listing all the states.", C)));
  const retitled = (await refused(root)).join("\n");
  assert.match(retitled, /marks 2 steps.*"Listing all the states\.".*"Closing an account\."/);
  assert.match(retitled, /"Listing the states\.".*removed/);
});

test("@spec s-7yxhhxff68hbedh compares the task file with the one in the commit's parent, even if an earlier commit deleted a task file with the same title", async () => {
  const root = deleted(task(ticked(A) + open(B, C)));
  put(root, TASK, task(ticked(A, B) + open(C)));
  commitAll(root, "one more step");
  put(root, TASK, task(ticked(A, B, C)));
  assert.deepEqual(await refused(root), []);
});

test("@spec s-7yxhhxff68hbedh accepts a commit that deletes the task file", async () => {
  const root = planned(task(ticked(A)));
  rmSync(join(root, TASK));
  assert.deepEqual(await refused(root), []);
});

/**
 * A project in whose history a commit deleted a task file with the given text. With `merged`, the file existed only on a branch that was
 * merged after that commit.
 */
function deleted(text: string, { merged = false } = {}): string {
  const root = codeProject();
  if (merged) git(root, "checkout", "-q", "-b", "side");
  put(root, TASK, text);
  commitAll(root, "the task");
  rmSync(join(root, TASK));
  commitAll(root, "the task is finished");
  if (merged) {
    git(root, "checkout", "-q", "-");
    put(root, "README.md", "Changed.\n");
    commitAll(root, "the readme");
    git(root, "merge", "-q", "--no-ff", "-m", "merged", "side");
  }
  put(root, "NOTES.md", "Notes.\n");
  commitAll(root, "the notes");
  return root;
}

test("@spec s-7yxhhxff68hbedh compares a restored task file with the version deleted by the latest commit that deleted the task file", async () => {
  for (const merged of [false, true]) {
    const root = deleted(task(ticked(A, B)), { merged });
    put(root, TASK, task(ticked(A, B, C)));
    assert.deepEqual(await refused(root), [], `merged: ${merged}`);
    put(root, TASK, task(ticked(A, B, C, "A fourth step.")));
    assert.match((await refused(root)).join("\n"), /marks 2 steps.*"Closing an account\.".*"A fourth step\."/);
    put(root, TASK, task(ticked(A, C)));
    assert.match((await refused(root)).join("\n"), /"Listing the states\.".*removed/);
    // Brought back and deleted once more, the task file is compared with what the later of the two commits deleted.
    put(root, TASK, task(ticked(A, B, C)));
    commitAll(root, "one more step");
    rmSync(join(root, TASK));
    commitAll(root, "the task is finished again");
    put(root, TASK, task(ticked(A, B, C, "A fourth step.")));
    assert.deepEqual(await refused(root), [], `deleted twice, merged: ${merged}`);
  }
});

test("@spec s-7yxhhxff68hbedh does not compare a task file that the parent lacks with a deleted version that gives the task a different title", async () => {
  const root = deleted(task(ticked(A, B)));
  put(root, TASK, task(ticked(A) + open(C), { title: "Another task" }));
  assert.deepEqual(await refused(root), []);
  put(root, TASK, task(ticked(A, B), { title: "Another task" }));
  assert.match((await refused(root)).join("\n"), /marks 2 steps/);
});

test("@spec s-7yxhhxff68hbedh accepts a merge commit, and a commit that git commit --amend makes in place of one, even if it marks more than one step or changes a step that was marked as done before it", async () => {
  // The step A is marked as done in the first parent of the merge, and the merged branch marks the other two.
  const root = planned(task(ticked(A) + open(B, C)));
  git(root, "checkout", "-q", "-b", "side");
  put(root, TASK, task(ticked(A, B) + open(C)));
  commitAll(root, "one");
  put(root, TASK, task(ticked(A, B, C)));
  commitAll(root, "two");
  git(root, "checkout", "-q", "-");
  put(root, "README.md", "Changed.\n");
  commitAll(root, "the readme");
  git(root, "merge", "-q", "--no-ff", "--no-commit", "side");
  const twoMarked = task(ticked(A, B, C));
  // The step A is unticked, changed or removed.
  const broken = [task(open(A, B, C)), task(step(A, { done: true, what: "Another text." }) + open(B, C)), task(open(B, C))];
  const amended = { GIT_AUTHOR_DATE: "@1798549015 +0100" };
  for (const env of [{}, amended]) {
    for (const text of [twoMarked, ...broken]) {
      put(root, TASK, text);
      assert.deepEqual(await refused(root, env), [], `${JSON.stringify(env)}\n${text}`);
    }
    if (env === amended) break;
    put(root, TASK, twoMarked);
    commitAll(root, "merged", { GIT_AUTHOR_DATE: "1798549015 +0100" });
  }
  // The same change is refused in a commit made after the merge commit.
  assert.notDeepEqual(await refused(root), []);
});

test("@spec s-7yxhhxff68hbedh compares a commit made by git commit --amend with the parent of the commit that it replaces", async () => {
  const root = planned(task(open(A, B)));
  put(root, TASK, task(ticked(A) + open(B)));
  commitAll(root, "one", { GIT_AUTHOR_DATE: "1798549015 +0100" });
  const amending = { GIT_AUTHOR_DATE: "@1798549015 +0100" };
  // The amended commit still marks only the first step, whose text can change until the commit is final.
  put(root, TASK, task(step(A, { done: true, what: "A better text." }) + open(B)));
  assert.deepEqual(await refused(root, amending), []);
  assert.match((await refused(root, { GIT_AUTHOR_DATE: "@1798549016 +0100" })).join("\n"), /"Opening an account\.".*changed/);
  // With the second step ticked too, the amended commit would mark both.
  put(root, TASK, task(ticked(A, B)));
  assert.match((await refused(root, amending)).join("\n"), /marks 2 steps/);
  assert.deepEqual(await refused(root), []);
});

/**
 * Makes one commit for each of `subjects` on the branch that is checked out. A subject such as "+ Accounts: one" adds or changes the task file: its title becomes
 * "Accounts", and its only step, "one", is marked as done. The subject "-" deletes the task file. Any other subject changes another file.
 */
function history(root: string, ...subjects: string[]): void {
  for (const subject of subjects) {
    const [, title, done] = /^\+ (.*): (.*)$/.exec(subject) ?? [];
    if (title) put(root, TASK, task(ticked(done!), { title }));
    else if (subject === "-") rmSync(join(root, TASK));
    else put(root, `${subject.replaceAll(" ", "-")}.md`, `${subject}\n`);
    commitAll(root, subject);
  }
}
/** The subjects of the commits of the task that the commit `last` finished, by default the latest commit. */
const commitsOf = (root: string, last = "HEAD") =>
  finishedTask(root, git(root, "rev-parse", last).stdout.trim()).commits.map((c) => git(root, "log", "-1", "--format=%s", c).stdout.trim());

test("@spec s-kmy56vbupvjbqtc the commits of a task are the one that added the task file, the one that deleted it and every commit between them", () => {
  const root = codeProject();
  history(root, "before", "+ Accounts: one", "between", "+ Accounts: two", "-", "after");
  assert.deepEqual(commitsOf(root, "HEAD~1"), ["+ Accounts: one", "between", "+ Accounts: two", "-"]);
  // A task with a single step has at least two commits.
  history(root, "+ Records: one", "-");
  assert.deepEqual(commitsOf(root), ["+ Records: one", "-"]);
});

test("@spec s-kmy56vbupvjbqtc the commits of a task include neither merge commits nor commits that do not build on the one that added the task file", () => {
  const root = codeProject();
  const main = git(root, "branch", "--show-current").stdout.trim();
  git(root, "checkout", "-q", "-b", "task");
  history(root, "+ Accounts: one");
  git(root, "checkout", "-q", "-b", "helper");
  history(root, "of the helper");
  git(root, "checkout", "-q", main);
  // Another person finishes a task of their own, after ours was begun.
  history(root, "of another person", "+ Records: one", "-");
  git(root, "checkout", "-q", "task");
  git(root, "merge", "-q", "--no-ff", "-m", "merge of the helper", "helper");
  git(root, "merge", "-q", "--no-ff", "-m", "merge of the other person", main);
  history(root, "+ Accounts: two", "-");
  assert.deepEqual(commitsOf(root), ["+ Accounts: one", "of the helper", "+ Accounts: two", "-"]);
  assert.deepEqual(commitsOf(root, main), ["+ Records: one", "-"]);
});

test("@spec s-kmy56vbupvjbqtc a commit that adds a task file with the title of the one deleted last continues that task, which keeps its earlier commits", () => {
  const root = codeProject();
  history(root, "+ Accounts: one", "-", "after the refusal", "+ Accounts: two", "+ Accounts: three", "-");
  assert.deepEqual(commitsOf(root), ["+ Accounts: one", "-", "+ Accounts: two", "+ Accounts: three", "-"]);
  history(root, "+ Accounts: four", "-");
  assert.deepEqual(commitsOf(root), ["+ Accounts: one", "-", "+ Accounts: two", "+ Accounts: three", "-", "+ Accounts: four", "-"]);
  // The commit that deleted the file for the first time was the last one of the task as it was then.
  assert.deepEqual(commitsOf(root, "HEAD~6"), ["+ Accounts: one", "-"]);
});

test("@spec s-kmy56vbupvjbqtc a task whose file was deleted on another branch is continued only after that branch has been merged", () => {
  for (const merged of [true, false]) {
    const root = codeProject();
    const main = git(root, "branch", "--show-current").stdout.trim();
    git(root, "checkout", "-q", "-b", "task");
    history(root, "+ Accounts: one", "-");
    git(root, "checkout", "-q", main);
    history(root, "of another person");
    if (merged) git(root, "merge", "-q", "--no-ff", "-m", "merge of the task", "task");
    history(root, "+ Accounts: two", "-");
    assert.deepEqual(commitsOf(root), [...(merged ? ["+ Accounts: one", "-"] : []), "+ Accounts: two", "-"], `merged: ${merged}`);
  }
});

test("@spec s-kmy56vbupvjbqtc a commit that adds a task file begins a new task if the task file deleted last had a different title", () => {
  const root = codeProject();
  history(root, "+ Accounts: one", "-", "+ Records: one", "-");
  assert.deepEqual(commitsOf(root), ["+ Records: one", "-"]);
  history(root, "+ Accounts: two", "-");
  assert.deepEqual(commitsOf(root), ["+ Accounts: two", "-"]);
});

const CHANGED = OPEN.replace("return amount;", "return amount * 2;");
const MESSAGE = `Accounts: a change (${sid("open")}, ${sid("states")})\n`;
const AGENT = { CLAUDECODE: "1" };
/** The findings of `sheriff commit-message` on the steps of the task file, for a commit made in the environment `env`. */
const unmarked = async (root: string, env: NodeJS.ProcessEnv = AGENT) => (await message(root, MESSAGE, { env })).filter((f) => f.where === TASK);

/** Adds entries for the `strict` flag to the settings, in the order given, as `sheriff settings` does (s-d3nkw9b6mn98vuw). */
function strict(root: string, ...flags: boolean[]): void {
  const settings = JSON.parse(readFileSync(join(root, "sheriff.config.json"), "utf8"));
  settings.strict = [...(settings.strict ?? []), ...flags.map((on) => ({ on, by: OWNER }))];
  put(root, "sheriff.config.json", JSON.stringify(settings, null, 2) + "\n");
}

test("@spec s-bgbj96w9bsupxqd refuses an agent's commit that changes code where the repository holds no task file, and only warns a person who makes such a commit while the strict flag is off, telling both to write one", async () => {
  const root = codeProject();
  put(root, "src/open.ts", CHANGED);
  for (const [env, reported] of [[AGENT, undefined], [{}, true]] as const) {
    const found = await unmarked(root, env);
    assert.equal(found.length, 1);
    assert.equal(found[0]!.reported, reported);
    assert.match(found[0]!.message, /the repository holds no task file.*write one/);
  }
});

test("@spec s-bgbj96w9bsupxqd refuses an agent's commit that changes code and marks no step of the task file as done, and only warns a person who makes such a commit while the strict flag is off, telling both to mark the step that the commit carries out", async () => {
  const root = planned(task(ticked(A) + open(B)));
  put(root, "src/open.ts", CHANGED);
  for (const [env, reported] of [[AGENT, undefined], [{}, true]] as const) {
    const found = await unmarked(root, env);
    assert.equal(found.length, 1);
    assert.equal(found[0]!.reported, reported);
    assert.match(found[0]!.message, /marks no step.*mark the step that (this|the) commit carries out/);
  }
  put(root, TASK, task(ticked(A, B)));
  assert.deepEqual(await unmarked(root), []);
});

test("@spec s-bgbj96w9bsupxqd refuses a commit that changes code and marks no step while the strict flag is on, whether a person or an agent makes the commit, and says whether the repository holds no task file or the commit marks no step in the task file", async () => {
  for (const [root, said] of [[codeProject(), /the repository holds no task file.*write one/], [planned(task(ticked(A) + open(B))), /marks no step.*mark the step that the commit carries out/]] as const) {
    strict(root, true);
    commitAll(root, "the flag is on");
    put(root, "src/open.ts", CHANGED);
    for (const env of [{}, AGENT]) {
      const found = await unmarked(root, env);
      assert.deepEqual(found.map((f) => f.reported), [undefined]);
      assert.match(found[0]!.message, said);
    }
    put(root, TASK, task(ticked(A, B)));
    git(root, "add", "-A");
    assert.deepEqual(await unmarked(root, {}), [], "the commit marks a step");
  }
});

test("@spec s-bgbj96w9bsupxqd reads the strict flag as the commit itself leaves it", async () => {
  const root = codeProject();
  put(root, "src/open.ts", CHANGED);
  const warned = async () => (await unmarked(root, {})).map((f) => f.reported);
  strict(root, true);
  assert.deepEqual(await warned(), [undefined], "the commit turns the flag on");
  git(root, "add", "sheriff.config.json");
  git(root, "commit", "-qm", "the flag is on");
  strict(root, false);
  assert.deepEqual(await warned(), [true], "the commit turns the flag off");
  assert.deepEqual((await unmarked(root, AGENT)).map((f) => f.reported), [undefined], "an agent's commit is refused all the same");
});

test("@spec s-bgbj96w9bsupxqd judges a commit made by git commit --amend by everything that the commit changes compared with the parent of the commit that it replaces", async () => {
  const date = { GIT_AUTHOR_DATE: "1798549015 +0100" };
  const amended = { ...AGENT, GIT_AUTHOR_DATE: "@1798549015 +0100" };
  const root = planned(task(open(A, B)));
  put(root, "src/open.ts", CHANGED);
  put(root, TASK, task(ticked(A) + open(B)));
  commitAll(root, "one", date);
  // More code is changed, and the step that the replaced commit marks is still marked.
  put(root, "src/open.ts", CHANGED.replace("amount * 2", "amount * 3"));
  assert.deepEqual(await unmarked(root, amended), []);
  // The step is no longer marked, and the code is as the replaced commit left it.
  put(root, "src/open.ts", CHANGED);
  put(root, TASK, task(open(A, B)));
  assert.deepEqual((await unmarked(root, amended)).map((f) => f.reported), [undefined]);
  assert.deepEqual((await unmarked(root, { GIT_AUTHOR_DATE: amended.GIT_AUTHOR_DATE })).map((f) => f.reported), [true]);
  // The code is again as it was before the replaced commit.
  put(root, "src/open.ts", OPEN);
  assert.deepEqual(await unmarked(root, amended), []);
});

test("@spec s-bgbj96w9bsupxqd finds a fault in a commit that git commit --amend makes in place of the first commit of a repository, if the commit contains code and marks no step", async () => {
  const root = codeProject();
  git(root, "update-ref", "-d", "HEAD");
  commitAll(root, "first", { GIT_AUTHOR_DATE: "1798549015 +0100" });
  assert.equal(git(root, "rev-list", "--count", "HEAD").stdout.trim(), "1");
  assert.equal((await unmarked(root, { ...AGENT, GIT_AUTHOR_DATE: "@1798549015 +0100" })).length, 1);
});

test("@spec s-bgbj96w9bsupxqd finds a commit that adds, changes or removes a symbol, a test, the code outside every symbol or a file bound as a whole", async () => {
  const changes: Array<(root: string) => void> = [
    (root) => put(root, "src/more.ts", `/** @spec ${sid("open")} */\nexport const more = 1;\n`),
    (root) => rmSync(join(root, "src/open.ts")),
    (root) => put(root, "src/open.ts", `${OPEN}\nopen(1);\n`),
    (root) => put(root, "src/setup.sh", `# @spec ${sid("open")}\necho setting up\n`),
    (root) => put(root, "test/open.test.ts", `${OPEN_TEST}test("@spec ${sid("open")} opens another", () => {});\n`),
    (root) => put(root, "test/open.test.ts", OPEN_TEST.replace("{}", "{ open(1); }")),
    (root) => rmSync(join(root, "test/open.test.ts")),
  ];
  for (const [i, change] of changes.entries()) {
    const root = codeProject();
    change(root);
    assert.equal((await unmarked(root)).length, 1, `change ${i}`);
  }
});

test("@spec s-bgbj96w9bsupxqd finds a commit that moves a file into or out of the system's code, and finds nothing in a commit that only renames a file within it", async () => {
  const root = codeProject();
  const moved = async (from: string, to: string) => {
    mkdirSync(dirname(join(root, to)), { recursive: true });
    renameSync(join(root, from), join(root, to));
    git(root, "add", "-A");
    const found = (await unmarked(root)).length;
    commitAll(root, `${from} becomes ${to}`);
    return found;
  };
  assert.equal(await moved("src/open.ts", "src/opening.ts"), 0);
  assert.equal(await moved("src/opening.ts", "old/opening.ts"), 1);
  assert.equal(await moved("old/opening.ts", "src/open.ts"), 1);
});

test("@spec s-bgbj96w9bsupxqd finds nothing in a commit that changes no code, such as one that changes the specification or the documentation", async () => {
  const root = codeProject();
  editSpec(root, (d) => (nodeIn(d, "draft").text = "Another text."));
  put(root, "README.md", "Changed.\n");
  assert.deepEqual(await unmarked(root), []);
});

test("@spec s-bgbj96w9bsupxqd does not require a merge commit itself, or a commit that git commit --amend makes in place of one, to mark a step", async () => {
  const root = codeProject();
  git(root, "checkout", "-q", "-b", "side");
  put(root, "src/open.ts", CHANGED);
  commitAll(root, "doubled");
  git(root, "checkout", "-q", "-");
  put(root, "README.md", "Changed.\n");
  commitAll(root, "the readme");
  git(root, "merge", "-q", "--no-ff", "--no-commit", "side");
  assert.deepEqual(await unmarked(root), []);
  commitAll(root, "merged", { GIT_AUTHOR_DATE: "1798549015 +0100" });
  put(root, "src/open.ts", OPEN.replace("return amount;", "return 2 * amount;"));
  assert.deepEqual(await unmarked(root, { ...AGENT, GIT_AUTHOR_DATE: "@1798549015 +0100" }), []);
  assert.equal((await unmarked(root)).length, 1);
});

test("@spec s-bgbj96w9bsupxqd finds nothing in a commit that changes nothing in the code but SpecTags", async () => {
  const root = codeProject();
  const outer = "export function outer() {\n  const inner = () => 1;\n  return inner;\n}\n";
  const python = "def test_open():\n    assert True\n";
  put(root, "src/outer.ts", outer);
  put(root, "src/boot.ts", "\nstart();\n");
  put(root, "src/only.ts", `/** @spec ${sid("open")} */\nexport const only = 1;\n`);
  put(root, "src/setup.sh", "echo setting up\n");
  put(root, "src/page.sql", "select 1;\n");
  put(root, "src/texts.json", "{}\n");
  const schema = (definition: object) => JSON.stringify({ $schema: "https://json-schema.org/draft/2020-12/schema", $defs: { Account: definition } }, null, 2) + "\n";
  put(root, "src/account.schema.json", schema({ type: "object" }));
  put(root, "test/loose.test.ts", 'test("works", () => { open(1); });\n');
  put(root, "test/test_open.py", python);
  put(root, "test/test_mark.py", `import pytest\n\n@pytest.mark.slow\n@pytest.mark.spec("@spec ${sid("open")}")\n${python}`);
  commitAll(root, "adopted");
  const tag = `@spec ${sid("states")}`;
  put(root, "src/open.ts", OPEN.replace(sid("open"), sid("states")));
  put(root, "src/outer.ts", outer.replace("export", `/** ${tag} */\nexport`).replace("  const", `  /** ${tag} */\n  const`));
  put(root, "src/boot.ts", `/** ${tag} */\n\nstart();\n`);
  put(root, "src/only.ts", `/** ${tag} */\n\n/** @spec ${sid("open")} */\nexport const only = 1;\n`);
  put(root, "src/setup.sh", `# ${tag}\necho setting up\n`);
  put(root, "src/page.sql", `-- ${tag}\nselect 1;\n`);
  put(root, "sheriff.bindings.json", JSON.stringify({ "src/texts.json": [tag] }) + "\n");
  put(root, "src/account.schema.json", schema({ $comment: tag, type: "object" }));
  put(root, "test/loose.test.ts", `test("${tag} works", () => { open(1); });\n`);
  put(root, "test/test_open.py", `import pytest\n\n@pytest.mark.spec("${tag}")\n${python}`);
  put(root, "test/test_mark.py", `import pytest\n\n@pytest.mark.slow\n@pytest.mark.spec("${tag}")\n${python}`);
  assert.deepEqual(await unmarked(root), []);
  // A change beside a SpecTag is a change to the code.
  put(root, "src/page.sql", `-- ${tag}\nselect 2;\n`);
  assert.equal((await unmarked(root)).length, 1);
});

test("@spec s-bgbj96w9bsupxqd finds nothing in a commit that changes nothing in the code but what is generated from the specification", async () => {
  const root = codeProject();
  withGenerator(root);
  const generated = `# @spec ${sid("open")}\nopen\n`;
  commitAll(root, "the generator");
  put(root, "gen/titles.txt", generated);
  assert.deepEqual(await unmarked(root), []);
  commitAll(root, "generated");
  // The generator no longer prints the file, whose rule is a draft again, and the commit removes it.
  const project = join(root, "specs", "_guidelines", "project.json");
  put(root, "specs/_guidelines/project.json", readFileSync(project, "utf8").replaceAll('"titles"', '"names"'));
  reindex(root);
  rmSync(join(root, "gen/titles.txt"));
  assert.deepEqual(await unmarked(root), []);
  put(root, "src/open.ts", CHANGED);
  assert.equal((await unmarked(root)).length, 1);
});

test("@spec s-fhm9dj8sze74tkv takes a commit to be made by an agent where the environment contains a variable that an agent's harness sets", async () => {
  const root = codeProject();
  put(root, "src/open.ts", CHANGED);
  const byAgent = async (env: NodeJS.ProcessEnv) => !(await unmarked(root, env))[0]!.reported;
  const variables = ["CLAUDECODE", "CODEX_THREAD_ID", "COPILOT_CLI", "COPILOT_AGENT", "CURSOR_AGENT", "GROK_AGENT", "ANTIGRAVITY_AGENT", "GEMINI_CLI", "QWEN_CODE", "OPENCODE", "PI_CODING_AGENT", "AI_AGENT"];
  for (const name of variables) assert.equal(await byAgent({ PATH: "/bin", [name]: "1" }), true, name);
  for (const name of variables.filter((v) => v !== "GROK_AGENT")) assert.equal(await byAgent({ [name]: "a-value" }), true, name);
});

test("@spec s-fhm9dj8sze74tkv takes every other commit to be made by a person, such as one made where GROK_AGENT has a value other than 1", async () => {
  const root = codeProject();
  put(root, "src/open.ts", CHANGED);
  for (const env of [{}, { GROK_AGENT: "0" }, { GIT_AUTHOR_NAME: "Claude", TERM_PROGRAM: "vscode" }]) {
    assert.equal((await unmarked(root, env))[0]!.reported, true, JSON.stringify(env));
  }
});
