import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { message } from "../../src/message.ts";
import { reindex } from "../../src/reindex.ts";
import { OWNER, sid } from "../fixture.ts";
import { cite, codeProject, commitAll, editSpec, git, nodeIn, OPEN, OPEN_TEST, put, stepText, taskText, titlesOf, withGenerator } from "../code-project.ts";

const TASK = "sheriff.task.md";
const AGENT = { CLAUDECODE: "1" };
/** The code of "open", which returns the amount multiplied by `n`. */
const times = (n: number) => OPEN.replace("return amount;", `return amount * ${n};`);
/** A task file whose steps have the given titles. The steps in `done` are marked as done. */
const steps = (titles: string[], done: string[] = []) => taskText("Accounts", ...titles.map((t) => stepText(t, cite("open"), { done: done.includes(t) })));

/** Commits a task file in which no step is marked as done, so that later commits are judged. */
function plan(root: string): string {
  put(root, TASK, steps(["Doubling", "Tripling"]));
  commitAll(root, "The task");
  return root;
}
/** If any values are given in `flags`, adds to the settings an entry for the `strict` flag for each value (s-d3nkw9b6mn98vuw) and commits the settings. */
function strict(root: string, ...flags: boolean[]): void {
  if (!flags.length) return;
  const settings = JSON.parse(readFileSync(join(root, "sheriff.config.json"), "utf8"));
  settings.strict = [...(settings.strict ?? []), ...flags.map((on) => ({ on, by: OWNER }))];
  put(root, "sheriff.config.json", JSON.stringify(settings, null, 2) + "\n");
  commitAll(root, "The strict flag");
}
/** Changes the code of "open" in a commit that marks no step, and returns the commit's hash. */
function change(root: string, n: number, said = `Accounts: times ${n}`): string {
  put(root, "src/open.ts", times(n));
  return commitAll(root, said);
}
const onBranch = (root: string, name = "side") => git(root, "checkout", "-q", "-b", name);
const back = (root: string) => git(root, "checkout", "-q", "-");
/** What `sheriff commit-message`, run in the environment `env` on the commit being made, says about the steps of a task. */
const said = async (root: string, env: NodeJS.ProcessEnv = {}) => (await message(root, "Merge\n", { env })).filter((f) => f.where === TASK);
/** Merges a branch into the current one, stops just before git makes the merge commit, and returns what `sheriff commit-message` then says. */
async function merging(root: string, env: NodeJS.ProcessEnv = {}, branch = "side") {
  git(root, "merge", "-q", "--no-ff", "--no-commit", branch);
  return said(root, env);
}
/** The hashes that the findings name, in the order of the findings. */
const named = (findings: Array<{ message: string }>) => findings.flatMap((f) => f.message.match(/\b[0-9a-f]{40}\b/g) ?? []);

test("@spec s-ytrb9nt89v5794k on a merge commit, names, in a single warning, all the merged commits that change the code and mark no step, each by its hash and the first line of its message, and says of each whether it leaves no task file in the repository or marks no step in the task file", async () => {
  const root = plan(codeProject());
  onBranch(root);
  const unmarked = change(root, 2, "Accounts: the amount is doubled\nThe second line.\n\nThe second paragraph.");
  put(root, "README.md", "Changed.\n");
  commitAll(root, "The readme");
  rmSync(join(root, TASK));
  const bare = change(root, 3, "Accounts: the amount is tripled");
  back(root);
  const findings = await merging(root);
  assert.deepEqual(findings.map((f) => f.reported), [true]);
  assert.deepEqual(named(findings).sort(), [unmarked, bare].sort());
  const lines = findings[0]!.message.split("\n").map((l) => l.trim());
  assert.ok(lines.includes(`${unmarked} Accounts: the amount is doubled: marks no step of the task file as done`), findings[0]!.message);
  assert.ok(lines.includes(`${bare} Accounts: the amount is tripled: leaves no task file in the repository`), findings[0]!.message);
});

