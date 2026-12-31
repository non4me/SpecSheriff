// The reviewer's judgement on how a commit carries out a step of a task.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { approve } from "../../src/approvals.ts";
import { reindex } from "../../src/reindex.ts";
import { review, reviewInput, SYSTEM_PROMPT, type Runner } from "../../src/review.ts";
import { writeTypes } from "../../src/types.ts";
import { cite, codeProject, commitAll, editSpec, git, nodeIn, OPEN, OPEN_TEST, put, stepText, taskText, withGenerator } from "../code-project.ts";
import { file, node, OWNER, sid } from "../fixture.ts";

const TASK = "sheriff.task.md";
const STEP = "The step that the commit marks as done";
const NODES = "The nodes that bear on the commit";
const CODE = "The code the commit adds or changes";
const TESTS = "The tests of the rules that the step implements";
const OTHER_TESTS = "The tests of the other rules whose tests the commit changes or removes";
const CHANGED = OPEN.replace("return amount;", "return amount * 2;");
const CHANGED_TEST = OPEN_TEST.replace("() => {}", "() => { open(5); }");
const DATE = "1798549015 +0100";

const section = (input: string, title: string) => input.split(`\n# ${title}\n`)[1]?.split(/^# The /m)[0]?.trim();
/** The title of the step that the reviewer is asked to judge, if there is one. */
const judgedStep = (input: string) => /\*\*(.*?)\*\*/.exec(section(input, STEP) ?? "")?.[1];
/** The sids of the nodes whose wording the reviewer is given. */
const worded = (input: string) => [...section(input, NODES)!.matchAll(/^## .*\((s-\S+)\)$/gm)].map(([, named]) => named).sort();
/** The rules under a heading, each with the tests that the reviewer is shown for it. */
const testsUnder = (input: string, title: string) =>
  Object.fromEntries((section(`\n${input}`, title) ?? "").split(/^## /m).slice(1).map((part) => [part.split("\n")[0], [...part.matchAll(/^### (.*)$/gm)].map(([, piece]) => piece)]));
const writeTask = (root: string, ...steps: string[]) => put(root, TASK, taskText("Opening an account", ...steps));
const first = (options = {}) => stepText("The amount is kept.", cite("open"), options);
const second = (options = {}) => stepText("The states are listed.", cite("states"), options);

/** Runs `check` as git runs a hook while `git commit --amend` replaces a commit that was made at `DATE`. */
async function whileAmending<T>(check: () => Promise<T>): Promise<T> {
  const authored = process.env.GIT_AUTHOR_DATE;
  process.env.GIT_AUTHOR_DATE = `@${DATE}`;
  try {
    return await check();
  } finally {
    if (authored === undefined) delete process.env.GIT_AUTHOR_DATE;
    else process.env.GIT_AUTHOR_DATE = authored;
  }
}
/** Commits everything at `DATE`, so that `whileAmending` treats the commit as the one being replaced. */
const commitAtDate = (root: string) => (git(root, "add", "-A"), git(root, "-c", "core.hooksPath=", "commit", "-qnm", "replaced", `--date=${DATE}`));

/** Commits that are made in ordinary work, each with the title of the step that it marks as done, if it marks one. None of them adds a SpecTag or a comment. */
const COMMITS: Array<{ name: string; prepare: (root: string) => void; amends?: true; step?: string }> = [
  { name: "adds the task file with its first step marked", step: "The amount is kept.", prepare: (root) => (writeTask(root, first(), second({ done: false })), put(root, "src/open.ts", CHANGED)) },
  { name: "marks a later step", step: "The states are listed.", prepare: (root) => {
    writeTask(root, first(), second({ done: false }));
    commitAll(root, "the first step");
    writeTask(root, first(), second());
    put(root, "src/open.ts", CHANGED);
  } },
  { name: "marks a step and changes only a document", step: "The amount is kept.", prepare: (root) => (writeTask(root, first()), put(root, "README.md", "Accounts.\n")) },
  { name: "marks a step that implements no rule", step: "The readme names the accounts.", prepare: (root) => (writeTask(root, stepText("The readme names the accounts.", "none, because it is a document")), put(root, "README.md", "Accounts.\n")) },
  { name: "brings the deleted task file back with one more step", step: "The states are listed.", prepare: (root) => {
    writeTask(root, first());
    commitAll(root, "the first step");
    rmSync(join(root, TASK));
    commitAll(root, "the task is finished");
    writeTask(root, first(), second());
    put(root, "src/open.ts", CHANGED);
  } },
  { name: "replaces the commit of a step by git commit --amend", step: "The amount is kept.", amends: true, prepare: (root) => {
    writeTask(root, first());
    commitAtDate(root);
    put(root, "src/open.ts", CHANGED);
  } },
  { name: "changes code in a repository without a task file", prepare: (root) => put(root, "src/open.ts", CHANGED) },
  { name: "changes code and marks no step of the task file", prepare: (root) => {
    writeTask(root, first(), second({ done: false }));
    commitAll(root, "the first step");
    put(root, "src/open.ts", CHANGED);
  } },
  { name: "changes a test and marks no step", prepare: (root) => put(root, "test/open.test.ts", CHANGED_TEST) },
  { name: "adds a task file with no step marked", prepare: (root) => (writeTask(root, first({ done: false })), put(root, "src/open.ts", CHANGED)) },
  { name: "only deletes the task file", prepare: (root) => {
    writeTask(root, first());
    commitAll(root, "the first step");
    rmSync(join(root, TASK));
  } },
  { name: "merges a branch on which a step was marked", prepare: (root) => mergeOfAStep(root) },
  { name: "replaces by git commit --amend a merge commit that brought in a marked step", amends: true, prepare: (root) => {
    mergeOfAStep(root);
    commitAtDate(root);
    put(root, "README.md", "Accounts.\n");
  } },
];

/** Leaves the repository in the middle of a merge of a branch on which a step was carried out. */
function mergeOfAStep(root: string): void {
  git(root, "checkout", "-q", "-b", "side");
  writeTask(root, first());
  put(root, "src/open.ts", CHANGED);
  commitAll(root, "the first step");
  git(root, "checkout", "-q", "-");
  put(root, "README.md", "Changed.\n");
  commitAll(root, "the readme");
  git(root, "merge", "-q", "--no-ff", "--no-commit", "side");
}

test("@spec s-rd9nftptjuz6bwv has the reviewer judge the step that the commit marks as done, whatever the commit changes, and asks for no such judgement on a commit that marks no step or on a merge commit", async () => {
  for (const { name, prepare, amends, step } of COMMITS) {
    const root = codeProject();
    prepare(root);
    const given = () => reviewInput(root, "Accounts\n");
    assert.equal(judgedStep(await (amends ? whileAmending(given) : given())), step, `a commit that ${name}`);
  }
});

test("@spec s-vp24dqydygztqbt asks for a verdict on each commit that marks a step as done, even if the commit changes no code, but not on a merge commit, nor on a commit that marks no step and changes only code or a test", async () => {
  for (const { name, prepare, amends, step } of COMMITS) {
    const root = codeProject();
    prepare(root);
    let asked = 0;
    const run: Runner = () => ((asked += 1), { status: "ok", out: JSON.stringify({ verdict: "pass", findings: [] }) });
    const reviewed = () => review(root, "Accounts\n", { run });
    assert.deepEqual(await (amends ? whileAmending(reviewed) : reviewed()), []);
    assert.equal(asked, step ? 1 : 0, `a commit that ${name}`);
  }
});

test("@spec s-nyh9yk22ba6g77q gives the reviewer the commit's message, the task file as it is after the commit, the step that the commit marks as done, and the wording of each rule that this step implements and of each node that this step takes into account", async () => {
  const root = codeProject();
  editSpec(root, (d) => d.nodes[0].children.push(node("deposit", { kind: "term", title: "deposit", text: "An amount that is put into an account." }), node("closing"), node("limit")));
  writeTask(root, stepText("The limit is set.", cite("limit")));
  commitAll(root, "the first step");
  const marked = stepText("The amount is kept.", cite("open", "draft"), { considered: cite("deposit", "states") });
  writeTask(root, stepText("The limit is set.", cite("limit")), marked, stepText("The account is closed.", cite("closing"), { done: false }));
  const input = await reviewInput(root, "Accounts\n");
  assert.equal(section(`\n${input}`, "The commit's message"), "Accounts");
  assert.equal(section(input, "The task file"), `\`\`\`\n${taskText("Opening an account", stepText("The limit is set.", cite("limit")), marked, stepText("The account is closed.", cite("closing"), { done: false }))}\`\`\``);
  assert.equal(section(input, STEP), `\`\`\`\n${marked}\`\`\``);
  assert.deepEqual(worded(input), ["open", "draft", "deposit", "states"].map(sid).sort());
  assert.ok(input.includes("What draft requires.") && input.includes("An amount that is put into an account."), input);
  // A commit that marks no step is given neither the task file nor a step.
  commitAll(root, "the second step");
  put(root, "src/open.ts", CHANGED);
  put(root, "test/open.test.ts", CHANGED_TEST);
  const without = await reviewInput(root, "Accounts\n");
  for (const title of ["The task file", STEP, TESTS, OTHER_TESTS]) assert.equal(section(`\n${without}`, title), undefined, title);
});

test("@spec s-nyh9yk22ba6g77q where a commit marks a step, also gives the reviewer the wording of each rule and of each term that the commit's message names, and of each rule that a SpecTag binds to code that the commit changes or removes", async () => {
  const root = codeProject();
  editSpec(root, (d) => d.nodes[0].children.push(node("deposit", { kind: "term", title: "deposit", text: "An amount that is put into an account." }), node("limit")));
  commitAll(root, "a term");
  writeTask(root, stepText("Drafting.", cite("draft")));
  assert.deepEqual(worded(await reviewInput(root, "Accounts\n")), [sid("draft")]);
  assert.deepEqual(worded(await reviewInput(root, `Accounts (${sid("deposit")}, ${sid("limit")})\n`)), ["draft", "deposit", "limit"].map(sid).sort());
  put(root, "src/open.ts", CHANGED);
  assert.deepEqual(worded(await reviewInput(root, "Accounts\n")), ["draft", "open"].map(sid).sort());
  rmSync(join(root, "src/states.ts"));
  assert.deepEqual(worded(await reviewInput(root, "Accounts\n")), ["draft", "open", "states"].map(sid).sort());
});

test("@spec s-vp24dqydygztqbt gives the reviewer, for a commit that git commit --amend makes and that marks a step as done, the change from the parent of the commit that it replaces, and for a commit that replaces no other commit, the change from the last commit", async () => {
  const root = codeProject();
  const listsStates = `test("@spec ${sid("states")} lists the states", () => {});\n`;
  put(root, "test/states.test.ts", listsStates);
  reindex(root);
  approve(root, [sid("draft")], { me: OWNER });
  reindex(root);
  commitAll(root, "approved");
  writeTask(root, first());
  put(root, "src/open.ts", CHANGED);
  put(root, "src/limit.ts", `// The largest amount.\n/** @spec ${sid("open")} */\nexport const LIMIT = 100;\n`);
  put(root, "test/open.test.ts", CHANGED_TEST);
  put(root, "test/states.test.ts", listsStates.replace("() => {}", "() => { states(); }"));
  editSpec(root, (d) => (nodeIn(d, "draft").text = "What the replaced commit says."));
  commitAtDate(root);
  put(root, "README.md", "Accounts.\n");
  const message = `Accounts\n\nImplementation-Needs-No-Change: ${sid("draft")}\n`;
  const input = await whileAmending(() => reviewInput(root, message));
  const change = section(input, "The change")!;
  for (const line of ["+  return amount * 2;", "+Accounts.", "+# Opening an account"]) assert.ok(change.includes(line), `${line}\n${change}`);
  assert.match(section(input, CODE)!, /^## src\/open\.ts:2-4 open /m);
  assert.match(section(input, CODE)!, /^## test\/open\.test\.ts:1 the test /m);
  assert.match(section(input, "The rules whose implementation, as the message states, needs no change")!, /Its wording before the commit\n\n[^]*What draft requires\.[^]*Its wording after the commit\n\n[^]*What the replaced commit says\./);
  assert.match(section(input, "The SpecTags that the commit adds or changes")!, /^## src\/limit\.ts:/m);
  assert.match(section(input, "The comments the commit adds or changes")!, /The largest amount\./);
  assert.deepEqual(testsUnder(input, OTHER_TESTS), { [sid("states")]: [`test/states.test.ts:1 the test "@spec ${sid("states")} lists the states" (SpecTags: ${sid("states")})`] });
  // Once the task file is left as it was, the same change belongs to a commit of its own, which is compared with the last commit.
  const later = section(await reviewInput(root, message), "The change")!;
  assert.ok(later.includes("+Accounts.") && !later.includes("return amount * 2;"), later);
});

test("@spec s-vp24dqydygztqbt gives the reviewer, for a commit that git commit --amend makes and that marks a step as done, each node of the technical appendix that the replaced commit approved and each generated file that the replaced commit changed", async () => {
  const root = codeProject();
  withGenerator(root);
  writeTypes(root);
  commitAll(root, "the generator");
  put(root, "specs/tech/opening.json", JSON.stringify(file("tech", "opening", node("opening section", { kind: "section", text: "How it is built.", children: [
    node("opening", { text: "How opening is built.", refs: [{ type: "implements", to: sid("open") }] }),
  ] })), null, 2) + "\n");
  reindex(root);
  approve(root, [sid("opening")], { me: OWNER });
  reindex(root);
  put(root, "gen/titles.txt", "# a hand edit\n");
  writeTask(root, first());
  commitAtDate(root);
  put(root, "README.md", "Accounts.\n");
  const input = await whileAmending(() => reviewInput(root, "Accounts\n"));
  assert.match(section(input, "The nodes of the technical appendix that the commit approves") ?? "", /How opening is built\./);
  assert.match(section(input, "The files left out of the change") ?? "", /^- gen\/titles\.txt$/m);
});

test("@spec s-vp24dqydygztqbt compares with an empty repository an amended commit that marks a step and that was the first commit of the repository", async () => {
  const root = codeProject();
  writeTask(root, first());
  git(root, "add", "-A");
  git(root, "-c", "core.hooksPath=", "commit", "-qn", "--amend", "-m", "first", `--date=${DATE}`);
  const input = await whileAmending(() => reviewInput(root, "Accounts\n"));
  assert.equal(judgedStep(input), "The amount is kept.");
  assert.match(section(input, CODE)!, /^## src\/open\.ts:2-4 open /m);
});

const OPENS = `test/open.test.ts:1 the test "@spec ${sid("open")} opens an account" (SpecTags: ${sid("open")})`;

const built = (name: string) => `test/${name}.test.ts:1 the test "@spec ${sid(name)} builds it" (SpecTags: ${sid(name)})`;

/** A project in which `opening` implements `open`, and `steps` implements `opening`. A test is bound to each of these three rules and to `states`. */
function withChain(): string {
  const root = codeProject();
  for (const [name, implemented] of [["opening", "open"], ["steps", "opening"]] as const) {
    put(root, `specs/tech/${name}.json`, JSON.stringify(file("tech", name, node(`${name} section`, { kind: "section", text: "How it is built.", children: [
      node(name, { text: `How ${name} is built.`, refs: [{ type: "implements", to: sid(implemented) }] }),
    ] })), null, 2) + "\n");
    reindex(root);
    put(root, `test/${name}.test.ts`, `test("@spec ${sid(name)} builds it", () => {});\n`);
  }
  put(root, "test/states.test.ts", `test("@spec ${sid("states")} lists the states", () => {});\n`);
  reindex(root);
  commitAll(root, "the chain");
  return root;
}

test("@spec s-swwa85yvjyb4zpf shows the reviewer each test bound to a rule that the step implements, directly or through a chain of implements links, including the tests that the commit leaves unchanged", async () => {
  const root = withChain();
  writeTask(root, stepText("The amount is kept.", cite("open", "states"), { considered: cite("draft") }));
  put(root, "src/open.ts", CHANGED);
  const input = await reviewInput(root, "Accounts\n");
  assert.deepEqual(testsUnder(input, TESTS), {
    [sid("open")]: [OPENS, built("opening"), built("steps")],
    [sid("states")]: [`test/states.test.ts:1 the test "@spec ${sid("states")} lists the states" (SpecTags: ${sid("states")})`],
  });
  assert.equal(section(input, OTHER_TESTS), undefined);
  assert.ok(section(input, TESTS)!.includes(OPEN_TEST.trim()), "the reviewer is given the text of a test");
});

test("@spec s-swwa85yvjyb4zpf shows the reviewer the tests of the step's rules on every commit that marks a step as done, whatever the commit changes, and shows no tests for the judgement on the tests of a rule where the commit marks no step or is a merge commit", async () => {
  for (const { name, prepare, amends, step } of COMMITS) {
    const root = codeProject();
    prepare(root);
    const given = () => reviewInput(root, "Accounts\n");
    const input = await (amends ? whileAmending(given) : given());
    const rules = step === "The amount is kept." ? [sid("open")] : step === "The states are listed." ? [sid("states")] : [];
    assert.deepEqual(Object.keys(testsUnder(input, TESTS)), rules, `a commit that ${name}`);
    assert.equal(section(input, OTHER_TESTS), undefined, `a commit that ${name}`);
  }
});

test("@spec s-swwa85yvjyb4zpf says that a rule of the step has no tests where none is bound to it, and shows the tests that are in files generated from the specification", async () => {
  const root = codeProject();
  withGenerator(root, "test/titles.test.ts");
  put(root, "gen.mjs", readFileSync(join(root, "gen.mjs"), "utf8").replace(/content: .*?, sids:/, "content: `test(\"@spec ${open.sid} generated\", () => {});\\n`, sids:"));
  writeTypes(root);
  commitAll(root, "the generator");
  writeTask(root, stepText("The amount is kept.", cite("open", "states")));
  const input = await reviewInput(root, "Accounts\n");
  assert.deepEqual(testsUnder(input, TESTS), { [sid("open")]: [OPENS, `test/titles.test.ts:1 the test "@spec ${sid("open")} generated" (SpecTags: ${sid("open")})`], [sid("states")]: [] });
  assert.match(section(input, TESTS)!, new RegExp(`## ${sid("states")}\n\n\\(none\\)`));
  // The tests of a rule are shown also where the only test of it that the commit changes is in a generated file.
  put(root, "test/titles.test.ts", `test("@spec ${sid("open")} generated", () => { open(5); });\n`);
  writeTask(root, stepText("Drafting.", cite("draft")));
  assert.deepEqual(testsUnder(await reviewInput(root, "Accounts\n"), OTHER_TESTS), { [sid("open")]: [OPENS, `test/titles.test.ts:1 the test "@spec ${sid("open")} generated" (SpecTags: ${sid("open")})`] });
});

test("@spec s-swwa85yvjyb4zpf shows the reviewer the tests of every other rule to which a SpecTag binds, before or after the commit, a test that the commit changes or removes, but not the tests of a rule to which SpecTags bind only a new test or changed code", async () => {
  const root = codeProject();
  const marked = `import pytest\n\n@pytest.mark.spec("@spec ${sid("open")}")\ndef test_open():\n    pass\n`;
  put(root, "test/test_open.py", marked);
  commitAll(root, "a test in Python");
  const rebound = (text: string) => text.replaceAll(sid("open"), sid("states"));
  const pytest = (name = "open") => `test/test_open.py:3-5 the test "test_open" (SpecTags: ${sid(name)})`;
  const commits: Array<[string, () => void, Record<string, string[]>]> = [
    ["changes a test", () => put(root, "test/open.test.ts", OPEN_TEST.replace("() => {}", "() => { open(5); }")), { open: [OPENS, pytest()] }],
    // The SpecTag is part of the test's name, so the commit removes one test and adds another.
    ["gives a test a name with another SpecTag", () => put(root, "test/open.test.ts", rebound(OPEN_TEST)), { open: [pytest()] }],
    ["binds a test to another rule in its pytest mark", () => put(root, "test/test_open.py", rebound(marked)), { open: [OPENS], states: [pytest("states")] }],
    ["removes a test", () => put(root, "test/open.test.ts", ""), { open: [pytest()] }],
    ["deletes a file of tests", () => rmSync(join(root, "test/test_open.py")), { open: [OPENS] }],
    ["adds a test", () => put(root, "test/more.test.ts", rebound(OPEN_TEST)), {}],
    ["changes code", () => put(root, "src/open.ts", CHANGED), {}],
    ["removes code", () => rmSync(join(root, "src/open.ts")), {}],
  ];
  for (const [name, change, expected] of commits) {
    change();
    writeTask(root, stepText("Drafting.", cite("draft")));
    const input = await reviewInput(root, "Accounts\n");
    assert.deepEqual(testsUnder(input, OTHER_TESTS), Object.fromEntries(Object.entries(expected).map(([rule, tests]) => [sid(rule), tests])), `a commit that ${name}`);
    assert.deepEqual(Object.keys(testsUnder(input, TESTS)), [sid("draft")]);
    git(root, "add", "-A");
    git(root, "reset", "-q", "--hard");
  }
  // The tests bound to such a rule through a chain of links are shown too, and those of a rule whose test changes in a step that implements no rule.
  const chain = withChain();
  put(chain, "test/open.test.ts", CHANGED_TEST);
  for (const rules of [cite("draft"), "none, because it is a test"]) {
    writeTask(chain, stepText("The test is stricter.", rules));
    assert.deepEqual(testsUnder(await reviewInput(chain, "Accounts\n"), OTHER_TESTS), { [sid("open")]: [OPENS, built("opening"), built("steps")] }, rules);
  }
  // A rule that the step implements is not listed a second time.
  put(root, "test/open.test.ts", "");
  writeTask(root, first());
  const own = await reviewInput(root, "Accounts\n");
  assert.deepEqual(testsUnder(own, TESTS), { [sid("open")]: [pytest()] });
  assert.equal(section(own, OTHER_TESTS), undefined);
});

test("@spec s-nyh9yk22ba6g77q where a commit marks a step, gives the reviewer, for each rule to which a SpecTag binds a test that the commit changes or removes, the tests bound to the rule, directly or through a chain of implements links", async () => {
  const root = withChain();
  writeTask(root, stepText("Drafting.", cite("draft")));
  put(root, "test/open.test.ts", CHANGED_TEST);
  assert.deepEqual(testsUnder(await reviewInput(root, "Accounts\n"), OTHER_TESTS), { [sid("open")]: [OPENS, built("opening"), built("steps")] });
  put(root, "test/open.test.ts", "");
  assert.deepEqual(testsUnder(await reviewInput(root, "Accounts\n"), OTHER_TESTS), { [sid("open")]: [built("opening"), built("steps")] });
});

/** The part of the system prompt that deals with the given judgement. */
const judgementOn = (name: string) => SYSTEM_PROMPT.split(/^The judgement on /m).find((part) => part.startsWith(name))!;
const ONLY_WITH_A_STEP = `Make it only where the input has the section "${STEP}".`;

test("@spec s-rd9nftptjuz6bwv asks the reviewer to refuse the commit in each case that the rule lists, and not because the rest of a rule is missing that a later step is to implement", () => {
  const prompt = judgementOn("the step");
  assert.ok(prompt.startsWith(`the step, "code". ${ONLY_WITH_A_STEP}`), prompt);
  const [, listed] = prompt.split("Refuse the commit where any of the following holds:\n");
  assert.deepEqual(listed!.split("\n").filter((l) => l.startsWith("- ")).map((l) => l.slice(2, -1)), [
    "the commit fails to do something that the task file says is to be done in the step",
    "the commit makes a change to the system's code that the step does not call for",
    "a changed symbol or file whose SpecTags name rules does something that none of those rules states",
    "the changed code no longer fits a SpecTag that the commit leaves as it was: it does not implement the rule that the SpecTag names or, where the SpecTag is `@spec none`, it implements the system's logic",
    "the changed code contradicts a rule, or does not meet a requirement that a rule sets for what the step is to do",
    "the changed code or a changed test contradicts what an earlier step of the task has added",
    "a changed test checks something that the rule its SpecTag names does not state",
  ]);
  assert.match(listed!, /A later step can implement the rest of a rule, so the absence of that rest is no reason to refuse the commit\./);
});

test("@spec s-rd9nftptjuz6bwv asks the reviewer to name, in each finding, the rules that the finding concerns and, where the problem lies in the code, the file and the line, and to name, in a finding on a step that implements no rule, the rule on the steps of a task", () => {
  const prompt = judgementOn("the step");
  assert.match(prompt, /Each finding names the rules that it concerns and, where the problem lies in the code, the file and the line\./);
  assert.match(prompt, /A finding on a step that implements no rule names s-p7f5g2fv6as7q26, the rule on the steps of a task\./);
});

test("@spec s-swwa85yvjyb4zpf asks the reviewer to refuse the commit unless, for each requirement that the commit implements or changes, a test would fail if the code broke that requirement, and to refuse it also where a requirement is no longer checked because the commit changes or removes a test", () => {
  const prompt = judgementOn("the tests");
  assert.ok(prompt.startsWith(`the tests of a rule, "tests". ${ONLY_WITH_A_STEP}`), prompt);
  for (const asked of [
    `For each rule under "${TESTS}", you are shown every test bound to it, directly or through a chain of implements links, as the commit leaves it.`,
    "Refuse the commit unless, for each requirement of the rule that the commit implements or changes, including each condition, each exception and each case, at least one of those tests would fail if the system's code broke that requirement.",
    "That test can be one that the commit leaves unchanged.",
    "This also holds for a requirement that code generated from the specification carries out.",
    "A requirement that the commit neither implements nor changes is no reason to refuse the commit",
    "Refuse the commit also where a requirement that a rule still states was checked before the commit and, because the commit changes or removes a test, is no longer checked.",
    `both the rules of the step and those under "${OTHER_TESTS}"`,
    "The finding names the rule and, as its problem, what its tests leave out.",
  ]) assert.ok(prompt.includes(asked), `${asked}\n${prompt}`);
});

test("@spec s-m4h279nbaqkpa3t asks the reviewer to judge a commit against the step that it marks, the commit's code against the rules and the earlier steps, and its tests against what the commit implements, and to count a defect that was there before the commit against it only if the commit makes the defect worse", () => {
  const step = judgementOn("the step");
  assert.match(step, /Judge whether the commit carries out that step correctly\./);
  assert.match(step, /the task file says is to be done in the step/);
  assert.match(step, /that the step does not call for/);
  assert.match(step, /does something that none of those rules states/);
  assert.match(step, /the changed code contradicts a rule, or does not meet a requirement that a rule sets for what the step is to do/);
  assert.match(step, /contradicts what an earlier step of the task has added/);
  assert.match(step, /implements the system's logic/);
  assert.match(judgementOn("the tests"), /each requirement of the rule that the commit implements or changes/);
  assert.match(judgementOn("the tests"), /was checked before the commit and, because the commit changes or removes a test, is no longer checked/);
  for (const prompt of [step, judgementOn("the tests")]) assert.match(prompt, /A defect that was there before the commit counts only if the commit makes it worse\./);
});

/** A stand-in for the reviewer that refuses a commit with the given findings if it is asked to judge the step with the given title. */
const refusing = (title: string, ...findings: object[]): Runner => (input) =>
  ({ status: "ok", out: JSON.stringify(judgedStep(input) === title ? { verdict: "refuse", findings } : { verdict: "pass", findings: [] }) });

test("@spec s-zn4vrdpnv9bch62 refuses a commit that does not carry out its step correctly, naming each problem, the rules that it concerns and, where it lies in the code, the file and the line", async () => {
  const root = codeProject();
  put(root, "src/open.ts", CHANGED);
  const code = { nodes: [sid("open"), sid("states")], problem: "the amount is doubled", judgement: "code", file: "src/open.ts", line: 3 };
  const tests = { nodes: [sid("open")], problem: "no test checks the amount", judgement: "tests", file: null, line: null };
  writeTask(root, first());
  assert.deepEqual(await review(root, "Accounts\n", { run: refusing("The amount is kept.", code, tests) }), [
    { where: "src/open.ts:3", message: `${sid("open")}, ${sid("states")}: the amount is doubled` },
    { where: "the review", message: `${sid("open")}: no test checks the amount` },
  ]);
  // The same change without a step is not judged in this way.
  rmSync(join(root, TASK));
  assert.deepEqual(await review(root, "Accounts\n", { run: refusing("The amount is kept.", code) }), []);
});

test("@spec s-zn4vrdpnv9bch62 does not judge a merge commit against a step that is marked on one of the merged branches, even if git commit --amend makes the merge commit", async () => {
  const root = codeProject();
  mergeOfAStep(root);
  const finding = { nodes: [sid("open")], problem: "the amount is doubled", judgement: "code", file: "src/open.ts", line: 3 };
  assert.deepEqual(await review(root, "Merge\n", { run: refusing("The amount is kept.", finding) }), []);
  commitAtDate(root);
  put(root, "README.md", "Accounts.\n");
  assert.deepEqual(await whileAmending(() => review(root, "Merge\n", { run: refusing("The amount is kept.", finding) })), []);
});
