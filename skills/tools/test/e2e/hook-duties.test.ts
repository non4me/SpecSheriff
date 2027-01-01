import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { file, node, OWNER, repo, sid, writing } from "../fixture.ts";
import { ORDER_RULE } from "../../src/model.ts";
import { reindex } from "../../src/reindex.ts";
import { processTable, readServer, recordsDir } from "../../src/viewer-life.ts";
import { approveSpecification, cite, codeProject, commitAll, OPEN_WITH_NEW_TAG as OPEN, OWN_GENERATORS, put, stepText, taskText, titlesOf, withGenerator, withLibrary } from "../code-project.ts";
import { CODEX_TOOLS, codexHome, codexHook, current, handed, pathWithNode, PLUGIN, pluginHook, plugins, slashed, TOOLS } from "../plugin.ts";

// Each test runs a hook as it is installed: an agent's hook by the command that the hooks file of the plugin for Claude Code
// declares, and a git hook as git runs the hook that sheriff init writes into .githooks/.

const machine = plugins();
/**
 * Runs git. A commit made without the hooks (`-qnm`) gets an earlier author date. Otherwise, the next commit could get the same one, and the
 * hooks would take it for a commit that `git commit --amend` makes.
 */
const git = (root: string, ...args: string[]) =>
  spawnSync("git", args[1] === "-qnm" ? [...args, "--date=2026-01-01T00:00:00Z"] : args, { cwd: root, encoding: "utf8", env: current(machine.env) });
const sheriff = (root: string, ...args: string[]) => spawnSync(process.execPath, [`${TOOLS}/dist/cli.js`, ...args], { cwd: root, encoding: "utf8" });
const commit = (root: string, message: string) => git(root, "commit", "-qm", message);

/**
 * Runs the agent's hook that the hooks file of the plugin for Claude Code declares for the event `event`. The hook runs as Claude
 * Code runs it in the project at `cwd`: its command runs with CLAUDE_PLUGIN_ROOT set to the plugin's directory. Where the input names a
 * tool, the hook that runs is the one whose matcher matches that tool.
 */
function claudeHook(event: string, p: ReturnType<typeof plugins>, cwd: string, input = "") {
  const { hooks } = JSON.parse(readFileSync(`${PLUGIN}/hooks/hooks.json`, "utf8"));
  let tool: string | undefined;
  try {
    tool = JSON.parse(input).tool_name;
  } catch {}
  const commands = hooks[event]
    .filter((e: { matcher?: string }) => !e.matcher || (tool !== undefined && new RegExp(`^(${e.matcher})$`).test(tool)))
    .flatMap((e: { hooks: Array<{ command: string }> }) => e.hooks.map((h) => h.command));
  assert.equal(commands.length, 1, `${event} ${tool ?? ""}: ${commands.join(", ")}`);
  return spawnSync("sh", ["-c", commands[0]], {
    cwd, input, encoding: "utf8",
    env: { ...current(p.env), CLAUDE_PLUGIN_ROOT: PLUGIN, CLAUDE_PLUGIN_DATA: p.data, CLAUDE_PROJECT_DIR: slashed(cwd) },
  });
}

/** What Claude Code passes to a hook for a call to the tool `tool` with the input `toolInput`, in the session `session`. */
const call = (tool: string, toolInput: Record<string, unknown>, session = "a-session") => JSON.stringify({ session_id: session, tool_name: tool, tool_input: toolInput });

/** Adds Codex CLI to the agents that the project at `root` is set up for. The project then contains the agent's hooks for Codex. */
function codexInit(root: string): void {
  const init = spawnSync(process.execPath, [`${CODEX_TOOLS}/dist/cli.js`, "init", "--agent", "codex"], { cwd: root, encoding: "utf8" });
  assert.equal(init.status, 0, init.stderr);
}

/** A git repository that uses SpecSheriff, whose sheriff.config.json contains the given settings. */
function project(settings: Record<string, unknown> = {}): string {
  const root = mkdtempSync(join(tmpdir(), "sheriff-project-"));
  git(root, "init", "-q");
  writeFileSync(join(root, "sheriff.config.json"), JSON.stringify({ code: [], tests: [], ...settings }, null, 2) + "\n");
  return root;
}

/**
 * A project that sheriff init has set up, on a machine where a Claude Code session has started. The project is marked as the
 * repository where the SpecSheriff guidelines are written. Its copy of the guidelines contains no Views extension, so its settings
 * state that the Views extension is not chosen before sheriff init runs.
 */
function hooked(): string {
  const root = codeProject();
  const settings = join(root, "sheriff.config.json");
  const withdrawn = { ...JSON.parse(readFileSync(settings, "utf8")), extensions: [{ name: "views", chosen: false, by: OWNER }] };
  writeFileSync(settings, JSON.stringify(withdrawn, null, 2) + "\n");
  sheriff(root, "init");
  claudeHook("SessionStart", machine, root);
  writeFileSync(join(root, ".gitignore"), "md-version/\nspecs/_map/\n");
  git(root, "add", "-A");
  return root;
}

/** Sets, in the project's settings, the command that runs the tests, and commits the change through the git hooks. */
function testCommand(root: string, command: string): void {
  const path = join(root, "sheriff.config.json");
  writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, "utf8")), testCommand: command }, null, 2) + "\n");
  git(root, "add", "sheriff.config.json");
  const run = commit(root, "Tests");
  assert.equal(run.status, 0, run.stdout + run.stderr);
}

/**
 * A project that sheriff init has set up, with a bare repository on disk as its origin. Its specification is approved. It takes
 * the SpecSheriff guidelines from the plugin, and its own approved rule on when the tests run includes a push.
 */
function pushing(): string {
  const root = hooked();
  writing(null);
  rmSync(join(root, "specs", "_schema"), { recursive: true, force: true });
  rmSync(join(root, "specs", "_guidelines", "spec.json"), { force: true });
  approveSpecification(root);
  sheriff(root, "approve", sid("tests run"));
  git(root, "add", "-A");
  const setUp = commit(root, "Hooks in");
  assert.equal(setUp.status, 0, setUp.stdout + setUp.stderr);
  const remote = mkdtempSync(join(tmpdir(), "sheriff-remote-"));
  git(remote, "init", "-q", "--bare");
  git(root, "remote", "add", "origin", remote);
  return root;
}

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

/** Writes the file `server` of the project at `root`, naming the test's own process as a running `sheriff view` process, and returns the folder that contains the records of the processes. */
function serving(root: string): string {
  const dir = recordsDir(root);
  mkdirSync(dir, { recursive: true });
  const self = processTable().get(process.pid)!;
  writeFileSync(join(dir, "server"), JSON.stringify({ port: 41996, pid: self.pid, started: self.started }));
  return dir;
}

/** The sessions that the records of the processes in the folder `dir` list. */
const sessionsIn = (dir: string): string[] =>
  readdirSync(dir).filter((name) => /^\d+$/.test(name)).flatMap((name) => JSON.parse(readFileSync(join(dir, name), "utf8")).sessions ?? []);

test("@spec s-477gtdrkw34dzxw when a session starts, the agent's hook replaces the copy of the SpecSheriff tools of an earlier release in the data directory of the plugin for Claude Code with the tools that the plugin carries", () => {
  const p = plugins();
  mkdirSync(p.data, { recursive: true });
  writeFileSync(`${p.data}/release`, "0.0.0 an earlier release\n");
  const start = claudeHook("SessionStart", p, project());
  assert.equal(start.status, 0, start.stderr);
  assert.equal(readFileSync(`${p.data}/release`, "utf8"), readFileSync(`${TOOLS}/release`, "utf8"));
  assert.ok(existsSync(`${p.data}/dist/cli.js`));
});

test("@spec s-477gtdrkw34dzxw when a session starts in a repository that uses SpecSheriff, the agent's hook has the agent ask the user to confirm or replace each setting of the reviewer's runner that the user has not confirmed, for the runner claude and for the runner codex", () => {
  const settings = { claude: ["claudeModel", "claudeFallbackModel", "claudeEffort"], codex: ["codexModel", "codexEffort"] };
  for (const [runner, keys] of Object.entries(settings)) {
    const start = claudeHook("SessionStart", plugins(), project({ review: { runner } }));
    assert.equal(start.status, 0, start.stderr);
    assert.match(start.stdout, new RegExp(`These settings of its runner ${runner} are not confirmed on this machine`), runner);
    for (const key of keys) assert.match(start.stdout, new RegExp(`specsheriff\\.review\\.${key}: default`), key);
    assert.match(start.stdout, /Offer the user each default to confirm or replace/, runner);
  }
});