test("@spec s-ytrb9nt89v5794k refuses the merge commit, whoever makes it, where the strict flag is on as a found commit leaves it and no entry for the flag has been added since, and otherwise only warns", async () => {
  const cases: Array<[string, boolean[], boolean[], boolean]> = [
    ["the flag is off", [], [], false],
    ["the flag is on, and nobody has changed it since", [true], [], true],
    ["an owner has turned the flag off since", [true], [false], false],
    ["an owner has turned the flag off and on again since", [true], [false, true], false],
    ["an owner turned the flag on only after the commit", [], [true], false],
    ["the flag was turned off before the commit", [true, false], [], false],
  ];
  for (const [name, before, since, refused] of cases) {
    const root = plan(codeProject());
    strict(root, ...before);
    onBranch(root);
    const commit = change(root, 2);
    back(root);
    strict(root, ...since);
    const byPerson = await merging(root);
    assert.deepEqual(byPerson.map((f) => f.reported), [refused ? undefined : true], name);
    assert.deepEqual(await said(root, AGENT), byPerson, `${name}, by an agent`);
    assert.deepEqual(named(byPerson), [commit], name);
  }
});

test("@spec s-ytrb9nt89v5794k takes into account every entry for the strict flag in the settings that the merge commit leaves, including an entry that the merged branch or the merge commit itself adds", async () => {
  const root = plan(codeProject());
  strict(root, true);
  onBranch(root);
  const commit = change(root, 2);
  strict(root, false);
  back(root);
  const byBranch = await merging(root);
  assert.deepEqual(byBranch.map((f) => f.reported), [true], "the merged branch turns the flag off");
  assert.deepEqual(named(byBranch), [commit]);
  // The merge commit leaves the settings as the current branch has them, and then with an entry of its own.
  git(root, "checkout", "-q", "HEAD", "--", "sheriff.config.json");
  assert.deepEqual((await said(root)).map((f) => f.reported), [undefined], "the merge commit leaves out the entry of the merged branch");
  const settings = JSON.parse(readFileSync(join(root, "sheriff.config.json"), "utf8"));
  put(root, "sheriff.config.json", JSON.stringify({ ...settings, strict: [...settings.strict, { on: false, by: OWNER }] }));
  assert.deepEqual((await said(root)).map((f) => f.reported), [true], "the merge commit itself turns the flag off");
});

test("@spec s-ytrb9nt89v5794k refuses the merge commit even if the strict flag is on in only one of the commits found, and names all of them", async () => {
  const root = plan(codeProject());
  onBranch(root);
  const first = change(root, 2);
  strict(root, true);
  const second = change(root, 3);
  back(root);
  const findings = await merging(root);
  assert.deepEqual(findings.map((f) => f.reported), [undefined]);
  assert.deepEqual(named(findings).sort(), [first, second].sort());
});

test("@spec s-ytrb9nt89v5794k treats a found commit in the same way whether an agent or a person made it", async () => {
  for (const on of [true, false]) {
    for (const agent of [true, false]) {
      const root = plan(codeProject());
      if (on) strict(root, true);
      onBranch(root);
      put(root, "src/open.ts", times(2));
      git(root, "add", "-A");
      // An agent's commit has the agent as its author and its committer, and a trailer that names the agent.
      const by = agent ? ["-c", "user.name=An agent", "-c", "user.email=agent@example.org"] : [];
      const trailer = agent ? "\n\nCo-Authored-By: An agent <agent@example.org>" : "";
      assert.equal(git(root, ...by, "commit", "-qnm", `Accounts: times 2${trailer}`).status, 0);
      back(root);
      assert.deepEqual((await merging(root)).map((f) => f.reported), [on ? undefined : true], `the flag is ${on ? "on" : "off"}, by ${agent ? "an agent" : "a person"}`);
    }
  }
});

