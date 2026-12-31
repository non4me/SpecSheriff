// The reviewer's judgement on each SpecTag that a commit adds or changes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { review, reviewInput, SYSTEM_PROMPT, type Runner } from "../../src/review.ts";
import { writeTypes } from "../../src/types.ts";
import { cite, codeProject, commitAll, git, OPEN, OPEN_TEST, put, stepText, taskText, titlesOf, withGenerator } from "../code-project.ts";
import { sid } from "../fixture.ts";

const HEADING = "# The SpecTags that the commit adds or changes\n\n";
const ADDED = "The SpecTags that the commit adds to it or changes: ";
const rebound = (text: string) => text.replaceAll(sid("open"), sid("states"));

/** What the reviewer is shown under the heading on SpecTags: the place of each symbol, file and test, and the SpecTags that it is to judge there. */
function judged(input: string): Array<[string, string]> {
  const section = input.split(HEADING)[1]?.split(/^# The /m)[0] ?? "";
  return section.split(/^## /m).filter((part) => part.trim()).map((part): [string, string] => [
    part.split(" (SpecTags: ")[0]!,
    part.split("\n").find((line) => line.startsWith(ADDED))?.slice(ADDED.length) ?? "",
  ]);
}

/** A project with code of every kind that a SpecTag binds, all of it committed. */
function project(): string {
  const root = codeProject();
  put(root, "src/plain.ts", "export function plain() {\n  return 1;\n}\n");
  put(root, "src/none.ts", "/** @spec none the framework loads this export */\nexport const loaded = 1;\n");
  put(root, "src/outer.ts", `/** @spec ${sid("open")} */\nexport function outer() {\n  /** @spec ${sid("open")} */\n  function inner() {\n    return 1;\n  }\n  return inner();\n}\n`);
  put(root, "src/setup.sh", `# @spec ${sid("open")}\necho opening\n`);
  put(root, "src/texts.json", "{}\n");
  put(root, "sheriff.bindings.json", JSON.stringify({ "src/texts.json": [`@spec ${sid("open")}`] }, null, 2) + "\n");
  put(root, "src/boot.ts", `// @spec ${sid("open")}\nconsole.log("booting");\n`);
  put(root, "test/test_open.py", `import pytest\n\n@pytest.mark.spec("@spec ${sid("open")}")\ndef test_open():\n    pass\n`);
  commitAll(root, "code of every kind");
  return root;
}

const back = (root: string) => {
  git(root, "add", "-A");
  git(root, "reset", "-q", "--hard");
};

test("@spec s-fxu9cgbadvjjcss has the reviewer judge each SpecTag that the commit adds or changes, and shows it each symbol, each file bound as a whole and each test that such a SpecTag binds", async () => {
  const root = project();
  const open = sid("open");
  const states = sid("states");
  const commits: Array<[string, () => void, Array<[string, string]>]> = [
    ["adds a SpecTag to a symbol that had none", () => put(root, "src/plain.ts", `/** @spec ${open} */\nexport function plain() {\n  return 1;\n}\n`), [["src/plain.ts:2-4 plain", open]]],
    ["binds a symbol to another rule", () => put(root, "src/open.ts", rebound(OPEN)), [["src/open.ts:2-4 open", states]]],
    ["adds a second SpecTag to a symbol", () => put(root, "src/open.ts", OPEN.replace("/** ", "/**\n * ").replace(" */", `\n * @spec ${states}\n */`)), [["src/open.ts:5-7 open", states]]],
    ["adds two SpecTags to one symbol and one to another", () => {
      put(root, "src/plain.ts", `/**\n * @spec ${open}\n * @spec ${states}\n */\nexport function plain() {\n  return 1;\n}\n\n/** @spec ${states} */\nexport function second() {\n  return 2;\n}\n`);
      put(root, "src/setup.sh", `# @spec ${states}\necho opening\n`);
    }, [["src/plain.ts:5-7 plain", `${open}, ${states}`], ["src/plain.ts:10-12 second", states], ["src/setup.sh:1-2 the whole file", states]]],
    ["gives another reason for technical code", () => put(root, "src/none.ts", "/** @spec none the bundler loads this export */\nexport const loaded = 1;\n"), [["src/none.ts:2 loaded", "@spec none the bundler loads this export"]]],
    ["adds a symbol that has a SpecTag", () => put(root, "src/shut.ts", OPEN.replace("function open", "function shut")), [["src/shut.ts:2-4 shut", open]]],
    ["binds a symbol inside another one to another rule", () => put(root, "src/outer.ts", `/** @spec ${open} */\nexport function outer() {\n  /** @spec ${states} */\n  function inner() {\n    return 1;\n  }\n  return inner();\n}\n`), [["src/outer.ts:4-6 inner", states]]],
    ["binds a whole file to another rule by the comment at its start", () => put(root, "src/setup.sh", `# @spec ${states}\necho opening\n`), [["src/setup.sh:1-2 the whole file", states]]],
    ["binds a whole file to another rule by its entry in the bindings file", () => put(root, "sheriff.bindings.json", JSON.stringify({ "src/texts.json": [`@spec ${states}`] }, null, 2) + "\n"), [["src/texts.json:1 the whole file", states]]],
    ["adds a second SpecTag to the entry of a file in the bindings file", () => put(root, "sheriff.bindings.json", JSON.stringify({ "src/texts.json": [`@spec ${open}`, `@spec ${states}`] }, null, 2) + "\n"), [["src/texts.json:1 the whole file", states]]],
    ["binds the code outside every symbol to another rule", () => put(root, "src/boot.ts", `// @spec ${states}\nconsole.log("booting");\n`), [["src/boot.ts:2 the code outside every symbol", states]]],
    ["binds a test to another rule by its name", () => put(root, "test/open.test.ts", rebound(OPEN_TEST)), [[`test/open.test.ts:1 the test "@spec ${states} opens an account"`, states]]],
    ["binds a test to another rule by its pytest mark", () => put(root, "test/test_open.py", `import pytest\n\n@pytest.mark.spec("@spec ${states}")\ndef test_open():\n    pass\n`), [['test/test_open.py:3-5 the test "test_open"', states]]],
  ];
  for (const [name, change, expected] of commits) {
    change();
    assert.deepEqual(judged(await reviewInput(root, "Change\n")), expected, `a commit that ${name}`);
    back(root);
  }
});

