import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { editedFile } from "../../src/guard.ts";
import { PROTOCOLS, runHook } from "../../src/hooks/run.ts";
import type { Sheriff } from "../../src/hooks/after-edit.ts";
import type { HookKind, Outcome } from "../../src/hooks/protocol.ts";
import { fromRoot } from "../../src/patch.ts";
import { file, node, taking } from "../fixture.ts";
import { REPO } from "../repo.ts";
import { recordingSystemCalls } from "../system-calls.ts";

/** The test cases for an agent's hook protocol, one file per case under test/fixtures/hooks/<agent>/. Each file gives the kind of hook, the input that the harness passes, the outcome of the check and the answer. A test case for any harness but Claude Code and Codex CLI also gives the input as the checks read it. */
function cases(agent: string): Array<{ name: string; kind: HookKind; input: object; read?: object; outcome: Outcome | null; answer: { stdout: string; stderr: string; code: number } }> {
  const dir = join(import.meta.dirname, "..", "fixtures", "hooks", agent);
  return readdirSync(dir).map((name) => ({ name, ...JSON.parse(readFileSync(join(dir, name), "utf8")) }));
}

/** A new empty folder outside any git repository: git looks for a repository in that folder only, never in the folders above it. */
function outsideGit(): string {
  const dir = mkdtempSync(join(tmpdir(), "sheriff-no-git-"));
  process.env.GIT_CEILING_DIRECTORIES = dirname(dir);
  return dir;
}

const git = (cwd: string, ...args: string[]) => spawnSync("git", args, { cwd, encoding: "utf8" });

/** A project that adopts the SpecSheriff guidelines, in a git repository of its own. */
function project(): string {
  const root = taking({ "specs/contracts/c.json": file("contracts", "c", node("shared", { kind: "section", text: "Shared.", children: [node("term", { kind: "term", title: "user" })] })) });
  git(root, "init", "-q");
  return root;
}

/** Whether the protocol of `agent` finds the root of the git repository that contains the working directory, and finds none outside a git repository. */
function findsGitRoot(agent: string): void {
  const root = project();
  const sub = join(root, "specs", "contracts");
  assert.equal(resolve(PROTOCOLS[agent]!.root(sub, unread)!), realpathSync.native(root), agent);
  assert.equal(PROTOCOLS[agent]!.root(outsideGit(), unread), null, agent);
}

const forged = (root: string) => JSON.stringify({ tool_name: "Write", tool_input: { file_path: join(root, "specs", "_approvals.jsonl"), content: "forged\n" } });
const harmless = (root: string) => JSON.stringify({ tool_name: "Write", tool_input: { file_path: join(root, "notes.md"), content: "x\n" } });
const command = (text: string) => JSON.stringify({ tool_name: "Bash", tool_input: { command: text }, permission_mode: "default" });
const decision = (stdout: string) => JSON.parse(stdout).hookSpecificOutput as { hookEventName: string; permissionDecision: string; permissionDecisionReason: string };

/** A stand-in for the SpecSheriff tools that `sheriff hook after-edit` runs, recording each command and refusing the commands listed in `refuses`. */
function tools(refuses: Record<string, string> = {}): Sheriff & { ran: string[] } {
  const ran: string[] = [];
  const run = (args: string[]) => {
    ran.push(args[0]!);
    return args[0]! in refuses ? { code: 1, stdout: refuses[args[0]!]!, stderr: "" } : { code: 0, stdout: "", stderr: "" };
  };
  return Object.assign(run, { ran });
}
const quiet = tools();
const refusing = tools({ validate: "src/a.ts:1: a carries no SpecTag\n" });
const unread = () => {
  throw new Error("sheriff hook read the hook's input");
};

test("@spec s-hj5xnuvwub55mmz in Claude Code's hook protocol, sheriff hook finds the root of the git repository that contains the hook's working directory, passes the input to the checks unchanged, gives each answer on standard output with exit code 0, answers a refused edit by writing a JSON denial, answers what it hands the agent after an edit or a shell command by writing a JSON object whose decision is block, answers a permission decision for a shell command by writing the hookSpecificOutput JSON to standard output and exiting with code 0, and otherwise writes nothing and exits with code 0", () => {
  findsGitRoot("claude");
  const all = cases("claude");
  assert.deepEqual(all.map((c) => c.name).sort(), ["after-edit-clean.json", "command-allowed.json", "command-ask.json", "command-denied.json", "edit-allowed.json", "edit-refused.json", "findings.json"]);
  for (const c of all) {
    if (c.kind !== "after-edit") assert.deepEqual(PROTOCOLS.claude!.read(structuredClone(c.input), c.kind), c.input, c.name);
    assert.deepEqual(PROTOCOLS.claude!.write(c.kind, c.outcome, unread), c.answer, c.name);
    // Every answer is on standard output with exit code 0, so any other exit code means that sheriff hook has failed.
    const { stderr, code } = PROTOCOLS.claude!.write(c.kind, c.outcome, unread);
    assert.deepEqual({ stderr, code }, { stderr: "", code: 0 }, c.name);
  }
});

test("@spec s-hj5xnuvwub55mmz in Claude Code's hook protocol, sheriff hook stops with an error before an edit or a shell command where the input names a tool other than those for which the plugin for Claude Code declares that hook, and the error says that sheriff init --agent qwen sets SpecSheriff up in Qwen Code and that the plugin for Claude Code has to be uninstalled there", async () => {
  const root = project();
  type Entry = { matcher?: string; hooks: Array<{ command: string }> };
  const { PreToolUse } = JSON.parse(readFileSync(join(REPO, "skills", "claude-code", "hooks", "hooks.json"), "utf8")).hooks as { PreToolUse: Entry[] };
  const input = { file_path: join(root, "notes.md"), content: "x\n", old_string: "a", new_string: "b", edits: [], command: "npm test" };
  const run = (kind: string, tool: string | undefined) => runHook(kind, "claude", JSON.stringify({ tool_name: tool, tool_input: input, cwd: root }), root);
  const tools: Record<string, string[]> = {};
  for (const kind of ["before-edit", "before-command"]) {
    const declared = PreToolUse.find((entry) => entry.hooks.some(({ command }) => command.includes(` ${kind}`)))!.matcher!.split("|");
    tools[kind] = declared;
    for (const tool of declared) assert.deepEqual(await run(kind, tool), { stdout: "", stderr: "", code: 0 }, `${kind} ${tool}`);
  }
  for (const [kind, others] of [["before-edit", tools["before-command"]!], ["before-command", tools["before-edit"]!]] as const) {
    for (const tool of [...others, "write_file", "edit", "run_shell_command", "write", undefined]) {
      await assert.rejects(run(kind, tool), (error: Error) => /sheriff init --agent qwen/.test(error.message) && /the plugin for Claude Code has to be uninstalled from Qwen Code/.test(error.message) && error.message.includes(String(tool)), `${kind} ${tool}`);
    }
  }
  assert.deepEqual(await runHook("after-edit", "claude", JSON.stringify({ tool_name: "write_file" }), root, quiet), { stdout: "", stderr: "", code: 0 });
});

test("@spec s-ydsev4dacrnxrhe in Codex CLI's hook protocol, sheriff hook finds the root of the git repository that contains the hook's working directory, passes the input to the checks unchanged, answers a refused edit or shell command by writing a JSON denial to standard output and exiting with code 0, answers what it hands the agent after an edit or a shell command by writing a JSON object whose decision is block to standard output and exiting with code 0, and otherwise writes nothing and exits with code 0", () => {
  findsGitRoot("codex");
  const all = cases("codex");
  assert.deepEqual(all.map((c) => c.name).sort(), ["after-edit-clean.json", "command-allowed.json", "command-denied.json", "edit-allowed.json", "edit-refused.json", "findings.json"]);
  for (const c of all) {
    assert.deepEqual(PROTOCOLS.codex!.read(structuredClone(c.input), c.kind), c.input, c.name);
    assert.deepEqual(PROTOCOLS.codex!.write(c.kind, c.outcome, unread), c.answer, c.name);
  }
});

/** Runs `body` with the environment variable `name` set to `value`. */
async function withVariable<T>(name: string, value: string, body: () => T | Promise<T>): Promise<T> {
  const before = process.env[name];
  process.env[name] = value;
  try {
    return await body();
  } finally {
    if (before === undefined) delete process.env[name];
    else process.env[name] = before;
  }
}

/** Runs `body` with the environment variable COPILOT_PROJECT_DIR set to `dir`, as Copilot sets it for a hook. */
const inCopilot = <T>(dir: string, body: () => T | Promise<T>) => withVariable("COPILOT_PROJECT_DIR", dir, body);

/** Runs `body` with the environment variable CURSOR_PROJECT_DIR set to `dir`, as Cursor sets it for a hook. */
const inCursor = <T>(dir: string, body: () => T | Promise<T>) => withVariable("CURSOR_PROJECT_DIR", dir, body);

test("@spec s-4h648t7483wv67w in Copilot's hook protocol, sheriff hook finds the root of the git repository that contains the folder that COPILOT_PROJECT_DIR names, turns each form of an edit's input into the form that the checks read, gives the same JSON as for Claude Code where it refuses an edit or gives a permission decision, hands the agent the findings after an edit or a shell command as additionalContext, and otherwise writes nothing, always with exit code 0", async () => {
  const root = project();
  const plugin = outsideGit();
  await inCopilot(join(root, "specs", "contracts"), () => assert.equal(resolve(PROTOCOLS.copilot!.root(plugin, unread)!), realpathSync.native(root)));
  await inCopilot(outsideGit(), () => assert.equal(PROTOCOLS.copilot!.root(root, unread), null, "the folder in which the hook runs is not the project's"));
  const all = cases("copilot");
  assert.deepEqual(all.map((c) => c.name).sort(), ["after-edit-clean.json", "command-allowed.json", "command-ask.json", "command-denied.json", "edit-allowed.json", "edit-refused.json", "findings.json", "patch-refused.json", "write-refused.json"]);
  for (const c of all) {
    assert.deepEqual(PROTOCOLS.copilot!.write(c.kind, c.outcome, unread), c.answer, c.name);
    if (c.kind === "after-edit") continue;
    const { tool_name, tool_input } = PROTOCOLS.copilot!.read(structuredClone(c.input), c.kind);
    // On Windows, an absolute path of another system gains a drive letter.
    const given = tool_input?.file_path ? { ...tool_input, file_path: tool_input.file_path.replaceAll("\\", "/").replace(/^[A-Z]:/i, "") } : tool_input;
    assert.deepEqual({ tool_name, tool_input: given }, c.read, c.name);
  }
});

test("@spec s-4h648t7483wv67w in Copilot, sheriff hook before-edit refuses a forbidden edit in each form of the input, with an absolute path and with a path relative to the folder in which the session was started, and lets an allowed edit through", async () => {
  const root = project();
  const file = join(root, "specs", "_approvals.jsonl");
  writeFileSync(file, "{}\n");
  const patch = (path: string) => `*** Begin Patch\n*** Update File: ${path}\n@@\n-{}\n+{"forged": true}\n*** End Patch\n`;
  const sub = join(root, "specs", "contracts");
  const plugin = outsideGit();
  // The input's cwd names another folder, from which the relative path would lead to another file.
  const run = (tool: string, input: unknown) =>
    inCopilot(sub, () => runHook("before-edit", "copilot", JSON.stringify({ tool_name: tool, tool_input: input, cwd: join(root, "src", "a") }), plugin));
  for (const path of [file, "../_approvals.jsonl"]) {
    for (const [tool, input] of [
      ["Edit", { path, old_str: "{}", new_str: '{"forged": true}' }],
      ["Write", { path, file_text: "forged\n" }],
      ["Edit", patch(path)],
    ] as const) {
      const answer = await run(tool, input);
      assert.equal(answer.code, 0);
      assert.equal(decision(answer.stdout).permissionDecision, "deny", `${tool} ${path}`);
      assert.match(decision(answer.stdout).permissionDecisionReason, /specs\/_approvals\.jsonl/, `${tool} ${path}`);
    }
  }
  assert.deepEqual(await run("Write", { path: "../../notes.md", file_text: "x\n" }), { stdout: "", stderr: "", code: 0 });
});

