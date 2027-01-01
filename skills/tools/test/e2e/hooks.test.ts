import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { file, loc, node, OWNER, repo, SCHEMA_VERSION, sid, writing } from "../fixture.ts";
import { reindex } from "../../src/reindex.ts";
import { processTable, readServer, records, recordsDir } from "../../src/viewer-life.ts";
import { FIXTURES_RULE, ORDER_RULE } from "../../src/model.ts";
import { approveSpecification, codeProject, OPEN, OWN_GENERATORS, put, titlesOf, withGenerator, withLibrary } from "../code-project.ts";
import { antigravityHook, current, handed, hookCommand, PLUGIN, pluginHook, plugins, slashed, TOOLS } from "../plugin.ts";

const machine = plugins();
/**
 * Runs git. A commit made without the hooks (`-qnm`) gets an earlier author date. Otherwise, the next commit could get the same one, and the
 * hooks would take it for a commit that `git commit --amend` makes.
 */
const git = (root: string, ...args: string[]) =>
  spawnSync("git", args[1] === "-qnm" ? [...args, "--date=2026-01-01T00:00:00Z"] : args, { cwd: root, encoding: "utf8", env: current(machine.env) });

/**
 * A project that sheriff init has set up, on a machine where a Claude Code session has started. The project is marked as the
 * repository where the SpecSheriff guidelines are written, and its copy of the guidelines contains no Views extension. The
 * checks reject the choice of an extension that the guidelines lack. So, before sheriff init runs, the test adds to the project's settings an
 * entry stating that the Views extension is not chosen, so sheriff init does not choose it.
 */
function hooked(): string {
  const root = codeProject();
  const settings = join(root, "sheriff.config.json");
  const withdrawn = { ...JSON.parse(readFileSync(settings, "utf8")), extensions: [{ name: "views", chosen: false, by: OWNER }] };
  writeFileSync(settings, JSON.stringify(withdrawn, null, 2) + "\n");
  spawnSync(process.execPath, [`${TOOLS}/dist/cli.js`, "init"], { cwd: root, encoding: "utf8" });
  pluginHook("session-start", machine, root);
  writeFileSync(join(root, ".gitignore"), "md-version/\nspecs/_map/\n");
  git(root, "add", "-A");
  return root;
}
const commit = (root: string, message: string) => git(root, "commit", "-qm", message);
const sheriff = (root: string, ...args: string[]) => spawnSync(process.execPath, [`${TOOLS}/dist/cli.js`, ...args], { cwd: root, encoding: "utf8" });

/**
 * A project that sheriff init has set up, whose generator prints the title of the node "open" as the text of gen/titles.txt, the file written
 * and everything committed. The setup is committed with the hooks bypassed, since the fixture's guidelines lack the rule that the
 * generator's rule refines.
 */
function generating(): string {
  const root = hooked();
  withGenerator(root);
  sheriff(root, "types");
  sheriff(root, "reindex");
  git(root, "add", "-A");
  const run = git(root, "commit", "-qnm", "Set up, with a generator");
  assert.equal(run.status, 0, run.stdout + run.stderr);
  return root;
}
/** Gives the node "open" the given title and reindexes, its new wording approved by its owner if `approved` is true. */
function retitle(root: string, title: string, approved: boolean): void {
  const path = join(root, "specs", "contracts", "c.json");
  const data = JSON.parse(readFileSync(path, "utf8"));
  data.nodes[0].children.find((n: { sid: string }) => n.sid === sid("open")).title = title;
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
  sheriff(root, "reindex");
  if (approved) sheriff(root, "approve", sid("open"));
}

test("@spec s-npnmwyt6s3gypwe the pre-commit hook writes the files that sheriff types generates from the staged nodes into the working tree, stages none of them, and stops the commit until its author stages them", () => {
  const root = generating();
  retitle(root, "Opening", true);
  git(root, "add", "specs");
  put(root, "gen/titles.txt", "Edited by hand, and not staged.\n");
  const run = commit(root, `Accounts: an account is opened under a new title (${sid("open")})`);
  assert.notEqual(run.status, 0);
  assert.match(run.stdout + run.stderr, /^written: gen\/titles\.txt, to be staged$/m);
  assert.match(run.stdout + run.stderr, /gen\/titles\.txt: not what the generator "titles" generates now/);
  assert.equal(readFileSync(join(root, "gen", "titles.txt"), "utf8"), titlesOf("open", "Opening"));
  assert.ok(!git(root, "diff", "--cached", "--name-only").stdout.includes("gen/titles.txt"), "nothing staged by the hook");
});

test("@spec s-npnmwyt6s3gypwe if a generated file does not exist yet, the pre-commit hook creates the file and its folder in the working tree, and tells the author to stage the file", () => {
  const root = hooked();
  withGenerator(root);
  const gen = join(root, "gen.mjs");
  writeFileSync(gen, readFileSync(gen, "utf8").replace("JSON.stringify([", 'JSON.stringify([{ path: "gen/more/sid.txt", content: "# @spec " + open.sid + "\\n", sids: [open.sid] }, '));
  git(root, "add", "-A");
  assert.ok(!existsSync(join(root, "gen")));
  const run = git(root, "hook", "run", "pre-commit");
  assert.match(run.stdout + run.stderr, /^written: gen\/titles\.txt, to be staged$/m);
  assert.match(run.stdout + run.stderr, /^written: gen\/more\/sid\.txt, to be staged$/m);
  assert.equal(readFileSync(join(root, "gen", "more", "sid.txt"), "utf8"), `# @spec ${sid("open")}\n`);
  assert.equal(readFileSync(join(root, "gen", "titles.txt"), "utf8"), titlesOf("open", "open"));
  assert.equal(git(root, "ls-files", "gen").stdout, "", "nothing staged by the hook");
});

test("@spec s-npnmwyt6s3gypwe a changed node is committed before its approval, while the files of a project's generator are still generated from its last approved wording", () => {
  const root = generating();
  const before = readFileSync(join(root, "gen", "titles.txt"), "utf8");
  retitle(root, "Opening", false);
  git(root, "add", "specs");
  const run = commit(root, "Accounts: an account opened under a new title, proposed");
  // The fixture's guidelines lack the rule that the generator's rule refines, so only what concerns the generator is judged here.
  assert.doesNotMatch(run.stdout + run.stderr, /gen\/titles\.txt|generator "titles"/, run.stdout + run.stderr);
  assert.equal(readFileSync(join(root, "gen", "titles.txt"), "utf8"), before);
});

test("@spec s-npnmwyt6s3gypwe the pre-commit hook stops a commit where sheriff types, run on the staged files, refuses a project's generator", () => {
  const root = generating();
  const gen = join(root, "gen.mjs");
  writeFileSync(gen, 'process.exit(1);\n' + readFileSync(gen, "utf8"));
  git(root, "add", "gen.mjs");
  const run = commit(root, "Tools: the generator fails");
  assert.notEqual(run.status, 0);
  assert.match(run.stdout + run.stderr, /generator "titles": ended with exit status 1/);
});

test("@spec s-hcmpjmwtgfwzncu after an agent's edit the files of a project's generator are written before the checks run", () => {
  const root = generating();
  retitle(root, "Opening", true);
  pluginHook("after-edit", machine, root);
  assert.equal(readFileSync(join(root, "gen", "titles.txt"), "utf8"), titlesOf("open", "Opening"));
});

test("@spec s-npnmwyt6s3gypwe a commit changing no code passes the hooks, and the export and the map are written only where the Views extension is chosen", () => {
  const root = hooked();
  put(root, "README.md", `Reworded; see §${sid("open")}.\n`);
  git(root, "add", "-A");
  const run = commit(root, "Docs: the readme reworded");
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.ok(!existsSync(join(root, "md-version")), "no export where the Views extension is not chosen");
  assert.ok(!existsSync(join(root, "specs", "_map")), "no map where the Views extension is not chosen");
  put(root, "specs/_guidelines/extensions/views.json", JSON.stringify({ schemaVersion: SCHEMA_VERSION, scope: "_guidelines/extensions", section: "views", nodes: [] }, null, 2) + "\n");
  const path = join(root, "sheriff.config.json");
  const settings = JSON.parse(readFileSync(path, "utf8"));
  settings.extensions = [...settings.extensions, { name: "views", chosen: true, by: "owner@example.org" }];
  writeFileSync(path, JSON.stringify(settings, null, 2) + "\n");
  put(root, "README.md", `Reworded again; see §${sid("open")}.\n`);
  git(root, "add", "-A");
  const chosen = commit(root, "Docs: the Views extension chosen");
  assert.equal(chosen.status, 0, chosen.stdout + chosen.stderr);
  assert.ok(readFileSync(join(root, "md-version", "contracts", "c.md"), "utf8").includes(sid("open")));
  assert.ok(existsSync(join(root, "specs", "_map", "index.html")));
});

test("@spec s-npnmwyt6s3gypwe the pre-commit hook refuses a commit whose specification sheriff validate refuses", () => {
  const root = hooked();
  const path = join(root, "specs", "contracts", "c.json");
  writeFileSync(path, readFileSync(path, "utf8").replace(`"location": "${loc("contracts", "1")}"`, `"location": "${loc("contracts", "9")}"`));
  git(root, "add", "-A");
  const run = commit(root, "Contracts: a location moved by hand");
  assert.notEqual(run.status, 0);
  assert.match(run.stdout + run.stderr, /contracts\/9 differs from the location computed for it/);
});

test("@spec s-npnmwyt6s3gypwe the pre-commit hook leaves git's index as it is, whether or not it finds a problem, so that git merge --abort works after the hook has refused a merge commit", () => {
  const root = hooked();
  const setUp = commit(root, "Set up");
  assert.equal(setUp.status, 0, setUp.stdout + setUp.stderr);
  git(root, "checkout", "-q", "-b", "side");
  put(root, "README.md", "Reworded on the side.\n");
  git(root, "add", "-A");
  commit(root, "Docs: the readme reworded");
  git(root, "checkout", "-q", "-");
  git(root, "merge", "-q", "--no-commit", "--no-ff", "side");
  const passed = git(root, "hook", "run", "pre-commit");
  assert.equal(passed.status, 0, passed.stdout + passed.stderr);
  assert.equal(git(root, "diff-files", "--name-only").stdout, "", "git treats no file in the working tree as changed");
  const path = join(root, "specs", "contracts", "c.json");
  writeFileSync(path, readFileSync(path, "utf8").replace(`"location": "${loc("contracts", "1")}"`, `"location": "${loc("contracts", "9")}"`));
  git(root, "add", "-A");
  const refused = commit(root, "The merge of side");
  assert.notEqual(refused.status, 0);
  assert.match(refused.stdout + refused.stderr, /contracts\/9 differs from the location computed for it/);
  const aborted = git(root, "merge", "--abort");
  assert.equal(aborted.status, 0, aborted.stderr);
  assert.equal(git(root, "status", "--porcelain").stdout, "");
});