test("@spec s-477gtdrkw34dzxw when a session starts, the agent's hook starts the sheriff view process where viewerAutostart is true, and otherwise records the session's harness for the sheriff view process that is running", () => {
  const autostart = viewsProject({ viewerAutostart: true });
  try {
    const run = claudeHook("SessionStart", machine, autostart);
    assert.equal(run.status, 0, run.stderr);
    const address = /SpecSheriff: the viewer of the specification: (http:\/\/127\.0\.0\.1:\d+\/)/.exec(run.stdout);
    assert.ok(address, run.stdout);
    assert.equal(`http://127.0.0.1:${readServer(recordsDir(autostart))?.port}/`, address[1]);
  } finally {
    endViewer(autostart);
  }
  const root = viewsProject();
  const dir = serving(root);
  const run = claudeHook("SessionStart", machine, root, JSON.stringify({ session_id: "a-started-session" }));
  assert.equal(run.status, 0, run.stderr);
  assert.ok(sessionsIn(dir).includes("a-started-session"), JSON.stringify(sessionsIn(dir)));
});

test("@spec s-477gtdrkw34dzxw before an edit made with each of the file-editing tools, the agent's hook runs sheriff hook before-edit, which refuses an edit that would leave a node approved while no approval in force covers its wording", () => {
  const root = codeProject();
  const path = join(root, "specs", "contracts", "c.json");
  const [before, after] = ["What open requires.", "What open requires, reworded."];
  const edits = {
    Edit: { file_path: path, old_string: before, new_string: after },
    MultiEdit: { file_path: path, edits: [{ old_string: before, new_string: after }] },
    Write: { file_path: path, content: readFileSync(path, "utf8").replace(before, after) },
  };
  for (const [tool, toolInput] of Object.entries(edits)) {
    const run = claudeHook("PreToolUse", machine, root, call(tool, toolInput));
    assert.equal(run.status, 0, `${tool}: ${run.stdout}${run.stderr}`);
    const { permissionDecision, permissionDecisionReason } = JSON.parse(run.stdout).hookSpecificOutput;
    assert.equal(permissionDecision, "deny", tool);
    assert.match(permissionDecisionReason, new RegExp(`^sheriff hook before-edit: .*${sid("open")}.*would stand approved over a wording for which no approval is in force`), tool);
  }
});

test("@spec s-477gtdrkw34dzxw on Windows, the agent's hook that runs before an edit still refuses an edit that the checks refuse, even where the project's root contains a program named git.exe", { skip: process.platform !== "win32" }, () => {
  const root = codeProject();
  // The program in the project is not git: it fails when it is given the arguments of a git command. Windows would look for git in the project first.
  copyFileSync(join(process.env.SystemRoot!, "System32", "whoami.exe"), join(root, "git.exe"));
  const p = plugins();
  delete p.env.NoDefaultCurrentDirectoryInExePath;
  const edit = call("Edit", { file_path: join(root, "specs", "contracts", "c.json"), old_string: "What open requires.", new_string: "What open requires, reworded." });
  const hook = claudeHook("PreToolUse", p, root, edit);
  const command = spawnSync(process.execPath, [`${TOOLS}/dist/cli.js`, "hook", "before-edit", "--agent", "claude"], { cwd: root, input: edit, encoding: "utf8", env: current(p.env) });
  for (const run of [hook, command]) {
    assert.equal(run.status, 0, run.stderr);
    assert.notEqual(run.stdout, "", "the edit was let through");
    assert.match(JSON.parse(run.stdout).hookSpecificOutput.permissionDecisionReason, /would stand approved over a wording for which no approval is in force/);
  }
});

test("@spec s-477gtdrkw34dzxw after an edit made with the file-editing tools or after a shell command, the agent's hook runs sheriff hook after-edit, which writes the files that a project's generator produces from the nodes, runs the checks, and reports to the agent the problems that the checks find", () => {
  // The script of the hook leaves this work to sheriff hook after-edit of the SpecSheriff tools installed in the plugin's root.
  assert.match(readFileSync(`${PLUGIN}/hooks/hook.mjs`, "utf8"), /\[sheriff, "hook", kind, "--agent", agent\]/);
  assert.match(readFileSync(`${PLUGIN}/hooks/harness.mjs`, "utf8"), /const sheriff = .*hooks\/sheriff\.mjs`;/);
  const root = hooked();
  withGenerator(root);
  claudeHook("PostToolUse", machine, root, call("Write", { file_path: join(root, "gen.mjs"), content: readFileSync(join(root, "gen.mjs"), "utf8") }));
  assert.equal(readFileSync(join(root, "gen", "titles.txt"), "utf8"), titlesOf("open"));
  // A shell command that changes the generator's code: the hook writes the generated files again.
  const changeGenerator = () => writeFileSync(join(root, "gen.mjs"), readFileSync(join(root, "gen.mjs"), "utf8") + "\n// changed\n");
  rmSync(join(root, "gen", "titles.txt"));
  changeGenerator();
  claudeHook("PostToolUse", machine, root, call("Bash", { command: "npm run build" }));
  assert.equal(readFileSync(join(root, "gen", "titles.txt"), "utf8"), titlesOf("open"), "after a shell command");
  put(root, "src/open.ts", OPEN + "export function close() {}\n");
  const refused = claudeHook("PostToolUse", machine, root, call("Bash", { command: "npm run build" }));
  assert.equal(refused.status, 0, refused.stderr);
  assert.match(handed(refused), /close carries no SpecTag/);
  // The agent's hook for Codex does the same after an edit made with apply_patch.
  codexInit(root);
  rmSync(join(root, "gen", "titles.txt"));
  changeGenerator();
  const patched = codexHook("PostToolUse", codexHome(), root, call("apply_patch", { command: "*** Begin Patch\n*** Add File: notes.md\n+A note.\n*** End Patch" }));
  assert.equal(readFileSync(join(root, "gen", "titles.txt"), "utf8"), titlesOf("open"), "after apply_patch");
  assert.equal(patched.status, 0, patched.stderr);
  assert.equal(JSON.parse(patched.stdout).decision, "block");
  assert.match(JSON.parse(patched.stdout).reason, /close carries no SpecTag/);
});

test("@spec s-477gtdrkw34dzxw after an edit made with the file-editing tools or after a shell command, the agent's hook records the session's harness for the sheriff view process that is running", () => {
  const root = viewsProject();
  const dir = serving(root);
  claudeHook("PostToolUse", machine, root, call("Write", { file_path: join(root, "notes.md"), content: "A note.\n" }, "an-editing-session"));
  claudeHook("PostToolUse", machine, root, call("Bash", { command: "ls" }, "a-commanding-session"));
  codexInit(root);
  codexHook("PostToolUse", codexHome(), root, call("apply_patch", { command: "*** Begin Patch\n*** Add File: notes.md\n+A note.\n*** End Patch" }, "a-patching-session"));
  const sessions = sessionsIn(dir);
  assert.ok(sessions.includes("an-editing-session"), JSON.stringify(sessions));
  assert.ok(sessions.includes("a-commanding-session"), JSON.stringify(sessions));
  assert.ok(sessions.includes("a-patching-session"), JSON.stringify(sessions));
});

test("@spec s-477gtdrkw34dzxw the pre-push hook runs the project's own tools for that hook before it compares the working tree with the commit that the push would send", () => {
  const root = pushing();
  const log = logFile();
  loggingTool(root, "pre-push", log);
  git(root, "add", "-A");
  testCommand(root, "node --version");
  put(root, "notes.txt", "a draft\n");
  const refused = git(root, "push", "-q", "origin", "HEAD");
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /notes\.txt/, "the comparison refuses the push");
  assert.deepEqual(linesOf(log), ["pre-push"], "the project's own tool has run by then");
});

test("@spec s-477gtdrkw34dzxw the pre-push hook refuses a push, and runs no test, while the working tree differs from the commit that the push would send, and runs the tests once the two match", () => {
  const root = pushing();
  const ran = slashed(join(mkdtempSync(join(tmpdir(), "sheriff-ran-")), "ran"));
  testCommand(root, `node -e "require('fs').writeFileSync('${ran}', '')"`);
  put(root, "notes.txt", "a draft\n");
  const refused = git(root, "push", "-q", "origin", "HEAD");
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /notes\.txt/);
  assert.ok(!existsSync(ran), "no test runs where the comparison refuses the push");
  rmSync(join(root, "notes.txt"));
  const pushed = git(root, "push", "-q", "origin", "HEAD");
  assert.equal(pushed.status, 0, pushed.stderr);
  assert.ok(existsSync(ran), "the tests run where the comparison gives no reason to refuse the push");
});

/** A file in a directory of its own, outside every repository, to which the programs that a test sets up append lines. */
const logFile = () => slashed(join(mkdtempSync(join(tmpdir(), "sheriff-log-")), "log"));

/** The lines of the file `log`, or none where the file does not exist. */
const linesOf = (log: string): string[] => (existsSync(log) ? readFileSync(log, "utf8").split(/\r?\n/).filter(Boolean) : []);

/** Puts into `.githooks/<hook>.d/` one of the project's own tools, which appends the hook's name to the file `log`. */
const loggingTool = (root: string, hook: string, log: string) => put(root, `.githooks/${hook}.d/log.sh`, `#!/bin/sh\necho ${hook} >> '${log}'\n`);

/** The environment `env` with the directory `dir` at the front of its PATH, regardless of the letter case of that variable's name. */
function withPath(env: NodeJS.ProcessEnv, dir: string): NodeJS.ProcessEnv {
  const rest = Object.fromEntries(Object.entries(env).filter(([key]) => key.toUpperCase() !== "PATH"));
  return { ...rest, PATH: [dir, env.PATH ?? env.Path ?? ""].join(delimiter) };
}

/**
 * A fake Claude Code CLI that the reviewer's runner, claude, starts. It is placed first on a separate PATH. Each time it runs, it
 * appends a line to the file `log` and a line with its arguments to the file `args`. To the file `seen`, it appends what it is given: its input and the code of `src/open.ts` in its copy of the project's files. It answers with the verdict `verdict`, which passes the commit unless a test gives another. On Windows, sheriff review starts the program
 * that an npm command shim (a .cmd file) points to. On other systems, it starts the program `claude` on the PATH.
 */
function fakeReviewer(verdict: object = { verdict: "pass", findings: [] }): { env: NodeJS.ProcessEnv; log: string; args: string; seen: string } {
  const bin = slashed(mkdtempSync(join(tmpdir(), "sheriff-reviewer-")));
  const log = `${bin}/runs`;
  const args = `${bin}/args`;
  const seen = `${bin}/seen`;
  writeFileSync(join(bin, "reviewer.js"), [
    `require("fs").appendFileSync(${JSON.stringify(log)}, "review\\n");`,
    `require("fs").appendFileSync(${JSON.stringify(args)}, process.argv.slice(2).join(" ") + "\\n");`,
    'let input = "";',
    'process.stdin.on("data", (chunk) => (input += chunk)).on("end", () => {',
    `  require("fs").appendFileSync(${JSON.stringify(seen)}, JSON.stringify({ input, open: require("fs").readFileSync("project/src/open.ts", "utf8") }) + "\\n");`,
    `  process.stdout.write(${JSON.stringify(JSON.stringify(verdict))});`,
    "});",
  ].join("\n") + "\n");
  writeFileSync(join(bin, "claude.cmd"), '@node "%~dp0\\reviewer.js" %*\r\n');
  writeFileSync(join(bin, "claude"), `#!/bin/sh\nexec node "${bin}/reviewer.js" "$@"\n`, { mode: 0o755 });
  return { env: withPath(current(machine.env), bin), log, args, seen };
}

test("@spec s-477gtdrkw34dzxw the checks that are run on a commit read an extension that the project has chosen, and the extension's schema, as they are delivered with the SpecSheriff tools that run those checks", () => {
  const root = hooked();
  writing(null);
  rmSync(join(root, "specs", "_schema"), { recursive: true, force: true });
  rmSync(join(root, "specs", "_guidelines", "spec.json"), { force: true });
  /** Records whether the project has chosen the Domains extension, of which the project itself holds no copy. */
  const choose = (chosen: boolean) => {
    const path = join(root, "sheriff.config.json");
    writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, "utf8")), extensions: [{ name: "domains", chosen, by: OWNER }] }, null, 2) + "\n");
  };
  choose(true);
  // Only the extension's schema defines the kind "header", and only the extension's file holds the node s-yggv9myedprnaa7.
  const header = node("orders", { kind: "header", sections: [], text: "Takes orders (§s-yggv9myedprnaa7).", refs: [{ type: "cites", to: "s-yggv9myedprnaa7" }] });
  put(root, "specs/orders/00-orders.json", JSON.stringify(file("orders", "00-orders", header), null, 2) + "\n");
  sheriff(root, "reindex");
  git(root, "add", "-A");
  const passed = commit(root, "Set up, with a domain");
  assert.equal(passed.status, 0, passed.stdout + passed.stderr);
  // Without the extension, the same checks refuse the header.
  choose(false);
  git(root, "add", "-A");
  const refused = commit(root, "Set up, without the extension");
  assert.notEqual(refused.status, 0);
  assert.match(refused.stdout + refused.stderr, /specs\/orders\/00-orders\.json/);
});

