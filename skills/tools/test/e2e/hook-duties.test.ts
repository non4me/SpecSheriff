import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { file, node, OWNER, repo, sid, writing } from "../fixture.ts";
import { reindex } from "../../src/reindex.ts";
import { processTable, readServer, recordsDir } from "../../src/viewer-life.ts";
import { approveSpecification, codeProject, OPEN, OWN_GENERATORS, put, titlesOf, withGenerator, withLibrary } from "../code-project.ts";
import { CODEX_TOOLS, codexHome, codexHook, current, handed, pathWithNode, PLUGIN, pluginHook, plugins, slashed, TOOLS } from "../plugin.ts";

// Each test runs a hook as it is installed: an agent's hook by the command that the hooks file of the plugin for Claude Code
// declares, and a git hook as git runs the hook that sheriff init writes into .githooks/.

const machine = plugins();
const git = (root: string, ...args: string[]) => spawnSync("git", args, { cwd: root, encoding: "utf8", env: current(machine.env) });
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
 * appends a line to the file `log` and a line with its arguments to the file `args`. It answers with the verdict `verdict`, which passes the commit unless a test gives another. On Windows, sheriff review starts the program
 * that an npm command shim (a .cmd file) points to. On other systems, it starts the program `claude` on the PATH.
 */
function fakeReviewer(verdict: object = { verdict: "pass", findings: [] }): { env: NodeJS.ProcessEnv; log: string; args: string } {
  const bin = slashed(mkdtempSync(join(tmpdir(), "sheriff-reviewer-")));
  const log = `${bin}/runs`;
  const args = `${bin}/args`;
  writeFileSync(join(bin, "reviewer.js"), [
    `require("fs").appendFileSync(${JSON.stringify(log)}, "review\\n");`,
    `require("fs").appendFileSync(${JSON.stringify(args)}, process.argv.slice(2).join(" ") + "\\n");`,
    "process.stdin.resume();",
    `process.stdin.on("end", () => process.stdout.write(${JSON.stringify(JSON.stringify(verdict))}));`,
  ].join("\n") + "\n");
  writeFileSync(join(bin, "claude.cmd"), '@node "%~dp0\\reviewer.js" %*\r\n');
  writeFileSync(join(bin, "claude"), `#!/bin/sh\nexec node "${bin}/reviewer.js" "$@"\n`, { mode: 0o755 });
  return { env: withPath(current(machine.env), bin), log, args };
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