/** The path of a new log file outside the project. Each program that a test sets up adds a line to the file whenever it runs. */
const logFile = () => slashed(join(mkdtempSync(join(tmpdir(), "sheriff-log-")), "log.txt"));
/** The lines of the log file `log`, except any line that repeats the one before it. */
const logged = (log: string) => (existsSync(log) ? readFileSync(log, "utf8") : "").split("\n").filter((line, i, all) => line && line !== all[i - 1]);

/** Adds to a project a check of its own, which passes. Each run of the check logs the text of the copy of docs/a.md that is in the directory where the check runs. */
function withOwnCheck(root: string, log: string): void {
  const path = join(root, "specs", "_guidelines", "project.json");
  const data = JSON.parse(readFileSync(path, "utf8"));
  data.nodes[0].children.push(node("our checks", { refs: [{ type: "refines", to: "s-2fau85dfyyeq66m" }], list: { of: "the project's own checks", members: ["ours"] } }));
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
  put(root, "check.mjs", `import { appendFileSync, readFileSync } from "node:fs";\nappendFileSync("${log}", "check: " + readFileSync("docs/a.md", "utf8"));\n`);
  const settings = join(root, "sheriff.config.json");
  writeFileSync(settings, JSON.stringify({ ...JSON.parse(readFileSync(settings, "utf8")), checks: [{ rule: sid("our checks"), name: "ours", command: "node check.mjs", code: ["check.mjs"], tests: [] }] }, null, 2) + "\n");
  sheriff(root, "reindex");
  sheriff(root, "approve", sid("our checks"));
}

test("@spec s-npnmwyt6s3gypwe the pre-commit hook runs the project's own tools that rewrite files, then sheriff types on what is staged, then the project's other tools, then sheriff validate, which runs the project's own checks, then sheriff binding, and last sheriff markdown and sheriff map", () => {
  const root = hooked();
  const log = logFile();
  const base = join(root, "specs", "_guidelines", "spec.json");
  const guidelines = JSON.parse(readFileSync(base, "utf8"));
  guidelines.nodes[0].children.push({ ...node("the order of tools and checks"), sid: ORDER_RULE });
  writeFileSync(base, JSON.stringify(guidelines, null, 2) + "\n");
  const own = join(root, "specs", "_guidelines", "project.json");
  const rules = JSON.parse(readFileSync(own, "utf8"));
  rules.nodes[0].children.push(node("our rewriters", { refs: [{ type: "refines", to: ORDER_RULE }], list: { of: "the tools that rewrite files", members: ["pre-commit.d/90-format.sh"] } }));
  writeFileSync(own, JSON.stringify(rules, null, 2) + "\n");
  sheriff(root, "reindex");
  sheriff(root, "approve", ORDER_RULE, sid("our rewriters"));
  put(root, "specs/_guidelines/extensions/views.json", JSON.stringify({ schemaVersion: SCHEMA_VERSION, scope: "_guidelines/extensions", section: "views", nodes: [] }, null, 2) + "\n");
  const settings = join(root, "sheriff.config.json");
  writeFileSync(settings, JSON.stringify({ ...JSON.parse(readFileSync(settings, "utf8")), extensions: [{ name: "views", chosen: true, by: OWNER }] }, null, 2) + "\n");
  withGenerator(root);
  const gen = join(root, "gen.mjs");
  const views = [slashed(join(root, "md-version")), slashed(join(root, "specs", "_map"))];
  writeFileSync(gen, `import { appendFileSync, existsSync, readFileSync } from "node:fs";\nappendFileSync("${log}", "generator: " + readFileSync("docs/a.md", "utf8"));\nif (${JSON.stringify(views)}.some((path) => existsSync(path))) appendFileSync("${log}", "the export or the map is written\\n");\n` + readFileSync(gen, "utf8"));
  put(root, "docs/a.md", "A note.\n");
  withOwnCheck(root, log);
  const tools = join(root, ".githooks", "pre-commit.d");
  mkdirSync(tools);
  writeFileSync(join(tools, "10-scan.sh"), `#!/bin/sh\necho "other tool" >> '${log}'\n`);
  writeFileSync(join(tools, "90-format.sh"), `#!/bin/sh\necho "rewriting tool" >> '${log}'\necho Formatted. > docs/a.md\ngit add docs/a.md\necho "Not staged." > docs/a.md\n`);
  git(root, "add", "-A");
  for (const path of [log, ...views]) rmSync(path, { recursive: true, force: true });
  git(root, "hook", "run", "pre-commit");
  // sheriff binding runs the generator once more, to compare the staged files with what the generator prints now.
  assert.deepEqual(logged(log), ["rewriting tool", "generator: Formatted.", "other tool", "check: Formatted.", "generator: Formatted."]);
  assert.deepEqual(views.map((path) => existsSync(path)), [true, true]);
});

test("@spec s-477gtdrkw34dzxw the checks read what is staged, not what the working tree holds beside it", () => {
  const root = hooked();
  put(root, "README.md", "Staged.\n");
  git(root, "add", "README.md");
  const path = join(root, "specs", "contracts", "c.json");
  writeFileSync(path, readFileSync(path, "utf8").replace(`"location": "${loc("contracts", "1")}"`, `"location": "${loc("contracts", "9")}"`));
  const run = commit(root, "Docs: staged alone");
  assert.equal(run.status, 0, run.stdout + run.stderr);
});

test("@spec s-npnmwyt6s3gypwe a commit proceeds where the Views extension is chosen and the export and the map cannot be written from the working tree, and the hook reports this", () => {
  const root = hooked();
  put(root, "specs/_guidelines/extensions/views.json", JSON.stringify({ schemaVersion: SCHEMA_VERSION, scope: "_guidelines/extensions", section: "views", nodes: [] }, null, 2) + "\n");
  const path = join(root, "sheriff.config.json");
  const settings = JSON.parse(readFileSync(path, "utf8"));
  settings.extensions = [...settings.extensions, { name: "views", chosen: true, by: "owner@example.org" }];
  writeFileSync(path, JSON.stringify(settings, null, 2) + "\n");
  git(root, "add", "-A");
  commit(root, "Hooks in");
  put(root, "README.md", "Staged.\n");
  git(root, "add", "README.md");
  writeFileSync(join(root, "specs", "contracts", "c.json"), "{ not json\n");
  const run = commit(root, "Docs: staged alone, the working tree's specification broken");
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stderr, /the export and the map were not written from the working tree/);
});

test("@spec s-npnmwyt6s3gypwe a commit proceeds where only the export or only the map cannot be written, and the pre-commit hook reports this", () => {
  const root = hooked();
  put(root, "specs/_guidelines/extensions/views.json", JSON.stringify({ schemaVersion: SCHEMA_VERSION, scope: "_guidelines/extensions", section: "views", nodes: [] }, null, 2) + "\n");
  const settings = join(root, "sheriff.config.json");
  writeFileSync(settings, JSON.stringify({ ...JSON.parse(readFileSync(settings, "utf8")), extensions: [{ name: "views", chosen: true, by: OWNER }] }, null, 2) + "\n");
  writeFileSync(join(root, ".gitignore"), "md-version\nspecs/_map\n");
  git(root, "add", "-A");
  const reported = /the export and the map were not written from the working tree/;
  const written = git(root, "hook", "run", "pre-commit");
  assert.equal(written.status, 0, written.stdout + written.stderr);
  assert.doesNotMatch(written.stderr, reported);
  for (const folder of [join(root, "md-version"), join(root, "specs", "_map")]) {
    // A file at the path of the folder keeps the command from writing its files there.
    rmSync(folder, { recursive: true });
    writeFileSync(folder, "not a folder\n");
    const run = git(root, "hook", "run", "pre-commit");
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.match(run.stderr, reported);
    rmSync(folder);
    git(root, "hook", "run", "pre-commit");
  }
});

test("@spec s-npnmwyt6s3gypwe the pre-commit hook refuses a commit in which only sheriff binding finds a problem", () => {
  const root = hooked();
  const hook = () => {
    git(root, "add", "-A");
    const run = git(root, "hook", "run", "pre-commit");
    return { status: run.status, said: run.stdout + run.stderr };
  };
  const passed = hook();
  assert.equal(passed.status, 0, passed.said);
  put(root, "src/open.ts", OPEN + "export function close() {}\n");
  const refused = hook();
  assert.notEqual(refused.status, 0);
  assert.match(refused.said, /close carries no SpecTag/);
});

test("@spec s-npnmwyt6s3gypwe the pre-commit hook refuses a commit in which only sheriff types finds a problem", () => {
  const root = hooked();
  const base = join(root, "specs", "_guidelines", "spec.json");
  const guidelines = JSON.parse(readFileSync(base, "utf8"));
  guidelines.nodes[0].children.push({ ...node("the project's own generators"), sid: OWN_GENERATORS });
  writeFileSync(base, JSON.stringify(guidelines, null, 2) + "\n");
  sheriff(root, "reindex");
  sheriff(root, "approve", OWN_GENERATORS);
  withGenerator(root);
  // The generator fails only while this file exists, and then deletes it. So it fails for sheriff types, which runs it first, and not for sheriff binding.
  const fails = slashed(join(mkdtempSync(join(tmpdir(), "sheriff-fails-")), "fails"));
  const gen = join(root, "gen.mjs");
  writeFileSync(gen, `import { existsSync, rmSync } from "node:fs";\nif (existsSync("${fails}")) {\n  rmSync("${fails}");\n  process.exit(1);\n}\n` + readFileSync(gen, "utf8"));
  sheriff(root, "types");
  sheriff(root, "reindex");
  git(root, "add", "-A");
  const passed = git(root, "hook", "run", "pre-commit");
  assert.equal(passed.status, 0, passed.stdout + passed.stderr);
  writeFileSync(fails, "");
  const refused = git(root, "hook", "run", "pre-commit");
  assert.notEqual(refused.status, 0);
  assert.equal((refused.stdout + refused.stderr).match(/ended with exit status 1/g)?.length, 1, refused.stdout + refused.stderr);
});