test("@spec s-477gtdrkw34dzxw the checks that are run on a commit read the guidelines delivered with the SpecSheriff tools that run those checks", () => {
  const root = hooked();
  writing(null);
  rmSync(join(root, "specs", "_schema"), { recursive: true, force: true });
  rmSync(join(root, "specs", "_guidelines", "spec.json"), { force: true });
  git(root, "add", "-A");
  const setUp = commit(root, "Set up, with no copy of the guidelines");
  assert.equal(setUp.status, 0, setUp.stdout + setUp.stderr);
  /** Adds to the project a node that cites the node `cited`, and stages the change. */
  const citing = (cited: string) => {
    const path = join(root, "specs", "contracts", "c.json");
    const data = JSON.parse(readFileSync(path, "utf8"));
    data.nodes[0].children = data.nodes[0].children.filter((n: { sid: string }) => n.sid !== sid("cites the guidelines"));
    data.nodes[0].children.push(node("cites the guidelines", { text: `See §${cited}.`, refs: [{ type: "cites", to: cited }] }));
    writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
    sheriff(root, "reindex");
    git(root, "add", "-A");
  };
  // A node that neither the project nor the guidelines hold.
  citing(sid("held nowhere"));
  const refused = commit(root, "Contracts: a node cites a node that does not exist");
  assert.notEqual(refused.status, 0);
  assert.match(refused.stdout + refused.stderr, new RegExp(sid("held nowhere")));
  // The appendix of the tools, which the project does not hold, is delivered with the SpecSheriff tools.
  citing("s-477gtdrkw34dzxw");
  const passed = commit(root, "Contracts: a node cites the appendix of the tools");
  assert.equal(passed.status, 0, passed.stdout + passed.stderr);
});

test("@spec s-477gtdrkw34dzxw the review that the commit-msg hook runs reads the runner's settings from the committing user's git configuration", () => {
  const root = hooked();
  assert.equal(commit(root, "Set up").status, 0);
  const reviewer = fakeReviewer();
  // A global git configuration of the user who commits, separate from the one that the other tests share.
  const global = slashed(join(mkdtempSync(join(tmpdir(), "sheriff-committer-")), "gitconfig"));
  writeFileSync(global, readFileSync(machine.env.GIT_CONFIG_GLOBAL!, "utf8"));
  const env = { ...reviewer.env, GIT_CONFIG_GLOBAL: global };
  for (const [key, value] of [["claudeModel", "the-committer-s-model"], ["claudeFallbackModel", "the-committer-s-fallback"], ["claudeEffort", "low"]]) {
    spawnSync("git", ["config", "--global", `specsheriff.review.${key}`, value!], { cwd: root, encoding: "utf8", env });
  }
  put(root, "src/open.ts", OPEN.replace("return amount;", "return amount * 2;"));
  git(root, "add", "-A");
  const run = spawnSync("git", ["commit", "-qm", `Accounts: opening doubles the amount (${sid("open")})`], { cwd: root, encoding: "utf8", env });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const args = linesOf(reviewer.args).join("\n");
  assert.match(args, /--model the-committer-s-model/);
  assert.match(args, /--fallback-model the-committer-s-fallback/);
  assert.match(args, /--effort low/);
});

test("@spec s-477gtdrkw34dzxw where the SpecSheriff tools can run, each of the pre-commit, commit-msg and pre-push hooks runs the project's own tools for that hook", () => {
  const root = hooked();
  const log = logFile();
  for (const hook of ["pre-commit", "commit-msg", "pre-push"]) loggingTool(root, hook, log);
  git(root, "add", "-A");
  const committed = commit(root, "Set up, with the project's own tools");
  assert.equal(committed.status, 0, committed.stdout + committed.stderr);
  assert.doesNotMatch(committed.stderr, /no check of SpecSheriff ran/);
  const remote = mkdtempSync(join(tmpdir(), "sheriff-remote-"));
  git(remote, "init", "-q", "--bare");
  git(root, "remote", "add", "origin", remote);
  const pushed = git(root, "push", "-q", "origin", "HEAD");
  assert.equal(pushed.status, 0, pushed.stderr);
  assert.doesNotMatch(pushed.stderr, /no check of SpecSheriff ran/);
  assert.deepEqual(linesOf(log), ["pre-commit", "commit-msg", "pre-push"]);
});

test("@spec s-477gtdrkw34dzxw the commit-msg hook runs the project's own tools for that hook before sheriff commit-message", () => {
  const root = hooked();
  assert.equal(commit(root, "Set up").status, 0);
  const log = logFile();
  loggingTool(root, "commit-msg", log);
  put(root, "src/open.ts", OPEN.replace("return amount;", "return amount * 2;"));
  git(root, "add", "-A");
  const refused = commit(root, "Accounts: opening doubles the amount");
  assert.notEqual(refused.status, 0);
  assert.match(refused.stdout + refused.stderr, new RegExp(`code bound to ${sid("open")} .*does not name it`), "sheriff commit-message refuses the message");
  assert.deepEqual(linesOf(log), ["commit-msg"], "the project's own tool has run by then");
});

