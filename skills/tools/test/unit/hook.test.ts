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

/** The test cases for an agent's hook protocol, one file per case under test/fixtures/hooks/<agent>/. Each file gives the kind of hook, the input that the harness passes, the outcome of the check and the answer. A test case for Copilot also gives the input as the checks read it. */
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

/** Runs `body` with the environment variable COPILOT_PROJECT_DIR set to `dir`, as Copilot sets it for a hook. */
async function inCopilot<T>(dir: string, body: () => T | Promise<T>): Promise<T> {
  const before = process.env.COPILOT_PROJECT_DIR;
  process.env.COPILOT_PROJECT_DIR = dir;
  try {
    return await body();
  } finally {
    if (before === undefined) delete process.env.COPILOT_PROJECT_DIR;
    else process.env.COPILOT_PROJECT_DIR = before;
  }
}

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

/** The answer that `sheriff hook before-command` gives the harness of `agent` for the command `text`, or null where the answer contains no permission decision. */
async function answered(agent: string, root: string, text: string, tool = "Bash", mode?: string) {
  const input = JSON.stringify({ tool_name: tool, tool_input: { command: text }, cwd: root, ...(mode ? { permission_mode: mode } : {}) });
  const { stdout } = await inCopilot(root, () => runHook("before-command", agent, input, root));
  return stdout ? decision(stdout) : null;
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
      for (const agent of ["claude", "codex", "copilot"]) {
        const asks = agent === "copilot" || (agent === "claude" && mode !== "bypassPermissions");
        const answer = await answered(agent, root, text, "Bash", mode);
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
      const answer = await answered(agent, root, "git commit --no-verify -m x", "Bash", mode);
      assert.equal(answer?.permissionDecision, "deny", `${agent} ${mode}`);
      assert.match(answer!.permissionDecisionReason, /Ask the user to run it themselves: git commit --no-verify -m x$/, `${agent} ${mode}`);
    }
  }
});

test("@spec s-wmzzwuqkjwdjx7m the hook that runs before a shell command parses a command with the grammar of PowerShell where the harness's hook protocol says that PowerShell runs it, and otherwise with the grammar of Bash", async () => {
  const root = project();
  const windows = process.platform === "win32";
  for (const [agent, tool, powershell] of [["claude", "PowerShell", true], ["claude", "Bash", false], ["codex", "Bash", windows], ["copilot", "Bash", windows]] as const) {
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

test("@spec s-gp5r2hrv4bdjpyu sheriff hook stops with an error where it is given a kind of hook other than before-edit, after-edit or before-command, an agent's name other than claude, codex or copilot, or no agent name", async () => {
  const root = project();
  await assert.rejects(runHook("after-everything", "claude", harmless(root), root), /after-everything/);
  await assert.rejects(runHook("after-everything", "claude", harmless(root), root), /before-edit, after-edit or before-command/);
  await assert.rejects(runHook("after-edit", "cursor", "", root, quiet), /claude, codex or copilot, not cursor/);
  await assert.rejects(runHook("after-edit", undefined, "", root, quiet), /--agent/);
  await assert.rejects(runHook("before-edit", "cursor", harmless(root), root), /cursor/);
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
    for (const agent of ["claude", "codex"]) {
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
  for (const agent of ["claude", "codex"]) assert.deepEqual(await runHook("after-edit", agent, unread, project(), tools()), { stdout: "", stderr: "", code: 0 }, agent);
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