test("@spec s-npnmwyt6s3gypwe the pre-commit hook refuses a commit in which only sheriff citations finds a problem, and runs sheriff citations before sheriff markdown and sheriff map", () => {
  const root = hooked();
  put(root, "specs/_guidelines/extensions/views.json", JSON.stringify({ schemaVersion: SCHEMA_VERSION, scope: "_guidelines/extensions", section: "views", nodes: [] }, null, 2) + "\n");
  const settings = join(root, "sheriff.config.json");
  writeFileSync(settings, JSON.stringify({ ...JSON.parse(readFileSync(settings, "utf8")), extensions: [{ name: "views", chosen: true, by: OWNER }] }, null, 2) + "\n");
  git(root, "add", "-A");
  commit(root, "Set up");
  put(root, "README.md", `Cites §${sid("no such node")}.\n`);
  git(root, "add", "README.md");
  // In the working tree, the specification cannot be read, so the hook says that the export and the map were not written.
  writeFileSync(join(root, "specs", "contracts", "c.json"), "{ not json\n");
  const run = spawnSync("sh", ["-c", "git hook run pre-commit 2>&1"], { cwd: root, encoding: "utf8", env: current(machine.env) });
  assert.notEqual(run.status, 0);
  const lines = run.stdout.split("\n").filter((line) => /names no node|were not written/.test(line));
  assert.equal(lines.length, 2, run.stdout);
  assert.match(lines[0]!, new RegExp(`^README\\.md:1: .*${sid("no such node")} names no node`), run.stdout);
  rmSync(join(root, "README.md"));
  git(root, "rm", "-q", "--cached", "README.md");
  assert.equal(git(root, "hook", "run", "pre-commit").status, 0, "nothing else is refused");
});

test("@spec s-477gtdrkw34dzxw the commit-msg hook refuses a message that leaves out a node the changed code serves", () => {
  const root = hooked();
  put(root, "src/open.ts", OPEN.replace("return amount;", "return amount * 2;"));
  git(root, "add", "-A");
  const run = commit(root, "Accounts: opening doubles the amount");
  assert.notEqual(run.status, 0);
  assert.match(run.stdout + run.stderr, new RegExp(`code bound to ${sid("open")} .*does not name it`));
});

test("@spec s-hcmpjmwtgfwzncu after an agent's edit, the checks run over the working tree, and the problems that they find are reported to the agent", () => {
  const root = hooked();
  const afterEdit = () => pluginHook("after-edit", machine, root);
  const clean = afterEdit();
  assert.equal(clean.status, 0, clean.stderr);
  assert.equal(clean.stdout, "");
  put(root, "src/open.ts", OPEN + "export function close() {}\n");
  const refused = afterEdit();
  assert.equal(refused.status, 0, refused.stderr);
  assert.match(handed(refused), /close carries no SpecTag/);
});

/** A `testCommand` that says that the project's tests ran, and fails. */
const FAILING = `node -e "console.error('the tests ran'); process.exit(1)"`;
/** Names the command the tests run by, committed through the hooks. */
function testCommand(root: string, command?: string): void {
  const path = join(root, "sheriff.config.json");
  const data = JSON.parse(readFileSync(path, "utf8"));
  if (command === undefined) delete data.testCommand;
  else data.testCommand = command;
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
  git(root, "add", "sheriff.config.json");
  const run = commit(root, "Tests");
  assert.equal(run.status, 0, run.stdout + run.stderr);
}

/**
 * A hooked project with a bare repository on disk as its origin, ignoring build/, its tests passing, live unless asked;
 * it takes the SpecSheriff guidelines from the plugin, whose rule on putting a specification live its own rule refines.
 */
function pushing(live = true): string {
  const root = hooked();
  writing(null);
  rmSync(join(root, "specs", "_schema"), { recursive: true, force: true });
  rmSync(join(root, "specs", "_guidelines", "spec.json"), { force: true });
  if (live) {
    approveSpecification(root);
    // The project's own rule on when the tests run, which names a push, approved by its owner.
    sheriff(root, "approve", sid("tests run"));
  }
  writeFileSync(join(root, ".gitignore"), "md-version/\nspecs/_map/\nbuild/\n");
  git(root, "add", "-A");
  const setUp = commit(root, "Hooks in");
  assert.equal(setUp.status, 0, setUp.stdout + setUp.stderr);
  const remote = mkdtempSync(join(tmpdir(), "sheriff-remote-"));
  git(remote, "init", "-q", "--bare");
  git(root, "remote", "add", "origin", remote);
  testCommand(root, 'node -e "process.exit(0)"');
  return root;
}

test("@spec s-b6qdtghnyha3fhk the pre-push hook runs the tests with the command that the settings name, and refuses a push where they name none, saying so", () => {
  const root = pushing();
  testCommand(root);
  const refused = git(root, "push", "-q", "origin", "HEAD");
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /sheriff\.config\.json names no testCommand/);
  testCommand(root, 'node -e "process.exit(1)"');
  assert.notEqual(git(root, "push", "-q", "origin", "HEAD").status, 0);
  testCommand(root, 'node -e "process.exit(0)"');
  const pushed = git(root, "push", "-q", "origin", "HEAD");
  assert.equal(pushed.status, 0, pushed.stderr);
  // The branch now exists in the remote repository, so this push updates it.
  testCommand(root, FAILING);
  const update = git(root, "push", "-q", "origin", "HEAD");
  assert.notEqual(update.status, 0);
  assert.match(update.stderr, /the tests ran/);
});

test("@spec s-b6qdtghnyha3fhk the pre-push hook runs the tests without the environment variables that tie git to one repository. When a push is made from a linked worktree, a test that creates a git repository of its own leaves the project's repository unchanged", () => {
  const root = pushing();
  const outside = mkdtempSync(join(tmpdir(), "sheriff-own-repository-"));
  const script = join(outside, "tests.mjs");
  const seen = join(outside, "seen.json");
  const linked = join(outside, "linked");
  // The project's tests: they record which of git's variables they were given, and set a name in a repository of their own.
  writeFileSync(script, `import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
const names = execFileSync("git", ["rev-parse", "--local-env-vars"], { encoding: "utf8" }).split("\\n").filter(Boolean);
writeFileSync(${JSON.stringify(seen)}, JSON.stringify(names.filter((name) => name in process.env)));
const own = ${JSON.stringify(join(outside, "own"))};
mkdirSync(own);
for (const args of [["init", "-q"], ["config", "user.name", "a test"]]) execFileSync("git", args, { cwd: own });
`);
  testCommand(root, `node "${slashed(script)}"`);
  assert.equal(git(root, "worktree", "add", "-q", "--detach", linked).status, 0);
  const settings = readFileSync(join(root, ".git", "config"), "utf8");
  const pushed = git(linked, "-c", "example.key=value", "push", "-q", "origin", "HEAD:refs/heads/linked");
  assert.equal(pushed.status, 0, pushed.stderr);
  assert.deepEqual(JSON.parse(readFileSync(seen, "utf8")), []);
  assert.equal(readFileSync(join(root, ".git", "config"), "utf8"), settings);
  assert.match(readFileSync(join(outside, "own", ".git", "config"), "utf8"), /name = a test/);
});

test("@spec s-8a5eyy5n5hnsgrs the pre-push hook refuses a push while the working tree differs from the commit it sends, naming each such file", () => {
  const root = pushing();
  const push = () => git(root, "push", "-q", "origin", "HEAD");
  put(root, "notes.txt", "a draft\n");
  let refused = push();
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /notes\.txt/);
  rmSync(join(root, "notes.txt"));

  put(root, "README.md", "Changed.\n");
  refused = push();
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /README\.md/);
  git(root, "add", "README.md");
  refused = push();
  assert.notEqual(refused.status, 0, "a change staged but not committed is not what the push sends");
  assert.match(refused.stderr, /README\.md/);
  git(root, "reset", "-q", "--hard");

  rmSync(join(root, "src", "open.ts"));
  refused = push();
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /src\/open\.ts/);
  git(root, "checkout", "-q", "--", "src/open.ts");

  const pushed = push();
  assert.equal(pushed.status, 0, pushed.stderr);
});

test("@spec s-8a5eyy5n5hnsgrs the pre-push hook compares the working tree only with the commits for which the tests run, including the commits that tags and other branches point to, and not counting the files that git ignores", () => {
  const root = pushing();
  const main = git(root, "rev-parse", "--abbrev-ref", "HEAD").stdout.trim();
  // A commit of a build's output, as a release makes one: the built file is ignored where the work goes on.
  git(root, "checkout", "-qb", "release");
  put(root, "build/out.js", "built once\n");
  git(root, "add", "-f", "build/out.js");
  assert.equal(commit(root, "Release").status, 0);
  git(root, "tag", "-a", "v1", "-m", "v1");
  git(root, "checkout", "-q", main);
  put(root, "build/out.js", "built again\n");
  const released = git(root, "push", "-q", "--atomic", "origin", main, "release", "v1");
  assert.equal(released.status, 0, released.stderr);

  // A branch whose commit leaves the specification a draft: no tests run for it, so the working tree is not compared with it.
  git(root, "checkout", "-qb", "drafted");
  approveSpecification(root, { withdraw: true });
  put(root, "README.md", "A draft's readme.\n");
  git(root, "add", "-A");
  assert.equal(commit(root, "Drafted").status, 0);
  git(root, "checkout", "-q", main);
  put(root, "notes.txt", "The main branch moves on.\n");
  git(root, "add", "notes.txt");
  assert.equal(commit(root, "Main").status, 0);
  const mixed = git(root, "push", "-q", "origin", main, "drafted");
  assert.equal(mixed.status, 0, mixed.stderr);

  git(root, "checkout", "-qb", "other");
  put(root, "README.md", `See §${sid("open")} again.\n`);
  git(root, "add", "README.md");
  assert.equal(commit(root, "Other").status, 0);
  git(root, "checkout", "-q", main);
  const refused = git(root, "push", "-q", "origin", "other");
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /README\.md/);

  const deleted = git(root, "push", "-q", "origin", ":release");
  assert.equal(deleted.status, 0, deleted.stderr);
});