test("@spec s-ytrb9nt89v5794k says in a refusal, and only there, that the merge passes once the changes of the commits found are redone, on another branch, as steps of a task, or once an owner turns the strict flag off", async () => {
  const messageWith = async (...flags: boolean[]) => {
    const root = plan(codeProject());
    strict(root, ...flags);
    onBranch(root);
    change(root, 2);
    back(root);
    return (await merging(root))[0]!.message;
  };
  const refusal = await messageWith(true);
  assert.match(refusal, /either of the following lets the merge pass/i);
  assert.match(refusal, /the change that each of these commits makes is redone as a step of a task, on a branch that contains none of these commits/);
  assert.match(refusal, /an owner turns the strict flag off.* After the merge, an owner can turn it on again/);
  assert.doesNotMatch(await messageWith(), /lets the merge pass|strict flag/);
});

test("@spec s-ytrb9nt89v5794k finds nothing in a merged commit that marks a step, nor in one that deletes the task file, nor in one that continues a finished task and marks a further step", async () => {
  const root = plan(codeProject());
  onBranch(root);
  put(root, TASK, steps(["Doubling", "Tripling"], ["Doubling"]));
  change(root, 2);
  put(root, TASK, steps(["Doubling", "Tripling"], ["Doubling", "Tripling"]));
  change(root, 3);
  rmSync(join(root, TASK));
  commitAll(root, "The task is finished");
  put(root, TASK, steps(["Doubling", "Tripling", "Halving"], ["Doubling", "Tripling", "Halving"]));
  change(root, 4);
  back(root);
  assert.deepEqual(await merging(root), []);
});

test("@spec s-ytrb9nt89v5794k finds a merged commit in which every step marked as done was already marked before that commit, in the commit's parent or in the version of the task file that was deleted last", async () => {
  const root = plan(codeProject());
  onBranch(root);
  put(root, TASK, steps(["Doubling", "Tripling"], ["Doubling"]));
  change(root, 2);
  const after = change(root, 3);
  rmSync(join(root, TASK));
  commitAll(root, "The task is finished");
  put(root, TASK, steps(["Doubling", "Tripling"], ["Doubling"]));
  const continued = change(root, 4);
  back(root);
  const findings = await merging(root);
  assert.deepEqual(named(findings).sort(), [after, continued].sort());
  assert.equal(findings[0]!.message.match(/marks no step/g)?.length, 2);
});

test("@spec s-ytrb9nt89v5794k on a merge commit, follows the first parents from the commit being merged to a commit that the current branch contains, and judges no merge commit", async () => {
  const root = plan(codeProject());
  const main = git(root, "branch", "--show-current").stdout.trim();
  onBranch(root, "other");
  put(root, "src/other.ts", "export const other = 1;\n");
  commitAll(root, "Brought in by an earlier merge");
  git(root, "checkout", "-q", main);
  put(root, "src/main.ts", "export const main = 1;\n");
  commitAll(root, "Already on the current branch");
  git(root, "checkout", "-q", "-b", "side", `${main}~1`);
  const first = change(root, 2);
  for (const merged of ["other", main]) {
    git(root, "merge", "-q", "--no-ff", "--no-commit", merged);
    put(root, `src/in-the-merge-of-${merged}.ts`, "export const merged = 1;\n");
    commitAll(root, `The merge of ${merged}`);
  }
  const second = change(root, 3);
  git(root, "checkout", "-q", main);
  assert.deepEqual(named(await merging(root)).sort(), [first, second].sort());
  commitAll(root, "The merge of side");
  git(root, "checkout", "-q", "side");
  const third = change(root, 4);
  git(root, "checkout", "-q", main);
  assert.deepEqual(named(await merging(root)), [third]);
});

