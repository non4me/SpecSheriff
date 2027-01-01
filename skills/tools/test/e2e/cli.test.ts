import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { LEVELS_RULE } from "../../src/model.ts";
import { reindex } from "../../src/reindex.ts";
import { readServer, recordsDir } from "../../src/viewer-life.ts";
import { cite, codeProject, commitAll, editSpec, git, nodeIn, OPEN, OPEN_TEST, put, stepText, taskText, titlesOf, withGenerator } from "../code-project.ts";
import { fakeRunners } from "../fake-runners.ts";
import { file, freePorts, node, NONE, OWNER, repo, sid } from "../fixture.ts";
import { REPO } from "../repo.ts";

const CLI = fileURLToPath(new URL("../../src/cli.ts", import.meta.url));
const sheriff = (...args: string[]) => spawnSync(process.execPath, [CLI, ...args], { cwd: REPO, encoding: "utf8" });
const version = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")).version;

test("@spec s-f5rz6b7dhxejjts sheriff --version prints the version of the SpecSheriff tools", () => {
  const run = sheriff("--version");
  assert.equal(run.status, 0);
  assert.equal(run.stdout.trim(), version);
});

test("@spec s-f5rz6b7dhxejjts sheriff with no command lists the commands", () => {
  const run = sheriff();
  assert.equal(run.status, 0);
  assert.match(run.stdout, /Usage: sheriff <command>/);
});