test("@spec s-8a5eyy5n5hnsgrs the pre-push hook refuses a push where the working tree differs from at least one commit that a pushed ref points to, directly or through a tag. The hook names each file in which the working tree differs from such a commit", () => {
  const root = pushing();
  const main = git(root, "rev-parse", "--abbrev-ref", "HEAD").stdout.trim();
  for (const branch of ["one", "two"]) {
    git(root, "checkout", "-q", "-b", branch, main);
    put(root, `docs/${branch}.md`, "Written on a branch.\n");
    git(root, "add", "-A");
    assert.equal(commit(root, `Docs: ${branch}`).status, 0);
  }
  git(root, "checkout", "-q", main);
  git(root, "tag", "-a", "annotated", "-m", "A tag", "one");
  git(root, "tag", "light", "two");
  git(root, "tag", "-a", "same", "-m", "A tag", main);
  for (const [refs, differing] of [[["annotated"], ["one"]], [["light"], ["two"]], [["one", main, "light"], ["one", "two"]], [[main, "same"], []]] as const) {
    const { status, stderr } = git(root, "push", "-q", "origin", ...refs);
    assert.equal(status === 0, differing.length === 0, stderr);
    for (const branch of ["one", "two"] as const) assert.equal(stderr.includes(`docs/${branch}.md`), differing.some((d) => d === branch), stderr);
  }
});

test("@spec s-8a5eyy5n5hnsgrs the tests started by the pre-push hook run in the working tree, where they find the files that git ignores", () => {
  const root = pushing();
  testCommand(root, `node -e "require('fs').readFileSync('build/out.js')"`);
  const without = git(root, "push", "-q", "origin", "HEAD");
  assert.notEqual(without.status, 0);
  put(root, "build/out.js", "built here\n");
  const pushed = git(root, "push", "-q", "origin", "HEAD");
  assert.equal(pushed.status, 0, pushed.stderr);
});

test("@spec s-pcnyfp7gev7syax the pre-push hook refuses a push where the SpecSheriff tools fail while they decide whether the tests run", () => {
  const root = pushing();
  // A commit made without the hooks, in which project.json stores its nodes in an object rather than a list.
  const path = join(root, "specs", "_guidelines", "project.json");
  writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, "utf8")), nodes: { broken: true } }, null, 2) + "\n");
  git(root, "add", "-A");
  assert.equal(git(root, "commit", "-qm", "Broken", "--no-verify").status, 0);
  const pushed = git(root, "push", "-q", "origin", "HEAD");
  assert.notEqual(pushed.status, 0, pushed.stderr);
  assert.match(pushed.stderr, /could not decide whether the tests run/);
});

test("@spec s-b6qdtghnyha3fhk the pre-push hook runs no test where the ref's commit leaves the specification a draft, compares nothing with the working tree, and names the reason for the ref", () => {
  const root = pushing(false);
  testCommand(root, 'node -e "process.exit(1)"');
  put(root, "notes.txt", "a draft\n");
  const pushed = git(root, "push", "-q", "origin", "HEAD:refs/heads/work");
  assert.equal(pushed.status, 0, pushed.stderr);
  assert.match(pushed.stderr, /no test ran/);
  assert.match(pushed.stderr, /refs\/heads\/work: .*the specification is a draft/);
});

test("@spec s-b6qdtghnyha3fhk the pre-push hook runs the tests where a ref's commit leaves the specification approved and the project's own guidelines, in their approved wording, name a push as the moment at which the tests run; and runs none where the push only deletes a ref", () => {
  const root = pushing(false);
  testCommand(root, 'node -e "process.exit(1)"');
  const drafted = git(root, "push", "-q", "origin", "HEAD:refs/heads/other");
  assert.equal(drafted.status, 0, drafted.stderr);
  approveSpecification(root);
  sheriff(root, "approve", sid("tests run"));
  git(root, "add", "-A");
  const approved = commit(root, "Approved");
  assert.equal(approved.status, 0, approved.stdout + approved.stderr);
  assert.notEqual(git(root, "push", "-q", "origin", "HEAD").status, 0, "the commit that approves it is tested");
  const deleted = git(root, "push", "-q", "origin", ":other");
  assert.equal(deleted.status, 0, deleted.stderr);
});

test("@spec s-b6qdtghnyha3fhk the pre-push hook takes the refines links of a rule of project.json from the latest commit that added the rule's last approval", () => {
  const root = pushing();
  testCommand(root, 'node -e "process.exit(1)"');
  // An approval does not cover links, so pointing the rule's refines link at another rule leaves the rule approved. The link that the
  // commit which added the approval holds still counts.
  const path = join(root, "specs", "_guidelines", "project.json");
  const data = JSON.parse(readFileSync(path, "utf8"));
  const rule = data.nodes[0].children.find((n: any) => n.sid === sid("tests run"));
  rule.refs = rule.refs.map((r: any) => (r.type === "refines" ? { ...r, to: FIXTURES_RULE } : r));
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
  sheriff(root, "reindex");
  git(root, "add", "-A");
  const relinked = commit(root, "Relinked");
  assert.equal(relinked.status, 0, relinked.stdout + relinked.stderr);
  assert.notEqual(git(root, "push", "-q", "origin", "HEAD").status, 0, "the tests run, and they fail");
  // The same wording is approved a second time, after the first approval was withdrawn. The links that the rule has in the commit
  // that adds the second approval now count.
  for (const args of [["--withdraw", sid("tests run")], [sid("tests run")]]) {
    sheriff(root, "approve", ...args);
    git(root, "add", "-A");
    const run = commit(root, args.length === 2 ? "Withdrawn" : "Approved again");
    assert.equal(run.status, 0, run.stdout + run.stderr);
  }
  const pushed = git(root, "push", "-q", "origin", "HEAD");
  assert.equal(pushed.status, 0, pushed.stderr);
  assert.match(pushed.stderr, /the project's own guidelines do not name a push/);
});

test("@spec s-b6qdtghnyha3fhk the pre-push hook runs no test where the project's own guidelines do not name a push as the moment at which the tests run, or only a draft rule names it, and names the reason", () => {
  const root = pushing(false);
  testCommand(root, 'node -e "process.exit(1)"');
  approveSpecification(root);
  git(root, "add", "-A");
  assert.equal(commit(root, "Approved, its rule on the tests a draft").status, 0);
  const draftRule = git(root, "push", "-q", "origin", "HEAD:refs/heads/draft-rule");
  assert.equal(draftRule.status, 0, draftRule.stderr);
  assert.match(draftRule.stderr, /refs\/heads\/draft-rule: .*guidelines do not name a push/);
  assert.doesNotMatch(draftRule.stderr, /refs\/heads\/draft-rule: .*specification is a draft/);
  const path = join(root, "specs", "_guidelines", "project.json");
  const data = JSON.parse(readFileSync(path, "utf8"));
  data.nodes[0].children.find((n: { sid: string }) => n.sid === sid("tests run")).list.members = ["commit"];
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
  sheriff(root, "reindex");
  sheriff(root, "approve", sid("tests run"));
  git(root, "add", "-A");
  assert.equal(commit(root, "Tests at a commit").status, 0);
  const noPush = git(root, "push", "-q", "origin", "HEAD:refs/heads/no-push");
  assert.equal(noPush.status, 0, noPush.stderr);
  assert.match(noPush.stderr, /refs\/heads\/no-push: .*guidelines do not name a push/);
});

/** Changes the project's own rule on when the tests run, and reindexes. */
function changeTestsRule(root: string, change: (rule: any) => void): void {
  const path = join(root, "specs", "_guidelines", "project.json");
  const data = JSON.parse(readFileSync(path, "utf8"));
  change(data.nodes[0].children.find((n: { sid: string }) => n.sid === sid("tests run")));
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
  sheriff(root, "reindex");
}

test("@spec s-epaw9sgyaajzn8g on a push, the tests run only while the specification is approved and the project's own guidelines name a push as the moment at which the tests run", () => {
  const root = pushing();
  testCommand(root, FAILING);
  const push = (message: string) => {
    git(root, "add", "-A");
    const run = commit(root, message);
    assert.equal(run.status, 0, run.stdout + run.stderr);
    return git(root, "push", "-q", "origin", "HEAD");
  };
  const named = git(root, "push", "-q", "origin", "HEAD");
  assert.notEqual(named.status, 0);
  assert.match(named.stderr, /the tests ran/);
  changeTestsRule(root, (rule) => (rule.list.members = ["commit"]));
  sheriff(root, "approve", sid("tests run"));
  const notNamed = push("Tests at a commit");
  assert.equal(notNamed.status, 0, notNamed.stderr);
  assert.doesNotMatch(notNamed.stderr, /the tests ran/);
  changeTestsRule(root, (rule) => (rule.list.members = ["push"]));
  sheriff(root, "approve", sid("tests run"));
  approveSpecification(root, { withdraw: true });
  const draft = push("A draft again");
  assert.equal(draft.status, 0, draft.stderr);
  assert.doesNotMatch(draft.stderr, /the tests ran/);
});

/**
 * Gives the project at `root` a check and a generator of its own, each with tests, and a test command that runs these tests and those of the
 * system's code. Returns the names of the test files in the order in which they run, and a function that commits these files and pushes the
 * commit. The function says whether the push succeeded and which test files ran. The tests in the file that `failing` names fail.
 */
function withOwnTests(root: string) {
  withGenerator(root);
  const guidelines = join(root, "specs", "_guidelines", "project.json");
  const data = JSON.parse(readFileSync(guidelines, "utf8"));
  data.nodes[0].children.push(node("our checks", {
    refs: [{ type: "refines", to: "s-2fau85dfyyeq66m" }],
    list: { of: "the project's own checks", property: "name", members: [{ name: "limits" }] },
  }));
  writeFileSync(guidelines, JSON.stringify(data, null, 2) + "\n");
  put(root, "check.mjs", "process.stdin.resume();\n");
  const path = join(root, "sheriff.config.json");
  const settings = JSON.parse(readFileSync(path, "utf8"));
  settings.checks = [{ rule: sid("our checks"), name: "limits", command: "node check.mjs", code: ["check.mjs"], tests: ["check.test.mjs"] }];
  settings.generators[0].tests = ["gen.test.mjs"];
  const tests = ["test/open.test.mjs", "check.test.mjs", "gen.test.mjs"];
  settings.testCommand = `node ${tests[0]} && node ${tests[1]} && node ${tests[2]}`;
  writeFileSync(path, JSON.stringify(settings, null, 2) + "\n");
  sheriff(root, "reindex");
  sheriff(root, "approve", sid("our checks"));
  const log = slashed(join(mkdtempSync(join(tmpdir(), "sheriff-tests-")), "log"));
  const push = (failing?: string) => {
    rmSync(log, { force: true });
    for (const test of tests) put(root, test, `import { appendFileSync } from "node:fs";\nappendFileSync("${log}", "${test}\\n");\nprocess.exit(${test === failing ? 1 : 0});\n`);
    git(root, "add", "-A");
    // The hooks for the commit are bypassed, since only the push is tested here.
    assert.equal(git(root, "commit", "-qnm", `Tests, failing: ${failing}`).status, 0);
    const passed = git(root, "push", "-q", "origin", "HEAD").status === 0;
    return { passed, ran: existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean) : [] };
  };
  return { tests, push };
}

