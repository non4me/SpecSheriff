import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { PROTOCOLS, runHook } from "../../src/hooks/run.ts";
import type { Sheriff } from "../../src/hooks/after-edit.ts";
import type { HookKind, Outcome } from "../../src/hooks/protocol.ts";
import { file, node, taking } from "../fixture.ts";
import { recordingSystemCalls } from "../system-calls.ts";

/** The test cases for an agent's hook protocol, one file per case under test/fixtures/hooks/<agent>/. Each file gives the kind of hook, the input that the harness passes, the outcome of the check and the answer. A test case for Copilot, Cursor or Grok Build also gives the input as the checks read it. */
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
  assert.equal(resolve(PROTOCOLS[agent]!.root(sub)!), realpathSync.native(root), agent);
  assert.equal(PROTOCOLS[agent]!.root(outsideGit()), null, agent);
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
  throw new Error("sheriff hook after-edit read the hook's input");
};

test("@spec s-hj5xnuvwub55mmz in Claude Code's hook protocol, sheriff hook finds the root of the git repository that contains the hook's working directory, passes the input to the checks unchanged, gives each answer on standard output with exit code 0, answers a refused edit by writing a JSON denial, answers what it hands the agent after an edit or a shell command by writing a JSON object whose decision is block, answers a permission decision for a shell command by writing the hookSpecificOutput JSON to standard output and exiting with code 0, and otherwise writes nothing and exits with code 0", () => {
  findsGitRoot("claude");
  const all = cases("claude");
  assert.deepEqual(all.map((c) => c.name).sort(), ["after-edit-clean.json", "command-allowed.json", "command-ask.json", "command-denied.json", "edit-allowed.json", "edit-refused.json", "findings.json"]);
  for (const c of all) {
    assert.deepEqual(PROTOCOLS.claude!.read(structuredClone(c.input)), c.input, c.name);
    assert.deepEqual(PROTOCOLS.claude!.write(c.kind, c.outcome), c.answer, c.name);
    // Every answer is on standard output with exit code 0, so any other exit code means that sheriff hook has failed.
    const { stderr, code } = PROTOCOLS.claude!.write(c.kind, c.outcome);
    assert.deepEqual({ stderr, code }, { stderr: "", code: 0 }, c.name);
  }
});

