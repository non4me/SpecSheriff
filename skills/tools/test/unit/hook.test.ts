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

/** The cases of an agent's hook protocol, one file per case under test/fixtures/hooks/<agent>/: the kind of hook, the input that the harness passes, the outcome of the check and the answer. */
function cases(agent: string): Array<{ name: string; kind: HookKind; input: object; outcome: Outcome | null; answer: { stdout: string; stderr: string; code: number } }> {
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

test("@spec s-gp5r2hrv4bdjpyu sheriff hook stops with an error where it is given a kind of hook other than before-edit, after-edit or before-command, an agent's name other than claude or codex, or no agent's name", async () => {
  const root = project();
  await assert.rejects(runHook("after-everything", "claude", harmless(root), root), /after-everything/);
  await assert.rejects(runHook("after-everything", "claude", harmless(root), root), /before-edit, after-edit or before-command/);
  await assert.rejects(runHook("after-edit", "cursor", "", root, quiet), /cursor/);
  await assert.rejects(runHook("after-edit", undefined, "", root, quiet), /--agent/);
  await assert.rejects(runHook("before-edit", "cursor", harmless(root), root), /cursor/);
  await assert.rejects(runHook("before-edit", undefined, harmless(root), root), /--agent/);
  await assert.rejects(runHook("before-edit", undefined, harmless(root), outsideGit()), /--agent/);
});

test("@spec s-gp5r2hrv4bdjpyu sheriff hook writes nothing and exits with code 0 where it finds no project root, or finds a root that contains no sheriff.config.json", async () => {
  const bare = outsideGit();
  git(bare, "init", "-q");
  for (const cwd of [outsideGit(), bare]) {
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