test("@spec s-477gtdrkw34dzxw the commit-msg hook runs sheriff review only after sheriff commit-message has passed", () => {
  const root = hooked();
  assert.equal(commit(root, "Set up").status, 0);
  const reviewer = fakeReviewer();
  const commitWith = (message: string) => spawnSync("git", ["commit", "-qm", message], { cwd: root, encoding: "utf8", env: reviewer.env });
  put(root, "src/open.ts", OPEN.replace("return amount;", "return amount * 2;"));
  git(root, "add", "-A");
  const refused = commitWith("Accounts: opening doubles the amount");
  assert.notEqual(refused.status, 0);
  assert.match(refused.stdout + refused.stderr, new RegExp(`code bound to ${sid("open")} .*does not name it`));
  assert.deepEqual(linesOf(reviewer.log), [], "no review runs after sheriff commit-message refuses the message");
  const passed = commitWith(`Accounts: opening doubles the amount (${sid("open")})`);
  assert.equal(passed.status, 0, passed.stdout + passed.stderr);
  assert.deepEqual(linesOf(reviewer.log), ["review"], "the review runs once sheriff commit-message has passed");
});

/** A project that sheriff init has set up, committed with a task file that contains the two given steps. */
function withTask(first: string, second: string): string {
  const root = hooked();
  put(root, "sheriff.task.md", taskFile(first, second));
  git(root, "add", "-A");
  const setUp = commit(root, "Set up");
  assert.equal(setUp.status, 0, setUp.stdout + setUp.stderr);
  return root;
}
const taskFile = (first: string, second: string) => `# Accounts\n\n## What is to be solved\nThe amount is wrong.\n\n## Why\nPeople lose money.\n\n## Steps\n${first}${second}`;
const taskStep = (box: string, title: string, what: string) => `- [${box}] **${title}** ${what}\n  Rules: §${sid("open")}\n  Takes into account: none\n`;

test("@spec s-477gtdrkw34dzxw the git hooks give the SpecSheriff tools the environment variables by which the tools tell an agent's commit from a person's and recognise a commit made by git commit --amend", () => {
  const second = taskStep(" ", "Halving", "The amount is halved.");
  const root = withTask(taskStep(" ", "Doubling", "The amount is doubled."), second);
  const said = `Accounts: the amount is doubled (${sid("open")})`;
  const reviewer = fakeReviewer();
  const commitWith = (env: NodeJS.ProcessEnv, ...args: string[]) => {
    git(root, "add", "-A");
    const run = spawnSync("git", ["commit", "-qm", said, ...args], { cwd: root, encoding: "utf8", env: { ...current(reviewer.env), ...env } });
    return { status: run.status, out: run.stdout + run.stderr };
  };
  put(root, "src/open.ts", OPEN.replace("return amount;", "return amount * 2;"));
  const byAgent = commitWith({ CLAUDECODE: "1" });
  assert.notEqual(byAgent.status, 0);
  assert.match(byAgent.out, /^sheriff\.task\.md: the commit changes the system's code and marks no step/m);
  const byPerson = commitWith({});
  assert.equal(byPerson.status, 0, byPerson.out);
  assert.match(byPerson.out, /^sheriff\.task\.md: reported: the commit changes the system's code and marks no step/m);

  put(root, "src/open.ts", OPEN.replace("return amount;", "return 2 * amount;"));
  put(root, "sheriff.task.md", taskFile(taskStep("x", "Doubling", "The amount is doubled."), second));
  const marking = commitWith({ CLAUDECODE: "1" });
  assert.equal(marking.status, 0, marking.out);
  // The step that the replaced commit marked is changed, which only a commit that replaces it may do.
  put(root, "sheriff.task.md", taskFile(taskStep("x", "Doubling", "The amount is multiplied by two."), second));
  const amending = commitWith({ CLAUDECODE: "1" }, "--amend");
  assert.equal(amending.status, 0, amending.out);
  put(root, "sheriff.task.md", taskFile(taskStep("x", "Doubling", "The amount is doubled once more."), second));
  const later = commitWith({ CLAUDECODE: "1" });
  assert.notEqual(later.status, 0);
  assert.match(later.out, /"Doubling" was marked as done before the commit and is changed/);
});

test("@spec s-epaw9sgyaajzn8g after an agent's edit that changes the code, no check refuses the edit because no step of the task file is marked as done", () => {
  const root = withTask(taskStep(" ", "Doubling", "The amount is doubled."), "");
  put(root, "src/open.ts", OPEN.replace("return amount;", "return amount * 2;"));
  const run = pluginHook("after-edit", { ...machine, env: { ...machine.env, CLAUDECODE: "1" } }, root);
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout, "");
});

test("@spec s-33ayhgzqvqcf8qu a commit that the reviewer refuses in the commit-msg hook is added to the log of the clone, also where the commit is made in a linked working tree", () => {
  const root = hooked();
  assert.equal(commit(root, "Set up").status, 0);
  const linked = join(mkdtempSync(join(tmpdir(), "sheriff-worktree-")), "linked");
  assert.equal(git(root, "worktree", "add", "-q", linked).status, 0);
  const finding = { nodes: [sid("open")], judgement: "tests", file: null, line: null, problem: "no test checks the doubled amount" };
  const reviewer = fakeReviewer({ verdict: "refuse", findings: [finding] });
  for (const tree of [root, linked]) {
    writing(tree);
    put(tree, "src/open.ts", OPEN.replace("return amount;", "return amount * 2;"));
    git(tree, "add", "-A");
    const refused = spawnSync("git", ["commit", "-qm", `From ${tree === root ? "the main" : "a linked"} working tree (${sid("open")})`], { cwd: tree, encoding: "utf8", env: current(reviewer.env) });
    assert.notEqual(refused.status, 0);
    assert.match(refused.stdout + refused.stderr, /no test checks the doubled amount/);
    assert.doesNotMatch(refused.stdout + refused.stderr, /could not be added/);
  }
  const log = linesOf(join(root, ".git", "specsheriff", "refusals.jsonl")).map((l) => JSON.parse(l));
  assert.deepEqual(log.map(({ subject, findings }) => ({ subject, findings })), [
    { subject: `From the main working tree (${sid("open")})`, findings: [finding] },
    { subject: `From a linked working tree (${sid("open")})`, findings: [finding] },
  ]);
});

test("@spec s-syq7zumxwe573jt in the commit-msg hook, on the second attempt at a step, the reviewer is given the findings of the first refusal and the differences between what the two attempts commit, even where git commit is given -a or the paths of the files to commit", () => {
  const root = withTask(taskStep(" ", "Doubling", "The amount is doubled."), "");
  const finding = { nodes: [sid("open")], judgement: "tests", file: null, line: null, problem: "no test checks the doubled amount" };
  const reviewer = fakeReviewer({ verdict: "refuse", findings: [finding] });
  const attempt = (...args: string[]) => {
    const run = spawnSync("git", ["commit", "-qm", `Accounts: the amount is doubled (${sid("open")})`, ...args], { cwd: root, encoding: "utf8", env: current(reviewer.env) });
    assert.match(run.stdout + run.stderr, /no test checks the doubled amount/);
    return JSON.parse(linesOf(reviewer.seen).at(-1)!).input as string;
  };
  const since = (input: string) => input.split("\n# The changes made since the earlier review\n")[1];
  put(root, "sheriff.task.md", taskFile(taskStep("x", "Doubling", "The amount is doubled."), ""));
  put(root, "src/open.ts", OPEN.replace("return amount;", "return amount * 2;"));
  assert.equal(since(attempt("-a")), undefined);
  put(root, "src/open.ts", OPEN.replace("return amount;", "return 2 * amount;"));
  // A change that the second attempt does not commit.
  put(root, "README.md", "Not committed.\n");
  const second = attempt("src/open.ts", "sheriff.task.md");
  assert.match(second, /"problem": "no test checks the doubled amount"/);
  assert.deepEqual(since(second)!.split("\n").filter((line) => /^[+-](?![+-]{2} )/.test(line)), ["-  return amount * 2;", "+  return 2 * amount;"]);
});

test("@spec s-477gtdrkw34dzxw the commit-msg hook copies what is staged into a separate directory, together with the files outside specs/ that git ignores, so that a project's generator, run there by sheriff review, finds a library installed for the project", () => {
  const root = hooked();
  withGenerator(root);
  // The fixture's guidelines lack the rule that the generator's rule refines, which the checks of the commit need.
  const path = join(root, "specs", "_guidelines", "spec.json");
  const base = JSON.parse(readFileSync(path, "utf8"));
  base.nodes[0].children.push({ ...node("a project's own generators"), sid: OWN_GENERATORS });
  writeFileSync(path, JSON.stringify(base, null, 2) + "\n");
  sheriff(root, "reindex");
  sheriff(root, "approve", OWN_GENERATORS);
  // The generator imports a library that git ignores, so it runs only where that library is present. It records whether its
  // directory contains notes.txt, a file of the working tree that is not staged.
  withLibrary(root);
  const log = logFile();
  const gen = join(root, "gen.mjs");
  writeFileSync(gen, `import { appendFileSync, existsSync } from "node:fs";\nappendFileSync(${JSON.stringify(log)}, "generator, notes.txt " + (existsSync("notes.txt") ? "present" : "absent") + "\\n");\n${readFileSync(gen, "utf8")}`);
  sheriff(root, "types");
  sheriff(root, "reindex");
  git(root, "add", "-A");
  assert.equal(git(root, "commit", "-qnm", "Set up, with a generator").status, 0);
  // The project's own tool for the commit-msg hook marks where the lines that the hook's later steps append begin.
  loggingTool(root, "commit-msg", log);
  put(root, "notes.txt", "Not staged.\n");
  put(root, "README.md", "Reworded.\n");
  git(root, "add", "README.md", ".githooks");
  const run = commit(root, "Docs: the readme reworded");
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const lines = linesOf(log);
  const after = lines.slice(lines.indexOf("commit-msg") + 1);
  assert.ok(lines.includes("commit-msg") && after.length > 0, lines.join("\n"));
  assert.ok(after.every((line) => line === "generator, notes.txt absent"), lines.join("\n"));
});

/** Gives a project a bare repository on disk as its origin. */
function withOrigin(root: string): string {
  const remote = mkdtempSync(join(tmpdir(), "sheriff-remote-"));
  git(remote, "init", "-q", "--bare");
  git(root, "remote", "add", "origin", remote);
  return root;
}
/** A project that sheriff init has set up, with all of its files committed. Its specification is a draft, so no test runs before a push. */
function drafted(): string {
  const root = withOrigin(hooked());
  commitAll(root, "Set up");
  return root;
}
/** Adds to a project, without the git hooks, the two commits of a task that makes the code of "open" return `amount`, and returns the last one. */
function finishTask(root: string, title: string, amount: string): string {
  put(root, "src/open.ts", OPEN.replace("return amount;", `return ${amount};`));
  put(root, "sheriff.task.md", taskText(title, stepText("Changing the amount.", cite("open"))));
  commitAll(root, `Accounts: ${title} (${sid("open")})`);
  rmSync(join(root, "sheriff.task.md"));
  return commitAll(root, `Accounts: ${title} is finished`);
}
/** Pushes the given refs on a machine where the CLI of the reviewer's runner is the given fake. */
function push(root: string, reviewer: { env: NodeJS.ProcessEnv }, ...refs: string[]) {
  const { status, stderr } = spawnSync("git", ["push", "-q", "origin", ...refs], { cwd: root, encoding: "utf8", env: current(reviewer.env) });
  return { status, stderr };
}
/** Adds an entry for the `strict` flag to the settings (s-d3nkw9b6mn98vuw), in a commit made without the git hooks. */
function strict(root: string, on: boolean): void {
  const path = join(root, "sheriff.config.json");
  const settings = JSON.parse(readFileSync(path, "utf8"));
  writeFileSync(path, JSON.stringify({ ...settings, strict: [...(settings.strict ?? []), { on, by: OWNER }] }, null, 2) + "\n");
  commitAll(root, `The strict flag is ${on ? "on" : "off"}`);
}
/** Changes the code of "open" in a commit that marks no step of a task and is made without the git hooks, and returns the commit's hash. */
function unplanned(root: string, n: number): string {
  put(root, "src/open.ts", OPEN.replace("return amount;", `return amount * ${n};`));
  return commitAll(root, `Accounts: times ${n} (${sid("open")})`);
}
/** Without the git hooks, commits a task file in which no step is marked as done, so that later commits are judged. */
function planned(root: string): string {
  put(root, "sheriff.task.md", taskText("Amounts", stepText("Changing the amount.", cite("open"), { done: false })));
  commitAll(root, "The task");
  return root;
}
/** The hashes that a git hook named on its standard error, in the order in which it named them. */
const hashesIn = (stderr: string) => stderr.match(/\b[0-9a-f]{40}\b/g) ?? [];
const WRONG = { nodes: [sid("open")], judgement: "code", file: "src/open.ts", line: 3, problem: "the amount is wrong" };
const REFUSAL = { verdict: "refuse", findings: [WRONG] };

test("@spec s-477gtdrkw34dzxw the pre-push hook compares the working tree with the pushed commit, then looks for commits that change the code and mark no step, then runs sheriff review for the finished task, and then runs the tests, and stops as soon as one of these actions gives it a reason to refuse the push", () => {
  const root = pushing();
  const tests = logFile();
  testCommand(root, `echo tests >> '${tests}'`);
  finishTask(root, "Amounts", "amount * 2");
  strict(root, true);
  const unmarked = unplanned(root, 3);
  const refusing = fakeReviewer(REFUSAL);
  put(root, "notes.txt", "a draft\n");
  const differing = push(root, refusing, "HEAD");
  assert.notEqual(differing.status, 0);
  assert.match(differing.stderr, /notes\.txt/);
  assert.deepEqual(hashesIn(differing.stderr), [], "no commit is looked for");
  assert.deepEqual([linesOf(refusing.log), linesOf(tests)], [[], []], "neither the review nor the tests run");
  rmSync(join(root, "notes.txt"));
  const outside = push(root, refusing, "HEAD");
  assert.notEqual(outside.status, 0);
  assert.deepEqual(hashesIn(outside.stderr), [unmarked]);
  assert.deepEqual([linesOf(refusing.log), linesOf(tests)], [[], []], "neither the review nor the tests run");
  strict(root, false);
  const refused = push(root, refusing, "HEAD");
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /the amount is wrong/);
  assert.deepEqual([linesOf(refusing.log), linesOf(tests)], [["review"], []], "the tests do not run");
  const passing = fakeReviewer();
  const pushed = push(root, passing, "HEAD");
  assert.equal(pushed.status, 0, pushed.stderr);
  assert.deepEqual([linesOf(passing.log), linesOf(tests)], [["review"], ["tests"]]);
});