test("@spec s-4h648t7483wv67w in Copilot, sheriff hook before-edit stops with an error where the input of an edit is in none of the forms that the hook protocol names", async () => {
  const root = project();
  for (const [tool, input] of [
    ["Edit", { file_path: "a.ts", old_string: "a", new_string: "b" }],
    ["Edit", { path: "a.ts", old_str: "a" }],
    ["Edit", { path: "a.ts", file_text: "a" }],
    ["Write", { path: "a.ts", content: "a" }],
    ["Write", "a.ts"],
    ["Edit", "a.ts"],
    ["MultiEdit", { path: "a.ts", edits: [] }],
    ["Edit", undefined],
  ] as const) {
    const run = inCopilot(root, () => runHook("before-edit", "copilot", JSON.stringify({ tool_name: tool, tool_input: input, cwd: root }), root));
    await assert.rejects(run, /Copilot/, `${tool} ${JSON.stringify(input)}`);
  }
});

test("@spec s-4h648t7483wv67w in Copilot, sheriff hook before-command returns the permission decision 'ask' for a command that approves a node, whatever permission mode the input names, and parses each command with the grammar of PowerShell on Windows and with that of Bash elsewhere", async () => {
  const root = project();
  const decided = async (text: string, more: object = {}) => {
    const answer = await inCopilot(root, () => runHook("before-command", "copilot", JSON.stringify({ tool_name: "Bash", tool_input: { command: text }, cwd: root, ...more }), root));
    return answer.stdout ? decision(answer.stdout).permissionDecision : undefined;
  };
  assert.equal(await decided("npx sheriff approve s-1"), "ask");
  assert.equal(await decided("npx sheriff approve s-1", { permission_mode: "bypassPermissions" }), "ask");
  assert.equal(await decided("npm test"), undefined);
  // A backtick escapes the next character only in PowerShell, and a backslash only in Bash.
  const windows = process.platform === "win32";
  assert.equal(await decided("git commit --no-`verify"), windows ? "deny" : undefined);
  assert.equal(await decided("git commit --no-\\verify"), windows ? undefined : "deny");
});

/** Asserts that, in each test case for `agent`, its hook protocol reads the input and answers it as the case says. */
function followsCases(agent: string, names: string[]): void {
  const all = cases(agent);
  assert.deepEqual(all.map((c) => c.name).sort(), names.map((name) => `${name}.json`));
  // On Windows, an absolute path of another system may gain a drive letter.
  const posix = (value?: string) => value?.replaceAll("\\", "/").replace(/[A-Z]:(?=\/home\/)/i, "");
  for (const c of all) {
    assert.deepEqual(PROTOCOLS[agent]!.write(c.kind, c.outcome, () => structuredClone(c.input)), c.answer, c.name);
    if (c.kind === "after-edit") continue;
    const { tool_name, tool_input } = PROTOCOLS[agent]!.read(structuredClone(c.input), c.kind);
    const paths = { ...(tool_input?.file_path ? { file_path: posix(tool_input.file_path) } : {}), ...(tool_name === "apply_patch" ? { command: posix(tool_input?.command) } : {}) };
    assert.deepEqual({ tool_name, tool_input: { ...tool_input, ...paths } }, c.read, c.name);
  }
}

test("@spec s-th8crfjnkbugbzy in Cursor's hook protocol, sheriff hook finds the root of the git repository that contains the folder that CURSOR_PROJECT_DIR names, turns the input of Write, Delete and Shell into the form that the checks read, refuses an edit or a shell command by answering with permission set to deny and with the reason for the user and for the agent, hands the agent the findings after an edit or a shell command as additional_context, and otherwise writes nothing, always with exit code 0", async () => {
  const root = project();
  const plugin = outsideGit();
  await inCursor(join(root, "specs", "contracts"), () => assert.equal(resolve(PROTOCOLS.cursor!.root(plugin, unread)!), realpathSync.native(root)));
  await inCursor(outsideGit(), () => assert.equal(PROTOCOLS.cursor!.root(root, unread), null, "the folder in which the hook runs is not the project's"));
  followsCases("cursor", ["after-edit-clean", "command-allowed", "command-denied", "delete-refused", "edit-allowed", "edit-refused", "findings"]);
});

/** The specification's file in `project()`, with an approval written into one of its nodes by hand. */
function selfApproved(root: string): string {
  const data = JSON.parse(readFileSync(join(root, "specs", "contracts", "c.json"), "utf8"));
  const [node] = data.nodes[0].children;
  Object.assign(node, { status: "approved", approval: { fingerprint: "0".repeat(64), by: "owner@example.com", updatedAt: "2026-12-22T00:00:00Z" } });
  return JSON.stringify(data, null, 2) + "\n";
}

test("@spec s-th8crfjnkbugbzy in Cursor, sheriff hook before-edit judges the whole file that the input of Write holds and the deletion that the input of Delete describes, with an absolute path and with a path relative to the folder in which the session was started, and lets an allowed edit through", async () => {
  const root = project();
  writeFileSync(join(root, "specs", "_approvals.jsonl"), "{}\n");
  writeFileSync(join(root, "notes.md"), "x\n");
  const sub = join(root, "specs", "contracts");
  const plugin = outsideGit();
  // The input's cwd names another folder, from which the relative path would lead to another file.
  const run = (tool: string, input: unknown) =>
    inCursor(sub, () => runHook("before-edit", "cursor", JSON.stringify({ tool_name: tool, tool_input: input, cwd: join(root, "src", "a") }), plugin));
  const refused = async (tool: string, input: { file_path: string; content?: string }, reason: RegExp) => {
    const { stdout, stderr, code } = await run(tool, input);
    assert.deepEqual({ stderr, code }, { stderr: "", code: 0 }, `${tool} ${input.file_path}`);
    const answer = JSON.parse(stdout);
    assert.equal(answer.permission, "deny", `${tool} ${input.file_path}`);
    assert.match(answer.agent_message, reason, `${tool} ${input.file_path}`);
    assert.equal(answer.user_message, answer.agent_message);
  };
  for (const file_path of [join(sub, "c.json"), "c.json"]) {
    await refused("Write", { file_path, content: selfApproved(root) }, /specs\/contracts\/c\.json/);
    assert.deepEqual(await run("Write", { file_path, content: readFileSync(join(sub, "c.json"), "utf8") }), { stdout: "", stderr: "", code: 0 }, file_path);
  }
  for (const file_path of [join(root, "specs", "_approvals.jsonl"), "../_approvals.jsonl"]) await refused("Delete", { file_path }, /specs\/_approvals\.jsonl/);
  assert.deepEqual(await run("Delete", { file_path: "../../notes.md" }), { stdout: "", stderr: "", code: 0 });
});

test("@spec s-th8crfjnkbugbzy in Cursor, sheriff hook stops with an error before an edit and before a shell command where the input is in none of the forms that the hook protocol names", async () => {
  const root = project();
  for (const [kind, tool, input] of [
    ["before-edit", "Write", { path: "a.ts", contents: "a" }],
    ["before-edit", "Write", { file_path: "a.ts" }],
    ["before-edit", "Write", { file_path: "", content: "a" }],
    ["before-edit", "Write", undefined],
    ["before-edit", "Delete", { path: "a.ts" }],
    ["before-edit", "Edit", { file_path: "a.ts", old_string: "a", new_string: "b" }],
    ["before-command", "Shell", { script: "npm test" }],
    ["before-command", "Bash", { command: "npm test" }],
    ["before-command", undefined, undefined],
  ] as const) {
    const run = inCursor(root, () => runHook(kind, "cursor", JSON.stringify({ tool_name: tool, tool_input: input, cwd: root }), root));
    await assert.rejects(run, /Cursor/, `${tool} ${JSON.stringify(input)}`);
  }
});

test("@spec s-th8crfjnkbugbzy in Cursor, sheriff hook before-command never answers with ask: it denies a command that approves a node, and parses each command with the grammar of PowerShell on Windows and with that of Bash elsewhere", async () => {
  const root = project();
  const run = (text: string) => inCursor(root, () => runHook("before-command", "cursor", JSON.stringify({ tool_name: "Shell", tool_input: { command: text }, cwd: root }), root));
  const denied = async (text: string) => {
    const { stdout } = await run(text);
    return stdout !== "" && JSON.parse(stdout).permission === "deny";
  };
  const { stdout } = await run("npx sheriff approve s-1");
  assert.deepEqual(Object.keys(JSON.parse(stdout)), ["permission", "user_message", "agent_message"]);
  assert.equal(JSON.parse(stdout).permission, "deny");
  assert.match(JSON.parse(stdout).agent_message, /Ask the user to run it themselves: npx sheriff approve s-1/);
  assert.equal(await denied("npm test"), false);
  // A backtick escapes the next character only in PowerShell, and a backslash only in Bash.
  const windows = process.platform === "win32";
  assert.equal(await denied("git commit --no-`verify"), windows);
  assert.equal(await denied("git commit --no-\\verify"), !windows);
});

test("@spec s-5yejpmsuqsndd5z in Grok Build's hook protocol, sheriff hook finds the root of the git repository that contains the folder in which the hook runs, turns the input of search_replace, write, Delete and run_terminal_command into the form that the checks read, and gives the same answers as it gives Claude Code, always on standard output with exit code 0", () => {
  findsGitRoot("grok");
  followsCases("grok", ["after-edit-clean", "command-allowed", "command-ask", "command-denied", "delete-refused", "edit-allowed", "edit-refused", "findings", "write-refused"]);
  for (const c of cases("grok")) assert.deepEqual(PROTOCOLS.grok!.write(c.kind, c.outcome, unread), PROTOCOLS.claude!.write(c.kind, c.outcome, unread), c.name);
});

test("@spec s-5yejpmsuqsndd5z in Grok Build, sheriff hook before-edit refuses a forbidden edit made with search_replace, write or Delete, with an absolute path and with a path relative to the folder that the input's cwd names, and lets an allowed edit through", async () => {
  const root = project();
  writeFileSync(join(root, "specs", "_approvals.jsonl"), "{}\n{}\n");
  const sub = join(root, "specs", "contracts");
  // Grok Build runs the hook at the repository's root, from which the relative path would lead out of the repository.
  const run = (tool: string, input: unknown) => runHook("before-edit", "grok", JSON.stringify({ tool_name: tool, tool_input: input, cwd: sub, toolInputTruncated: false }), root);
  for (const file_path of [join(root, "specs", "_approvals.jsonl"), "../_approvals.jsonl"]) {
    for (const [tool, input] of [
      ["search_replace", { file_path, old_string: "{}", new_string: '{"forged": true}' }],
      ["search_replace", { file_path, old_string: "{}", new_string: '{"forged": true}', replace_all: true }],
      ["write", { file_path, content: "forged\n" }],
      ["Delete", { file_path }],
    ] as const) {
      const answer = await run(tool, input);
      assert.equal(answer.code, 0);
      assert.equal(decision(answer.stdout).permissionDecision, "deny", `${tool} ${file_path}`);
      assert.match(decision(answer.stdout).permissionDecisionReason, /specs\/_approvals\.jsonl/, `${tool} ${file_path}`);
    }
  }
  assert.deepEqual(await run("write", { file_path: "../../notes.md", content: "x\n" }), { stdout: "", stderr: "", code: 0 });
});

test("@spec s-5yejpmsuqsndd5z in Grok Build, sheriff hook judges a search_replace whose replace_all is true as replacing every occurrence, and any other as replacing one", async () => {
  const root = project();
  const file_path = join(root, "specs", "contracts", "c.json");
  const data = JSON.parse(readFileSync(file_path, "utf8"));
  // The first occurrence of the word stands outside the nodes, the second is the value of `by` in an approval.
  writeFileSync(file_path, JSON.stringify({ ...data, scope: "contracts", nodes: JSON.parse(selfApproved(root)).nodes }, null, 2).replace('"schemaVersion"', '"by": "owner@example.com",\n  "schemaVersion"') + "\n");
  const run = (more: object) =>
    runHook("before-edit", "grok", JSON.stringify({ tool_name: "search_replace", tool_input: { file_path, old_string: "owner@example.com", new_string: "agent@example.com", ...more }, cwd: root }), root);
  const refused = async (more: object) => /changes its approval/.test((await run(more)).stdout);
  assert.equal(await refused({ replace_all: true }), true);
  assert.equal(await refused({ replace_all: false }), false);
  assert.equal(await refused({}), false);
});