test("@spec s-ytrb9nt89v5794k on a merge commit that brings in several branches, judges the commits of each branch", async () => {
  const root = codeProject();
  const main = git(root, "branch", "--show-current").stdout.trim();
  const commits: string[] = [];
  for (const name of ["one", "two", "unplanned"]) {
    git(root, "checkout", "-q", "-b", name, main);
    // No commit of the last branch, whose commits are the latest, added a task file, so its commits are not judged. Those of the other branches are.
    if (name !== "unplanned") {
      put(root, TASK, steps(["Doubling"]));
      commitAll(root, "The task");
    }
    put(root, `src/${name}.ts`, `export const ${name} = 1;\n`);
    git(root, "add", "-A");
    const date = `${1798549015 + commits.length * 60} +0100`;
    spawnSync("git", ["commit", "-qnm", `Accounts: ${name}`], { cwd: root, env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: name === "unplanned" ? "2147480000 +0000" : date } });
    const commit = git(root, "rev-parse", "HEAD").stdout.trim();
    if (name !== "unplanned") commits.push(commit);
  }
  git(root, "checkout", "-q", main);
  git(root, "merge", "-q", "--no-ff", "--no-commit", "one", "two", "unplanned");
  assert.deepEqual(named(await said(root)).sort(), [...commits].sort());
  commitAll(root, "The merge of three branches");
  assert.equal(git(root, "rev-list", "--parents", "-n", "1", "HEAD").stdout.trim().split(" ").length, 5);
  const authored = git(root, "log", "-1", "--format=%ad", "--date=raw").stdout.trim();
  assert.deepEqual(named(await said(root, { GIT_AUTHOR_DATE: `@${authored}` })).sort(), [...commits].sort(), "the merge commit is amended");
});

test("@spec s-ytrb9nt89v5794k judges a commit only if that commit or one of its ancestors added a task file, even if the file has been deleted since", async () => {
  const never = codeProject();
  onBranch(never);
  change(never, 2);
  back(never);
  assert.deepEqual(await merging(never), [], "no commit added a task file");

  const later = codeProject();
  onBranch(later);
  change(later, 2);
  back(later);
  plan(later);
  assert.deepEqual(await merging(later), [], "the task file was added on the current branch, after the branch began");

  const along = codeProject();
  onBranch(along);
  change(along, 2);
  put(along, TASK, steps(["Doubling"]));
  const adding = change(along, 3);
  const after = change(along, 4);
  back(along);
  assert.deepEqual(named(await merging(along)).sort(), [adding, after].sort(), "the branch itself added the task file");

  const deleted = plan(codeProject());
  rmSync(join(deleted, TASK));
  commitAll(deleted, "The task is finished");
  onBranch(deleted);
  const unplanned = change(deleted, 2);
  back(deleted);
  const findings = await merging(deleted);
  assert.deepEqual(named(findings), [unplanned]);
  assert.match(findings[0]!.message, /leaves no task file in the repository/);
});

test("@spec s-ytrb9nt89v5794k reads the settings, such as the paths of the system's code, as the judged commit leaves them", async () => {
  const root = plan(codeProject());
  onBranch(root);
  const inSrc = change(root, 2);
  put(root, "lib/more.ts", "export const more = 1;\n");
  commitAll(root, "Outside the system's code");
  back(root);
  const settings = JSON.parse(readFileSync(join(root, "sheriff.config.json"), "utf8"));
  put(root, "sheriff.config.json", JSON.stringify({ ...settings, code: ["lib/**"] }));
  commitAll(root, "The code moves to lib/");
  assert.deepEqual(named(await merging(root)), [inSrc]);
});