test("@spec s-ytrb9nt89v5794k on a push, names, in a single warning, all the commits that change the code and mark no step, except those that a remote-tracking branch contains", () => {
  const root = planned(drafted());
  const first = [unplanned(root, 2), unplanned(root, 3)];
  const warned = push(root, fakeReviewer(), "HEAD");
  assert.equal(warned.status, 0, warned.stderr);
  assert.deepEqual(hashesIn(warned.stderr).sort(), first.sort());
  assert.equal(warned.stderr.match(/mark no step of the task file as done/g)?.length, 1, warned.stderr);
  const later = unplanned(root, 4);
  assert.deepEqual(hashesIn(push(root, fakeReviewer(), "HEAD").stderr), [later]);
});

test("@spec s-ytrb9nt89v5794k refuses a push where the strict flag is on as a found commit leaves it and no entry for the flag has been added since, and says what lets the push pass", () => {
  const root = planned(drafted());
  strict(root, true);
  const commit = unplanned(root, 2);
  const refused = push(root, fakeReviewer(), "HEAD");
  assert.notEqual(refused.status, 0);
  assert.deepEqual(hashesIn(refused.stderr), [commit]);
  assert.match(refused.stderr, /either of the following lets the push pass/i);
  assert.match(refused.stderr, /After the push, an owner can turn it on again/);
  strict(root, false);
  const warned = push(root, fakeReviewer(), "HEAD");
  assert.equal(warned.status, 0, warned.stderr);
  assert.deepEqual(hashesIn(warned.stderr), [commit]);
  assert.doesNotMatch(warned.stderr, /lets the push pass/);
});

test("@spec s-ytrb9nt89v5794k on a push, judges the commits of each pushed ref by the strict flag's entries in the commit that the ref points to, and refuses the push if there is a reason to refuse it for at least one ref", () => {
  const root = planned(drafted());
  strict(root, true);
  const commit = unplanned(root, 2);
  git(root, "branch", "as-it-was");
  strict(root, false);
  const both = push(root, fakeReviewer(), "HEAD", "as-it-was");
  assert.notEqual(both.status, 0);
  assert.deepEqual(hashesIn(both.stderr), [commit]);
  const one = push(root, fakeReviewer(), "HEAD");
  assert.equal(one.status, 0, one.stderr);
  git(root, "checkout", "-q", "-b", "halves");
  const halved = unplanned(root, 0.5);
  git(root, "checkout", "-q", "-b", "quarters", "HEAD~1");
  const quartered = unplanned(root, 0.25);
  assert.deepEqual(hashesIn(push(root, fakeReviewer(), "halves", "quarters").stderr).sort(), [halved, quartered].sort());
});