test("@spec s-f5rz6b7dhxejjts sheriff with no command lists sheriff doctor, which runs the checks of the repository's setup and, with --read, has the reader of instruction files for agents read those files", () => {
  const run = sheriff();
  assert.match(run.stdout, /^ {2}doctor \[--agent claude\|codex\|antigravity\|opencode\|pi\|gemini\|qwen\] \[--read \| --snapshot\]$/m);
  assert.match(run.stdout, /run the checks of the repository's setup; --read has the reader of/);
});

test("@spec s-f5rz6b7dhxejjts sheriff with no command lists sheriff hook, which checks an agent's edit before it is made and an agent's shell command before it runs, writes what is generated from the nodes and runs the checks after an agent's edit or shell command, and answers the agent's harness", () => {
  const run = sheriff();
  assert.match(run.stdout, /^ {2}hook <kind> --agent <name> {2}judge the edit \(before-edit\) or the shell command \(before-command\)/m);
  assert.match(run.stdout, /or write what is generated from the nodes and run the checks\n +after an edit or a shell command \(after-edit\), and answer the harness of the agent named\n +claude, codex, copilot, cursor, grok, antigravity, opencode, pi, gemini\n +or qwen$/m);
});

test("@spec s-8ms6e658up8p6gs sheriff doctor, run in a repository whose root contains no sheriff.config.json, says that sheriff init has not set the repository up, and exits with code 1", () => {
  const dir = mkdtempSync(join(tmpdir(), "sheriff-doctor-"));
  const run = spawnSync(process.execPath, [CLI, "doctor"], { cwd: dir, encoding: "utf8" });
  assert.equal(run.status, 1);
  assert.equal(run.stdout, "sheriff doctor: sheriff init has not set this repository up: its root contains no sheriff.config.json.\n");
});

test("@spec s-f5rz6b7dhxejjts sheriff with no command lists sheriff install, which puts a copy of the SpecSheriff tools from the npm package on the machine", () => {
  const run = spawnSync(process.execPath, [CLI], { encoding: "utf8" });
  assert.match(run.stdout, /^ {2}install +put a copy of the SpecSheriff tools from the npm package on the machine/m);
});

test("@spec s-f5rz6b7dhxejjts given an unknown word in place of a command, sheriff reports the word as unknown, prints the list of its commands and exits with code 2", () => {
  const run = sheriff("nonsense");
  assert.equal(run.status, 2);
  assert.match(run.stderr, /unknown command: nonsense/);
  assert.ok(run.stderr.includes(sheriff().stdout), "the list of the commands follows the report");
});

test("@spec s-f5rz6b7dhxejjts sheriff with no command lists sheriff binding, which also checks the task file, and sheriff commit-message, which also checks that a commit that changes the code marks a step of the task file as done", () => {
  const usage = sheriff().stdout.replace(/\s+/g, " ");
  assert.match(usage, / binding check the specification against the code and the tests, and check the task file untagged /);
  assert.match(usage, / commit-message <file> check a commit's message against the code it changes, and check that a commit that changes the code, or each commit that a merge commit brings in and that changes it, marks a step of the task file as done review /);
});

/** The commands that sheriff accepts, each with the words in which sheriff's list of commands states its purpose. */
const PURPOSES: Record<string, string[]> = {
  validate: ["check the specification on its own"],
  binding: ["check the specification against the code and the tests, and check the task file"],
  citations: ["check the sids in the code, the tests and the documents"],
  hook: ["judge the edit (before-edit) or the shell command (before-command)", "write what is generated from the nodes and run the checks after an edit or a shell command (after-edit)"],
  "commit-message": ["check a commit's message against the code it changes", "check that a commit that changes the code, or each commit that a merge commit brings in and that changes it, marks a step of the task file as done"],
  review: ["<file> | --task <last commit> <commit>", "ask the independent reviewer for its verdict on the commit being made, or on a task whose last commit a push sends"],
  refusals: ["print the findings of the reviewer's refusals that have no recorded cause", "record the result of the analysis"],
  init: ["set the repository up: the git hooks, the agent's plugin or hooks, settings"],
  remove: ["take out of the repository what init writes, leaving specs/ as it is"],
  install: ["put a copy of the SpecSheriff tools from the npm package on the machine"],
  doctor: ["run the checks of the repository's setup", "--read has the reader of instruction files for agents read those files"],
  approve: ["record an owner's approval of a node's wording, or withdraw it"],
  "request-approval": ["ask the independent reviewer to approve nodes on an owner's behalf", "record each approval that the reviewer gives"],
  reindex: ["give sids, compute locations, rebuild incoming links and headers' indexes"],
  types: ["write the files that the project's own code generators print from the last approved wording of each node"],
  json: ["print the model of the specification as JSON, which a project's own check or generator reads"],
  todos: ["print the deferred work on the nodes", "each with its node"],
  guide: ["[--for <kind>[,<kind>...] | <sid>...]", "print the guidelines", "only the guidelines that the given kinds of work need", "the nodes with the given sids"],
  step: ["[<number>]", "print what an agent reads before it carries out a step of the task"],
  settings: ["show the settings that only an owner of the specification changes, or make one change", "status approved", "strict on", "extension <name> on"],
  untagged: ["list the system's code and the tests that no SpecTag binds"],
  show: ["<sid|location>", "print a node with its links, alone or followed by each node to which it has an outgoing link, or from which it has an incoming link"],
  markdown: ["write the readable export in markdown"],
  map: ["write the map"],
  view: ["start the viewer of the specification"],
  mcp: ["run the MCP server, through which an agent prints a node, the nodes linked to it or the guidelines, and runs the checks of validate, binding and citations", "it also gives the agent the skills"],
};
const COMMANDS = Object.keys(PURPOSES);

test("@spec s-f5rz6b7dhxejjts sheriff with no command lists each command that it accepts, with its purpose, and no other command", () => {
  const listed = sheriff().stdout.split("\nCommands:\n")[1]!.split("\nOptions:\n")[0]!;
  const entries = new Map(listed.split(/\n(?= {2}[a-z])/).map((e) => [/^\s*([a-z-]+)/.exec(e)![1]!, e.replace(/\s+/g, " ")]));
  assert.deepEqual([...entries.keys()].sort(), [...COMMANDS].sort());
  for (const [command, purposes] of Object.entries(PURPOSES)) for (const purpose of purposes) assert.ok(entries.get(command)!.includes(purpose), `${command}: ${purpose}`);
});

/** A project whose code and tests agree with its specification, with the means to run the commands of sheriff in it. The CLIs of the runners are stand-ins. */
function project() {
  const root = codeProject();
  const { env, ran } = fakeRunners([sid("states")]);
  const run = (args: string[], { input = "", variables = {} }: { input?: string; variables?: Record<string, string> } = {}) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [CLI, ...args], { cwd: root, encoding: "utf8", env: { ...env, ...variables }, input });
    return { status, stdout, said: stdout + stderr };
  };
  /** Runs a command that is to succeed. */
  const ok = (...args: string[]) => {
    const { status, said } = run(args);
    assert.equal(status, 0, `${args.join(" ")}: ${said}`);
    return said;
  };
  const inFile = (name: string) => nodeIn(JSON.parse(readFileSync(join(root, "specs", "contracts", "c.json"), "utf8")), name);
  const commit = () => {
    git(root, "add", "-A");
    assert.equal(git(root, "commit", "-qnm", "a commit").status, 0);
  };
  return { root, ran, run, ok, inFile, commit };
}