test("@spec s-ytrb9nt89v5794k finds nothing in a merged commit that changes nothing in the code but what is generated from the specification in the state in which that commit or its parent leaves it", async () => {
  const root = plan(codeProject());
  onBranch(root);
  // Neither the parent of this commit nor the current branch has the rule that lists the generator.
  withGenerator(root);
  put(root, "gen/titles.txt", titlesOf());
  const generated = commitAll(root, "The generator, with the file that it prints");
  // The generator no longer prints the file, whose rule is a draft again, and the commit removes it.
  const project = "specs/_guidelines/project.json";
  put(root, project, readFileSync(join(root, project), "utf8").replaceAll('"titles"', '"names"'));
  reindex(root);
  rmSync(join(root, "gen/titles.txt"));
  commitAll(root, "No longer generated");
  back(root);
  assert.deepEqual(await merging(root), []);
  git(root, "merge", "--abort");
  git(root, "checkout", "-q", "side");
  put(root, "gen/by-hand.txt", "Written by hand.\n");
  const byHand = commitAll(root, "Written by hand");
  back(root);
  assert.deepEqual(named(await merging(root)), [byHand]);
  put(root, "gen.mjs", 'console.log("[]");\n');
  assert.ok(named(await said(root)).includes(generated), "the generator that runs is the one in the working tree");
});

test("@spec s-ytrb9nt89v5794k finds nothing in a merged commit that changes only SpecTags, the specification or the documentation", async () => {
  const root = plan(codeProject());
  onBranch(root);
  put(root, "src/open.ts", OPEN.replace(sid("open"), sid("states")));
  put(root, "test/open.test.ts", OPEN_TEST.replace(sid("open"), sid("states")));
  commitAll(root, "SpecTags");
  editSpec(root, (d) => (nodeIn(d, "draft").text = "Another text."));
  commitAll(root, "The specification");
  put(root, "README.md", "Changed.\n");
  commitAll(root, "The readme");
  back(root);
  assert.deepEqual(await merging(root), []);
});

test("@spec s-ytrb9nt89v5794k compares a renamed file with the file at its earlier path, and finds a merged commit that adds, changes or removes code or a test, or moves a file into or out of the system's code", async () => {
  const root = plan(codeProject());
  onBranch(root);
  const found: string[] = [];
  put(root, "src/счёт.ts", "export const account = 1;\n");
  found.push(commitAll(root, "Code is added"));
  put(root, "test/open.test.ts", OPEN_TEST.replace("{}", "{ open(1); }"));
  found.push(commitAll(root, "A test is changed"));
  renameSync(join(root, "src/open.ts"), join(root, "src/opening.ts"));
  commitAll(root, "A file is renamed");
  renameSync(join(root, "src/opening.ts"), join(root, "src/opened.ts"));
  put(root, "src/opened.ts", times(2));
  found.push(commitAll(root, "A file is renamed and changed"));
  rmSync(join(root, "src/states.ts"));
  found.push(commitAll(root, "Code is removed"));
  put(root, "old/opened.ts", "");
  renameSync(join(root, "src/opened.ts"), join(root, "old/opened.ts"));
  found.push(commitAll(root, "A file is moved out of the system's code"));
  renameSync(join(root, "old/opened.ts"), join(root, "src/opened.ts"));
  found.push(commitAll(root, "A file is moved into the system's code"));
  back(root);
  assert.deepEqual(named(await merging(root)).sort(), found.sort());
});

test("@spec s-bgbj96w9bsupxqd judges the merged commits, and not the merge commit itself, when a merge that stopped at a conflict is committed and when git commit --amend makes a commit in place of a merge commit", async () => {
  const root = plan(codeProject());
  onBranch(root);
  const merged = change(root, 2);
  back(root);
  change(root, 3);
  git(root, "merge", "-q", "--no-ff", "side");
  assert.match(readFileSync(join(root, "src/open.ts"), "utf8"), /^<<<<<<< /m, "the merge stopped at a conflict");
  put(root, "src/open.ts", times(6));
  git(root, "add", "-A");
  assert.deepEqual(named(await said(root)), [merged]);
  commitAll(root, "The merge of side");
  put(root, "src/open.ts", times(7));
  const authored = git(root, "log", "-1", "--format=%ad", "--date=raw").stdout.trim();
  const amended = await said(root, { ...AGENT, GIT_AUTHOR_DATE: `@${authored}` });
  assert.deepEqual(named(amended), [merged]);
  assert.deepEqual(amended.map((f) => f.reported), [true], "the flag is off");
});