test("@spec s-ytrb9nt89v5794k on a push, follows only the first parents, so that no commit that a merge commit brought in is named, and names only once a commit that both a pushed branch and a pushed tag contain", () => {
  const root = planned(drafted());
  git(root, "checkout", "-q", "-b", "side");
  unplanned(root, 2);
  git(root, "checkout", "-q", "-");
  git(root, "merge", "-q", "--no-ff", "--no-commit", "side");
  commitAll(root, "The merge of side");
  const commit = unplanned(root, 3);
  git(root, "tag", "-a", "v1", "-m", "v1");
  const pushed = push(root, fakeReviewer(), "HEAD", "refs/tags/v1");
  assert.equal(pushed.status, 0, pushed.stderr);
  assert.deepEqual(hashesIn(pushed.stderr), [commit]);
  unplanned(root, 4);
  const deleting = push(root, fakeReviewer(), ":refs/tags/v1");
  assert.equal(deleting.status, 0, deleting.stderr);
  assert.deepEqual(hashesIn(deleting.stderr), [], "a push that only deletes a ref sends no commit");
});

test("@spec s-ytrb9nt89v5794k when git merge makes a merge commit, the commit-msg hook refuses it because of a merged commit that marks no step, but gives only a warning after an owner has turned the strict flag off", () => {
  const root = planned(drafted());
  strict(root, true);
  git(root, "checkout", "-q", "-b", "side");
  const commit = unplanned(root, 2);
  git(root, "checkout", "-q", "-");
  const merge = () => {
    const run = spawnSync("git", ["merge", "-q", "--no-ff", "-m", "The merge of side", "side"], { cwd: root, encoding: "utf8", env: current(fakeReviewer().env) });
    return { status: run.status, out: run.stdout + run.stderr };
  };
  const refused = merge();
  assert.notEqual(refused.status, 0, refused.out);
  assert.deepEqual(hashesIn(refused.out), [commit], refused.out);
  git(root, "reset", "-q", "--hard");
  strict(root, false);
  const warned = merge();
  assert.equal(warned.status, 0, warned.out);
  assert.deepEqual(hashesIn(warned.out), [commit], warned.out);
  assert.equal(git(root, "log", "-1", "--format=%s").stdout.trim(), "The merge of side");
});

test("@spec s-epaw9sgyaajzn8g on a push, the check that finds a commit that changes the code and marks no step is made whether or not the tests run", () => {
  for (const testsRun of [true, false]) {
    const root = planned(testsRun ? pushing() : drafted());
    const tests = logFile();
    if (testsRun) testCommand(root, `echo tests >> '${tests}'`);
    const commit = unplanned(root, 2);
    const pushed = push(root, fakeReviewer(), "HEAD");
    assert.equal(pushed.status, 0, pushed.stderr);
    assert.deepEqual(hashesIn(pushed.stderr), [commit]);
    assert.deepEqual(linesOf(tests), testsRun ? ["tests"] : []);
  }
});

/** Adds to a project a generator that needs a library that git ignores. `sheriff review` can tell that a file is generated, and so exclude it from the files that a task changed, only where the generator finds that library. */
function generatingWithLibrary(root: string): void {
  withGenerator(root);
  withLibrary(root);
  sheriff(root, "types");
  sheriff(root, "reindex");
}

test("@spec s-477gtdrkw34dzxw for the review of a task, the pre-push hook writes out the files of the commit whose files the reviewer judges to a directory of its own, with the files that git ignores, and runs sheriff review there", () => {
  const root = drafted();
  const main = git(root, "branch", "--show-current").stdout.trim();
  put(root, ".gitignore", "md-version/\nspecs/_map/\nnode_modules/\n");
  commitAll(root, "The libraries are ignored");
  git(root, "checkout", "-q", "-b", "work");
  generatingWithLibrary(root);
  finishTask(root, "Amounts", "amount * 2");
  put(root, "src/open.ts", OPEN.replace("return amount;", "return amount * 4;"));
  commitAll(root, "A later change");
  git(root, "checkout", "-q", main);
  put(root, "src/open.ts", OPEN.replace("return amount;", "return amount * 9;"));
  git(root, "add", "-A");
  put(root, "notes.txt", "Not staged.\n");
  const status = git(root, "status", "--porcelain").stdout;
  const reviewer = fakeReviewer();
  const pushed = push(root, reviewer, "work");
  assert.equal(pushed.status, 0, pushed.stderr);
  const [seen, ...others] = linesOf(reviewer.seen).map((line) => JSON.parse(line));
  assert.deepEqual(others, []);
  assert.match(seen.open, /return amount \* 4;/);
  assert.match(seen.input, /^- src\/open\.ts$/m);
  assert.doesNotMatch(seen.input, /^- gen\/titles\.txt$/m, "the generator found its library");
  assert.equal(git(root, "status", "--porcelain").stdout, status, "what is staged and the working tree stay as they were");
});

test("@spec s-6xq3kzr8wfm2n7p the pre-push hook places the files that git ignores in the directory into which it writes out the files of a pushed commit, so that a project's generator finds a library installed for the project", () => {
  const root = drafted();
  generatingWithLibrary(root);
  finishTask(root, "Amounts", "amount * 2");
  const reviewer = fakeReviewer();
  const generatedIsNamed = (ref: string) => {
    const pushed = push(root, reviewer, `HEAD:refs/heads/${ref}`);
    assert.equal(pushed.status, 0, pushed.stderr);
    git(root, "update-ref", "-d", `refs/remotes/origin/${ref}`);
    return /^- gen\/titles\.txt$/m.test(JSON.parse(linesOf(reviewer.seen).at(-1)!).input);
  };
  assert.equal(generatedIsNamed("with"), false, "the generator found its library");
  rmSync(join(root, "node_modules"), { recursive: true });
  assert.equal(generatedIsNamed("without"), true, "without the library, the generator fails");
});

test("@spec s-3bupkra3tg7wd6c a push that sends the last commit of a task runs the reviewer once, and is refused where the verdict refuses the task. No other push runs the reviewer", () => {
  const root = drafted();
  const last = finishTask(root, "Amounts", "amount * 2");
  const passing = fakeReviewer();
  const earlier = push(root, passing, `${last}~1:refs/heads/work`);
  assert.equal(earlier.status, 0, earlier.stderr);
  assert.deepEqual(linesOf(passing.log), [], "the push does not send the last commit");
  const refused = push(root, fakeReviewer(REFUSAL), "HEAD");
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, new RegExp(`^the task "Amounts": src/open\\.ts:3: ${sid("open")}: the amount is wrong$`, "m"));
  git(root, "tag", "-a", "v1", "-m", "v1");
  const tagged = push(root, fakeReviewer(REFUSAL), "v1");
  assert.notEqual(tagged.status, 0, "a tag also sends the last commit");
  const pushed = push(root, passing, "HEAD:refs/heads/work");
  assert.equal(pushed.status, 0, pushed.stderr);
  assert.deepEqual(linesOf(passing.log), ["review"]);
  for (const ref of ["HEAD:refs/heads/another", "v1", ":refs/heads/work"]) {
    const again = push(root, passing, ref);
    assert.equal(again.status, 0, again.stderr);
  }
  assert.deepEqual(linesOf(passing.log), ["review"], "a remote-tracking branch contains the last commit");
});

test("@spec s-3bupkra3tg7wd6c where several refs of a push contain the last commit of a task, the pre-push hook has the task reviewed once, on the files of the commit pointed to by the first of these refs that git passes to the hook", () => {
  const root = drafted();
  const passed = logFile();
  put(root, ".githooks/pre-push.d/refs.sh", `#!/bin/sh\ncat >> '${passed}'\n`);
  finishTask(root, "Amounts", "amount * 2");
  const factors = new Map<string, number>();
  for (const factor of [4, 5]) {
    put(root, "src/open.ts", OPEN.replace("return amount;", `return amount * ${factor};`));
    factors.set(commitAll(root, `A later change, ${factor}`), factor);
  }
  const commits = [...factors.keys()];
  const judged = [commits, [...commits].reverse()].map((order, i) => {
    rmSync(passed, { force: true });
    const reviewer = fakeReviewer();
    const branches = order.map((_, n) => `push-${i}-${n}`);
    const pushed = push(root, reviewer, ...order.map((commit, n) => `${commit}:refs/heads/${branches[n]}`));
    assert.equal(pushed.status, 0, pushed.stderr);
    // Without the remote-tracking branches, the next push finishes the task again.
    for (const branch of branches) git(root, "update-ref", "-d", `refs/remotes/origin/${branch}`);
    const first = linesOf(passed)[0]!.split(" ")[1]!;
    const seen = linesOf(reviewer.seen).map((line) => JSON.parse(line).open);
    assert.equal(seen.length, 1, "the task is reviewed once");
    assert.ok(seen[0].includes(`return amount * ${factors.get(first)};`), seen[0]);
    return first;
  });
  assert.deepEqual(judged, commits, "git passes the refs of the two pushes in opposite orders");
});