test("@spec s-epaw9sgyaajzn8g a push runs the tests of the system's code, of the project's own checks and of its own generators", () => {
  const { tests, push } = withOwnTests(pushing());
  assert.deepEqual(push().ran, tests);
});

test("@spec s-b6qdtghnyha3fhk the pre-push hook refuses a push where a test of the system's code, of one of the project's own checks or of one of its own generators fails", () => {
  const { tests, push } = withOwnTests(pushing());
  for (const test of tests) assert.equal(push(test).passed, false, test);
  assert.equal(push().passed, true);
});

test("@spec s-epaw9sgyaajzn8g a commit is refused where one of the project's own tools changes the commit message, which git does not pass to any hook on a push", () => {
  const root = hooked();
  assert.equal(commit(root, "Set up").status, 0);
  put(root, ".githooks/commit-msg.d/10-own.sh", '#!/bin/sh\necho "A line of our own" >> "$1"\n');
  git(root, "add", ".githooks");
  const run = commit(root, "A tool of our own");
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /10-own\.sh changed the commit's message/);
});

test("@spec s-epaw9sgyaajzn8g a push is refused where one of the project's own tools changes what is staged or the working tree, apart from the files that git ignores", () => {
  const root = pushing(false);
  mkdirSync(join(root, ".githooks", "pre-push.d"));
  const pushWith = (script: string) => {
    writeFileSync(join(root, ".githooks", "pre-push.d", "10-own.sh"), `#!/bin/sh\n${script}\n`);
    git(root, "add", ".githooks");
    const run = commit(root, "A tool of our own");
    assert.equal(run.status, 0, run.stdout + run.stderr);
    return git(root, "push", "-q", "origin", "HEAD");
  };
  const ignored = pushWith("mkdir -p build && echo ran > build/ran.txt");
  assert.equal(ignored.status, 0, ignored.stderr);
  const wrote = pushWith("echo stray > stray.out");
  assert.notEqual(wrote.status, 0);
  assert.match(wrote.stderr, /10-own\.sh.*changed files of the working tree: stray\.out/);
  rmSync(join(root, "stray.out"));
  const staged = pushWith("echo extra > extra.txt && git add extra.txt");
  assert.notEqual(staged.status, 0);
  assert.match(staged.stderr, /10-own\.sh.*changed what is staged/);
});

test("@spec s-b6qdtghnyha3fhk the pre-push hook runs the tests where a push sends only an annotated tag that points to a commit for which they run", () => {
  const root = pushing();
  testCommand(root, FAILING);
  assert.equal(git(root, "tag", "-a", "v1", "-m", "Version 1").status, 0);
  const pushed = git(root, "push", "-q", "origin", "v1");
  assert.notEqual(pushed.status, 0);
  assert.match(pushed.stderr, /the tests ran/);
});

test("@spec s-b6qdtghnyha3fhk the pre-push hook runs no test where the commit that a pushed ref points to leaves the specification a draft, although an approved rule of the project's own guidelines names a push as the moment at which the tests run", () => {
  const root = pushing();
  testCommand(root, FAILING);
  approveSpecification(root, { withdraw: true });
  git(root, "add", "-A");
  const withdrawn = commit(root, "A draft again");
  assert.equal(withdrawn.status, 0, withdrawn.stdout + withdrawn.stderr);
  const pushed = git(root, "push", "-q", "origin", "HEAD:refs/heads/work");
  assert.equal(pushed.status, 0, pushed.stderr);
  assert.match(pushed.stderr, /refs\/heads\/work: the specification is a draft$/m);
});