test("@spec s-fxu9cgbadvjjcss asks for no judgement on SpecTags where the commit adds or changes none", async () => {
  const root = project();
  const commits: Array<[string, () => void]> = [
    ["changes the code of a symbol and leaves its SpecTag as it was", () => put(root, "src/open.ts", OPEN.replace("return amount;", "return amount * 2;"))],
    ["changes a whole file and leaves its SpecTag as it was", () => put(root, "src/setup.sh", `# @spec ${sid("open")}\necho opened\n`)],
    ["changes a test and leaves its SpecTag as it was", () => put(root, "test/open.test.ts", OPEN_TEST.replace("() => {}", "() => { open(5); }"))],
    ["renames a symbol and leaves its SpecTag as it was", () => put(root, "src/open.ts", OPEN.replace("function open", "function opened"))],
    ["renames and changes a test and leaves its SpecTag as it was", () => put(root, "test/test_open.py", readFileSync(join(root, "test/test_open.py"), "utf8").replace("test_open()", "test_opened()").replace("pass", "assert True"))],
    ["removes a SpecTag", () => put(root, "src/open.ts", OPEN.replace(/^.*\n/, ""))],
    ["adds a symbol without a SpecTag", () => put(root, "src/raw.ts", "export function raw() {\n  return 2;\n}\n")],
    ["removes code", () => rmSync(join(root, "src/open.ts"))],
    ["moves a file", () => (rmSync(join(root, "src/open.ts")), put(root, "src/opening.ts", OPEN))],
  ];
  for (const [name, change] of commits) {
    change();
    git(root, "add", "-A");
    const input = await reviewInput(root, "Change\n");
    assert.ok(!input.includes(HEADING), `a commit that ${name}\n${input}`);
    back(root);
  }
});

test("@spec s-fxu9cgbadvjjcss leaves out the SpecTags in the files generated from the specification", async () => {
  const root = codeProject();
  withGenerator(root, "src/titles.sh");
  writeTypes(root);
  commitAll(root, "the generator");
  put(root, "gen.mjs", rebound(readFileSync(join(root, "gen.mjs"), "utf8")));
  writeTypes(root);
  put(root, "src/setup.sh", titlesOf("states"));
  assert.match(git(root, "diff", "--", "src/titles.sh").stdout, new RegExp(`\\+# @spec ${sid("states")}`));
  assert.deepEqual(judged(await reviewInput(root, "Titles\n")), [["src/setup.sh:1-2 the whole file", sid("states")]]);
});

test("@spec s-fxu9cgbadvjjcss asks for no judgement on SpecTags in a merge commit", async () => {
  const root = codeProject();
  git(root, "checkout", "-q", "-b", "side");
  put(root, "src/open.ts", rebound(OPEN));
  commitAll(root, "bound to another rule");
  git(root, "checkout", "-q", "-");
  put(root, "README.md", "Changed.\n");
  commitAll(root, "the readme");
  git(root, "merge", "-q", "--no-ff", "--no-commit", "side");
  assert.ok(!(await reviewInput(root, "Merge\n")).includes(HEADING));
  // The same holds for a commit that `git commit --amend` makes in place of a merge commit. Git gives its hooks the author date of the commit that is replaced.
  git(root, "-c", "core.hooksPath=", "commit", "-qnm", "merged", "--date=1798549015 +0100");
  put(root, "src/states.ts", `/** @spec ${sid("open")} */\nexport type State = "open" | "closed";\n`);
  const authored = process.env.GIT_AUTHOR_DATE;
  process.env.GIT_AUTHOR_DATE = "@1798549015 +0100";
  try {
    assert.ok(!(await reviewInput(root, "Merge\n")).includes(HEADING));
  } finally {
    if (authored === undefined) delete process.env.GIT_AUTHOR_DATE;
    else process.env.GIT_AUTHOR_DATE = authored;
  }
  // In a commit of its own, the same change is judged.
  assert.deepEqual(judged(await reviewInput(root, "Change\n")), [["src/states.ts:2 State", sid("open")]]);
});