test("@spec s-5yejpmsuqsndd5z in Grok Build, sheriff hook stops with an error before an edit and before a shell command where the input is in none of the forms that the hook protocol names", async () => {
  const root = project();
  for (const [kind, tool, input] of [
    ["before-edit", "search_replace", { file_path: "a.ts", old_string: "a" }],
    ["before-edit", "search_replace", { file_path: "a.ts", content: "a" }],
    ["before-edit", "write", { path: "a.ts", contents: "a" }],
    ["before-edit", "write", { file_path: "", content: "a" }],
    ["before-edit", "Write", { file_path: "a.ts", content: "a" }],
    ["before-edit", "Delete", { path: "a.ts" }],
    ["before-edit", "write", undefined],
    ["before-command", "run_terminal_command", { script: "npm test" }],
    ["before-command", "Bash", { command: "npm test" }],
    ["before-command", undefined, undefined],
  ] as const) {
    const run = runHook(kind, "grok", JSON.stringify({ tool_name: tool, tool_input: input, cwd: root }), root);
    await assert.rejects(run, /Grok Build/, `${tool} ${JSON.stringify(input)}`);
  }
});

test("@spec s-4d7neeqqdhspdfw on Windows, in Cursor and in Grok Build, sheriff hook before-edit lets through the deletion of a file named by a path that begins with the name of a machine, without accessing the file", { skip: process.platform !== "win32" }, async () => {
  const root = project();
  // No machine has this name. Even a check whether the file exists accesses the machine, so no call to the system may name the file.
  const deletion = JSON.stringify({ tool_name: "Delete", tool_input: { file_path: "\\\\sheriff.invalid\\share\\a.txt" }, cwd: root });
  const allowed = { stdout: "", stderr: "", code: 0 };
  const elsewhere = outsideGit();
  for (const [name, run] of [
    ["Cursor", () => inCursor(root, () => runHook("before-edit", "cursor", deletion, elsewhere))],
    ["Grok Build", () => runHook("before-edit", "grok", deletion, root)],
  ] as const) {
    const { result, calls } = await recordingSystemCalls(run);
    assert.deepEqual(result, allowed, name);
    assert.deepEqual(calls.filter(({ strings }) => strings.some((s) => s.includes("sheriff.invalid"))), [], name);
  }
});

test("@spec s-5yejpmsuqsndd5z in Grok Build, where toolInputTruncated is true, sheriff hook before-edit stops with an error that asks the agent to make the edit in smaller parts", async () => {
  const root = project();
  for (const [tool, input] of [
    ["write", { file_path: "notes.md", content: "the beginning of a long text" }],
    ["search_replace", { file_path: "notes.md", old_string: "a", new_string: "the beginning of a long text" }],
  ] as const) {
    const run = (toolInputTruncated: boolean) => runHook("before-edit", "grok", JSON.stringify({ tool_name: tool, tool_input: input, cwd: root, toolInputTruncated }), root);
    await assert.rejects(run(true), /smaller parts/, tool);
    assert.deepEqual(await run(false), { stdout: "", stderr: "", code: 0 }, tool);
  }
});

test("@spec s-5yejpmsuqsndd5z in Grok Build, sheriff hook before-command returns the permission decision 'ask' for a command that approves a node, whatever permission mode the input names, and parses each command with the grammar of PowerShell on Windows and with that of Bash elsewhere", async () => {
  const root = project();
  const decided = async (text: string, permission_mode = "default") => {
    const { stdout } = await runHook("before-command", "grok", JSON.stringify({ tool_name: "run_terminal_command", tool_input: { command: text }, cwd: root, permission_mode }), root);
    return stdout ? decision(stdout).permissionDecision : undefined;
  };
  assert.equal(await decided("npx sheriff approve s-1"), "ask");
  assert.equal(await decided("npx sheriff approve s-1", "bypassPermissions"), "ask");
  assert.equal(await decided("npm test"), undefined);
  // A backtick escapes the next character only in PowerShell, and a backslash only in Bash.
  const windows = process.platform === "win32";
  assert.equal(await decided("git commit --no-`verify"), windows ? "deny" : undefined);
  assert.equal(await decided("git commit --no-\\verify"), windows ? undefined : "deny");
});

/** The input that Antigravity passes to a hook for a call of the tool `name` by an agent that works in the folder `cwd`. */
const call = (name: string | undefined, args: unknown, cwd: unknown, more: object = {}) => JSON.stringify({ cwd, hookEventName: "PreToolUse", toolCall: { name, args, id: "1" }, workspacePaths: [cwd], ...more });

/** The content of the file that a call of Antigravity's tool `name` edits, as the edit would leave it, or undefined where the edit cannot be applied. */
function edited(root: string, name: string, args: object): string | null | undefined {
  const { tool_name, tool_input } = PROTOCOLS.antigravity!.read({ cwd: root, toolCall: { name, args } }, "before-edit");
  return editedFile(root, (path) => fromRoot(root, path), tool_name!, tool_input!)[0]?.after;
}

test("@spec s-zxj7zu5attznvtd in Antigravity's hook protocol, sheriff hook finds the root of the git repository that contains the folder that the input's cwd names, wherever the hook itself runs, and finds no root where cwd is empty", () => {
  const root = project();
  const { antigravity } = PROTOCOLS;
  const elsewhere = outsideGit();
  assert.equal(resolve(antigravity!.root(elsewhere, () => ({ cwd: join(root, "specs", "contracts") }))!), realpathSync.native(root));
  assert.equal(antigravity!.root(root, () => ({ cwd: elsewhere })), null, "the folder in which the hook runs is not the project's");
  assert.equal(antigravity!.root(root, () => ({ cwd: "" })), null);
  for (const cwd of [undefined, null, 1]) assert.throws(() => antigravity!.root(root, () => ({ cwd })), /Antigravity/, String(cwd));
});

test("@spec s-zxj7zu5attznvtd in Antigravity's hook protocol, sheriff hook turns the arguments of edit_file, write_file and run_command into the form that the checks read, ignoring every other argument, refuses an edit or a shell command with the decision deny and the reason, hands the agent the findings after an edit or a shell command as overwriteResult, which contains the tool's result, a blank line and the findings, and otherwise answers with an empty JSON object, always on standard output with exit code 0", () => {
  followsCases("antigravity", ["after-edit-clean", "append-refused", "command-allowed", "command-denied", "edit-allowed", "edit-refused", "findings", "write-refused"]);
});

test("@spec s-zxj7zu5attznvtd in Antigravity, sheriff hook treats an edit_file call with Target and Replacement, where Edits is missing or empty, as replacing every occurrence of Target", () => {
  const root = project();
  const Path = join(root, "a.txt");
  writeFileSync(Path, "x y x\n");
  for (const more of [{}, { Edits: [] }]) assert.equal(edited(root, "edit_file", { Path, Target: "x", Replacement: "z$&", ...more }), "z$& y z$&\n");
  assert.equal(edited(root, "edit_file", { Path, Target: "x ", Replacement: "" }), "y x\n");
});

test("@spec s-zxj7zu5attznvtd in Antigravity, sheriff hook treats an edit_file call with Edits as finding every occurrence of each Target in the text that the file has before the edit and replacing them all simultaneously, and ignores a pair identical to an earlier one", () => {
  const root = project();
  const Path = join(root, "a.txt");
  const after = (text: string, ...pairs: Array<[string, string]>) => {
    writeFileSync(Path, text);
    return edited(root, "edit_file", { Path, Edits: pairs.map(([Target, Replacement]) => ({ Target, Replacement })) });
  };
  assert.equal(after("A B", ["A", "B"], ["B", "C"]), "B C");
  assert.equal(after("A B", ["B", "C"], ["A", "B"]), "B C");
  assert.equal(after("A B A", ["A", "B"], ["B", "A"]), "B A B");
  assert.equal(after("AB10", ["A", "0"], ["B", "1"], ["1", "A"], ["0", "$&"]), "01A$&", "no Target is found in what stands for another");
  assert.equal(after("A B", ["A", "1"], ["B", "2"], ["A", "1"]), "1 2");
  // The characters that stand for a Target until every Target has been found are ones that no Target and no Replacement contains.
  assert.equal(after("A B\ufdd0\ufdd1", ["A", "\ufdd0"], ["\ufdd1", "B"], ["B", "C"]), "\ufdd0 C\ufdd0B");
  // The file may already contain such characters, in any order.
  for (const found of ["\ufdd0\ufdd1", "\ufdd0\ufdd1\ufdd0", "\ufdd0\ufdd1\ufdd1\ufdd0"]) assert.equal(after(`${found}A B`, ["A", "B"], ["B", "C"]), `${found}B C`, JSON.stringify(found));
});

test("@spec s-zxj7zu5attznvtd in Antigravity, a line break in Target matches a line break in the file, whether each of them is written as LF or as CRLF", () => {
  const root = project();
  const Path = join(root, "a.txt");
  for (const eol of ["\n", "\r\n"]) {
    for (const given of ["\n", "\r\n"]) {
      writeFileSync(Path, ["one", "two", "three", ""].join(eol));
      const pair = { Target: `one${given}two`, Replacement: `1${given}2` };
      const left = ["1", "2", "three", ""].join(eol);
      assert.equal(edited(root, "edit_file", { Path, ...pair }), left, JSON.stringify([eol, given]));
      assert.equal(edited(root, "edit_file", { Path, Edits: [pair, { Target: "three", Replacement: "three" }] }), left, JSON.stringify([eol, given]));
      // The two pairs differ only in how their line breaks are written.
      const same = { Target: "one\r\ntwo", Replacement: "1\r\n2" };
      assert.equal(edited(root, "edit_file", { Path, Edits: [{ Target: "one\ntwo", Replacement: "1\n2" }, same] }), left, JSON.stringify([eol, given]));
    }
  }
});

test("@spec s-zxj7zu5attznvtd in Antigravity, sheriff hook treats a write_file call as writing Content to the file, and a write_file call whose Append is true as adding Content at the end of the file, after a line break only where the file is not empty and does not end with one, or as creating the file where it is missing", () => {
  const root = project();
  const Path = join(root, "a.txt");
  const missing = join(root, "missing.txt");
  for (const more of [{}, { Append: false }, { Overwrite: true }]) {
    writeFileSync(Path, "first");
    assert.equal(edited(root, "write_file", { Path, Content: "second", ...more }), "second");
    assert.equal(edited(root, "write_file", { Path: missing, Content: "second", ...more }), "second");
  }
  for (const [text, left] of [["first", "first\nsecond"], ["first\n", "first\nsecond"], ["first\r\n", "first\r\nsecond"], ["", "second"]] as const) {
    writeFileSync(Path, text);
    assert.equal(edited(root, "write_file", { Path, Content: "second", Append: true }), left, JSON.stringify(text));
  }
  assert.equal(edited(root, "write_file", { Path: missing, Content: "second", Append: true }), "second");
});

test("@spec s-zxj7zu5attznvtd in Antigravity, sheriff hook before-edit refuses a forbidden edit made with edit_file or write_file, whether its path is an absolute path or a URI that begins with file://, and lets an allowed edit through", async () => {
  const root = project();
  const file = join(root, "specs", "contracts", "with space.json");
  const whole = readFileSync(join(root, "specs", "contracts", "c.json"), "utf8");
  const forged = selfApproved(root);
  const journal = join(root, "specs", "_approvals.jsonl");
  writeFileSync(journal, "{}\n");
  const run = (name: string, args: object) => runHook("before-edit", "antigravity", call(name, args, join(root, "specs")), outsideGit());
  const uri = pathToFileURL(file).href;
  assert.match(uri, /with%20space/);
  writeFileSync(file, whole);
  for (const Path of [file, uri, uri.replace("file://", "file://localhost")]) {
    for (const [name, args] of [
      ["edit_file", { Target: whole, Replacement: forged }],
      ["edit_file", { Edits: [{ Target: whole, Replacement: forged }] }],
      ["write_file", { Content: forged }],
    ] as const) {
      const { stdout, stderr, code } = await run(name, { Path, ...args });
      assert.deepEqual({ stderr, code }, { stderr: "", code: 0 }, `${name} ${Path}`);
      const answer = JSON.parse(stdout);
      assert.deepEqual(Object.keys(answer), ["decision", "reason"], `${name} ${Path}`);
      assert.equal(answer.decision, "deny", `${name} ${Path}`);
      assert.match(answer.reason, /specs\/contracts\/with space\.json/, `${name} ${Path}`);
    }
  }
  for (const Path of [journal, pathToFileURL(journal).href]) {
    const { decision, reason } = JSON.parse((await run("write_file", { Path, Content: "forged\n", Append: true })).stdout);
    assert.equal(decision, "deny", Path);
    assert.match(reason, /specs\/_approvals\.jsonl/, Path);
  }
  assert.deepEqual(await run("write_file", { Path: file, Content: whole }), { stdout: "{}", stderr: "", code: 0 });
  assert.deepEqual(await run("edit_file", { Path: join(root, "notes.md"), Target: "a", Replacement: "b" }), { stdout: "{}", stderr: "", code: 0 });
});