test("@spec s-33ayhgzqvqcf8qu where sheriff review refuses several tasks on one push, it adds one line to the log for each of them", () => {
  const root = drafted();
  finishTask(root, "Amounts", "amount * 2");
  const pushedCommit = finishTask(root, "More amounts", "amount * 3");
  const refused = push(root, fakeReviewer(REFUSAL), "HEAD");
  assert.notEqual(refused.status, 0);
  const log = linesOf(join(root, ".git", "specsheriff", "refusals.jsonl")).map((line) => JSON.parse(line));
  assert.deepEqual(log.map(({ subject }) => subject).sort(), ["Amounts", "More amounts"]);
  for (const { commit: judged, findings } of log) assert.deepEqual([judged, findings], [pushedCommit, [WRONG]]);
});

test("@spec s-b6qdtghnyha3fhk the pre-push hook says that no test ran, but only where it has found no reason to refuse the push", () => {
  const root = drafted();
  finishTask(root, "Amounts", "amount * 2");
  const refused = push(root, fakeReviewer(REFUSAL), "HEAD");
  assert.notEqual(refused.status, 0);
  assert.doesNotMatch(refused.stderr, /no test ran/);
  const pushed = push(root, fakeReviewer(), "HEAD");
  assert.equal(pushed.status, 0, pushed.stderr);
  assert.match(pushed.stderr, /no test ran/);
  put(root, ".githooks/pre-push.d/fails.sh", "#!/bin/sh\nexit 1\n");
  commitAll(root, "A tool that fails");
  const failed = push(root, fakeReviewer(), "HEAD");
  assert.notEqual(failed.status, 0);
  assert.doesNotMatch(failed.stderr, /no test ran/);
});

/**
 * A project with all of its files committed. The project has the following of its own:
 * - two tools named `tidy`, one for the pre-commit hook and one for the pre-push hook. The project's guidelines list both as tools that rewrite files;
 * - a generator named `generator`;
 * - two tools named `scan`, one for each of these hooks. This name comes before `tidy` in byte order;
 * - a check named `check`.
 *
 * Each of these appends its name to the file `log` when it runs. The function `during` runs an action. During the action, each of these whose
 * name is in `failing` fails. The function returns the result of the action and the lines that the action added to the log, without repeated lines.
 */
function withOwnSteps(log: string) {
  const root = hooked();
  const guidelines = (name: string, change: (children: object[]) => void) => {
    const path = join(root, "specs", "_guidelines", name);
    const data = JSON.parse(readFileSync(path, "utf8"));
    change(data.nodes[0].children);
    writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
  };
  const OWN_CHECKS = "s-2fau85dfyyeq66m";
  const refined = { [ORDER_RULE]: "the order of tools and checks", [OWN_GENERATORS]: "a project's own generators", [OWN_CHECKS]: "a project's own checks" };
  guidelines("spec.json", (children) => children.push(...Object.entries(refined).map(([id, name]) => ({ ...node(name), sid: id }))));
  withGenerator(root);
  guidelines("project.json", (children) => children.push(
    node("our rewriters", { refs: [{ type: "refines", to: ORDER_RULE }], list: { of: "the tools that rewrite files", members: ["pre-commit.d/tidy.sh", "pre-push.d/tidy.sh"] } }),
    node("our checks", { refs: [{ type: "refines", to: OWN_CHECKS }], list: { of: "the project's own checks", members: ["check"] } }),
  ));
  const settings = join(root, "sheriff.config.json");
  const checks = [{ rule: sid("our checks"), name: "check", command: "node check.mjs", code: ["check.mjs"], tests: [] }];
  writeFileSync(settings, JSON.stringify({ ...JSON.parse(readFileSync(settings, "utf8")), checks }, null, 2) + "\n");
  sheriff(root, "reindex");
  sheriff(root, "approve", ...Object.keys(refined), sid("our rewriters"), sid("our checks"));
  sheriff(root, "types");
  sheriff(root, "reindex");
  // A tool, the generator or the check fails where a file named `<log>-<its name>` exists.
  for (const path of ["pre-commit.d/tidy", "pre-commit.d/scan", "pre-push.d/tidy", "pre-push.d/scan"]) {
    const name = path.split("/")[1];
    put(root, `.githooks/${path}.sh`, `#!/bin/sh\necho ${name} >> '${log}'\n[ ! -e '${log}-${name}' ]\n`);
  }
  const logging = (name: string) => `import { appendFileSync, existsSync } from "node:fs";\nappendFileSync("${log}", "${name}\\n");\nif (existsSync("${log}-${name}")) throw new Error("the ${name} fails");\n`;
  put(root, "gen.mjs", logging("generator") + readFileSync(join(root, "gen.mjs"), "utf8"));
  put(root, "check.mjs", `${logging("check")}process.stdin.resume();\n`);
  commitAll(root, "Set up");
  const during = <T>(failing: string[], action: () => T): { result: T; ran: string[] } => {
    for (const name of failing) writeFileSync(`${log}-${name}`, "");
    rmSync(log, { force: true });
    const result = action();
    for (const name of failing) rmSync(`${log}-${name}`);
    return { result, ran: [...new Set(linesOf(log))] };
  };
  return { root, during };
}
/** Commits everything in the working tree through the git hooks. It returns the exit status, and the output of git and of the hooks as a single string. */
function commitEverything(root: string) {
  const { status, stdout } = spawnSync("sh", ["-c", "git add -A && git commit -qm 'Docs: a change' 2>&1"], { cwd: root, encoding: "utf8", env: current(machine.env) });
  return { status, said: stdout };
}
const OWN_STEPS = ["tidy", "generator", "scan", "check"];
/** For each step in OWN_STEPS, in the same order, what is printed when that step fails. */
const FAILURES = [/tidy\.sh failed/, /the generator fails/, /scan\.sh failed/, /the check fails/];
/** One change for each of `sheriff validate`, `sheriff binding` and `sheriff citations`, which only that command refuses, and what the command then prints. */
const BREACHES: Array<{ breach: (root: string) => void; said: RegExp }> = [
  { breach: (root) => put(root, "specs/contracts/c.json", readFileSync(join(root, "specs/contracts/c.json"), "utf8").replace(/"location": "contracts\/1"/, '"location": "contracts/77"')), said: /contracts\/77/ },
  { breach: (root) => put(root, "src/open.ts", OPEN + "export function close() {}\n"), said: /close carries no SpecTag/ },
  { breach: (root) => put(root, "README.md", `See ${cite("no such node")}.\n`), said: new RegExp(`README\\.md.*${sid("no such node")}`) },
];
/** Checks that the text matches each of the patterns, and that the first match of each comes after the first match of the pattern before it. */
function assertOrder(text: string, patterns: RegExp[]): void {
  const places = patterns.map((pattern) => text.search(pattern));
  assert.ok(places.every((place, i) => place > (places[i - 1] ?? -1)), `${places.join(", ")}\n${text}`);
}

test("@spec s-pcnyfp7gev7syax on a commit, the project's own tools that rewrite files run first, then its generators, then the rest of its own tools and its own checks, and then the SpecSheriff checks. Every one of these runs regardless of what failed before it", () => {
  const { root, during } = withOwnSteps(logFile());
  put(root, "notes.txt", "A note.\n");
  const passed = during([], () => commitEverything(root));
  assert.equal(passed.result.status, 0, passed.result.said);
  assert.deepEqual(passed.ran, OWN_STEPS);
  for (const { breach } of BREACHES) breach(root);
  const refused = during(OWN_STEPS, () => commitEverything(root));
  assert.notEqual(refused.result.status, 0);
  assert.deepEqual(refused.ran, OWN_STEPS);
  for (const { said } of BREACHES) assertOrder(refused.result.said, [...FAILURES, said]);
});

test("@spec s-pcnyfp7gev7syax a commit is refused where any one of the project's own tools, generators and checks fails, and where any one SpecSheriff check fails", () => {
  const { root, during } = withOwnSteps(logFile());
  put(root, "notes.txt", "A note.\n");
  for (const [i, failing] of OWN_STEPS.entries()) {
    const { result } = during([failing], () => commitEverything(root));
    assert.notEqual(result.status, 0, failing);
    assert.match(result.said, FAILURES[i]!);
  }
  for (const { breach, said } of BREACHES) {
    breach(root);
    const { status, said: output } = commitEverything(root);
    assert.notEqual(status, 0, output);
    assert.match(output, said);
    for (const other of BREACHES) if (other.said !== said) assert.doesNotMatch(output, other.said);
    git(root, "reset", "-q", "--hard");
  }
});

test("@spec s-pcnyfp7gev7syax on a commit, the check for a key written more than once and the validation against the schema run after the project's own tools that rewrite files. The project's own checks and the other SpecSheriff checks run only after both have passed", () => {
  const { root, during } = withOwnSteps(logFile());
  for (const { breach } of BREACHES) breach(root);
  const path = join(root, "specs", "contracts", "c.json");
  const text = readFileSync(path, "utf8");
  for (const [broken, said] of [['"status": "draft",\n      "status": ', /is written 2 times in one object/], ['"unknown": 1,\n      "status": ', /unknown/]] as const) {
    writeFileSync(path, text.replace('"status": ', broken));
    const { result, ran } = during(["tidy"], () => commitEverything(root));
    assert.notEqual(result.status, 0);
    assertOrder(result.said, [FAILURES[0]!, said]);
    for (const other of BREACHES) assert.doesNotMatch(result.said, other.said);
    assert.ok(ran.includes("scan") && !ran.includes("check"), ran.join(", "));
  }
});