test("@spec s-b6qdtghnyha3fhk the pre-push hook runs no test where the only approved rule of project.json whose list contains push has no refines link to the rule on when the tests must pass", () => {
  const root = pushing(false);
  testCommand(root, FAILING);
  approveSpecification(root);
  let linkedTo = "";
  changeTestsRule(root, (rule) => {
    linkedTo = rule.refs.find((r: any) => r.type === "refines").to;
    rule.refs = rule.refs.map((r: any) => (r.type === "refines" ? { ...r, to: FIXTURES_RULE } : r));
  });
  sheriff(root, "approve", sid("tests run"));
  git(root, "add", "-A");
  const approved = commit(root, "Approved, its rule on the tests linked elsewhere");
  assert.equal(approved.status, 0, approved.stdout + approved.stderr);
  const push = () => git(root, "push", "-q", "origin", "HEAD:refs/heads/work");
  const pushed = push();
  assert.equal(pushed.status, 0, pushed.stderr);
  assert.match(pushed.stderr, /refs\/heads\/work: the project's own guidelines do not name a push/);
  // The rule is linked to the right rule after its approval. The approval does not cover that link, so the link does not count.
  changeTestsRule(root, (rule) => {
    rule.refs = rule.refs.map((r: any) => (r.type === "refines" ? { ...r, to: linkedTo } : r));
  });
  git(root, "add", "-A");
  const relinked = commit(root, "Linked after the approval");
  assert.equal(relinked.status, 0, relinked.stdout + relinked.stderr);
  const after = push();
  assert.equal(after.status, 0, after.stderr);
  assert.match(after.stderr, /refs\/heads\/work: the project's own guidelines do not name a push/);
});

test("@spec s-b6qdtghnyha3fhk the pre-push hook reads, in its last approved wording, a rule of project.json that is a draft again", () => {
  const root = pushing();
  testCommand(root, FAILING);
  changeTestsRule(root, (rule) => {
    rule.list.members = ["commit"];
    rule.status = "draft";
  });
  git(root, "add", "-A");
  const redrafted = commit(root, "The rule on the tests, a draft again");
  assert.equal(redrafted.status, 0, redrafted.stdout + redrafted.stderr);
  const pushed = git(root, "push", "-q", "origin", "HEAD");
  assert.notEqual(pushed.status, 0);
  assert.match(pushed.stderr, /the tests ran/);
  // The other way round: the approved wording lists only a commit, and the draft lists a push.
  sheriff(root, "approve", sid("tests run"));
  git(root, "add", "-A");
  assert.equal(commit(root, "The rule on the tests, approved without a push").status, 0);
  changeTestsRule(root, (rule) => {
    rule.list.members = ["push"];
    rule.status = "draft";
  });
  git(root, "add", "-A");
  assert.equal(commit(root, "A push, in a draft").status, 0);
  const drafted = git(root, "push", "-q", "origin", "HEAD");
  assert.equal(drafted.status, 0, drafted.stderr);
  assert.match(drafted.stderr, /the project's own guidelines do not name a push/);
});

test("@spec s-b6qdtghnyha3fhk the pre-push hook reads the project's own guidelines as of the commit that a pushed ref points to, even where another commit is checked out", () => {
  const root = pushing();
  testCommand(root, FAILING);
  const moments = (members: string[], message: string) => {
    changeTestsRule(root, (rule) => {
      rule.list.members = members;
      rule.status = "draft";
    });
    sheriff(root, "approve", sid("tests run"));
    git(root, "add", "-A");
    const run = commit(root, message);
    assert.equal(run.status, 0, run.stdout + run.stderr);
  };
  git(root, "branch", "at-a-push");
  moments(["commit"], "The tests run at a commit");
  git(root, "branch", "at-a-commit");
  // The tests must run for the pushed commit. The hook refuses the push before it runs them, since another commit is checked out.
  const refused = git(root, "push", "-q", "origin", "at-a-push");
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /the tests run in the working tree and it differs from what the push sends/);
  moments(["push"], "The tests run at a push again");
  const pushed = git(root, "push", "-q", "origin", "at-a-commit");
  assert.equal(pushed.status, 0, pushed.stderr);
  assert.match(pushed.stderr, /refs\/heads\/at-a-commit: the project's own guidelines do not name a push/);
});

test("@spec s-b6qdtghnyha3fhk the pre-push hook runs the tests where only one of the pushed refs points to a commit for which they run", () => {
  const root = pushing();
  testCommand(root, FAILING);
  const main = git(root, "rev-parse", "--abbrev-ref", "HEAD").stdout.trim();
  git(root, "checkout", "-qb", "drafted");
  approveSpecification(root, { withdraw: true });
  git(root, "add", "-A");
  assert.equal(commit(root, "A draft").status, 0);
  git(root, "checkout", "-q", main);
  // The ref whose commit is a draft comes first in one push and last in the other.
  for (const refs of [["drafted:refs/heads/a", "HEAD:refs/heads/b"], ["HEAD:refs/heads/a", "drafted:refs/heads/b"]]) {
    const pushed = git(root, "push", "-q", "origin", ...refs);
    assert.notEqual(pushed.status, 0, refs.join(" "));
    assert.match(pushed.stderr, /the tests ran/);
  }
});

test("@spec s-b6qdtghnyha3fhk the pre-push hook accepts a push for which no test has to run, although the settings name no testCommand", () => {
  const root = pushing(false);
  testCommand(root);
  const pushed = git(root, "push", "-q", "origin", "HEAD:refs/heads/work");
  assert.equal(pushed.status, 0, pushed.stderr);
  assert.match(pushed.stderr, /no test ran/);
  assert.doesNotMatch(pushed.stderr, /testCommand/);
});

test("@spec s-b6qdtghnyha3fhk the pre-push hook runs the tests where the list in the project's own rule on when the tests run contains an object, and the property of that object that the list names has the value push", () => {
  const root = pushing();
  testCommand(root, FAILING);
  changeTestsRule(root, (rule) => {
    rule.list = { ...rule.list, property: "moment", members: [{ moment: "push", where: "on the developer's machine" }] };
    rule.status = "draft";
  });
  sheriff(root, "approve", sid("tests run"));
  git(root, "add", "-A");
  const approved = commit(root, "The moments, as objects");
  assert.equal(approved.status, 0, approved.stdout + approved.stderr);
  const pushed = git(root, "push", "-q", "origin", "HEAD");
  assert.notEqual(pushed.status, 0);
  assert.match(pushed.stderr, /the tests ran/);
});

test("@spec s-b6qdtghnyha3fhk the pre-push hook names, for each ref that a push creates or updates, the reason why no test ran for it", () => {
  const root = pushing(false);
  testCommand(root, 'node -e "process.exit(1)"');
  git(root, "branch", "drafted");
  approveSpecification(root);
  git(root, "add", "-A");
  assert.equal(commit(root, "Approved").status, 0);
  const pushed = git(root, "push", "-q", "origin", "drafted", "HEAD:refs/heads/approved");
  assert.equal(pushed.status, 0, pushed.stderr);
  assert.match(pushed.stderr, /refs\/heads\/drafted: the specification is a draft, and the project's own guidelines do not name a push/);
  assert.match(pushed.stderr, /refs\/heads\/approved: the project's own guidelines do not name a push/);
});

test("@spec s-n4m5zvh96yb299p runs the project's own tools for a hook, names a file in their folder that it does not run, and fails where one of the tools fails, changes what is staged or changes a file of the working tree", () => {
  const root = hooked();
  const setUp = commit(root, "Set up");
  assert.equal(setUp.status, 0, setUp.stdout + setUp.stderr);
  const steps = join(root, ".githooks", "pre-commit.d");
  mkdirSync(steps);
  writeFileSync(join(steps, "10-ok.sh"), "#!/bin/sh\nmkdir -p md-version && echo ran > md-version/ran.txt\n");
  writeFileSync(join(steps, "20-notes.txt"), "what these tools are for\n");
  put(root, "docs/a.md", "A note.\n");
  git(root, "add", "docs/a.md");
  const ok = commit(root, "Docs: a note");
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.match(ok.stdout + ok.stderr, /20-notes\.txt.*not run/);
  assert.equal(readFileSync(join(root, "md-version", "ran.txt"), "utf8").trim(), "ran");
  writeFileSync(join(steps, "30-scan.sh"), "#!/bin/sh\necho an internal name found >&2\nexit 1\n");
  put(root, "docs/b.md", "B note.\n");
  git(root, "add", "docs/b.md");
  const failed = commit(root, "Docs: b note");
  assert.notEqual(failed.status, 0);
  assert.match(failed.stdout + failed.stderr, /an internal name found/);
  assert.match(failed.stdout + failed.stderr, /30-scan\.sh/);
  rmSync(join(steps, "30-scan.sh"));
  writeFileSync(join(steps, "30-stage.sh"), "#!/bin/sh\necho extra > extra.txt\ngit add extra.txt\n");
  const staged = commit(root, "Docs: b note");
  assert.notEqual(staged.status, 0);
  assert.match(staged.stdout + staged.stderr, /30-stage\.sh.*changed what is staged/);
  git(root, "rm", "-q", "--cached", "extra.txt");
  rmSync(join(root, "extra.txt"));
  rmSync(join(steps, "30-stage.sh"));
  writeFileSync(join(steps, "40-write.sh"), "#!/bin/sh\necho stray > stray.out\n");
  const written = commit(root, "Docs: b note");
  assert.notEqual(written.status, 0);
  assert.match(written.stdout + written.stderr, /40-write\.sh.*changed files of the working tree: stray\.out/);
});

test("@spec s-n4m5zvh96yb299p runs first, in the order in which they are listed, the tools that the project's own guidelines list as rewriting files, which may change what is staged, and names a listed path at which no tool is found", () => {
  const root = hooked();
  const specPath = join(root, "specs", "_guidelines", "spec.json");
  const base = JSON.parse(readFileSync(specPath, "utf8"));
  base.nodes[0].children.push({ ...node("the order of tools and checks"), sid: ORDER_RULE });
  writeFileSync(specPath, JSON.stringify(base, null, 2) + "\n");
  const projectPath = join(root, "specs", "_guidelines", "project.json");
  const own = JSON.parse(readFileSync(projectPath, "utf8"));
  own.nodes[0].children.push(node("our rewriters", { refs: [{ type: "refines", to: ORDER_RULE }], list: { of: "the tools that rewrite files", members: ["pre-commit.d/50-format.sh", "pre-commit.d/60-missing.sh"] } }));
  writeFileSync(projectPath, JSON.stringify(own, null, 2) + "\n");
  sheriff(root, "reindex");
  sheriff(root, "approve", ORDER_RULE, sid("our rewriters"));
  const steps = join(root, ".githooks", "pre-commit.d");
  mkdirSync(steps);
  writeFileSync(join(steps, "10-ok.sh"), "#!/bin/sh\nmkdir -p md-version && echo ok >> md-version/order.txt\n");
  writeFileSync(join(steps, "50-format.sh"), "#!/bin/sh\nmkdir -p md-version && echo format >> md-version/order.txt\nif [ -f docs/a.md ]; then printf 'Formatted.\\n' > docs/a.md && git add docs/a.md; fi\n");
  git(root, "add", "-A");
  const setUp = commit(root, "Set up, with a tool that formats");
  assert.equal(setUp.status, 0, setUp.stdout + setUp.stderr);
  rmSync(join(root, "md-version", "order.txt"), { force: true });
  put(root, "docs/a.md", "A note.\n");
  git(root, "add", "docs/a.md");
  const run = commit(root, "Docs: a note");
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.deepEqual(readFileSync(join(root, "md-version", "order.txt"), "utf8").trim().split(/\r?\n/), ["format", "ok"]);
  assert.equal(git(root, "show", "HEAD:docs/a.md").stdout, "Formatted.\n");
  assert.match(run.stdout + run.stderr, /pre-commit\.d\/60-missing\.sh.*nothing runs/);
});

test("@spec s-hcmpjmwtgfwzncu the agent's hook after an edit runs the checks only where something changed since they last ran", () => {
  const root = hooked();
  const afterEdit = () => pluginHook("after-edit", machine, root);
  assert.equal(handed(afterEdit()), "");
  put(root, "src/open.ts", OPEN + "export function close() {}\n");
  assert.match(handed(afterEdit()), /close carries no SpecTag/);
  const unchanged = afterEdit();
  assert.equal(unchanged.status, 0, unchanged.stderr);
  assert.equal(unchanged.stdout + unchanged.stderr, "");
  put(root, "src/open.ts", OPEN + "export function close() { return 1; }\n");
  assert.match(handed(afterEdit()), /close carries no SpecTag/);
});

test("@spec s-hcmpjmwtgfwzncu the agent's hook after an edit records what it checked where the working tree holds a git repository of its own that git does not track", () => {
  const root = hooked();
  // A repository nested in the working tree, which git lists as one untracked folder.
  mkdirSync(join(root, "nested"));
  git(join(root, "nested"), "init", "-q");
  writeFileSync(join(root, "nested", "notes.txt"), "notes\n");
  const afterEdit = () => pluginHook("after-edit", machine, root);
  put(root, "src/open.ts", OPEN + "export function close() {}\n");
  assert.match(handed(afterEdit()), /close carries no SpecTag/);
  const unchanged = afterEdit();
  assert.equal(unchanged.status, 0, unchanged.stderr);
  assert.equal(unchanged.stdout + unchanged.stderr, "");
});

test("@spec s-zefk589ykh37b8u the SpecSheriff tools that a hook runs in its copy of what is staged recognise the copy as the repository where the guidelines are written, including where the temporary folder is reached through a symbolic link", () => {
  const root = mkdtempSync(join(tmpdir(), "sheriff-guidelines-"));
  git(root, "init", "-q");
  writeFileSync(join(root, "a.txt"), "a\n");
  git(root, "add", "-A");
  git(root, "-c", "user.email=owner@example.org", "-c", "user.name=Owner", "commit", "-qm", "first");
  const real = mkdtempSync(join(tmpdir(), "sheriff-real-tmp-"));
  const linked = `${real}-linked`;
  try {
    symlinkSync(real, linked, "dir");
  } catch {
    return; // a machine that does not let a test create a symbolic link
  }
  // The plugin's tools are bundled, so `writesGuidelines` cannot be imported from the plugin. The node that the test
  // starts imports it from its source file.
  const recognised = `node -e "import(process.argv[1]).then((m) => console.log(m.writesGuidelines(process.cwd())))" "${new URL("../../src/spec-files.ts", import.meta.url).href}"`;
  const run = spawnSync("sh", ["-c", `. "${TOOLS}/hooks/staged.sh" && cd "$GIT_WORK_TREE" && ${recognised}`], {
    cwd: root, encoding: "utf8", env: { ...process.env, TMPDIR: linked, SPECSHERIFF_GUIDELINES_REPO: root },
  });
  assert.equal(run.stdout.trim(), "true", run.stderr);
});

test("@spec s-hcmpjmwtgfwzncu the agent's hook after an edit reports a failure of sheriff markdown and of sheriff map to the agent, and runs the checks after them", () => {
  const root = hooked();
  put(root, "specs/_guidelines/extensions/views.json", JSON.stringify({ schemaVersion: SCHEMA_VERSION, scope: "_guidelines/extensions", section: "views", nodes: [] }, null, 2) + "\n");
  const path = join(root, "sheriff.config.json");
  const settings = JSON.parse(readFileSync(path, "utf8"));
  settings.extensions = [...settings.extensions, { name: "views", chosen: true, by: "owner@example.org" }];
  writeFileSync(path, JSON.stringify(settings, null, 2) + "\n");
  git(root, "add", "-A");
  commit(root, "Views chosen");
  // Files at the paths of the export folder and the map folder, so that neither sheriff markdown nor sheriff map can write its files.
  rmSync(join(root, "md-version"), { recursive: true, force: true });
  rmSync(join(root, "specs", "_map"), { recursive: true, force: true });
  writeFileSync(join(root, "md-version"), "not a folder\n");
  writeFileSync(join(root, "specs", "_map"), "not a folder\n");
  const spec = join(root, "specs", "contracts", "c.json");
  writeFileSync(spec, readFileSync(spec, "utf8").replace(`"location": "${loc("contracts", "1")}"`, `"location": "${loc("contracts", "9")}"`));
  const run = pluginHook("after-edit", machine, root);
  assert.equal(run.status, 0, run.stderr);
  assert.match(handed(run), /sheriff markdown/);
  assert.match(handed(run), /sheriff map/);
});

test("@spec s-hcmpjmwtgfwzncu the agent's hook after an edit tells the agent about each node that the reindex made a draft", () => {
  const root = hooked();
  const path = join(root, "specs", "contracts", "c.json");
  writeFileSync(path, readFileSync(path, "utf8").replace("What open requires.", "What open requires now."));
  const run = pluginHook("after-edit", machine, root);
  assert.match(run.stdout + run.stderr, new RegExp(`made a draft: ${sid("open")}`));
});

test("@spec s-hcmpjmwtgfwzncu after an agent's edit, a file changed while the checks run is checked at the next edit, not treated as checked", () => {
  const root = hooked();
  withGenerator(root);
  // The generator runs once in the regeneration and again in the checks, counting each run in a file of its own.
  const gen = join(root, "gen.mjs");
  writeFileSync(gen, 'import { appendFileSync } from "node:fs";\nappendFileSync("count.txt", "run\\n");\n' + readFileSync(gen, "utf8"));
  const runs = () => readFileSync(join(root, "count.txt"), "utf8").split("\n").filter(Boolean).length;
  pluginHook("after-edit", machine, root);
  const first = runs();
  pluginHook("after-edit", machine, root);
  assert.ok(runs() > first, `the second edit ran no check: ${runs()} runs`);
});

test("@spec s-n4m5zvh96yb299p runs the project's own tools in git's own environment, the locale they are listed in held to the listing", () => {
  const root = hooked();
  assert.equal(commit(root, "Set up").status, 0);
  const steps = join(root, ".githooks", "pre-commit.d");
  mkdirSync(steps);
  writeFileSync(join(steps, "10-locale.sh"), '#!/bin/sh\nmkdir -p md-version && echo "${LC_ALL-unset}" > md-version/locale.txt\n');
  put(root, "docs/a.md", "A note.\n");
  git(root, "add", "docs/a.md");
  const run = commit(root, "Docs: a note");
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.equal(readFileSync(join(root, "md-version", "locale.txt"), "utf8").trim(), machine.env.LC_ALL ?? "unset");
});

test("@spec s-npnmwyt6s3gypwe the pre-commit hook waits until the check for a key written more than once and the validation against the schema have passed before it runs the project's own checks, sheriff binding and sheriff citations", () => {
  const root = hooked();
  const log = logFile();
  put(root, "docs/a.md", `Cites §${sid("no such node")}, which no node has.\n`);
  withOwnCheck(root, log);
  put(root, "src/open.ts", OPEN + "export function close() {}\n");
  const path = join(root, "specs", "contracts", "c.json");
  const text = readFileSync(path, "utf8");
  const run = (staged: string) => {
    writeFileSync(path, staged);
    git(root, "add", "-A");
    rmSync(log, { force: true });
    const hook = git(root, "hook", "run", "pre-commit");
    const said = hook.stdout + hook.stderr;
    assert.notEqual(hook.status, 0, said);
    return { said, check: logged(log).length > 0, binding: /close carries no SpecTag/.test(said), citations: said.includes(`${sid("no such node")} names no node`) };
  };
  const twice = run(text.replace('"status": ', '"status": "draft",\n      "status": '));
  assert.equal(twice.said.match(/is written 2 times in one object/g)?.length, 1, twice.said);
  assert.deepEqual([twice.check, twice.binding, twice.citations], [false, false, false], twice.said);
  const invalid = run(text.replace('"status": ', '"colour": "red",\n      "status": '));
  assert.match(invalid.said, /colour/);
  assert.deepEqual([invalid.check, invalid.binding, invalid.citations], [false, false, false], invalid.said);
  const valid = run(text.replace(`"location": "${loc("contracts", "1")}"`, `"location": "${loc("contracts", "9")}"`));
  assert.deepEqual([valid.check, valid.binding, valid.citations], [true, true, true], valid.said);
  const order = [/contracts\/9 differs from the location computed for it/, /close carries no SpecTag/, /docs\/a\.md:1: /].map((problem) => valid.said.search(problem));
  assert.ok(order[0]! >= 0 && order[0]! < order[1]! && order[1]! < order[2]!, `sheriff validate, sheriff binding and then sheriff citations:\n${valid.said}`);
});

test("@spec s-hcmpjmwtgfwzncu after an agent's edit to the code of a project's own generator alone, the hook writes the types and writes neither the export nor the map", () => {
  const root = hooked();
  withGenerator(root);
  // The file that the generator writes is written, and bound to its node, before the hook first runs, so that the edit below is the only change the hook sees.
  sheriff(root, "types");
  sheriff(root, "reindex");
  put(root, "specs/_guidelines/extensions/views.json", JSON.stringify({ schemaVersion: SCHEMA_VERSION, scope: "_guidelines/extensions", section: "views", nodes: [] }, null, 2) + "\n");
  const settings = join(root, "sheriff.config.json");
  writeFileSync(settings, JSON.stringify({ ...JSON.parse(readFileSync(settings, "utf8")), extensions: [{ name: "views", chosen: true, by: "owner@example.org" }] }, null, 2) + "\n");
  pluginHook("after-edit", machine, root);
  assert.ok(existsSync(join(root, "md-version")), "the export is written on the first run");
  rmSync(join(root, "md-version"), { recursive: true, force: true });
  rmSync(join(root, "specs", "_map"), { recursive: true, force: true });
  const generator = join(root, "gen.mjs");
  writeFileSync(generator, readFileSync(generator, "utf8").replace('open.title + "\\n"', 'open.title + "!\\n"'));
  pluginHook("after-edit", machine, root);
  assert.match(readFileSync(join(root, "gen", "titles.txt"), "utf8"), /open!/);
  assert.ok(!existsSync(join(root, "md-version")), "no export");
  assert.ok(!existsSync(join(root, "specs", "_map")), "no map");
});

test("@spec s-hcmpjmwtgfwzncu after an agent's edit to code alone, the hook reindexes and runs the checks, and writes neither the types nor the export", () => {
  const root = hooked();
  assert.equal(commit(root, "Set up").status, 0);
  pluginHook("after-edit", machine, root);
  put(root, "src/more.ts", `/** @spec ${sid("open")} */\nexport function more() {\n  return 2;\n}\n`);
  pluginHook("after-edit", machine, root);
  const data = JSON.parse(readFileSync(join(root, "specs", "contracts", "c.json"), "utf8"));
  const open = data.nodes[0].children.find((n: { sid: string }) => n.sid === sid("open"));
  assert.ok(open.meta.code.some((c: { file: string }) => c.file === "src/more.ts"), JSON.stringify(open.meta.code));
  assert.ok(!existsSync(join(root, "md-version")), "no export where the Views extension is not chosen");
});

/** A project that has chosen the Views extension, in a git repository, with the settings `settings` added. */
function viewsProject(settings: Record<string, unknown> = {}): string {
  const root = repo({
    "sheriff.config.json": { code: [], tests: [], extensions: [{ name: "views", chosen: true, by: OWNER }], ...settings },
    "specs/_guidelines/spec.json": file("_guidelines", "spec", node("base", { kind: "section", text: "The base.", children: [node("base rule")] })),
  });
  reindex(root);
  git(root, "init", "-q");
  return root;
}

/** Ends the `sheriff view` process that serves the project, which runs for as long as the test's own processes run. */
function endViewer(root: string): void {
  const server = readServer(recordsDir(root));
  if (server?.pid) {
    try {
      process.kill(server.pid);
    } catch {
      // The process has already exited.
    }
  }
}

test("@spec s-8hp4kz9xthqc6u8 where viewerAutostart is true, the agent's hook that runs when a session starts runs sheriff view and gives the agent the web page's address", () => {
  const root = viewsProject({ viewerAutostart: true });
  try {
    const run = pluginHook("session-start", machine, root);
    assert.equal(run.status, 0, run.stderr);
    const address = /SpecSheriff: the viewer of the specification: (http:\/\/127\.0\.0\.1:\d+\/)/.exec(run.stdout);
    assert.ok(address, run.stdout);
    assert.equal(`http://127.0.0.1:${readServer(recordsDir(root))?.port}/`, address[1]);
  } finally {
    endViewer(root);
  }
});

test("@spec s-8hp4kz9xthqc6u8 where viewerAutostart is true, the agent's hook that runs when a session starts runs sheriff view in a project that has chosen only the Domains extension, and does nothing for sheriff view in a project that has chosen neither the Views nor the Domains extension", () => {
  const domains = viewsProject({ viewerAutostart: true, extensions: [{ name: "domains", chosen: true, by: OWNER }] });
  try {
    const run = pluginHook("session-start", machine, domains);
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /SpecSheriff: the viewer of the specification: http:\/\/127\.0\.0\.1:\d+\//);
  } finally {
    endViewer(domains);
  }
  const neither = viewsProject({ viewerAutostart: true, extensions: [] });
  try {
    const run = pluginHook("session-start", machine, neither);
    assert.equal(run.status, 0, run.stderr);
    assert.doesNotMatch(run.stdout, /viewer/);
    assert.equal(existsSync(join(recordsDir(neither), "server")), false);
  } finally {
    endViewer(neither);
  }
  // An owner can withdraw the choice of the extension while the sheriff view process is still running.
  for (const viewerAutostart of [true, false]) {
    const withdrawn = viewsProject({ viewerAutostart, extensions: [{ name: "views", chosen: false, by: OWNER }] });
    const dir = serving(withdrawn);
    assert.equal(pluginHook("session-start", machine, withdrawn, JSON.stringify({ session_id: "a-session" })).status, 0);
    assert.deepEqual(records(dir), [], `viewerAutostart is ${viewerAutostart}`);
  }
});

test("@spec s-8hp4kz9xthqc6u8 where viewerAutostart is not true, the agent's hook that runs when a session starts starts no sheriff view process", () => {
  const root = viewsProject();
  const run = pluginHook("session-start", machine, root);
  assert.equal(run.status, 0, run.stderr);
  assert.doesNotMatch(run.stdout, /viewer of the specification/);
  assert.equal(existsSync(join(recordsDir(root), "server")), false);
});

/** Has the file `server` of the project at `root` identify this test's own process as the running sheriff view process, and returns the file's folder. */
function serving(root: string): string {
  const dir = recordsDir(root);
  mkdirSync(dir, { recursive: true });
  const self = processTable().get(process.pid)!;
  writeFileSync(join(dir, "server"), JSON.stringify({ port: 41996, pid: self.pid, started: self.started }));
  return dir;
}

/** The sessions listed in the records of processes in the folder `dir`. */
const sessionsIn = (dir: string): string[] =>
  readdirSync(dir).filter((name) => /^\d+$/.test(name)).flatMap((name) => JSON.parse(readFileSync(join(dir, name), "utf8")).sessions ?? []);

test("@spec s-8hp4kz9xthqc6u8 where viewerAutostart is not true and the file `server` identifies a running sheriff view process, the agent's hook that runs when a session starts records the process of the session's harness", () => {
  for (const name of ["views", "domains"]) {
    const root = viewsProject({ extensions: [{ name, chosen: true, by: OWNER }] });
    const dir = serving(root);
    const run = pluginHook("session-start", machine, root, JSON.stringify({ session_id: "a-started-session" }));
    assert.equal(run.status, 0, run.stderr);
    assert.deepEqual(sessionsIn(dir), ["a-started-session"], `the project has chosen only the extension ${name}`);
  }
});

test("@spec s-8hp4kz9xthqc6u8 the agent's hook after an edit or a shell command records the process of the session's harness regardless of the project's settings: where the choice of the Views extension has been withdrawn, and where sheriff.config.json cannot be read", () => {
  const withdrawn = viewsProject({ extensions: [{ name: "views", chosen: false, by: OWNER }] });
  const broken = viewsProject();
  writeFileSync(join(broken, "sheriff.config.json"), "{ not json\n");
  for (const root of [withdrawn, broken]) {
    const dir = serving(root);
    pluginHook("after-edit", machine, root, JSON.stringify({ session_id: "a-session" }));
    assert.deepEqual(sessionsIn(dir), ["a-session"], root === broken ? "the settings cannot be read" : "the choice has been withdrawn");
  }
});

/**
 * Has a stand-in for an agent's harness run the hook of kind `kind` through a shell in the project at `root`. Returns the
 * stand-in's process ID and the time at which it started. The path of the stand-in's script ends with `script`. Without `script`, nothing in the stand-in's name, path
 * or command line says which harness it stands in for.
 */
function hookFromHarness(kind: string, root: string, script = "harness.mjs"): { pid: number; started: string } {
  const harness = join(mkdtempSync(join(tmpdir(), "sheriff-harness-")), ...script.split("/"));
  mkdirSync(dirname(harness), { recursive: true });
  writeFileSync(harness, [
    'import { spawnSync } from "node:child_process";',
    `import { processTable } from ${JSON.stringify(pathToFileURL(join(TOOLS, "dist", "viewer-life.js")).href)};`,
    'spawnSync("sh", ["-c", process.env.HOOK_COMMAND], { input: JSON.stringify({ session_id: "a-session" }) });',
    "console.log(JSON.stringify({ pid: process.pid, started: processTable().get(process.pid).started }));",
    "",
  ].join("\n"));
  const env = { ...current(machine.env), CLAUDE_PLUGIN_ROOT: PLUGIN, CLAUDE_PLUGIN_DATA: machine.data, CLAUDE_PROJECT_DIR: slashed(root), HOOK_COMMAND: hookCommand(kind) };
  const run = spawnSync(process.execPath, [harness], { cwd: root, encoding: "utf8", env });
  assert.equal(run.status, 0, run.stderr);
  return JSON.parse(run.stdout);
}

test("@spec s-8hp4kz9xthqc6u8 the process that the agent's hooks record when a session starts, and after an edit or a shell command, is the process of the session's harness", () => {
  for (const kind of ["session-start", "after-edit"]) {
    const root = viewsProject();
    const dir = serving(root);
    const { pid } = hookFromHarness(kind, root);
    assert.deepEqual(records(dir).map((r) => ({ pid: r.pid, sessions: r.sessions })), [{ pid, sessions: ["a-session"] }], kind);
  }
});

test("@spec s-8hp4kz9xthqc6u8 in Antigravity, which names the session in the field conversationId and the project in the field cwd, the agent's hooks record the process of the session's harness when a session starts, and after an edit or a shell command", () => {
  for (const kind of ["session-start", "after-edit"]) {
    const root = viewsProject();
    const dir = serving(root);
    const run = antigravityHook(kind, machine.env, machine.data, JSON.stringify({ conversationId: "a-session", cwd: root, result: "" }));
    assert.equal(run.status, 0, run.stderr);
    assert.deepEqual(sessionsIn(dir), ["a-session"], kind);
  }
});

test("@spec s-wyy7j3cmte47wag in a session of Claude Code or of Codex CLI, the agent's hooks record the process of that harness, with its start time, the release of the SpecSheriff tools and the path to their dist/cli.js", () => {
  const { version } = JSON.parse(readFileSync(`${TOOLS}/package.json`, "utf8"));
  for (const script of ["@anthropic-ai/claude-code/cli.mjs", "@openai/codex/bin/codex.mjs"]) {
    for (const kind of ["session-start", "after-edit"]) {
      const root = viewsProject();
      const dir = serving(root);
      const harness = hookFromHarness(kind, root, script);
      const recorded = records(dir).map(({ sessions, ...rest }) => ({ ...rest, cli: slashed(rest.cli) }));
      assert.deepEqual(recorded, [{ ...harness, release: version, cli: `${TOOLS}/dist/cli.js` }], `${script}, ${kind}`);
    }
  }
});

test("@spec s-wyy7j3cmte47wag where the agent's hook that runs at the start of a session runs sheriff view, the recorded process is the process of the session's harness", () => {
  const root = viewsProject({ viewerAutostart: true });
  try {
    const { pid } = hookFromHarness("session-start", root);
    assert.deepEqual(records(recordsDir(root)).map((r) => r.pid), [pid]);
  } finally {
    endViewer(root);
  }
});

test("@spec s-8hp4kz9xthqc6u8 where the file `server` is missing or identifies a process that is no longer running, neither the agent's hook that runs when a session starts nor the one that runs after an edit or a shell command records the process of the session's harness", () => {
  // The operating system can give the ID of a process that has ended to another process, here to the one that runs this test.
  for (const server of [null, { port: 41996, pid: process.pid, started: "2020-01-01T00:00:00.0000000Z" }]) {
    for (const kind of ["session-start", "after-edit"]) {
      const root = viewsProject();
      const dir = recordsDir(root);
      mkdirSync(dir, { recursive: true });
      if (server) writeFileSync(join(dir, "server"), JSON.stringify(server));
      pluginHook(kind, machine, root, JSON.stringify({ session_id: "a-session" }));
      assert.deepEqual(readdirSync(dir).filter((name) => /^\d+$/.test(name)), [], `${kind}, ${server ? "a process that has ended" : "no file server"}`);
    }
  }
});

test("@spec s-8hp4kz9xthqc6u8 where viewerAutostart is true and sheriff view refuses to run, the agent's hook that runs when a session starts gives the agent the refusal message", () => {
  const root = viewsProject({ viewerAutostart: true });
  const path = join(root, "specs", "_guidelines", "spec.json");
  writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, "utf8")), schemaVersion: SCHEMA_VERSION + 1 }, null, 2) + "\n");
  try {
    const run = pluginHook("session-start", machine, root);
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /sheriff view refused to start the viewer: .*a later release of the SpecSheriff tools wrote/);
  } finally {
    endViewer(root);
  }
});