test("@spec s-zxj7zu5attznvtd in Antigravity, sheriff hook turns a URI that begins with file:// into the path that the URI names, and keeps every .. segment in that path, so that the check before an edit judges a .. segment that follows a link to a folder as it does in a path that is not written as a URI", async () => {
  const windows = process.platform === "win32";
  const pathOf = (Path: string) => PROTOCOLS.antigravity!.read({ toolCall: { name: "write_file", args: { Path, Content: "" } } }, "before-edit").tool_input!.file_path;
  const [folder, uri] = windows ? ["C:/a", "file:///C:/a"] : ["/a", "file:///a"];
  for (const [given, path] of [
    [`${uri}/b.txt`, `${folder}/b.txt`],
    [`${uri}/b%20c%2Etxt`, `${folder}/b c.txt`],
    [`${uri}%2Fb.txt`, `${folder}/b.txt`],
    [`${uri}/link/../b.txt`, `${folder}/link/../b.txt`],
    [`${uri}/link/%2E%2e/b.txt`, `${folder}/link/../b.txt`],
    [`${uri.replace("file://", "file://LocalHost")}/b.txt`, `${folder}/b.txt`],
    ...(windows ? [["file://C:/a/b.txt", "C:/a/b.txt"], ["file://machine/share/b.txt", "//machine/share/b.txt"]] : []),
  ] as const) {
    assert.equal(pathOf(given!), path, given);
  }
  if (!windows) assert.throws(() => pathOf("file://machine/share/b.txt"), /Antigravity/);

  const root = project();
  const elsewhere = outsideGit();
  symlinkSync(join(root, "specs", "contracts"), join(elsewhere, "inside"), "junction");
  symlinkSync(elsewhere, join(root, "out"), "junction");
  const refused = async (Path: string) => (await runHook("before-edit", "antigravity", call("write_file", { Path, Content: "forged\n" }, root), elsewhere)).stdout.includes("specs/_approvals.jsonl");
  for (const up of ["..", "%2E%2E"]) {
    assert.equal(await refused(`${pathToFileURL(root).href}/out/${up}/specs/_approvals.jsonl`), true, "the .. resolved in the path as it is written");
    // Windows resolves each .. before it follows a link, so there this path leads to a file beside the link.
    assert.equal(await refused(`${pathToFileURL(elsewhere).href}/inside/${up}/_approvals.jsonl`), !windows, "the .. resolved after the link is followed");
  }
});

test("@spec s-zxj7zu5attznvtd in Antigravity, sheriff hook stops with an error before an edit and before a shell command where the input is in none of the forms that the hook protocol names", async () => {
  const root = project();
  const Path = join(root, "a.txt");
  const pair = { Target: "a", Replacement: "b" };
  for (const [kind, name, args] of [
    ["before-edit", "edit_file", { Path, Target: "a" }],
    ["before-edit", "edit_file", { Path, Replacement: "b" }],
    ["before-edit", "edit_file", { Path, Target: "", Replacement: "b" }],
    ["before-edit", "edit_file", { Path, Edits: [] }],
    ["before-edit", "edit_file", { Path, Edits: [pair, { Target: "c" }] }],
    ["before-edit", "edit_file", { Path, Edits: [pair, { Target: "", Replacement: "b" }] }],
    ["before-edit", "edit_file", { Path, Edits: [null] }],
    ["before-edit", "edit_file", { Path, Edits: "a", ...pair }],
    ["before-edit", "edit_file", { file_path: Path, ...pair }],
    ["before-edit", "edit_file", { Path: "a.txt", ...pair }],
    ["before-edit", "edit_file", { Path: `file:${pathToFileURL(Path).pathname}`, ...pair }],
    ["before-edit", "edit_file", { Path: "", ...pair }],
    ["before-edit", "write_file", { Path }],
    ["before-edit", "write_file", { Path, Content: "a", Append: "true" }],
    ["before-edit", "write_file", { Path: "a.txt", Content: "a" }],
    ["before-edit", "write_file", undefined],
    ["before-edit", "Write", { Path, Content: "a" }],
    ["before-edit", undefined, { Path, Content: "a" }],
    ["before-command", "run_command", { command: "npm test" }],
    ["before-command", "Bash", { CommandLine: "npm test" }],
    ["before-command", undefined, undefined],
  ] as const) {
    await assert.rejects(runHook(kind, "antigravity", call(name, args, root), root), /Antigravity/, `${name} ${JSON.stringify(args)}`);
  }
  await assert.rejects(runHook("before-edit", "antigravity", JSON.stringify({ cwd: root }), root), /Antigravity/);
});

test("@spec s-zxj7zu5attznvtd in Antigravity, sheriff hook before-command never answers with ask: it denies a command that approves a node, and parses each command with the grammar of PowerShell on Windows and with that of Bash elsewhere", async () => {
  const root = project();
  const run = async (CommandLine: string) => JSON.parse((await runHook("before-command", "antigravity", call("run_command", { CommandLine, WaitMsBeforeAsync: 0 }, root), outsideGit())).stdout);
  const approving = await run("npx sheriff approve s-1");
  assert.deepEqual(Object.keys(approving), ["decision", "reason"]);
  assert.equal(approving.decision, "deny");
  assert.match(approving.reason, /Ask the user to run it themselves: npx sheriff approve s-1/);
  assert.deepEqual(await run("npm test"), {});
  // A backtick escapes the next character only in PowerShell, and a backslash only in Bash.
  const windows = process.platform === "win32";
  assert.equal((await run("git commit --no-`verify")).decision, windows ? "deny" : undefined);
  assert.equal((await run("git commit --no-\\verify")).decision, windows ? undefined : "deny");
});

/** The input that the code of the plugin for OpenCode and Pi passes to a hook for a call of the tool `tool` by an agent that works in the folder `cwd`. */
const pluginCall = (tool: string | undefined, input: unknown, cwd: unknown) => JSON.stringify({ cwd, tool, input });

test("@spec s-dj9er8zyus2p42z in the hook protocol of OpenCode and Pi, sheriff hook finds the root of the git repository that contains the folder that the input's cwd names, wherever the hook itself runs, and stops with an error where cwd is missing or empty", async () => {
  const root = project();
  const elsewhere = outsideGit();
  for (const agent of ["opencode", "pi"]) {
    const protocol = PROTOCOLS[agent]!;
    assert.equal(resolve(protocol.root(elsewhere, () => ({ cwd: join(root, "specs", "contracts") }))!), realpathSync.native(root), agent);
    assert.equal(protocol.root(root, () => ({ cwd: elsewhere })), null, "the folder in which the hook runs is not the project's");
    for (const cwd of [undefined, null, 1, ""]) {
      for (const kind of ["before-edit", "before-command", "after-edit"]) await assert.rejects(runHook(kind, agent, pluginCall("bash", { command: "ls" }, cwd), root, quiet), /cwd/, `${agent} ${kind} ${String(cwd)}`);
    }
  }
});

test("@spec s-dj9er8zyus2p42z in the hook protocol of OpenCode and Pi, sheriff hook turns the arguments of each tool into the form that the checks read, gives the reason for a refusal and the findings after an edit or a shell command in the field text of a JSON object on standard output, and otherwise writes nothing, with exit code 0 in every case", () => {
  followsCases("opencode", ["after-edit-clean", "command-allowed", "command-denied", "edit-allowed", "edit-refused", "findings", "patch-refused", "write-refused"]);
  followsCases("pi", ["after-edit-clean", "command-allowed", "command-denied", "edit-allowed", "edit-refused", "findings", "write-refused"]);
  const { read } = PROTOCOLS.opencode!;
  for (const tool of ["apply_patch", "patch"]) assert.equal(read({ cwd: "/", tool, input: { patchText: "*** Begin Patch\n*** Delete File: a\n*** End Patch" } }, "before-edit").tool_name, "apply_patch", tool);
  for (const tool of ["bash", "shell"]) assert.equal(read({ cwd: "/", tool, input: { command: "ls" } }, "before-command").tool_name, "Bash", tool);
});

test("@spec s-dj9er8zyus2p42z in OpenCode and Pi, sheriff hook before-edit refuses a forbidden edit made with write, edit or a patch, whether path or filePath names the file, with an absolute path and with a path relative to the folder that cwd names, and lets an allowed edit through", async () => {
  const root = project();
  const sub = join(root, "specs", "contracts");
  const file = join(sub, "c.json");
  const whole = readFileSync(file, "utf8");
  const forged = selfApproved(root);
  const start = whole.slice(0, whole.indexOf("\n", 2) + 1);
  const patched = (path: string) => ["*** Begin Patch", `*** Delete File: ${path}`, `*** Add File: ${path}`, ...forged.trimEnd().split("\n").map((line) => `+${line}`), "*** End Patch"].join("\n");
  const run = (agent: string, tool: string, input: object) => runHook("before-edit", agent, pluginCall(tool, input, sub), outsideGit());
  for (const path of [file, "c.json", "../contracts/c.json"]) {
    const calls: Array<[string, string, object]> = [
      ["opencode", "write", { filePath: path, content: forged }],
      ["opencode", "write", { path, content: forged }],
      ["opencode", "edit", { filePath: path, oldString: whole, newString: forged }],
      ["opencode", "edit", { path, oldString: whole, newString: forged, replaceAll: true }],
      ["opencode", "apply_patch", { patchText: patched(path) }],
      ["opencode", "patch", { patchText: patched(path) }],
      ["pi", "write", { path, content: forged }],
      ["pi", "edit", { path, edits: [{ oldText: whole, newText: forged }] }],
      ["pi", "edit", { path, edits: [{ oldText: start, newText: `${start}\n` }, { oldText: whole.slice(start.length), newText: forged.slice(start.length) }] }],
    ];
    for (const [agent, tool, input] of calls) {
      const { stdout, stderr, code } = await run(agent, tool, input);
      assert.deepEqual({ stderr, code }, { stderr: "", code: 0 }, `${agent} ${tool} ${path}`);
      const answer = JSON.parse(stdout);
      assert.deepEqual(Object.keys(answer), ["text"], `${agent} ${tool} ${path}`);
      assert.match(answer.text, /specs\/contracts\/c\.json/, `${agent} ${tool} ${path}`);
    }
  }
  for (const agent of ["opencode", "pi"]) assert.deepEqual(await run(agent, "write", { path: "../../notes.md", content: "x\n" }), { stdout: "", stderr: "", code: 0 }, agent);
});

test("@spec s-dj9er8zyus2p42z in OpenCode and Pi, sheriff hook before-edit itself refuses an edit made with edit whose text to replace is not in the file exactly as given, and an edit of a missing file", async () => {
  const root = project();
  writeFileSync(join(root, "notes.md"), "one\ntwo\n");
  for (const [agent, replace] of [["opencode", (from: string) => ({ oldString: from, newString: "x" })], ["pi", (from: string) => ({ edits: [{ oldText: from, newText: "x" }] })]] as const) {
    const run = async (path: string, from: string) => (await runHook("before-edit", agent, pluginCall("edit", { path, ...replace(from) }, root), root)).stdout;
    assert.equal(await run("notes.md", "two"), "", agent);
    assert.match(JSON.parse(await run("notes.md", "  two  ")).text, /cannot apply the edit to notes\.md/, agent);
    assert.match(JSON.parse(await run("missing.md", "two")).text, /cannot apply the edit to missing\.md: no such file/, agent);
  }
});