test("@spec s-pcnyfp7gev7syax on a push, the project's own tools that rewrite files run first, then the rest of its own tools, and then the reviewer of a finished task, even where some of these tools have failed", () => {
  const reviewer = fakeReviewer();
  const { root, during } = withOwnSteps(reviewer.log);
  withOrigin(root);
  finishTask(root, "Amounts", "amount * 2");
  for (const failing of [["tidy", "scan"], ["tidy"], ["scan"], []]) {
    const { result, ran } = during(failing, () => push(root, reviewer, "HEAD"));
    assert.equal(result.status === 0, failing.length === 0, result.stderr);
    // sheriff review runs the generator to find out which of the changed files are generated.
    assert.deepEqual(ran, ["tidy", "scan", "generator", "review"], result.stderr);
  }
});

test("@spec s-pcnyfp7gev7syax on a push, the tests of the system's code run even where one of the project's own tools has failed, and the push is refused", () => {
  const root = pushing();
  const log = logFile();
  put(root, ".githooks/pre-push.d/fails.sh", `#!/bin/sh\necho tool >> '${log}'\nexit 1\n`);
  git(root, "add", "-A");
  testCommand(root, `echo tests >> '${log}'`);
  const { status, stderr } = git(root, "push", "-q", "origin", "HEAD");
  assert.notEqual(status, 0);
  assert.match(stderr, /fails\.sh failed/);
  assert.deepEqual(linesOf(log), ["tool", "tests"]);
});

/** Deletes a commit's object, so that git can no longer read the history that leads to the commit. */
function loseCommit(root: string, commit: string): void {
  const lost = git(root, "rev-parse", commit).stdout.trim();
  const object = join(root, ".git", "objects", lost.slice(0, 2), lost.slice(2));
  chmodSync(object, 0o666);
  rmSync(object);
}

test("@spec s-pcnyfp7gev7syax the pre-push hook refuses a push where the SpecSheriff tools fail while they look for the commits that mark no step", () => {
  const root = drafted();
  loseCommit(root, `${finishTask(root, "Amounts", "amount * 2")}~2`);
  const refused = push(root, fakeReviewer(), "HEAD");
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /the push is refused, since the SpecSheriff tools could not read the commits that it sends/);
});

test("@spec s-pcnyfp7gev7syax the pre-push hook refuses a push where the SpecSheriff tools fail while they look for the tasks that the push finishes", () => {
  const root = drafted();
  git(root, "checkout", "-q", "-b", "side");
  const last = finishTask(root, "Amounts", "amount * 2");
  git(root, "checkout", "-q", "-");
  git(root, "merge", "-q", "--no-ff", "--no-commit", "side");
  commitAll(root, "The merge of side");
  // Only the history of the merged branch can no longer be read. The commits that the merge brought in are not judged by their steps.
  loseCommit(root, `${last}~1`);
  const refused = push(root, fakeReviewer(), "HEAD");
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /the push is refused, since the SpecSheriff tools could not find the tasks that it finishes/);
});

test("@spec s-pcnyfp7gev7syax where the SpecSheriff tools cannot run, the project's own tools still run on a commit and on a push, and the git hook says that no SpecSheriff check ran. The commit or the push is refused only where one of the project's own tools fails", () => {
  const root = hooked();
  commitAll(root, "Set up");
  withOrigin(root);
  const log = logFile();
  // The tool `a` fails where a file named `<log>-fails` exists.
  for (const hook of ["pre-commit", "pre-push"]) {
    put(root, `.githooks/${hook}.d/a.sh`, `#!/bin/sh\necho '${hook} a' >> '${log}'\n[ ! -e '${log}-fails' ]\n`);
    put(root, `.githooks/${hook}.d/b.sh`, `#!/bin/sh\necho '${hook} b' >> '${log}'\n`);
  }
  // On this machine, the hooks find no SpecSheriff tools.
  const { env } = plugins();
  for (const [hook, args] of [["pre-commit", ["commit", "-q", "--allow-empty", "-m", "A change"]], ["pre-push", ["push", "-q", "origin", "HEAD"]]] as const) {
    for (const fails of [true, false]) {
      if (fails) writeFileSync(`${log}-fails`, "");
      else rmSync(`${log}-fails`);
      rmSync(log, { force: true });
      const { status, stderr } = spawnSync("git", args, { cwd: root, encoding: "utf8", env });
      assert.equal(status === 0, !fails, `${hook}: ${stderr}`);
      assert.match(stderr, /no check of SpecSheriff ran/, hook);
      assert.deepEqual(linesOf(log), [`${hook} a`, `${hook} b`]);
    }
  }
});

/** The PATH without the directories that hold Node.js, so that a hook finds no Node.js on it. */
const pathWithoutNode = () => (process.env.PATH ?? "").split(delimiter).filter((d) => !existsSync(join(d, "node")) && !existsSync(join(d, "node.exe"))).join(delimiter);


test("@spec s-4mej6ccn7xu3d3p where the SpecSheriff tools cannot run, the pre-push hook lets the push through, says that the SpecSheriff tools ran no check and gives the reason", () => {
  const root = project();
  git(root, "config", "user.email", OWNER);
  git(root, "config", "user.name", "Owner");
  sheriff(root, "init");
  git(root, "add", "-A");
  assert.equal(git(root, "commit", "-qnm", "Set up").status, 0);
  const remote = mkdtempSync(join(tmpdir(), "sheriff-remote-"));
  git(remote, "init", "-q", "--bare");
  git(root, "remote", "add", "origin", remote);
  // A machine whose plugin for Claude Code keeps its copy of the SpecSheriff tools, which the Node.js on the PATH may not run.
  const p = plugins();
  claudeHook("SessionStart", p, root);
  const need = JSON.parse(readFileSync(`${TOOLS}/package.json`, "utf8")).engines.node.replace(/^>=\s*/, "").replaceAll(".", "\\.");
  const cases: Array<[NodeJS.ProcessEnv, RegExp]> = [
    [plugins().env, /the hook found no plugin's SpecSheriff tools in the directories where it looks for them/],
    [{ ...p.env, PATH: pathWithNode("18.0.0") }, new RegExp(`the SpecSheriff tools need Node\\.js ${need} or later, and this machine runs Node\\.js 18\\.0\\.0`)],
    [{ ...p.env, PATH: pathWithoutNode() }, new RegExp(`Node\\.js is missing, and the SpecSheriff tools need Node\\.js ${need} or later`)],
  ];
  cases.forEach(([env, why], i) => {
    const pushed = spawnSync("git", ["push", "-q", "origin", `HEAD:refs/heads/case-${i}`], { cwd: root, encoding: "utf8", env });
    assert.equal(pushed.status, 0, pushed.stderr);
    assert.match(pushed.stderr, new RegExp(`sheriff: no check of SpecSheriff ran: ${why.source}`), `case ${i}`);
  });
});

test("@spec s-477gtdrkw34dzxw the pre-commit hook runs sheriff types and then the checks: sheriff types writes the files that a project's generator produces into the working tree, and the checks refuse a staged change that breaks a rule", () => {
  // The environment of each commit is taken after its project is made, since making a project marks it as the repository where
  // the SpecSheriff guidelines are written.
  let reviewer = fakeReviewer();
  const commitWith = (root: string, message: string) => spawnSync("git", ["commit", "-qm", message], { cwd: root, encoding: "utf8", env: reviewer.env });
  const generating = hooked();
  reviewer = fakeReviewer();
  withGenerator(generating);
  assert.ok(!existsSync(join(generating, "gen", "titles.txt")), "no sheriff types has run before the commit");
  git(generating, "add", "-A");
  const run = commitWith(generating, "Set up, with a generator");
  assert.match(run.stdout + run.stderr, /^written: gen\/titles\.txt, to be staged$/m);
  assert.equal(readFileSync(join(generating, "gen", "titles.txt"), "utf8"), titlesOf("open"));
  const checked = hooked();
  reviewer = fakeReviewer();
  const setUp = commitWith(checked, "Set up");
  assert.equal(setUp.status, 0, setUp.stdout + setUp.stderr);
  put(checked, "src/open.ts", OPEN + "export function close() {}\n");
  git(checked, "add", "-A");
  const refused = commitWith(checked, `Accounts: closing (${sid("open")})`);
  assert.notEqual(refused.status, 0);
  assert.match(refused.stdout + refused.stderr, /close carries no SpecTag/);
  assert.deepEqual(linesOf(reviewer.log), [], "the pre-commit hook refuses the commit before the commit-msg hook runs the review");
});