test("@spec s-fxu9cgbadvjjcss has the reviewer judge the SpecTags whether or not the commit marks a step of a task as done", async () => {
  const root = codeProject();
  put(root, "src/open.ts", rebound(OPEN));
  const expected = [["src/open.ts:2-4 open", sid("states")]];
  assert.deepEqual(judged(await reviewInput(root, "Change\n")), expected, "without a task file");
  for (const done of [false, true]) {
    put(root, "sheriff.task.md", taskText("Opening", stepText("The states are bound.", cite("states"), { done })));
    assert.deepEqual(judged(await reviewInput(root, "Change\n")), expected, done ? "with a step marked as done" : "with a task file, but no step marked as done");
  }
});

test("@spec s-fxu9cgbadvjjcss shows the reviewer the code to which the commit binds a new or changed SpecTag: by its location if the reviewer opens the files itself, and otherwise by its text as well", async () => {
  const root = codeProject();
  put(root, "src/open.ts", rebound(OPEN));
  const [before, section] = (await reviewInput(root, "Change\n")).split(HEADING);
  // The text is given once, where the input shows this code for the first time.
  assert.ok(before!.includes(`\`\`\`\n${OPEN.split("\n").slice(1, 4).join("\n")}\n\`\`\``), before);
  assert.match(section!, /^## src\/open\.ts:2-4 open .*\n\nIts text is given above\.\n/);
  const places = (await reviewInput(root, "Change\n", true)).split(HEADING)[1]!.split(/^# The /m)[0]!;
  assert.equal(places.trim(), `## src/open.ts:2-4 open (SpecTags: ${sid("states")})\n\n${ADDED}${sid("states")}`);
});

test("@spec s-fxu9cgbadvjjcss asks the reviewer to refuse the commit in each case that the rule lists, with a finding that belongs to the judgement on code and names the rule, the file and the line", () => {
  const part = SYSTEM_PROMPT.split(/^The judgement on /m).find((p) => p.startsWith("SpecTags"))!;
  const [before, listed] = part.split("Refuse the commit where any of the following holds:\n");
  assert.match(before!, /Judge each of these SpecTags/);
  const cases = listed!.split("\n").filter((l) => l.startsWith("- ")).map((l) => l.slice(2, -1));
  assert.deepEqual(cases, [
    "the SpecTag names a rule, and the symbol or the file that it binds does not implement that rule",
    "the SpecTag binds a test that checks nothing stated by the rule that the SpecTag names",
    "the SpecTag is `@spec none`, but the code that it binds implements the system's logic",
    "the SpecTag is `@spec none`, and its text does not say what the technology that the system is built with requires of the code that the SpecTag binds",
  ]);
  assert.match(part, /Such a finding has the judgement "code"\. It names the rule that the SpecTag names, the file and the line\. A finding on `@spec none` names s-kgbzk2ph9e6jfb4, [^.]*, instead\./);
  assert.match(part, /do not judge whether the tests of the rules that these SpecTags name are complete/);
});

/** A commit that only adds a SpecTag to existing code, and a stand-in for the reviewer. The stand-in refuses the commit if the input asks for a judgement on that SpecTag. */
function taggingCommit(): { root: string; run: Runner; asked: () => number } {
  const root = codeProject();
  put(root, "src/tax.ts", "export function tax(amount: number) {\n  return amount / 5;\n}\n");
  commitAll(root, "older code");
  put(root, "src/tax.ts", `/** @spec ${sid("open")} */\nexport function tax(amount: number) {\n  return amount / 5;\n}\n`);
  let asked = 0;
  const finding = { nodes: [sid("open")], problem: "the function calculates a tax", judgement: "code", file: "src/tax.ts", line: 1 };
  return { root, asked: () => asked, run: (input) => {
    asked++;
    const wrong = judged(input).some(([place, tags]) => place === "src/tax.ts:2-4 tax" && tags === sid("open"));
    return { status: "ok", out: JSON.stringify(wrong ? { verdict: "refuse", findings: [finding] } : { verdict: "pass", findings: [] }) };
  } };
}

test("@spec s-fxu9cgbadvjjcss refuses a commit that the reviewer refuses because of a SpecTag, even if the commit changes nothing but SpecTags", async () => {
  const { root, run, asked } = taggingCommit();
  assert.deepEqual(await review(root, "Tags\n", { run }), [{ where: "src/tax.ts:1", message: `${sid("open")}: the function calculates a tax` }]);
  assert.equal(asked(), 1);
});

test("@spec s-ehb2nfkpwhy98nv refuses a commit that adds a SpecTag which is not correct, naming the rule, the file and the line", async () => {
  const { root, run } = taggingCommit();
  const [found, ...others] = await review(root, "Tags\n", { run });
  assert.deepEqual(others, []);
  assert.equal(found!.where, "src/tax.ts:1");
  assert.ok(found!.message.startsWith(sid("open")), found!.message);
  assert.ok(!("reported" in found!), "the finding is not only a warning");
});