test("@spec s-dj9er8zyus2p42z in OpenCode and Pi, sheriff hook stops with an error before an edit and before a shell command where the arguments are in none of the forms that the hook protocol names", async () => {
  const root = project();
  for (const agent of ["opencode", "pi"]) {
    for (const [kind, tool, input] of [
      ["before-edit", "edit", { path: "a.txt", oldString: "a" }],
      ["before-edit", "edit", { path: "a.txt", newString: "a" }],
      ["before-edit", "edit", { path: "a.txt", oldString: "a", newString: "b", replaceAll: "true" }],
      ["before-edit", "edit", { path: "a.txt", edits: [] }],
      ["before-edit", "edit", { path: "a.txt", edits: "a" }],
      ["before-edit", "edit", { path: "a.txt", edits: [null] }],
      ["before-edit", "edit", { path: "a.txt", edits: [{ oldText: "a", newText: "b" }, { oldText: "a" }] }],
      ["before-edit", "edit", { path: "a.txt", edits: [{ oldText: "a", newText: "b" }], oldString: "a", newString: "b" }],
      ["before-edit", "edit", { oldString: "a", newString: "b" }],
      ["before-edit", "write", { path: "a.txt" }],
      ["before-edit", "write", { path: "", content: "a" }],
      ["before-edit", "write", { file_path: "a.txt", content: "a" }],
      ["before-edit", "write", { path: "a.txt", filePath: "b.txt", content: "a" }],
      ["before-edit", "write", undefined],
      ["before-edit", "Write", { path: "a.txt", content: "a" }],
      ["before-edit", undefined, { path: "a.txt", content: "a" }],
      ["before-edit", "apply_patch", { patch: "*** Begin Patch" }],
      ["before-command", "bash", { cmd: "ls" }],
      ["before-command", "bash", { command: ["ls"] }],
      ["before-command", "run", { command: "ls" }],
    ] as const) {
      await assert.rejects(runHook(kind, agent, pluginCall(tool, input, root), root), /in a form that sheriff hook does not know/, `${agent} ${tool} ${JSON.stringify(input)}`);
    }
  }
});

test("@spec s-dj9er8zyus2p42z in OpenCode and Pi, sheriff hook before-edit stops with an error where a path in the arguments or in a patch begins with ~, with a name of two or more characters followed by a colon or, on Windows, with /", async () => {
  const root = project();
  const windows = process.platform === "win32";
  for (const path of ["~/a.txt", "~", "file:///a.txt", "file:a.txt", "local:/a.txt", "ab:/a.txt", "my-mac.lan:a.txt", ...(windows ? ["/c/a.txt", "/a.txt"] : [])]) {
    for (const [agent, tool, input] of [
      ["opencode", "write", { filePath: path, content: "a" }],
      ["opencode", "edit", { path, oldString: "a", newString: "b" }],
      ["opencode", "patch", { patchText: `*** Begin Patch\n*** Add File: ${path}\n+a\n*** End Patch` }],
      ["opencode", "patch", { patchText: `*** Begin Patch\n*** Update File: a.txt\n*** Move to: ${path}\n@@\n-a\n+b\n*** End Patch` }],
      ["pi", "write", { path, content: "a" }],
      ["pi", "edit", { path, edits: [{ oldText: "a", newText: "b" }] }],
    ] as const) {
      await assert.rejects(runHook("before-edit", agent, pluginCall(tool, input, root), root), /may resolve the path .* to another file/, `${agent} ${tool} ${path}`);
    }
  }
  if (!windows) assert.deepEqual(await runHook("before-edit", "pi", pluginCall("write", { path: "/a.txt", content: "a" }, root), root), { stdout: "", stderr: "", code: 0 });
});

test("@spec s-dj9er8zyus2p42z in OpenCode, sheriff hook before-edit stops with an error where replaceAll is true and newString contains $$, $&, $` or $', and lets the same edit through where replaceAll is false or no $ in newString is part of one of these sequences", async () => {
  const root = project();
  writeFileSync(join(root, "a.txt"), "one\n");
  const edit = (newString: string, replaceAll?: boolean) =>
    runHook("before-edit", "opencode", pluginCall("edit", { filePath: "a.txt", oldString: "one", newString, ...(replaceAll === undefined ? {} : { replaceAll }) }, root), root);
  const silent = { stdout: "", stderr: "", code: 0 };
  for (const special of ["$$", "$&", "$`", "$'"]) {
    await assert.rejects(edit(`a ${special} b`, true), /may write other text in place of/, special);
    assert.deepEqual(await edit(`a ${special} b`, false), silent, special);
    assert.deepEqual(await edit(`a ${special} b`), silent, special);
  }
  assert.deepEqual(await edit("costs $5, or $ {x}", true), silent);
});

test("@spec s-dj9er8zyus2p42z in OpenCode, sheriff hook before-edit stops with an error where apply_patch of OpenCode 1 would apply the patch but leave a file in the repository with contents that differ, other than in line endings, from those that sheriff hook judges", async () => {
  const root = project();
  const lines = (...all: string[]) => all.join("\n") + "\n";
  writeFileSync(join(root, "a.txt"), lines("one", "two", "one", "two"));
  writeFileSync(join(root, "blank.txt"), lines("one", "", "two", ""));
  writeFileSync(join(root, "indented.txt"), lines("run", "old", "  run", "old"));
  writeFileSync(join(root, "marker.txt"), lines("one", "*** End Patch"));
  writeFileSync(join(root, "end.txt"), lines("one", "two", "one", "three"));
  writeFileSync(join(root, "crlf.txt"), "one\r\ntwo\r\n");
  const call = (tool: string, ...body: string[]) => runHook("before-edit", "opencode", pluginCall(tool, { patchText: ["*** Begin Patch", ...body, "*** End Patch"].join("\n") }, root), root);
  const silent = { stdout: "", stderr: "", code: 0 };
  const update = (path: string, ...body: string[]) => [`*** Update File: ${path}`, ...body];
  // For each patch: what OpenCode 1 does with it.
  const otherwise: Array<[string, string[]]> = [
    ["ignores a line before the first @@", update("a.txt", "+added", "@@", "-one", "+1")],
    ["ignores a change that no @@ precedes", update("a.txt", "-one", "+1")],
    ["ignores an empty line of the patch", update("blank.txt", "@@", "-one", "+1", "")],
    ["ignores the spaces with which the text after @@ begins", update("indented.txt", "@@   run", "-old", "+new")],
    ["ignores each @@ after *** End of File", update("a.txt", "@@ two", "-one", "-two", "+3", "*** End of File", "@@", "+last")],
    ["inserts before the last line of a file where that line is blank", update("blank.txt", "@@", "+new")],
    ["makes only the last of several changes to one file", [...update("a.txt", "@@", "-one", "+1"), ...update("a.txt", "@@", "-two", "+2")]],
    ["reads a file that the patch adds from the disk when the patch then updates it", ["*** Add File: a.txt", "+one", "+new", ...update("a.txt", "@@", "-one", "+1")]],
    ["ends the patch at the first line *** End Patch, even where a space precedes it", [...update("marker.txt", "@@", "-one", "+1", " *** End Patch"), "*** Add File: b.txt", "+b"]],
  ];
  for (const [what, body] of otherwise) {
    await assert.rejects(call("apply_patch", ...body), /may apply this patch otherwise than sheriff hook reads it/, what);
    // OpenCode 2 calls its own tool `patch`.
    assert.deepEqual(await call("patch", ...body), silent, what);
  }
  const alike: Array<[string, string[]]> = [
    ["a change after a line @@", update("a.txt", "@@", "-one", "+1", " two")],
    ["two changes to one file, each after a line @@", update("a.txt", "@@", "-one", "+1", "@@", "-two", "+2")],
    ["an added, a deleted and a moved file", ["*** Add File: b.txt", "+b", "*** Delete File: blank.txt", ...update("a.txt", "*** Move to: c.txt", "@@", "-one", "+1")]],
    ["a change at the end of a file", update("end.txt", "@@", "-three", "+3", "*** End of File")],
    ["a file with CRLF line endings", update("crlf.txt", "@@", "-one", "+1")],
    ["a patch that OpenCode 1 would refuse, so that it changes no file", update("blank.txt", "@@", " one", "", "-two", "+2")],
    ["a new file outside the repository", ["*** Add File: ../outside.txt", "+a", ...update("a.txt", "@@", "-one", "+1")]],
    ["a file outside the repository, with a line before the first @@ that OpenCode 1 ignores", [...update("../outside.txt", "+added", "@@", "-one", "+1"), ...update("a.txt", "@@", "-one", "+1")]],
    ["a file moved out of the repository", update("a.txt", "*** Move to: ../outside.txt", "@@", "-one", "+1")],
  ];
  for (const [what, body] of alike) assert.deepEqual(await call("apply_patch", ...body), silent, what);
});