test("@spec s-8hp4kz9xthqc6u8 the agent's hook after an edit or a shell command records the process of the session's harness even in a run in which it runs none of the SpecSheriff tools", () => {
  const root = hooked();
  const settings = join(root, "sheriff.config.json");
  writeFileSync(settings, JSON.stringify({ ...JSON.parse(readFileSync(settings, "utf8")), extensions: [{ name: "views", chosen: true, by: OWNER }] }, null, 2) + "\n");
  put(root, "specs/_guidelines/extensions/views.json", JSON.stringify({ schemaVersion: SCHEMA_VERSION, scope: "_guidelines/extensions", section: "views", nodes: [] }, null, 2) + "\n");
  assert.equal(handed(pluginHook("after-edit", machine, root)), "", "the checks find nothing in the first run");
  assert.ok(existsSync(join(root, "md-version")), "the first run writes the export");
  rmSync(join(root, "md-version"), { recursive: true });
  const dir = serving(root);
  pluginHook("after-edit", machine, root, JSON.stringify({ session_id: "a-quiet-session" }));
  assert.ok(!existsSync(join(root, "md-version")), "the second run runs none of the tools, so it writes no export");
  assert.ok(sessionsIn(dir).includes("a-quiet-session"), JSON.stringify(sessionsIn(dir)));
});