/** Adds the Views extension, which sheriff init chooses, to the project's copy of the guidelines. */
const addViews = (root: string) => put(root, "specs/_guidelines/extensions/views.json", JSON.stringify(file("_guidelines/extensions", "views"), null, 2) + "\n");

test("@spec s-f5rz6b7dhxejjts sheriff init sets a repository up, sheriff doctor runs the checks of the repository's setup and, with --read, has the reader of instruction files for agents read those files, and sheriff remove removes SpecSheriff and leaves the specification as it is", () => {
  const { root, ran, run, ok } = project();
  addViews(root);
  ok("init");
  assert.ok(existsSync(join(root, ".githooks", "pre-commit")));
  put(root, "CLAUDE.md", "Run the linter before each commit.\n");
  assert.match(run(["doctor"]).said, /^(passed|failed): .*git hooks/m);
  assert.throws(ran, "without --read, no reader runs");
  run(["doctor", "--read"]);
  assert.match(ran().input, /Run the linter before each commit\./);
  const specification = () => readFileSync(join(root, "specs", "contracts", "c.json"), "utf8");
  const before = specification();
  ok("remove");
  assert.ok(!existsSync(join(root, ".githooks", "pre-commit")));
  assert.ok(!existsSync(join(root, "sheriff.config.json")));
  assert.equal(specification(), before);
});

test("@spec s-f5rz6b7dhxejjts sheriff approve records an owner's approval and its withdrawal, and sheriff request-approval asks the independent reviewer for an approval and records the approval that the reviewer gives", () => {
  const { root, ran, ok, inFile, commit } = project();
  ok("approve", sid("draft"));
  assert.equal(inFile("draft").approval.by, OWNER);
  ok("approve", "--withdraw", sid("draft"));
  assert.equal(inFile("draft").approval.withdrawnBy, OWNER);
  commit();
  editSpec(root, (d) => Object.assign(nodeIn(d, "states"), { text: "The same, reworded.", status: "draft" }));
  ok("request-approval", sid("states"), "--replacement");
  assert.match(ran().input, /The same, reworded\./);
  assert.equal(inFile("states").approval.byReviewer, true);
});

test("@spec s-f5rz6b7dhxejjts sheriff settings shows and changes the approval status, the strict flag and the choice of extensions", () => {
  const { root, ok } = project();
  addViews(root);
  const settings = () => JSON.parse(readFileSync(join(root, "sheriff.config.json"), "utf8"));
  ok("settings", "status", "approved", "--confirm");
  ok("settings", "strict", "on");
  ok("settings", "extension", "views", "on");
  assert.deepEqual(settings().approvalStatus, [{ status: "approved", by: OWNER }]);
  assert.deepEqual(settings().strict, [{ on: true, by: OWNER }]);
  assert.deepEqual(settings().extensions, [{ name: "views", chosen: true, by: OWNER }]);
  const shown = ok("settings");
  for (const setting of [/status.*approved/i, /strict.*on/i, /views/i]) assert.match(shown, setting);
});

test("@spec s-f5rz6b7dhxejjts sheriff validate checks each change to the specification, sheriff binding checks the code, the tests and the task file, sheriff citations checks the sids in the code, the tests and the documentation, and sheriff untagged lists the symbols that no SpecTag binds", () => {
  const { root, run, ok } = project();
  for (const command of ["validate", "binding", "citations"]) ok(command);
  put(root, "src/open.ts", `${OPEN}export function raw() {}\n`);
  assert.match(run(["untagged"]).said, /src\/open\.ts.*raw/);
  put(root, "test/open.test.ts", "");
  put(root, "sheriff.task.md", "Nothing of a task.\n");
  const binding = run(["binding"]);
  assert.equal(binding.status, 1);
  for (const found of [/src\/open\.ts.*raw carries no SpecTag/, /its list of tests is not what the tests/, /^sheriff\.task\.md: /m]) assert.match(binding.said, found);
  put(root, "src/open.ts", `${OPEN}// See §${NONE}.\n`);
  put(root, "test/open.test.ts", `// See §${NONE}.\n`);
  put(root, "README.md", `See §${NONE}.\n`);
  const citations = run(["citations"]);
  assert.equal(citations.status, 1);
  for (const path of ["src/open.ts", "test/open.test.ts", "README.md"]) assert.match(citations.said, new RegExp(`^${path}.*${NONE}`, "m"));
  editSpec(root, (d) => (d.nodes[0].children = d.nodes[0].children.filter((n: { sid: string }) => n.sid !== sid("states"))));
  assert.match(run(["validate"]).said, new RegExp(`${sid("states")}.*not in the archive`));
});