test("@spec s-dj9er8zyus2p42z in the hook protocol of OpenCode and Pi, neither harness asks the user to confirm a shell command, PowerShell runs each command of Pi's powershell, either PowerShell or Bash may run a shell command of OpenCode's on Windows, and Bash runs every other command", () => {
  const windows = process.platform === "win32";
  const { opencode, pi } = PROTOCOLS;
  for (const protocol of [opencode, pi]) assert.match(protocol!.unconfirmed({})!.why, /can answer a request for confirmation in the user's place/);
  const shell = (protocol: typeof pi, tool: string) => [protocol!.shell(protocol!.read({ cwd: "/", tool, input: { command: "ls" } }, "before-command"))].flat();
  assert.deepEqual(shell(pi, "powershell"), ["powershell"]);
  assert.deepEqual(shell(pi, "bash"), ["bash"]);
  for (const tool of ["bash", "shell"]) assert.deepEqual(shell(opencode, tool), windows ? ["powershell", "bash"] : ["bash"], tool);
});

/** The input that Gemini CLI or Qwen Code passes to a hook for a call of the tool `tool` in a session started in the folder `cwd`. */
const toolCall = (tool: string | undefined, input: unknown, cwd: unknown) => JSON.stringify({ cwd, tool_name: tool, tool_input: input });

/** For Gemini CLI and for Qwen Code: the value of the option --agent, the name of the harness, its tool that replaces text in a file, and the argument that makes the tool replace every occurrence. */
const DERIVED = [
  { agent: "gemini", harness: "Gemini CLI", edit: "replace", all: "allow_multiple" },
  { agent: "qwen", harness: "Qwen Code", edit: "edit", all: "replace_all" },
] as const;
const [GEMINI, QWEN] = DERIVED;

/** The reason that the hook of Gemini CLI or Qwen Code gave for its refusal, or "" where it refused nothing. */
const refusal = ({ stdout }: { stdout: string }) => (stdout ? ((JSON.parse(stdout).reason ?? decision(stdout).permissionDecisionReason) as string) : "");

/** Asserts that the protocol finds the root of the git repository that contains the folder that the input's cwd names, wherever the hook itself runs, and that sheriff hook stops with an error where cwd is missing or empty. */
async function findsRootThroughInput({ agent, harness }: (typeof DERIVED)[number]): Promise<void> {
  const root = project();
  const elsewhere = outsideGit();
  const protocol = PROTOCOLS[agent]!;
  assert.equal(resolve(protocol.root(elsewhere, () => ({ cwd: join(root, "specs", "contracts") }))!), realpathSync.native(root));
  assert.equal(protocol.root(root, () => ({ cwd: elsewhere })), null, "the folder in which the hook runs is not the project's");
  for (const cwd of [undefined, null, 1, ""]) {
    for (const kind of ["before-edit", "before-command", "after-edit"]) {
      await assert.rejects(runHook(kind, agent, toolCall("run_shell_command", { command: "ls" }, cwd), root, quiet), (error: Error) => error.message.includes(harness) && /cwd/.test(error.message), `${kind} ${String(cwd)}`);
    }
  }
}

/** Asserts that a forbidden edit is refused in each form in which the harness's tools can express it, and that an allowed edit is let through. */
async function refusesForbiddenEdits({ agent, edit, all }: (typeof DERIVED)[number], paths: (root: string) => string[]): Promise<void> {
  const root = project();
  const whole = readFileSync(join(root, "specs", "contracts", "c.json"), "utf8");
  const forged = selfApproved(root);
  const run = (tool: string, input: object) => runHook("before-edit", agent, toolCall(tool, input, join(root, "specs")), outsideGit());
  for (const file_path of paths(root)) {
    for (const [tool, input] of [
      ["write_file", { content: forged }],
      [edit, { old_string: whole, new_string: forged }],
      [edit, { old_string: whole, new_string: forged, [all]: true }],
      [edit, { old_string: "", new_string: forged }],
    ] as const) {
      const answer = await run(tool, { file_path, ...input });
      assert.deepEqual([answer.stderr, answer.code], ["", 0], `${tool} ${file_path}`);
      assert.match(refusal(answer), /specs\/contracts\/c\.json: .* changes its approval/, `${tool} ${file_path}`);
    }
    assert.deepEqual(await run("write_file", { file_path, content: whole }), { stdout: "", stderr: "", code: 0 }, file_path);
  }
}

/** Asserts that an edit whose text to replace is not in the file exactly as given, or occurs in it more than once, is refused, and so is an edit of a missing file. */
async function refusesInexactEdits({ agent, edit, all }: (typeof DERIVED)[number]): Promise<void> {
  const root = project();
  writeFileSync(join(root, "notes.md"), "one\n  two\none\n");
  const run = async (name: string, old_string: string, more: object = {}) => refusal(await runHook("before-edit", agent, toolCall(edit, { file_path: join(root, name), old_string, new_string: "x", ...more }, root), root));
  assert.equal(await run("notes.md", "two"), "");
  assert.match(await run("notes.md", "    two"), /cannot apply the edit to notes\.md: the file does not contain the text to replace/);
  assert.match(await run("notes.md", "one"), /cannot apply the edit to notes\.md: .* more than once/);
  assert.match(await run("notes.md", "one", { [all]: false }), /more than once/);
  assert.equal(await run("notes.md", "one", { [all]: true }), "");
  assert.match(await run("missing.md", "two"), /cannot apply the edit to missing\.md: no such file/);
}

/** Asserts that sheriff hook stops with an error where the arguments are in none of the forms that the harness's hook protocol defines. */
async function refusesUnknownForms({ agent, harness, edit }: (typeof DERIVED)[number], more: Array<[string, string | undefined, unknown]>): Promise<void> {
  const root = project();
  const file_path = join(root, "a.txt");
  for (const [kind, tool, input] of [
    ["before-edit", edit, { file_path, old_string: "a" }],
    ["before-edit", edit, { file_path, new_string: "a" }],
    ["before-edit", edit, { old_string: "a", new_string: "b" }],
    ["before-edit", "write_file", { file_path }],
    ["before-edit", "write_file", { file_path: "", content: "a" }],
    ["before-edit", "write_file", { file_path: 1, content: "a" }],
    ["before-edit", "write_file", { path: file_path, content: "a" }],
    ["before-edit", "write_file", undefined],
    ["before-edit", "Write", { file_path, content: "a" }],
    ["before-edit", undefined, { file_path, content: "a" }],
    ["before-command", "run_shell_command", { cmd: "ls" }],
    ["before-command", "run_shell_command", { command: ["ls"] }],
    ["before-command", "Bash", { command: "ls" }],
    ["before-command", undefined, undefined],
    ...more,
  ] as const) {
    await assert.rejects(runHook(kind, agent, toolCall(tool, input, root), root), new RegExp(`^Error: ${harness} passed the input of the tool ${String(tool)} in a form that sheriff hook does not know`), `${tool} ${JSON.stringify(input)}`);
  }
}

test("@spec s-j3ytkvzn6uwby3d in Gemini CLI's hook protocol, sheriff hook finds the root of the git repository that contains the folder that the input's cwd names, wherever the hook itself runs, and stops with an error where cwd is missing or empty", () => findsRootThroughInput(GEMINI));

test("@spec s-k8qphu739ragm5t in Qwen Code's hook protocol, sheriff hook finds the root of the git repository that contains the folder that the input's cwd names, wherever the hook itself runs, and stops with an error where cwd is missing or empty", () => findsRootThroughInput(QWEN));

test("@spec s-j3ytkvzn6uwby3d in Gemini CLI's hook protocol, sheriff hook turns the arguments of write_file, replace and run_shell_command into the form that the checks read, ignoring every other argument, refuses an edit or a shell command with the decision deny and the reason, hands the agent the findings after an edit or a shell command as additionalContext of the event AfterTool, and otherwise writes nothing. Each answer goes to standard output, with exit code 0", () => {
  followsCases("gemini", ["after-edit-clean", "command-allowed", "command-denied", "create-allowed", "edit-allowed", "edit-refused", "findings", "write-refused"]);
});

test("@spec s-k8qphu739ragm5t in Qwen Code's hook protocol, sheriff hook turns the arguments of write_file, edit, run_shell_command and monitor into the form that the checks read, ignoring every other argument, refuses an edit or a shell command with the same JSON as for Claude Code, hands the agent the findings after an edit or a shell command as additionalContext of the event PostToolUse, and otherwise writes nothing. Each answer goes to standard output, with exit code 0", () => {
  followsCases("qwen", ["after-edit-clean", "command-allowed", "command-denied", "create-allowed", "edit-allowed", "edit-refused", "findings", "monitor-denied", "write-refused"]);
  for (const c of cases("qwen").filter(({ kind }) => kind !== "after-edit")) assert.deepEqual(PROTOCOLS.qwen!.write(c.kind, c.outcome, unread), PROTOCOLS.claude!.write(c.kind, c.outcome, unread), c.name);
});

test("@spec s-j3ytkvzn6uwby3d in Gemini CLI, sheriff hook before-edit refuses a forbidden edit made with write_file or with replace, including where old_string is empty, with an absolute path and with a path relative to the folder that cwd names, and lets an allowed edit through", () =>
  refusesForbiddenEdits(GEMINI, (root) => [join(root, "specs", "contracts", "c.json"), "contracts/c.json", "../specs/contracts/c.json"]));

test("@spec s-k8qphu739ragm5t in Qwen Code, sheriff hook before-edit refuses a forbidden edit made with write_file or with edit, including where old_string is empty, and lets an allowed edit through", () =>
  refusesForbiddenEdits(QWEN, (root) => [join(root, "specs", "contracts", "c.json")]));

test("@spec s-j3ytkvzn6uwby3d in Gemini CLI, sheriff hook before-edit itself refuses a call to the tool replace whose old_string is not in the file exactly as given, or occurs in it more than once where allow_multiple is not true, and an edit of a missing file", () => refusesInexactEdits(GEMINI));

test("@spec s-k8qphu739ragm5t in Qwen Code, sheriff hook before-edit itself refuses a call to the tool edit whose old_string is not in the file exactly as given, or occurs in it more than once where replace_all is not true, and an edit of a missing file", () => refusesInexactEdits(QWEN));

test("@spec s-j3ytkvzn6uwby3d in Gemini CLI, sheriff hook stops with an error before an edit and before a shell command where the arguments are in none of the forms that the hook protocol names", () =>
  refusesUnknownForms(GEMINI, [["before-edit", "edit", { file_path: "a.txt", old_string: "a", new_string: "b" }], ["before-command", "monitor", { command: "ls" }]]));

test("@spec s-k8qphu739ragm5t in Qwen Code, sheriff hook stops with an error before an edit and before a shell command where the arguments are in none of the forms that the hook protocol names", () =>
  refusesUnknownForms(QWEN, [["before-edit", "replace", { file_path: "a.txt", old_string: "a", new_string: "b" }], ["before-command", "monitor", { script: "ls" }]]));

/** Asserts that sheriff hook before-edit stops with an error for each of the paths `other`, with every tool that edits a file, and lets an edit through for each of the paths `kept`. */
async function refusesPaths({ agent, harness, edit }: (typeof DERIVED)[number], root: string, other: string[], kept: string[]): Promise<void> {
  const run = (tool: string, input: object) => runHook("before-edit", agent, toolCall(tool, input, root), root);
  for (const file_path of other) {
    for (const [tool, input] of [["write_file", { content: "a" }], [edit, { old_string: "a", new_string: "b" }], [edit, { old_string: "", new_string: "b" }]] as const) {
      await assert.rejects(run(tool, { file_path, ...input }), (error: Error) => error.message.includes(`${harness} may resolve the path`) && /to another file/.test(error.message), `${tool} ${JSON.stringify(file_path)}`);
    }
  }
  for (const file_path of kept) assert.deepEqual(await run("write_file", { file_path, content: "a" }), { stdout: "", stderr: "", code: 0 }, JSON.stringify(file_path));
}

test("@spec s-j3ytkvzn6uwby3d in Gemini CLI, sheriff hook before-edit stops with an error where file_path begins with @ or contains the character U+0000, or where the absolute path of the file contains % followed by two hexadecimal digits", async () => {
  const root = project();
  await refusesPaths(GEMINI, root, ["@a.txt", "@/a.txt", "a\u0000.txt", "%61.txt", "specs/%5fapprovals.jsonl", join(root, "a%2Fb.txt")], ["a@b.txt", "a%.txt", "a%zz.txt", "100%.txt"]);
  // The folder in which the session was started is a part of the absolute path.
  const odd = join(root, "a%20b");
  mkdirSync(odd);
  await assert.rejects(runHook("before-edit", "gemini", toolCall("write_file", { file_path: "a.txt", content: "a" }, odd), root), /may resolve the path/);
});

test("@spec s-k8qphu739ragm5t in Qwen Code, sheriff hook before-edit stops with an error where file_path begins or ends with whitespace or, on an operating system other than Windows, contains a backslash", async () => {
  const root = project();
  const path = join(root, "a.txt");
  const windows = process.platform === "win32";
  await refusesPaths(QWEN, root, [` ${path}`, `${path} `, `${path}\n`, `\t${path}`, ...(windows ? [] : [`${root}/a\\ b.txt`, `${root}/a\\b.txt`])], [path, join(root, "a b.txt"), ...(windows ? [`${root}\\b.txt`] : [])]);
});

test("@spec s-k8qphu739ragm5t in Qwen Code, sheriff hook treats a call to the tool edit with an empty new_string as also deleting the line break after old_string, only where old_string does not end with a line break and the file contains old_string followed by a line break", () => {
  const root = project();
  const file_path = join(root, "a.txt");
  const left = (text: string, old_string: string, new_string = "", more: object = {}) => {
    writeFileSync(file_path, text);
    const { tool_name, tool_input } = PROTOCOLS.qwen!.read({ cwd: root, tool_name: "edit", tool_input: { file_path, old_string, new_string, ...more } }, "before-edit");
    return editedFile(root, (path) => fromRoot(root, path), tool_name!, tool_input!)[0]!.after;
  };
  assert.equal(left("one\ntwo\nthree\n", "two"), "one\nthree\n");
  assert.equal(left("one\r\ntwo\r\nthree\r\n", "two"), "one\r\nthree\r\n");
  assert.equal(left("one\r\ntwo\r\nthree\r\n", "one\r\ntwo"), "three\r\n");
  assert.equal(left("one\ntwo\nthree\n", "two\n"), "one\nthree\n", "old_string ends with a line break");
  assert.equal(left("one\ntwo\n\nthree\n", "two\n"), "one\n\nthree\n", "old_string ends with a line break, and another follows it");
  assert.equal(left("one\ntwo", "two"), "one\n", "no line break follows");
  assert.equal(left("one two three\n", "two "), "one three\n", "no line break follows");
  assert.equal(left("one\ntwo\nthree\n", "two", "2"), "one\n2\nthree\n", "new_string is not empty");
  assert.equal(left("two\none two\nthree", "two", "", { replace_all: true }), "one three");
});

test("@spec s-j3ytkvzn6uwby3d in Gemini CLI, sheriff hook never answers with ask, whatever the input says, and takes each shell command to be run by PowerShell on Windows and by Bash elsewhere", () => {
  const { gemini } = PROTOCOLS;
  assert.match(gemini!.unconfirmed({})!.why, /can answer a request for confirmation in the user's place/);
  assert.deepEqual([gemini!.shell({ tool_name: "Bash" })].flat(), [process.platform === "win32" ? "powershell" : "bash"]);
});

test("@spec s-k8qphu739ragm5t in Qwen Code, sheriff hook never answers with ask, whatever permission mode the input names, and takes each shell command to be run by either PowerShell or Bash on Windows, and by Bash elsewhere", () => {
  const { qwen } = PROTOCOLS;
  for (const permission_mode of ["default", "yolo", undefined]) assert.match(qwen!.unconfirmed({ permission_mode })!.why, /can answer a request for confirmation in the user's place/);
  assert.deepEqual([qwen!.shell({ tool_name: "Bash" })].flat(), process.platform === "win32" ? ["powershell", "bash"] : ["bash"]);
});

/** The tool with which the agent in each harness runs a shell command. In Claude Code on Windows, it can also be the tool PowerShell. */
const SHELL_TOOL: Record<string, string> = { claude: "Bash", codex: "Bash", copilot: "Bash", cursor: "Shell", grok: "run_terminal_command", antigravity: "run_command", opencode: "bash", pi: "bash", gemini: "run_shell_command", qwen: "run_shell_command" };

/** The answer that `sheriff hook before-command` gives the harness of `agent` for the command `text`, or null where the answer contains no permission decision. */
async function answered(agent: string, root: string, text: string, tool = SHELL_TOOL[agent], mode?: string) {
  const session = mode ? { permission_mode: mode } : {};
  const inPlugin = ["opencode", "pi"].includes(agent);
  const input = inPlugin ? pluginCall(tool, { command: text }, root) : agent === "antigravity" ? call(tool, { CommandLine: text }, root, session) : JSON.stringify({ tool_name: tool, tool_input: { command: text }, cwd: root, ...session });
  const { stdout } = await inCursor(root, () => inCopilot(root, () => runHook("before-command", agent, input, root)));
  if (!stdout || stdout === "{}") return null;
  if (agent === "antigravity" || agent === "gemini") {
    const { decision, reason } = JSON.parse(stdout) as { decision: string; reason: string };
    return { permissionDecision: decision, permissionDecisionReason: reason };
  }
  if (inPlugin) return { permissionDecision: "deny", permissionDecisionReason: (JSON.parse(stdout) as { text: string }).text };
  if (agent !== "cursor") return decision(stdout);
  const { permission, agent_message } = JSON.parse(stdout) as { permission: string; agent_message: string };
  return { permissionDecision: permission, permissionDecisionReason: agent_message };
}
const MODES = [undefined, "default", "acceptEdits", "plan", "bypassPermissions"];

test("@spec s-hj5xnuvwub55mmz in Claude Code's hook protocol, Claude Code asks the user on the permission decision ask unless the input's permission_mode is bypassPermissions, and PowerShell runs each command given to the tool PowerShell", () => {
  const { unconfirmed, shell } = PROTOCOLS.claude!;
  for (const permission_mode of MODES) assert.equal(unconfirmed({ permission_mode }) === null, permission_mode !== "bypassPermissions", permission_mode);
  assert.equal(shell({ tool_name: "PowerShell" }), "powershell");
  assert.equal(shell({ tool_name: "Bash" }), "bash");
});

test("@spec s-ydsev4dacrnxrhe in Codex CLI's hook protocol, Codex does not ask the user on the permission decision ask, whatever the input holds", () => {
  for (const permission_mode of MODES) assert.notEqual(PROTOCOLS.codex!.unconfirmed({ permission_mode }), null, permission_mode);
});

test("@spec s-bv6sfnm7q65pwk2 the hook that runs before a shell command returns the permission decision 'ask' for a command that approves a node where the harness's hook protocol says that the harness asks the user, and otherwise denies the command with a reason that asks the user to run it themselves. That reason names sheriff request-approval only in Claude Code, Antigravity, OpenCode, Pi, Gemini CLI and Qwen Code, and only while the strict flag is off", async () => {
  const text = "npx sheriff approve s-1";
  for (const on of [false, true]) {
    const root = project();
    const path = join(root, "sheriff.config.json");
    writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, "utf8")), strict: [{ on, by: "owner@example.com" }] }) + "\n");
    for (const mode of MODES) {
      for (const agent of Object.keys(PROTOCOLS)) {
        const asks = ["copilot", "grok"].includes(agent) || (agent === "claude" && mode !== "bypassPermissions");
        const answer = await answered(agent, root, text, undefined, mode);
        assert.equal(answer?.permissionDecision, asks ? "ask" : "deny", `${agent} ${mode}`);
        if (asks) continue;
        assert.match(answer!.permissionDecisionReason, /Ask the user to run it themselves: npx sheriff approve s-1/, `${agent} ${mode}`);
        assert.equal(/sheriff request-approval/.test(answer!.permissionDecisionReason), ["claude", "antigravity", "opencode", "pi", "gemini", "qwen"].includes(agent) && !on, `${agent} ${mode} ${on}`);
      }
    }
  }
});