test("@spec s-8hp4kz9xthqc6u8 the agent's hook after an edit or a shell command records the process of the session's harness where the file `server` names a running sheriff view process, regardless of what the checks that it runs afterwards find", () => {
  const root = viewsProject();
  const dir = serving(root);
  // The checks refuse this project, which names no owner; the session is recorded before they run.
  pluginHook("after-edit", machine, root, JSON.stringify({ session_id: "a-session" }));
  assert.ok(sessionsIn(dir).includes("a-session"), JSON.stringify(sessionsIn(dir)));
});

test("@spec s-477gtdrkw34dzxw the pre-commit hook places the files that git ignores outside specs/ in its copies of what is staged, so that a project's generator finds a library installed for the project", () => {
  const root = hooked();
  withGenerator(root);
  withLibrary(root);
  sheriff(root, "types");
  sheriff(root, "reindex");
  git(root, "add", "-A");
  const run = commit(root, "Set up, with a generator that imports a library installed for the project");
  const said = run.stdout + run.stderr;
  // The fixture's guidelines lack the rule that the generator's rule refines, so only what concerns the generator is judged here.
  assert.doesNotMatch(said, /generator "titles"|marks/, said);
  assert.match(readFileSync(join(root, "gen", "titles.txt"), "utf8"), /open!/);
});

test("@spec s-477gtdrkw34dzxw the pre-commit and commit-msg hooks leave the files under specs/ that git ignores out of their copies of what is staged, so the checks do not read those files", () => {
  const root = hooked();
  assert.equal(commit(root, "Set up").status, 0);
  writeFileSync(join(root, ".gitignore"), readFileSync(join(root, ".gitignore"), "utf8") + "specs/contracts/scratch.json\n");
  // The file's name and place are those of a file of the specification, and the checks refuse it where they read it.
  put(root, "specs/contracts/scratch.json", "{ not json\n");
  assert.match(sheriff(root, "validate").stderr + sheriff(root, "validate").stdout, /scratch\.json/);
  put(root, "docs/a.md", "A note.\n");
  git(root, "add", "-A");
  const run = commit(root, "Docs: a note");
  assert.doesNotMatch(run.stdout + run.stderr, /scratch\.json/);
  assert.equal(run.status, 0, run.stdout + run.stderr);
});

test("@spec s-hcmpjmwtgfwzncu the agent's hook after an edit hands the agent what a project's own generator writes to its standard error, even where sheriff types refuses nothing", () => {
  const root = hooked();
  withGenerator(root);
  const gen = join(root, "gen.mjs");
  writeFileSync(gen, 'process.stderr.write("the first line\\n");\n' + readFileSync(gen, "utf8"));
  const run = pluginHook("after-edit", machine, root);
  assert.equal(run.status, 0, run.stderr);
  assert.match(handed(run), /^titles: the first line$/m);
  assert.ok(existsSync(join(root, "gen", "titles.txt")), "sheriff types still writes the generator's file");
});