test("@spec s-ydsev4dacrnxrhe in Codex CLI's hook protocol, sheriff hook finds the root of the git repository that contains the hook's working directory, passes the input to the checks unchanged, answers a refused edit or shell command by writing a JSON denial to standard output and exiting with code 0, answers what it hands the agent after an edit or a shell command by writing a JSON object whose decision is block to standard output and exiting with code 0, and otherwise writes nothing and exits with code 0", () => {
  findsGitRoot("codex");
  const all = cases("codex");
  assert.deepEqual(all.map((c) => c.name).sort(), ["after-edit-clean.json", "command-allowed.json", "command-denied.json", "edit-allowed.json", "edit-refused.json", "findings.json"]);
  for (const c of all) {
    assert.deepEqual(PROTOCOLS.codex!.read(structuredClone(c.input)), c.input, c.name);
    assert.deepEqual(PROTOCOLS.codex!.write(c.kind, c.outcome), c.answer, c.name);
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
  await inCopilot(join(root, "specs", "contracts"), () => assert.equal(resolve(PROTOCOLS.copilot!.root(plugin)!), realpathSync.native(root)));
  await inCopilot(outsideGit(), () => assert.equal(PROTOCOLS.copilot!.root(root), null, "the folder in which the hook runs is not the project's"));
  const all = cases("copilot");
  assert.deepEqual(all.map((c) => c.name).sort(), ["after-edit-clean.json", "command-allowed.json", "command-ask.json", "command-denied.json", "edit-allowed.json", "edit-refused.json", "findings.json", "patch-refused.json", "write-refused.json"]);
  for (const c of all) {
    assert.deepEqual(PROTOCOLS.copilot!.write(c.kind, c.outcome), c.answer, c.name);
    if (c.kind === "after-edit") continue;
    const { tool_name, tool_input } = PROTOCOLS.copilot!.read(structuredClone(c.input));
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

test("@spec s-4h648t7483wv67w in Copilot, sheriff hook before-command answers ask for a command that approves a node, whatever permission mode the input names, and parses each command with the grammar of PowerShell on Windows and with that of Bash elsewhere", async () => {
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
    assert.deepEqual(PROTOCOLS[agent]!.write(c.kind, c.outcome), c.answer, c.name);
    if (c.kind === "after-edit") continue;
    const { tool_name, tool_input } = PROTOCOLS[agent]!.read(structuredClone(c.input));
    const paths = { ...(tool_input?.file_path ? { file_path: posix(tool_input.file_path) } : {}), ...(tool_name === "apply_patch" ? { command: posix(tool_input?.command) } : {}) };
    assert.deepEqual({ tool_name, tool_input: { ...tool_input, ...paths } }, c.read, c.name);
  }
}

test("@spec s-th8crfjnkbugbzy in Cursor's hook protocol, sheriff hook finds the root of the git repository that contains the folder that CURSOR_PROJECT_DIR names, turns the input of Write, Delete and Shell into the form that the checks read, refuses an edit or a shell command with permission deny and the reason for the user and for the agent, hands the agent what it has for it after an edit or a shell command as additional_context, and otherwise writes nothing, always with exit code 0", async () => {
  const root = project();
  const plugin = outsideGit();
  await inCursor(join(root, "specs", "contracts"), () => assert.equal(resolve(PROTOCOLS.cursor!.root(plugin)!), realpathSync.native(root)));
  await inCursor(outsideGit(), () => assert.equal(PROTOCOLS.cursor!.root(root), null, "the folder in which the hook runs is not the project's"));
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

test("@spec s-th8crfjnkbugbzy in Cursor, sheriff hook before-command never answers ask: it denies a command that approves a node, and parses each command with the grammar of PowerShell on Windows and with that of Bash elsewhere", async () => {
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
  for (const c of cases("grok")) assert.deepEqual(PROTOCOLS.grok!.write(c.kind, c.outcome), PROTOCOLS.claude!.write(c.kind, c.outcome), c.name);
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

test("@spec s-5yejpmsuqsndd5z in Grok Build, sheriff hook before-command answers ask for a command that approves a node, whatever permission mode the input names, and parses each command with the grammar of PowerShell on Windows and with that of Bash elsewhere", async () => {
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

/** The tool with which the agent in each harness runs a shell command. In Claude Code on Windows, it can also be the tool PowerShell. */
const SHELL_TOOL: Record<string, string> = { claude: "Bash", codex: "Bash", copilot: "Bash", cursor: "Shell", grok: "run_terminal_command" };

/** The answer that `sheriff hook before-command` gives the harness of `agent` for the command `text`, or null where the answer contains no permission decision. */
async function answered(agent: string, root: string, text: string, tool = SHELL_TOOL[agent], mode?: string) {
  const input = JSON.stringify({ tool_name: tool, tool_input: { command: text }, cwd: root, ...(mode ? { permission_mode: mode } : {}) });
  const { stdout } = await inCursor(root, () => inCopilot(root, () => runHook("before-command", agent, input, root)));
  if (!stdout) return null;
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

test("@spec s-bv6sfnm7q65pwk2 the hook that runs before a shell command answers ask for a command that approves a node where the harness's hook protocol says that the harness asks the user, and otherwise denies the command with a reason that asks the user to run it themselves. Only in Claude Code, and only while the strict flag is off, that reason names sheriff request-approval", async () => {
  const text = "npx sheriff approve s-1";
  for (const on of [false, true]) {
    const root = project();
    const path = join(root, "sheriff.config.json");
    writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, "utf8")), strict: [{ on, by: "owner@example.com" }] }) + "\n");
    for (const mode of MODES) {
      for (const agent of ["claude", "codex", "copilot", "cursor", "grok"]) {
        const asks = ["copilot", "grok"].includes(agent) || (agent === "claude" && mode !== "bypassPermissions");
        const answer = await answered(agent, root, text, undefined, mode);
        assert.equal(answer?.permissionDecision, asks ? "ask" : "deny", `${agent} ${mode}`);
        if (asks) continue;
        assert.match(answer!.permissionDecisionReason, /Ask the user to run it themselves: npx sheriff approve s-1/, `${agent} ${mode}`);
        assert.equal(/sheriff request-approval/.test(answer!.permissionDecisionReason), agent === "claude" && !on, `${agent} ${mode} ${on}`);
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

test("@spec s-wmzzwuqkjwdjx7m the hook that runs before a shell command parses a command with the grammar of PowerShell where the harness's hook protocol says that PowerShell runs it, and otherwise with the grammar of Bash", async () => {
  const root = project();
  const windows = process.platform === "win32";
  for (const [agent, tool, powershell] of [["claude", "PowerShell", true], ["claude", "Bash", false], ["codex", "Bash", windows], ["copilot", "Bash", windows], ["cursor", "Shell", windows], ["grok", "run_terminal_command", windows]] as const) {
    // A backtick escapes the next character only in PowerShell, and a backslash only in Bash.
    assert.equal((await answered(agent, root, "git commit --no-`verify", tool)) !== null, powershell, `${agent} ${tool}`);
    assert.equal((await answered(agent, root, "git commit --no-\\verify", tool)) !== null, !powershell, `${agent} ${tool}`);
  }
});

test("@spec s-ydsev4dacrnxrhe on Windows, sheriff hook before-command uses the grammar of PowerShell to parse each command that Codex CLI runs, and elsewhere uses that of Bash", async () => {
  const root = project();
  const denied = async (text: string) => (await runHook("before-command", "codex", command(text), root)).stdout !== "";
  const windows = process.platform === "win32";
  assert.equal(await denied("git commit --no-`verify"), windows);
  assert.equal(await denied("git commit --no-\\verify"), !windows);
});

test("@spec s-gp5r2hrv4bdjpyu sheriff hook stops with an error where it is given a kind of hook other than before-edit, after-edit or before-command, an agent's name other than claude, codex, copilot, cursor or grok, or no agent name", async () => {
  const root = project();
  await assert.rejects(runHook("after-everything", "claude", harmless(root), root), /after-everything/);
  await assert.rejects(runHook("after-everything", "claude", harmless(root), root), /before-edit, after-edit or before-command/);
  await assert.rejects(runHook("after-edit", "gemini", "", root, quiet), /claude, codex, copilot, cursor or grok, not gemini/);
  await assert.rejects(runHook("after-edit", undefined, "", root, quiet), /--agent/);
  await assert.rejects(runHook("before-edit", "gemini", harmless(root), root), /gemini/);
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
    for (const agent of ["claude", "codex", "grok"]) {
      assert.deepEqual(await runHook("before-edit", agent, forged(cwd), cwd), { stdout: "", stderr: "", code: 0 }, `${cwd} ${agent}`);
      assert.deepEqual(await runHook("before-command", agent, command("npx sheriff approve s-1"), cwd), { stdout: "", stderr: "", code: 0 }, `${cwd} ${agent}`);
      assert.deepEqual(await runHook("after-edit", agent, "", cwd, refusing), { stdout: "", stderr: "", code: 0 }, `${cwd} ${agent}`);
    }
  }
});

test("@spec s-gp5r2hrv4bdjpyu after an edit or a shell command, sheriff hook reads no input, runs the SpecSheriff tools as the rule on the agent's hook after an edit says, and answers what they refuse in the hook protocol of the harness of the agent that --agent names", async () => {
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
  for (const agent of ["claude", "codex", "grok"]) assert.deepEqual(await runHook("after-edit", agent, unread, project(), tools()), { stdout: "", stderr: "", code: 0 }, agent);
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