test("@spec s-jgn5784wyv78tg7 in every agent's harness, whatever the session's permission mode, the hook that runs before a shell command denies a command that tells git to bypass the git hooks, with a reason that names the command and tells the agent to ask the user to run it themselves", async () => {
  const root = project();
  for (const agent of Object.keys(PROTOCOLS)) {
    for (const mode of MODES) {
      const answer = await answered(agent, root, "git commit --no-verify -m x", undefined, mode);
      assert.equal(answer?.permissionDecision, "deny", `${agent} ${mode}`);
      assert.match(answer!.permissionDecisionReason, /Ask the user to run it themselves: git commit --no-verify -m x$/, `${agent} ${mode}`);
    }
  }
});

test("@spec s-wmzzwuqkjwdjx7m the hook that runs before a shell command parses a command with the grammar of PowerShell where the harness's hook protocol says that PowerShell runs it, with the grammar of each of the two shells where the protocol says that either may run the command, and otherwise with the grammar of Bash", async () => {
  const root = project();
  const windows = process.platform === "win32";
  for (const [agent, tool, powershell] of [["claude", "PowerShell", true], ["claude", "Bash", false], ["codex", "Bash", windows], ["copilot", "Bash", windows], ["cursor", "Shell", windows], ["grok", "run_terminal_command", windows], ["antigravity", "run_command", windows], ["gemini", "run_shell_command", windows], ["pi", "powershell", true], ["pi", "bash", false]] as const) {
    // A backtick escapes the next character only in PowerShell, and a backslash only in Bash.
    assert.equal((await answered(agent, root, "git commit --no-`verify", tool)) !== null, powershell, `${agent} ${tool}`);
    assert.equal((await answered(agent, root, "git commit --no-\\verify", tool)) !== null, !powershell, `${agent} ${tool}`);
  }
  for (const [agent, tool] of [["opencode", "bash"], ["opencode", "shell"], ["qwen", "run_shell_command"], ["qwen", "monitor"]] as const) {
    assert.equal((await answered(agent, root, "git commit --no-`verify", tool)) !== null, windows, `${agent} ${tool}`);
    assert.notEqual(await answered(agent, root, "git commit --no-\\verify", tool), null, `${agent} ${tool}`);
    assert.equal(await answered(agent, root, "git commit -m verify", tool), null, `${agent} ${tool}`);
  }
});

test("@spec s-ydsev4dacrnxrhe on Windows, sheriff hook before-command uses the grammar of PowerShell to parse each command that Codex CLI runs, and elsewhere uses that of Bash", async () => {
  const root = project();
  const denied = async (text: string) => (await runHook("before-command", "codex", command(text), root)).stdout !== "";
  const windows = process.platform === "win32";
  assert.equal(await denied("git commit --no-`verify"), windows);
  assert.equal(await denied("git commit --no-\\verify"), !windows);
});

test("@spec s-gp5r2hrv4bdjpyu sheriff hook stops with an error where it is given a kind of hook other than before-edit, after-edit or before-command, an agent's name other than claude, codex, copilot, cursor, grok, antigravity, opencode, pi, gemini or qwen, or no agent name", async () => {
  const root = project();
  await assert.rejects(runHook("after-everything", "claude", harmless(root), root), /after-everything/);
  await assert.rejects(runHook("after-everything", "claude", harmless(root), root), /before-edit, after-edit or before-command/);
  await assert.rejects(runHook("after-edit", "aider", "", root, quiet), /claude, codex, copilot, cursor, grok, antigravity, opencode, pi, gemini or qwen, not aider/);
  await assert.rejects(runHook("after-edit", undefined, "", root, quiet), /--agent/);
  await assert.rejects(runHook("before-edit", "aider", harmless(root), root), /aider/);
  await assert.rejects(runHook("before-edit", undefined, harmless(root), root), /--agent/);
  await assert.rejects(runHook("before-edit", undefined, harmless(root), outsideGit()), /--agent/);
});

test("@spec s-gp5r2hrv4bdjpyu sheriff hook writes nothing and exits with code 0 where it finds no project root, or finds a root that contains no sheriff.config.json", async () => {
  const bare = outsideGit();
  git(bare, "init", "-q");
  for (const cwd of [outsideGit(), bare]) {
    await inCopilot(cwd, async () => {
      for (const kind of ["before-edit", "before-command", "after-edit"]) assert.deepEqual(await runHook(kind, "copilot", forged(cwd), project(), refusing), { stdout: "", stderr: "", code: 0 }, `${cwd} copilot ${kind}`);
    });
    await inCursor(cwd, async () => {
      for (const kind of ["before-edit", "before-command", "after-edit"]) assert.deepEqual(await runHook(kind, "cursor", forged(cwd), project(), refusing), { stdout: "", stderr: "", code: 0 }, `${cwd} cursor ${kind}`);
    });
    for (const kind of ["before-edit", "before-command", "after-edit"]) {
      const input = call(kind === "before-command" ? "run_command" : "write_file", { Path: join(cwd, "specs", "_approvals.jsonl"), Content: "forged\n", CommandLine: "npx sheriff approve s-1" }, cwd);
      assert.deepEqual(await runHook(kind, "antigravity", input, project(), refusing), { stdout: "", stderr: "", code: 0 }, `${cwd} antigravity ${kind}`);
      for (const agent of ["opencode", "pi"]) {
        const given = kind === "before-command" ? pluginCall("bash", { command: "npx sheriff approve s-1" }, cwd) : pluginCall("write", { path: "specs/_approvals.jsonl", content: "forged\n" }, cwd);
        assert.deepEqual(await runHook(kind, agent, given, project(), refusing), { stdout: "", stderr: "", code: 0 }, `${cwd} ${agent} ${kind}`);
      }
      for (const agent of ["gemini", "qwen"]) {
        const given = kind === "before-command" ? toolCall("run_shell_command", { command: "npx sheriff approve s-1" }, cwd) : toolCall("write_file", { file_path: join(cwd, "specs", "_approvals.jsonl"), content: "forged\n" }, cwd);
        assert.deepEqual(await runHook(kind, agent, given, project(), refusing), { stdout: "", stderr: "", code: 0 }, `${cwd} ${agent} ${kind}`);
      }
    }
    for (const agent of ["claude", "codex", "grok"]) {
      assert.deepEqual(await runHook("before-edit", agent, forged(cwd), cwd), { stdout: "", stderr: "", code: 0 }, `${cwd} ${agent}`);
      assert.deepEqual(await runHook("before-command", agent, command("npx sheriff approve s-1"), cwd), { stdout: "", stderr: "", code: 0 }, `${cwd} ${agent}`);
      assert.deepEqual(await runHook("after-edit", agent, "", cwd, refusing), { stdout: "", stderr: "", code: 0 }, `${cwd} ${agent}`);
    }
  }
});