test("@spec s-f5rz6b7dhxejjts sheriff commit-message checks the message against the code that the commit changes, and checks that the commit marks a step of the task file as done, and sheriff review asks the independent reviewer for its verdict on the commit", () => {
  const { root, ran, run } = project();
  put(root, "src/open.ts", OPEN.replace("return amount;", "return amount * 2;"));
  put(root, "message.txt", "A message that names no node\n");
  const message = () => run(["commit-message", "message.txt"], { variables: { CLAUDECODE: "1" } });
  assert.match(message().said, new RegExp(`${sid("open")}.*the message does not name it`));
  put(root, "message.txt", `Accounts: the amount is doubled (${sid("open")})\n`);
  const refused = message();
  assert.equal(refused.status, 1, "the commit marks no step");
  assert.match(refused.said, /^sheriff\.task\.md: /m);
  assert.doesNotMatch(refused.said, /the message does not name it/);
  put(root, "sheriff.task.md", `# Doubling\n\n## What is to be solved\nAmounts are too small.\n\n## Why\nPeople ask.\n\n## Steps\n- [x] **Doubling the amount.** It is doubled.\n  Rules: §${sid("open")}\n  Takes into account: none\n`);
  const passed = message();
  assert.equal(passed.status, 0, passed.said);
  run(["review", "message.txt"]);
  assert.match(ran().input, /return amount \* 2;/, "the reviewer is given the commit");
});