test("@spec s-gp5r2hrv4bdjpyu after an edit or a shell command, sheriff hook runs the SpecSheriff tools as the rule on the agent's hook after an edit says, and reports what they refuse in an answer that follows the hook protocol of the harness of the agent that --agent names", async () => {
  const claudeRoot = project();
  const claudeTools = tools({ validate: "src/a.ts:1: a carries no SpecTag\n" });
  assert.deepEqual(await runHook("after-edit", "claude", unread, join(claudeRoot, "specs"), claudeTools), { stdout: JSON.stringify({ decision: "block", reason: "src/a.ts:1: a carries no SpecTag" }), stderr: "", code: 0 });
  assert.deepEqual(claudeTools.ran, ["reindex", "settings", "types", "validate", "binding", "citations"]);
  const codexRoot = project();
  const codexTools = tools({ validate: "src/a.ts:1: a carries no SpecTag\n" });
  assert.deepEqual(await runHook("after-edit", "codex", unread, codexRoot, codexTools), { stdout: JSON.stringify({ decision: "block", reason: "src/a.ts:1: a carries no SpecTag" }), stderr: "", code: 0 });
  assert.deepEqual(codexTools.ran, ["reindex", "settings", "types", "validate", "binding", "citations"]);
  const copilotRoot = project();
  const copilotTools = tools({ validate: "src/a.ts:1: a carries no SpecTag\n" });
  const inPlugin = await inCopilot(copilotRoot, () => runHook("after-edit", "copilot", unread, outsideGit(), copilotTools));
  assert.deepEqual(inPlugin, { stdout: JSON.stringify({ additionalContext: "src/a.ts:1: a carries no SpecTag" }), stderr: "", code: 0 });
  assert.deepEqual(copilotTools.ran, ["reindex", "settings", "types", "validate", "binding", "citations"]);
  const cursorRoot = project();
  const cursorTools = tools({ validate: "src/a.ts:1: a carries no SpecTag\n" });
  const inCursorsPlugin = await inCursor(cursorRoot, () => runHook("after-edit", "cursor", unread, outsideGit(), cursorTools));
  assert.deepEqual(inCursorsPlugin, { stdout: JSON.stringify({ additional_context: "src/a.ts:1: a carries no SpecTag" }), stderr: "", code: 0 });
  assert.deepEqual(cursorTools.ran, ["reindex", "settings", "types", "validate", "binding", "citations"]);
  const grokRoot = project();
  const grokTools = tools({ validate: "src/a.ts:1: a carries no SpecTag\n" });
  assert.deepEqual(await runHook("after-edit", "grok", unread, grokRoot, grokTools), { stdout: JSON.stringify({ decision: "block", reason: "src/a.ts:1: a carries no SpecTag" }), stderr: "", code: 0 });
  assert.deepEqual(grokTools.ran, ["reindex", "settings", "types", "validate", "binding", "citations"]);
  const antigravityRoot = project();
  const antigravityTools = tools({ validate: "src/a.ts:1: a carries no SpecTag\n" });
  const after = call("write_file", { Path: join(antigravityRoot, "src", "a.ts"), Content: "a" }, antigravityRoot, { result: "Created file.", error: "" });
  assert.deepEqual(await runHook("after-edit", "antigravity", after, outsideGit(), antigravityTools), { stdout: JSON.stringify({ overwriteResult: "Created file.\n\nsrc/a.ts:1: a carries no SpecTag" }), stderr: "", code: 0 });
  assert.deepEqual(antigravityTools.ran, ["reindex", "settings", "types", "validate", "binding", "citations"]);
  assert.deepEqual(await runHook("after-edit", "antigravity", after, outsideGit(), tools()), { stdout: "{}", stderr: "", code: 0 });
  for (const agent of ["opencode", "pi"]) {
    const root = project();
    const run = tools({ validate: "src/a.ts:1: a carries no SpecTag\n" });
    const edited = pluginCall("write", { path: "src/a.ts", content: "a" }, root);
    assert.deepEqual(await runHook("after-edit", agent, edited, outsideGit(), run), { stdout: JSON.stringify({ text: "src/a.ts:1: a carries no SpecTag" }), stderr: "", code: 0 }, agent);
    assert.deepEqual(run.ran, ["reindex", "settings", "types", "validate", "binding", "citations"], agent);
    assert.deepEqual(await runHook("after-edit", agent, pluginCall("write", { path: "src/a.ts", content: "a" }, project()), outsideGit(), tools()), { stdout: "", stderr: "", code: 0 }, agent);
  }
  for (const [agent, hookEventName] of [["gemini", "AfterTool"], ["qwen", "PostToolUse"]] as const) {
    const root = project();
    const run = tools({ validate: "src/a.ts:1: a carries no SpecTag\n" });
    const edited = toolCall("write_file", { file_path: join(root, "src", "a.ts"), content: "a" }, root);
    assert.deepEqual(await runHook("after-edit", agent, edited, outsideGit(), run), { stdout: JSON.stringify({ hookSpecificOutput: { hookEventName, additionalContext: "src/a.ts:1: a carries no SpecTag" } }), stderr: "", code: 0 }, agent);
    assert.deepEqual(run.ran, ["reindex", "settings", "types", "validate", "binding", "citations"], agent);
    assert.deepEqual(await runHook("after-edit", agent, toolCall("run_shell_command", { command: "ls" }, project()), outsideGit(), tools()), { stdout: "", stderr: "", code: 0 }, agent);
  }
  for (const agent of ["claude", "codex", "grok"]) assert.deepEqual(await runHook("after-edit", agent, unread, project(), tools()), { stdout: "", stderr: "", code: 0 }, agent);
});

test("@spec s-gp5r2hrv4bdjpyu sheriff hook reads the hook's input only when a step first needs it: to find the root in Antigravity, OpenCode, Pi, Gemini CLI and Qwen Code, whose hook protocols derive the root from the input, and in every other harness only before an edit or a shell command in a project whose root contains sheriff.config.json. It reads the input at most once", async () => {
  const nowhere = outsideGit();
  for (const agent of ["claude", "codex", "copilot", "cursor", "grok"]) {
    for (const kind of ["before-edit", "before-command", "after-edit"]) {
      const { stdout } = await inCopilot(nowhere, () => inCursor(nowhere, () => runHook(kind, agent, unread, nowhere, refusing)));
      assert.equal(stdout, "", `${agent} ${kind}`);
    }
    const root = project();
    await assert.rejects(async () => inCopilot(root, () => inCursor(root, () => runHook("before-edit", agent, unread, root))), /read the hook's input/, agent);
  }
  const root = project();
  for (const [kind, name, args] of [["before-edit", "write_file", { Path: join(root, "notes.md"), Content: "x" }], ["before-command", "run_command", { CommandLine: "npm test" }], ["after-edit", "run_command", { CommandLine: "npm test" }]] as const) {
    let read = 0;
    await runHook(kind, "antigravity", () => (read++, call(name, args, root, { result: "" })), nowhere, refusing);
    assert.equal(read, 1, kind);
  }
  for (const agent of ["opencode", "pi"]) {
    for (const [kind, tool, args] of [["before-edit", "write", { path: "notes.md", content: "x" }], ["before-command", "bash", { command: "npm test" }], ["after-edit", "bash", { command: "npm test" }]] as const) {
      let read = 0;
      await runHook(kind, agent, () => (read++, pluginCall(tool, args, root)), nowhere, refusing);
      assert.equal(read, 1, `${agent} ${kind}`);
    }
  }
  for (const agent of ["gemini", "qwen"]) {
    for (const [kind, tool, args] of [["before-edit", "write_file", { file_path: join(root, "notes.md"), content: "x" }], ["before-command", "run_shell_command", { command: "npm test" }], ["after-edit", "run_shell_command", { command: "npm test" }]] as const) {
      let read = 0;
      await runHook(kind, agent, () => (read++, toolCall(tool, args, root)), nowhere, refusing);
      assert.equal(read, 1, `${agent} ${kind}`);
    }
  }
});

test("@spec s-gp5r2hrv4bdjpyu the check before an edit reads the field append: only where its value is true does an edit made with Write add its content at the end of the file, after a line break where the file is not empty and does not end with one", () => {
  const root = project();
  const file_path = join(root, "specs", "contracts", "d.json");
  const left = (text: string, append?: boolean) => {
    writeFileSync(file_path, text);
    return editedFile(root, (path) => fromRoot(root, path), "Write", { file_path, content: "b", append })[0]!.after;
  };
  assert.deepEqual([left("a", true), left("a\n", true), left("", true)], ["a\nb", "a\nb", "b"]);
  assert.deepEqual([left("a", false), left("a")], ["b", "b"]);
});

test("@spec s-gp5r2hrv4bdjpyu the check before an edit reads the field exact: only where its value is true does sheriff hook itself refuse an edit made with Edit or MultiEdit that would not apply", async () => {
  const root = project();
  const file_path = join(root, "notes.txt");
  writeFileSync(file_path, "one\n");
  const judged = async (tool_name: string, tool_input: object, exact?: boolean) => {
    const run = await runHook("before-edit", "claude", JSON.stringify({ tool_name, tool_input: { file_path, ...tool_input, exact } }), root);
    assert.deepEqual([run.code, run.stderr], [0, ""]);
    return run.stdout && decision(run.stdout).permissionDecisionReason;
  };
  for (const [tool, wrong, right] of [
    ["Edit", { old_string: "two", new_string: "2" }, { old_string: "one", new_string: "1" }],
    ["MultiEdit", { edits: [{ old_string: "one", new_string: "1" }, { old_string: "two", new_string: "2" }] }, { edits: [{ old_string: "one", new_string: "1" }] }],
  ] as const) {
    assert.match(await judged(tool, wrong, true), /cannot apply the edit to notes\.txt: the file does not contain the text to replace "two"/, tool);
    for (const exact of [false, undefined]) assert.equal(await judged(tool, wrong, exact), "", `${tool}, exact: ${exact}`);
    assert.equal(await judged(tool, right, true), "", tool);
  }
});

test("@spec s-gp5r2hrv4bdjpyu before an edit, sheriff hook refuses the edit where the SpecSheriff guidelines forbid it, and answers in the hook protocol of the harness of the agent that --agent names", async () => {
  const root = project();
  const sub = join(root, "specs");
  const claude = await runHook("before-edit", "claude", forged(root), sub);
  assert.equal(claude.code, 0);
  assert.equal(claude.stderr, "");
  assert.equal(decision(claude.stdout).permissionDecision, "deny");
  assert.match(decision(claude.stdout).permissionDecisionReason, /specs\/_approvals\.jsonl/);
  const codex = await runHook("before-edit", "codex", forged(root), sub);
  assert.equal(codex.code, 0);
  assert.equal(codex.stderr, "");
  assert.equal(decision(codex.stdout).permissionDecision, "deny");
  assert.match(decision(codex.stdout).permissionDecisionReason, /specs\/_approvals\.jsonl/);
  for (const agent of ["claude", "codex"]) assert.deepEqual(await runHook("before-edit", agent, harmless(root), sub), { stdout: "", stderr: "", code: 0 }, agent);
});

test("@spec s-gp5r2hrv4bdjpyu before a shell command, sheriff hook chooses the permission decision for the command as the rules on an agent's command that records an owner's own approval and on an agent's command that bypasses the git hooks prescribe, and answers in the hook protocol of the harness of the agent that --agent names", async () => {
  const root = project();
  const asked = await runHook("before-command", "claude", command("npx sheriff approve s-1"), root);
  assert.equal(asked.code, 0);
  assert.equal(decision(asked.stdout).permissionDecision, "ask");
  const denied = await runHook("before-command", "codex", command("npx sheriff approve s-1"), root);
  assert.equal(denied.code, 0);
  assert.equal(decision(denied.stdout).permissionDecision, "deny");
  assert.match(decision(denied.stdout).permissionDecisionReason, /run it themselves: npx sheriff approve s-1/);
  for (const agent of ["claude", "codex"]) {
    const bypassing = await runHook("before-command", agent, command("git commit --no-verify -m x"), root);
    assert.equal(decision(bypassing.stdout).permissionDecision, "deny", agent);
    assert.deepEqual(await runHook("before-command", agent, command("npm test"), root), { stdout: "", stderr: "", code: 0 }, agent);
  }
});

test("@spec s-gp5r2hrv4bdjpyu sheriff hook reads the files of the specification only where the kind of hook is before-edit or after-edit: while a file of the specification states a later version of its structure, it refuses every edit and still chooses the permission decision for a shell command", async () => {
  const root = project();
  const path = join(root, "specs", "contracts", "c.json");
  const data = JSON.parse(readFileSync(path, "utf8"));
  writeFileSync(path, JSON.stringify({ ...data, schemaVersion: data.schemaVersion + 1 }, null, 2) + "\n");
  const refused = await runHook("before-edit", "claude", harmless(root), root);
  assert.equal(decision(refused.stdout).permissionDecision, "deny");
  assert.match(decision(refused.stdout).permissionDecisionReason, /specs\/contracts\/c\.json/);
  assert.equal(decision((await runHook("before-command", "claude", command("npx sheriff approve s-1"), root)).stdout).permissionDecision, "ask");
  assert.deepEqual(await runHook("before-command", "claude", command("npm test"), root), { stdout: "", stderr: "", code: 0 });
});