test("@spec s-f5rz6b7dhxejjts sheriff review asks the independent reviewer for its verdict on a task, given the last commit of the task and the commit whose files the reviewer judges", () => {
  const { root, ran, run } = project();
  put(root, "sheriff.task.md", taskText("Doubling", stepText("Doubling the amount.", cite("open"))));
  commitAll(root, `Accounts: the amount is doubled (${sid("open")})`);
  rmSync(join(root, "sheriff.task.md"));
  const last = commitAll(root, "Accounts: the task is finished");
  put(root, "docs/later.md", "Later.\n");
  const judged = commitAll(root, "Docs: a note");
  // The stand-in for the reviewer's CLI gives an answer that is no verdict.
  const refused = run(["review", "--task", last, judged]);
  assert.equal(refused.status, 1, refused.said);
  assert.match(refused.stdout, /^the task "Doubling": the reviewer's answer cannot be read/m);
  assert.match(ran().input, /^# The task file\n\n```\n# Doubling$/m);
  for (const args of [["--task", last], ["--task"], []]) {
    const { status, said } = run(["review", ...args]);
    assert.notEqual(status, 0);
    assert.match(said, /name the file that contains the commit's message, or, after --task, the last commit of a task and the commit whose files the reviewer judges/);
  }
});

test("@spec s-f5rz6b7dhxejjts sheriff refusals prints what an agent needs in order to analyse the reviewer's refusals, and, with --record, records the causes and the corrective actions", () => {
  const { root, run, ok } = project();
  editSpec(root, (d) => Object.assign(nodeIn(d, "open"), { text: "The same, reworded.", status: "draft" }));
  assert.equal(run(["request-approval", sid("open"), "--replacement"]).status, 1);
  const printed = ok("refusals");
  assert.match(printed, new RegExp(`1\\.1 ${sid("open")}: it states more than the decision settles`));
  assert.match(printed, /--record <file>/);
  put(root, "result.json", JSON.stringify([{ cause: "The decision is not read again", findings: ["1.1"], correctiveAction: "Read the decision before the request" }]));
  ok("refusals", "--record", "result.json");
  const recorded = ok("refusals");
  assert.match(recorded, /1\. The decision is not read again\n {3}findings: 1\n {3}corrective action: Read the decision before the request/);
});

test("@spec s-f5rz6b7dhxejjts sheriff hook checks an agent's edit before it is made and an agent's shell command before it runs, and, after either of them, writes what is generated from the nodes and runs the checks, each time answering in the form that the harness accepts", () => {
  const { root, run } = project();
  withGenerator(root);
  const answer = (kind: string, agent: string, input: object) => {
    const { status, stdout, said } = run(["hook", kind, "--agent", agent], { input: JSON.stringify({ cwd: root, ...input }) });
    assert.equal(status, 0, said);
    return JSON.parse(stdout);
  };
  const hook = (kind: string, tool_name: string, tool_input: object) => answer(kind, "claude", { session_id: "a-session", tool_name, tool_input });
  const edit = hook("before-edit", "Write", { file_path: join(root, "specs", "_approvals.jsonl"), content: "forged\n" });
  assert.equal(edit.hookSpecificOutput.permissionDecision, "deny");
  const command = hook("before-command", "Bash", { command: "git commit --no-verify -m x" });
  assert.equal(command.hookSpecificOutput.permissionDecision, "deny");
  // Antigravity reads a refusal in a form of its own.
  assert.equal(answer("before-command", "antigravity", { toolCall: { name: "run_command", args: { CommandLine: "git commit --no-verify -m x" } } }).decision, "deny");
  put(root, "src/open.ts", `${OPEN}export function raw() {}\n`);
  const after = hook("after-edit", "Write", { file_path: join(root, "src", "open.ts"), content: "" });
  assert.equal(readFileSync(join(root, "gen", "titles.txt"), "utf8"), titlesOf("open"));
  assert.match(JSON.stringify(after), /raw carries no SpecTag/);
  // A shell command changes the generator and another file of the code.
  put(root, "gen.mjs", readFileSync(join(root, "gen.mjs"), "utf8").replace("open.title +", "open.title.toUpperCase() +"));
  put(root, "src/more.ts", "export function more() {}\n");
  const afterCommand = hook("after-edit", "Bash", { command: "node change.mjs" });
  assert.equal(readFileSync(join(root, "gen", "titles.txt"), "utf8"), titlesOf("open", "OPEN"));
  assert.match(JSON.stringify(afterCommand), /more carries no SpecTag/);
});

test("@spec s-f5rz6b7dhxejjts sheriff guide prints the guidelines that the project follows, only those that the given kinds of work need, or the nodes whose sids it is given, and sheriff step prints what an agent reads before it carries out a step of the task", () => {
  const { root, run } = project();
  const guidelines = join(root, "specs", "_guidelines", "project.json");
  const data = JSON.parse(readFileSync(guidelines, "utf8"));
  data.nodes[0].children.push(node("rule on commits", { meta: { readBefore: ["commit"] } }));
  writeFileSync(guidelines, JSON.stringify(data, null, 2) + "\n");
  reindex(root);
  const step = (name: string, done: boolean) => `- [${done ? "x" : " "}] **The step on ${name}.** It is done.\n  Rules: §${sid(name)}\n  Takes into account: none\n`;
  put(root, "sheriff.task.md", `# Accounts\n\n## What is to be solved\nNo account opens.\n\n## Why\nPeople ask.\n\n## Steps\n${step("open", true)}${step("states", false)}`);
  const written = (name: string) => `\`${sid(name)}\` · `;
  const prints = (args: string[], full: string[], other: string[]) => {
    const { status, stdout, said } = run(args);
    assert.equal(status, 0, said);
    for (const name of full) assert.ok(stdout.includes(written(name)), `${args.join(" ")}: ${name}`);
    for (const name of other) assert.ok(!stdout.includes(written(name)), `${args.join(" ")}: not ${name}`);
  };
  prints(["guide"], ["base", "project", "rule on commits"], ["open", "states"]);
  prints(["guide", "--for", "commit,tests"], ["rule on commits", "tests run"], ["project", "open", "states"]);
  prints(["guide", "--for", "tests"], ["tests run"], ["rule on commits"]);
  prints(["guide", sid("states"), sid("rule on commits")], ["states", "rule on commits"], ["open", "tests run"]);
  prints(["step"], ["states"], ["open", "rule on commits"]);
  prints(["step", "1"], ["open"], ["states", "rule on commits"]);
});

test("@spec s-f5rz6b7dhxejjts sheriff json prints the model of the specification as JSON, and sheriff types generates code from the approved wordings of the nodes, not from the wording of a draft", () => {
  const { root, run, ok, commit } = project();
  withGenerator(root);
  const open = () => {
    const { title, status } = JSON.parse(run(["json"]).stdout).nodes.find((n: { sid: string }) => n.sid === sid("open"));
    return { title, status };
  };
  const generated = () => readFileSync(join(root, "gen", "titles.txt"), "utf8");
  assert.deepEqual(open(), { title: "open", status: "approved" });
  ok("types");
  assert.equal(generated(), titlesOf("open"));
  commit();
  editSpec(root, (d) => Object.assign(nodeIn(d, "open"), { title: "open again", status: "draft" }));
  assert.deepEqual(open(), { title: "open again", status: "draft" });
  ok("types");
  assert.equal(generated(), titlesOf("open"));
  ok("approve", sid("open"));
  ok("types");
  assert.equal(generated(), titlesOf("open", "open again"));
});

test("@spec s-f5rz6b7dhxejjts sheriff reindex writes into the specification what the SpecSheriff tools compute from it, and converts what an earlier release wrote into the form that its own release uses", () => {
  const { root, ok, inFile } = project();
  const path = join(root, "specs", "contracts", "c.json");
  const { location } = inFile("open");
  writeFileSync(path, readFileSync(path, "utf8").replace(`"location": "${location}"`, '"location": ""'));
  // An earlier release bound a test by a bare sid at the start of its name.
  put(root, "test/open.test.ts", OPEN_TEST.replace("@spec ", ""));
  ok("reindex");
  assert.equal(inFile("open").location, location);
  assert.equal(readFileSync(join(root, "test", "open.test.ts"), "utf8"), OPEN_TEST);
});

test("@spec s-f5rz6b7dhxejjts sheriff view serves a web page that contains the viewer of the specification or the diagram of the domains, and that is redrawn after each change to the specification", async () => {
  for (const extension of ["views", "domains"]) {
    const title = (text: string) => file("accounts", "00-accounts", node("accounts domain", { kind: "header", level: "core", title: text, sections: [] }));
    const root = repo({
      "sheriff.config.json": { code: [], tests: [], extensions: [{ name: extension, chosen: true, by: OWNER }] },
      "specs/_guidelines/project.json": file("_guidelines", "project", node("project", { kind: "section", owners: [OWNER], text: "Ours.", children: [
        node("our levels", { refs: [{ type: "refines", to: LEVELS_RULE }], list: { of: "the levels", members: ["core"] } }),
      ] })),
      "specs/contracts/c.json": file("contracts", "c", node("shared", { kind: "section", text: "Shared.", children: [node("a rule")] })),
      ...(extension === "domains" ? { "specs/accounts/00-accounts.json": title("accounts") } : {}),
    });
    reindex(root);
    git(root, "init", "-q");
    const port = await freePorts(49200 + (process.pid % 300), 1);
    const url = `http://127.0.0.1:${port}/`;
    // The time limit makes the test fail, rather than wait forever, where the page is told of no change.
    const closed = new AbortController();
    const limit = AbortSignal.any([closed.signal, AbortSignal.timeout(30_000)]);
    try {
      const started = spawnSync(process.execPath, [CLI, "view", "--port", String(port)], { cwd: root, encoding: "utf8", timeout: 30_000 });
      assert.equal(started.status, 0, started.stderr);
      const page = await fetch(url);
      assert.match(page.headers.get("content-type") ?? "", /text\/html/);
      // The page draws what model.json holds, and draws it again at each event of the kind `model`.
      const text = await page.text();
      assert.match(text, /model\.json/);
      assert.match(text, /addEventListener\("model"/);
      const model = async () => JSON.stringify(await (await fetch(`${url}model.json`)).json());
      const drawn = JSON.parse(await model());
      if (extension === "views") assert.equal(drawn.nodes[sid("a rule")].title, "a rule");
      else assert.deepEqual(drawn.diagram.rows.map((row: { domains: string[] }) => row.domains), [["accounts"]]);

      const events = (await fetch(`${url}events`, { signal: limit })).body!.getReader();
      const decoder = new TextDecoder();
      let heard = "";
      const until = async (what: string) => {
        while (!heard.includes(what)) heard += decoder.decode((await events.read()).value);
      };
      await until("retry:");
      if (extension === "views") put(root, "specs/contracts/c.json", readFileSync(join(root, "specs/contracts/c.json"), "utf8").replace('"title": "a rule"', '"title": "a new title"'));
      else put(root, "specs/orders/00-orders.json", JSON.stringify(file("orders", "00-orders", node("orders domain", { kind: "header", level: "core", title: "orders", sections: [] })), null, 2) + "\n");
      await until("event: model");
      assert.match(await model(), extension === "views" ? /"a new title"/ : /"orders"/);
    } finally {
      closed.abort();
      const pid = readServer(recordsDir(root))?.pid;
      if (pid) process.kill(pid);
    }
  }
});

test("@spec s-f5rz6b7dhxejjts sheriff accepts each command in the list of its commands, and reports none of them as unknown", () => {
  const dir = mkdtempSync(join(tmpdir(), "sheriff-commands-"));
  for (const command of COMMANDS) {
    // An empty directory holds no specification, so each command ends at once, most of them with an error of their own.
    const run = spawnSync(process.execPath, [CLI, command], { cwd: dir, encoding: "utf8", input: "", timeout: 60_000 });
    assert.notEqual(run.status, null, `${command} ended`);
    assert.doesNotMatch(run.stderr, /unknown command/, command);
  }
});

test("@spec s-9hc55sfxyaxudej run by something other than a command of the npm package, sheriff install changes nothing, says so and exits with code 2", () => {
  const home = mkdtempSync(join(tmpdir(), "sheriff-install-home-"));
  const env = { ...process.env, HOME: home, USERPROFILE: home, GIT_CONFIG_GLOBAL: join(home, "gitconfig") };
  const run = spawnSync(process.execPath, [CLI, "install"], { cwd: home, encoding: "utf8", env });
  assert.equal(run.status, 2, run.stdout + run.stderr);
  assert.match(run.stderr, /sheriff install has changed nothing: only the npm package specsheriff can run it/);
  assert.deepEqual(readdirSync(home), []);
});

test("@spec s-gp5r2hrv4bdjpyu sheriff hook reads the hook's input from its standard input, and stops with an error, exiting with code 1, where it is given an option other than --agent", () => {
  const root = mkdtempSync(join(tmpdir(), "sheriff-hook-"));
  spawnSync("git", ["init", "-q"], { cwd: root });
  writeFileSync(join(root, "sheriff.config.json"), '{ "code": [], "tests": [] }\n');
  const hook = (args: string[], input: string) => spawnSync(process.execPath, [CLI, "hook", ...args], { cwd: root, encoding: "utf8", input });
  const forged = JSON.stringify({ tool_name: "Write", tool_input: { file_path: join(root, "specs", "_approvals.jsonl"), content: "forged\n" } });
  const refused = hook(["before-edit", "--agent", "claude"], forged);
  assert.equal(refused.status, 0, refused.stderr);
  const { permissionDecision, permissionDecisionReason } = JSON.parse(refused.stdout).hookSpecificOutput;
  assert.equal(permissionDecision, "deny");
  assert.match(permissionDecisionReason, /specs\/_approvals\.jsonl/);
  // Antigravity runs a hook outside the project, and only the input names the project.
  const elsewhere = mkdtempSync(join(tmpdir(), "sheriff-hook-elsewhere-"));
  const input = JSON.stringify({ cwd: root, toolCall: { name: "write_file", args: { Path: join(root, "specs", "_approvals.jsonl"), Content: "forged\n" } } });
  const denied = spawnSync(process.execPath, [CLI, "hook", "before-edit", "--agent", "antigravity"], { cwd: elsewhere, encoding: "utf8", input });
  assert.equal(denied.status, 0, denied.stderr);
  assert.equal(JSON.parse(denied.stdout).decision, "deny");
  assert.match(JSON.parse(denied.stdout).reason, /specs\/_approvals\.jsonl/);
  const wrong = hook(["before-edit", "--harness", "claude"], forged);
  assert.equal(wrong.status, 1, wrong.stdout + wrong.stderr);
  assert.match(wrong.stderr, /--agent claude, .*--agent grok, --agent antigravity, --agent opencode, --agent pi, --agent gemini or --agent qwen/);
});
