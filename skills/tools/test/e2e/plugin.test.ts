import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { writeRefusals } from "../refusals-log.ts";
import { gitConfig, REPO } from "../repo.ts";
import { antigravityHook, antigravityHooks, ARCHIVE, assertHeldIn, CODEX_PLUGIN, CODEX_TOOLS, codexCache, codexHome, copilotHook, current, declaredHook, declaredHooks, fakeNpm, filesIn, handed, harnessHook, hookCommand, inShell, inTools, nodesIn, pathWithNode, pathWithoutNpm, pathWithRunners, PLUGIN, pluginCopy, pluginHook, plugins, type Shell, slashed, withoutNode, TOOLS, toolsOf } from "../plugin.ts";

const read = (path: string) => readFileSync(path, "utf8");
const json = (path: string) => JSON.parse(read(path));
const git = (root: string, ...args: string[]) => spawnSync("git", args, { cwd: root, encoding: "utf8" });

/** The files of the SpecSheriff guidelines, of their extensions and of the appendix of the tools, by their paths in specs/_guidelines/ and in the tools' guidelines/. */
const GUIDELINES = ["spec.json", "tools.json", ...readdirSync(join(REPO, "specs", "_guidelines", "extensions")).map((name) => `extensions/${name}`)];

function gitRepo(config: boolean): string {
  const root = mkdtempSync(join(tmpdir(), "sheriff-project-"));
  git(root, "init", "-q");
  git(root, "config", "user.name", "Owner");
  if (config) writeFileSync(join(root, "sheriff.config.json"), '{ "code": [], "tests": [] }\n');
  return root;
}

test("@spec s-zh2vcr3xjumppg5 the plugin for Claude Code holds the skills, the wording of the guidelines, the scripts of the agent's hooks, the manifests and the declarations for each harness, a file named agent, a package.json and a package-lock.json, but not the program of the SpecSheriff tools", () => {
  assert.equal(json(`${PLUGIN}/.claude-plugin/plugin.json`).name, "specsheriff");
  // node_modules/ is what npm installs in the plugin's root, and not a part of the plugin.
  assert.deepEqual(readdirSync(PLUGIN).filter((name) => name !== "node_modules").sort(), [
    ".antigravity-plugin", ".claude-plugin", ".cursor-plugin", ".grok-plugin", "LICENSE", "README.md", "agent", "guidelines", "hooks", "hooks.json", "package-lock.json", "package.json", "skills",
  ]);
  assert.deepEqual(readdirSync(`${PLUGIN}/hooks`).sort(), [
    "check-node.sh", "cursor.json", "grok.json", "harness.mjs", "hook.mjs", "hooks.json", "packages.mjs", "session-start.mjs", "sheriff.mjs", "without-node.sh",
  ]);
  // A manifest can also contain the declaration of an MCP server itself.
  for (const manifest of [".antigravity-plugin", ".claude-plugin", ".cursor-plugin", ".grok-plugin"]) assert.equal("mcpServers" in json(`${PLUGIN}/${manifest}/plugin.json`), false, manifest);
});

test("@spec s-zh2vcr3xjumppg5 in the plugin for Claude Code, guidelines/ contains the wording of every node of the SpecSheriff guidelines, of each extension of them and of the appendix of the tools, the file named agent contains the runner's name, claude, and hooks/check-node.sh prints a command that installs Node.js", () => assertHeldIn(PLUGIN, "claude"));

test("@spec s-ja2ktbsdvk7svbx in the SpecSheriff tools that each plugin installs, the `meta` of each node of the specification, including a node in a cell of a TableRule, contains only `readBefore`, a node without `readBefore` has no `meta`, and every property other than `meta` is the same as in this repository's specs/", () => {
  const kept = GUIDELINES.flatMap((name) => nodesIn(json(join(REPO, "specs", "_guidelines", name))));
  // Under specs/, the `meta` of a node contains more, both in a cell of a TableRule and elsewhere, and some nodes have no `readBefore`.
  for (const cell of [true, false]) assert.ok(kept.some(({ node, inCell }) => inCell === cell && Object.keys(node.meta ?? {}).some((key) => key !== "readBefore")));
  assert.ok(kept.some(({ node }) => node.meta && !Object.keys(node.meta).includes("readBefore")));
  for (const tools of [TOOLS, CODEX_TOOLS]) {
    for (const name of GUIDELINES) {
      const text = read(`${tools}/guidelines/${name}`);
      for (const { node } of nodesIn(JSON.parse(text))) assert.ok(!("meta" in node) || Object.keys(node.meta as object).join() === "readBefore", `${tools} ${node.sid}`);
      assert.equal(text, inTools(read(join(REPO, "specs", "_guidelines", name))), `${tools} ${name}`);
    }
  }
});

test("@spec s-ja2ktbsdvk7svbx in the SpecSheriff tools that each plugin installs, each rule of the SpecSheriff guidelines and of their extensions, including a rule in a cell of a TableRule, has `meta.readBefore`", () => {
  for (const tools of [TOOLS, CODEX_TOOLS]) {
    const rules = GUIDELINES.filter((name) => name !== "tools.json").flatMap((name) => nodesIn(json(`${tools}/guidelines/${name}`))).filter(({ node }) => !["section", "header"].includes(node.kind as string));
    assert.ok(rules.some(({ inCell }) => inCell) && rules.some(({ inCell }) => !inCell));
    assert.deepEqual(rules.filter(({ node }) => !Array.isArray((node.meta as { readBefore?: string[] } | undefined)?.readBefore)).map(({ node }) => `${node.sid} ${node.title}`), [], tools);
  }
});

test("@spec s-zh2vcr3xjumppg5 the plugin for Claude Code contains each skill of the SpecSheriff plugins", () => {
  const skills = ["spec", "spec-adopt", "spec-doctor", "spec-init", "spec-remove", "spec-review", "spec-settings"];
  assert.deepEqual(readdirSync(`${PLUGIN}/skills`).sort(), skills);
  for (const skill of skills) assert.match(read(`${PLUGIN}/skills/${skill}/SKILL.md`), new RegExp(`^name: ${skill}$`, "m"));
});

test("@spec s-zh2vcr3xjumppg5 the plugin declares the agent's hooks and the one run when a session starts", () => {
  const { hooks } = json(`${PLUGIN}/hooks/hooks.json`);
  const command = (event: string, tool?: string) =>
    hooks[event].filter((e: any) => !tool || new RegExp(`^(${e.matcher})$`).test(tool)).flatMap((e: any) => e.hooks.map((h: any) => h.command)).join("\n");
  const declared = (kind: string) => hookCommand(kind);
  for (const tool of ["Edit", "MultiEdit", "Write"]) assert.equal(command("PreToolUse", tool), declared("before-edit"), tool);
  for (const tool of ["Edit", "MultiEdit", "Write", "Bash", "PowerShell"]) assert.equal(command("PostToolUse", tool), declared("after-edit"), tool);
  for (const tool of ["Bash", "PowerShell"]) assert.equal(command("PreToolUse", tool), declared("before-command"), tool);
  assert.equal(command("SessionStart"), declared("session-start"));
});

test("@spec s-u29jvhueah3b2cp the command of each hook that the plugin for Claude Code declares starts the hook's script with Node.js and, where Node.js cannot run that script or the script fails, runs another script with sh", () => {
  for (const kind of ["session-start", "before-edit", "before-command", "after-edit"]) {
    assert.equal(hookCommand(kind), `node "\${CLAUDE_PLUGIN_ROOT}/hooks/hook.mjs" ${kind} || sh "\${CLAUDE_PLUGIN_ROOT}/hooks/without-node.sh" ${kind}`);
  }
});

/** What Claude Code hands the hook that runs before a shell command that the tool `tool` runs. */
const shellCommand = (command: string, tool = "Bash") => JSON.stringify({ tool_name: tool, tool_input: { command } });

test("@spec s-477gtdrkw34dzxw before a shell command that approves a node, the agent's hook has the user decide whether the command runs", () => {
  const root = gitRepo(true);
  const run = pluginHook("before-command", plugins(), root, shellCommand("npx sheriff approve s-1"));
  assert.equal(run.status, 0, run.stderr);
  assert.equal(JSON.parse(run.stdout).hookSpecificOutput.permissionDecision, "ask");
});

test("@spec s-477gtdrkw34dzxw the agent's hook refuses a shell command whose text contains a call to git with arguments that tell it to bypass the git hooks, before the command runs", () => {
  const root = gitRepo(true);
  const run = pluginHook("before-command", plugins(), root, shellCommand("git commit --no-verify -m x"));
  assert.equal(run.status, 0, run.stderr);
  assert.equal(JSON.parse(run.stdout).hookSpecificOutput.permissionDecision, "deny");
});

test("@spec s-477gtdrkw34dzxw the agent's hook that runs before a shell command gives no permission decision on a shell command whose text contains neither a call to sheriff approve nor a call to git with arguments that tell it to bypass the git hooks", () => {
  const root = gitRepo(true);
  const p = plugins();
  for (const command of ["npx sheriff request-approval s-1 --replacement", "node approve-all.mjs s-1", 'git commit -m "Refuse --no-verify"']) {
    const run = pluginHook("before-command", p, root, shellCommand(command));
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stdout + run.stderr, "", command);
  }
});

test("@spec s-bv6sfnm7q65pwk2 in Claude Code, in a session whose input names no permission mode, the hook that runs before a shell command asks the user to confirm a command that approves a node, and gives no permission decision for a command that neither approves a node nor contains a call to git with arguments that tell it to bypass the git hooks", () => {
  const root = gitRepo(true);
  const p = plugins();
  for (const tool of ["Bash", "PowerShell"]) {
    const asked = pluginHook("before-command", p, root, shellCommand("npx sheriff approve s-1", tool));
    assert.equal(asked.status, 0, asked.stderr);
    const { hookSpecificOutput } = JSON.parse(asked.stdout);
    assert.equal(hookSpecificOutput.hookEventName, "PreToolUse");
    assert.equal(hookSpecificOutput.permissionDecision, "ask");
    for (const other of ["npx sheriff approve --withdraw s-1", "npx sheriff validate"]) {
      const run = pluginHook("before-command", p, root, shellCommand(other, tool));
      assert.equal(run.status, 0, run.stderr);
      assert.equal(run.stdout + run.stderr, "", other);
    }
  }
});

test("@spec s-bv6sfnm7q65pwk2 in Claude Code, in the permission mode bypassPermissions, the hook that runs before a shell command denies a command that approves a node and asks the user to run the denied command themselves; its reason names the command sheriff request-approval only while the strict flag is off", () => {
  const root = gitRepo(true);
  const p = plugins();
  const decide = (mode: string) => {
    const input = JSON.stringify({ tool_name: "Bash", tool_input: { command: "npx sheriff approve s-1" }, permission_mode: mode });
    const run = pluginHook("before-command", p, root, input);
    assert.equal(run.status, 0, run.stderr);
    return JSON.parse(run.stdout).hookSpecificOutput;
  };
  for (const on of [false, true]) {
    writeFileSync(join(root, "sheriff.config.json"), JSON.stringify({ code: [], tests: [], strict: [{ on, by: "owner@example.com" }] }) + "\n");
    const denied = decide("bypassPermissions");
    assert.equal(denied.permissionDecision, "deny");
    assert.match(denied.permissionDecisionReason, /run it themselves: npx sheriff approve s-1/);
    assert.equal(/sheriff request-approval/.test(denied.permissionDecisionReason), !on, denied.permissionDecisionReason);
    assert.equal(decide("default").permissionDecision, "ask");
  }
});

test("@spec s-bv6sfnm7q65pwk2 in Claude Code, whatever the session's permission mode, the hook that runs before a shell command denies a command that approves a node and also contains a call to git with arguments that tell it to bypass the git hooks, with the reason prescribed for a command that bypasses the git hooks", () => {
  const root = gitRepo(true);
  const p = plugins();
  const command = "npx sheriff approve s-1 && git commit --no-verify -m x";
  for (const mode of ["default", "bypassPermissions"]) {
    const run = pluginHook("before-command", p, root, JSON.stringify({ tool_name: "Bash", tool_input: { command }, permission_mode: mode }));
    assert.equal(run.status, 0, run.stderr);
    const { hookSpecificOutput } = JSON.parse(run.stdout);
    assert.equal(hookSpecificOutput.permissionDecision, "deny", mode);
    assert.match(hookSpecificOutput.permissionDecisionReason, /bypass the git hooks/, mode);
    assert.ok(hookSpecificOutput.permissionDecisionReason.endsWith(`run it themselves: ${command}`), mode);
  }
});

test("@spec s-jgn5784wyv78tg7 in Claude Code, whatever the session's permission mode, the hook that runs before a shell command denies a command whose text contains a call to git with arguments that tell it to bypass the git hooks, with a reason that names the command and tells the agent to ask the user to run it themselves", () => {
  const root = gitRepo(true);
  const p = plugins();
  const command = 'npm test && git commit -anm "Fix the parser"';
  for (const tool of ["Bash", "PowerShell"]) {
    for (const mode of ["default", "acceptEdits", "plan", "bypassPermissions", ""]) {
      const run = pluginHook("before-command", p, root, JSON.stringify({ tool_name: tool, tool_input: { command }, ...(mode ? { permission_mode: mode } : {}) }));
      assert.equal(run.status, 0, run.stderr);
      const { hookSpecificOutput } = JSON.parse(run.stdout);
      assert.equal(hookSpecificOutput.hookEventName, "PreToolUse");
      assert.equal(hookSpecificOutput.permissionDecision, "deny", `${tool} ${mode}`);
      assert.match(hookSpecificOutput.permissionDecisionReason, /Ask the user to run it themselves: npm test && git commit -anm "Fix the parser"$/, `${tool} ${mode}`);
    }
  }
});

test("@spec s-wmzzwuqkjwdjx7m in Claude Code, the hook that runs before a shell command parses a command of the PowerShell tool with the grammar of PowerShell, and a command of any other tool with the grammar of Bash", () => {
  const root = gitRepo(true);
  const p = plugins();
  const decision = (tool: string, command: string) => {
    const run = pluginHook("before-command", p, root, shellCommand(command, tool));
    assert.equal(run.status, 0, run.stderr);
    return run.stdout ? JSON.parse(run.stdout).hookSpecificOutput.permissionDecision : undefined;
  };
  // A backtick escapes the next character in PowerShell and starts a command substitution in Bash; a backslash escapes it only in Bash.
  assert.equal(decision("PowerShell", "git commit --no-`verify"), "deny");
  assert.equal(decision("Bash", "git commit --no-`verify"), undefined);
  assert.equal(decision("Bash", "git commit --no-\\verify"), "deny");
  assert.equal(decision("PowerShell", "git commit --no-\\verify"), undefined);
});

/**
 * A separate plugin with the declarations of the plugin for Claude Code and the hook scripts of the plugin for Codex CLI. Those
 * scripts include every script that the plugin for Claude Code runs. Of the SpecSheriff tools, the plugin's root has only a `cli.js` whose
 * content is `cli`. Where `version` is given, those SpecSheriff tools have that version, and the plugin's package-lock.json names version 1.0.0.
 */
function pluginWithTools(agent: string, cli: string, version?: string): string {
  const plugin = slashed(mkdtempSync(join(tmpdir(), "sheriff-own-plugin-")));
  cpSync(`${CODEX_PLUGIN}/hooks`, `${plugin}/hooks`, { recursive: true });
  for (const file of ["hooks/hooks.json", "hooks/cursor.json", "hooks/grok.json", ".cursor-plugin/plugin.json", ".grok-plugin/plugin.json", "hooks.json", "package.json"]) cpSync(`${PLUGIN}/${file}`, `${plugin}/${file}`);
  writeFileSync(`${plugin}/agent`, `${agent}\n`);
  mkdirSync(`${toolsOf(plugin)}/dist`, { recursive: true });
  writeFileSync(`${toolsOf(plugin)}/dist/cli.js`, cli);
  if (version !== undefined) {
    writeFileSync(`${toolsOf(plugin)}/package.json`, JSON.stringify({ version }));
    writeFileSync(`${plugin}/package-lock.json`, JSON.stringify({ packages: { "": {}, "node_modules/specsheriff": { version: "1.0.0" } } }));
  }
  return plugin;
}

/** The script that Codex CLI runs for each hook, keyed by the hook's kind. */
const CODEX_SCRIPT: Record<string, string> = { "session-start": "session-start.sh", "before-edit": "guard.sh", "before-command": "before-command.sh", "after-edit": "after-edit.sh" };

/** Runs a hook of `plugin` as the harness of `agent` runs it: by its declared command for Claude Code, by its script for Codex CLI. */
const runAs = (agent: string, plugin: string, kind: string, cwd: string, input: string, env: NodeJS.ProcessEnv) =>
  spawnSync("sh", agent === "claude" ? ["-c", hookCommand(kind, plugin)] : [`${plugin}/hooks/${CODEX_SCRIPT[kind]}`], {
    cwd, input, encoding: "utf8", env: { ...env, CLAUDE_PLUGIN_ROOT: plugin, CLAUDE_PROJECT_DIR: slashed(cwd) },
  });

/** The reason that the hook of kind `kind` gives when it answers with an error. The answer must have the form that both harnesses read. */
function errorOf(kind: string, run: { status: number | null; stdout: string; stderr: string }): string {
  assert.equal(run.status, 0, run.stderr);
  if (kind === "after-edit") return handed(run);
  const { hookEventName, permissionDecision, permissionDecisionReason } = JSON.parse(run.stdout).hookSpecificOutput;
  assert.equal(hookEventName, "PreToolUse");
  assert.equal(permissionDecision, "deny");
  return permissionDecisionReason;
}
const REFUSALS: Record<string, RegExp> = {
  "before-edit": /sheriff hook could not judge the edit, which is therefore refused/,
  "before-command": /sheriff hook could not judge the shell command, which is therefore refused/,
  "after-edit": /sheriff hook could not run the checks after the edit or the shell command/,
};
const inputs = (root: string): Record<string, string> => ({
  "before-edit": JSON.stringify({ tool_name: "Write", tool_input: { file_path: join(root, "a.ts"), content: "export const a = 1;\n" } }),
  "before-command": shellCommand("npm test"),
  "after-edit": JSON.stringify({ session_id: "a-session" }),
});

test("@spec s-zgt989rnrc9nvhj where sheriff hook stops with an error or cannot start, the hook scripts that run before an edit and before a shell command refuse the edit or the shell command, and the hook script that runs after an edit or a shell command hands the agent the error, each in the form that the hook protocol of Claude Code or of Codex CLI specifies, but only in a repository whose root contains sheriff.config.json", () => {
  const root = gitRepo(true);
  const other = gitRepo(false);
  // The error holds quotation marks and a backslash, which the JSON of an answer must escape. No answer has exit code 2.
  const broken = (code: number) => String.raw`process.stdout.write('{"half": '); process.stderr.write('the "tools" are broken in C:\\tools\n'); process.exit(` + code + ");\n";
  for (const agent of ["claude", "codex"]) {
    for (const [plugin, env, error] of [
      [pluginWithTools(agent, broken(1)), process.env, /the "tools" are broken in C:\\tools/],
      [pluginWithTools(agent, broken(2)), process.env, /the "tools" are broken in C:\\tools/],
      [pluginWithTools(agent, broken(1)), withoutNode(process.env), /Node\.js is missing/],
    ] as const) {
      for (const [kind, input] of Object.entries(inputs(root))) {
        const reason = errorOf(kind, runAs(agent, plugin, kind, root, input, env));
        assert.match(reason, REFUSALS[kind]!, `${agent}, ${kind}`);
        assert.match(reason, error, `${agent}, ${kind}`);
        // In a repository whose root contains no sheriff.config.json, the scripts refuse nothing, however sheriff hook fails.
        const elsewhere = runAs(agent, plugin, kind, other, inputs(other)[kind]!, env);
        assert.equal(elsewhere.status, 0, `${agent}, ${kind}: ${elsewhere.stderr}`);
        assert.equal(elsewhere.stdout, "", `${agent}, ${kind}`);
        assert.doesNotMatch(elsewhere.stderr, /sheriff hook/, `${agent}, ${kind}`);
      }
    }
  }
});

/** Runs a hook as Copilot does, with a data directory of its own, in a session started in a subfolder of `project`. */
function inCopilot(kind: string, project: string, input = "", plugin = PLUGIN, env = plugins().env) {
  const sub = join(project, "sub");
  mkdirSync(sub, { recursive: true });
  return copilotHook(kind, env, `${slashed(mkdtempSync(join(tmpdir(), "sheriff-copilot-")))}/data`, sub, input, plugin);
}

test("@spec s-gp5r2hrv4bdjpyu where COPILOT_PLUGIN_ROOT is set, the scripts of the plugin for Claude Code pass the name copilot to sheriff hook, and each hook answers in Copilot's hook protocol", () => {
  const root = gitRepo(true);
  const decision = (run: { stdout: string }) => JSON.parse(run.stdout).hookSpecificOutput.permissionDecision;
  const edit = (path: string) => JSON.stringify({ tool_name: "Write", tool_input: { path, file_text: "x\n" }, cwd: join(root, "sub") });
  const refused = inCopilot("before-edit", root, edit("../specs/_approvals.jsonl"));
  assert.equal(refused.status, 0, refused.stderr);
  assert.equal(decision(refused), "deny");
  assert.match(JSON.parse(refused.stdout).hookSpecificOutput.permissionDecisionReason, /^sheriff hook before-edit: .*specs\/_approvals\.jsonl/);
  const allowed = inCopilot("before-edit", root, edit("../notes.md"));
  assert.equal(allowed.status, 0, allowed.stderr);
  assert.equal(allowed.stdout, "");
  assert.equal(decision(inCopilot("before-command", root, shellCommand("npx sheriff approve s-1"))), "ask");
  assert.equal(decision(inCopilot("before-command", root, shellCommand("git commit --no-verify -m x"))), "deny");
  mkdirSync(join(root, "specs", "base"), { recursive: true });
  writeFileSync(join(root, "specs", "base", "records.json"), "{ not json\n");
  const after = inCopilot("after-edit", root, JSON.stringify({ session_id: "a-session" }));
  assert.equal(after.status, 0, after.stderr);
  assert.deepEqual(Object.keys(JSON.parse(after.stdout)), ["additionalContext"]);
  assert.match(JSON.parse(after.stdout).additionalContext, /records\.json/);
});

test("@spec s-4h648t7483wv67w when a session starts in Copilot, the hook gives everything that it has to tell the agent as one JSON object with the field additionalContext, whether Node.js runs the hook's script, is missing or is too old, and gives nothing where it has nothing to tell", () => {
  const told = (run: { status: number | null; stdout: string; stderr: string }) => {
    assert.equal(run.status, 0, run.stderr);
    const answer = JSON.parse(run.stdout);
    assert.deepEqual(Object.keys(answer), ["additionalContext"]);
    return answer.additionalContext as string;
  };
  const root = initialised();
  git(root, "config", "--unset", "core.hooksPath");
  const text = told(inCopilot("session-start", root));
  assert.match(text, /^SpecSheriff: the git hooks are turned on/);
  assert.match(text, /\n.*These settings of its runner claude are not confirmed on this machine/);
  assert.equal(git(root, "config", "core.hooksPath").stdout.trim(), ".githooks");
  const base = plugins().env;
  for (const [env, notice] of [[withoutNode(base), /Node\.js is missing, so the SpecSheriff tools cannot run/], [{ ...base, PATH: pathWithNode("18.0.0") }, /this machine runs Node\.js 18\.0\.0/]] as const) {
    const other = gitRepo(true);
    const report = told(inCopilot("session-start", other, "", PLUGIN, env));
    assert.match(report, /^SpecSheriff: the git hooks are turned on: core\.hooksPath is \.githooks\n/);
    assert.match(report, notice);
    assert.equal(git(other, "config", "core.hooksPath").stdout.trim(), ".githooks");
  }
  const none = inCopilot("session-start", gitRepo(false));
  assert.equal(none.status, 0, none.stderr);
  assert.equal(none.stdout, "");
});

test("@spec s-zgt989rnrc9nvhj in Copilot, where sheriff hook stops with an error or cannot start, the scripts refuse the edit or the shell command, and after either of them hand the agent the error as additionalContext, but only in a repository whose root contains sheriff.config.json", () => {
  const root = gitRepo(true);
  const other = gitRepo(false);
  const broken = String.raw`process.stderr.write('the "tools" are broken in C:\\tools\n'); process.exit(1);`;
  const failing = pluginWithTools("claude", broken);
  writeFileSync(`${failing}/hooks/hook.mjs`, "process.exit(1);\n");
  const cases = [
    [pluginWithTools("claude", broken), process.env, /the "tools" are broken in C:\\tools/],
    [pluginWithTools("claude", ""), withoutNode(process.env), /Node\.js is missing/],
    [failing, process.env, /the hook's script failed/],
  ] as const;
  for (const [plugin, env, error] of cases) {
    for (const kind of Object.keys(REFUSALS)) {
      const run = inCopilot(kind, root, inputs(root)[kind], plugin, env);
      assert.equal(run.status, 0, `${kind}: ${run.stderr}`);
      const answer = JSON.parse(run.stdout);
      if (kind !== "after-edit") assert.equal(answer.hookSpecificOutput.permissionDecision, "deny", kind);
      const reason = kind === "after-edit" ? answer.additionalContext : answer.hookSpecificOutput.permissionDecisionReason;
      assert.match(reason, REFUSALS[kind]!, kind);
      assert.match(reason, error, kind);
      const elsewhere = inCopilot(kind, other, inputs(other)[kind], plugin, env);
      assert.equal(elsewhere.status, 0, `${kind}: ${elsewhere.stderr}`);
      assert.equal(elsewhere.stdout, "", kind);
    }
  }
});

test("@spec s-4h648t7483wv67w where the input of an edit in Copilot is in a form that sheriff hook does not know, the plugin's hook refuses the edit", () => {
  const root = gitRepo(true);
  const run = inCopilot("before-edit", root, JSON.stringify({ tool_name: "Edit", tool_input: { file: "a.ts", insert: "x" } }));
  assert.match(errorOf("before-edit", run), REFUSALS["before-edit"]!);
});

test("@spec s-4h648t7483wv67w the plugin declares each of the agent's hooks to Claude Code with a time limit of 600 seconds, in the declarations that Copilot also reads", () => {
  const hooks = Object.values(json(`${PLUGIN}/hooks/hooks.json`).hooks as Record<string, Array<{ hooks: Array<{ command: string; timeout?: number }> }>>).flat().flatMap((entry) => entry.hooks);
  assert.deepEqual(hooks.map(({ command, timeout }) => [/hook[.]mjs" ([\w-]+) /.exec(command)![1], timeout]),
    [["session-start", 600], ["before-edit", 600], ["before-command", 600], ["after-edit", 600]]);
});

/** The harnesses besides Claude Code and Copilot that run the plugin for Claude Code, each with its own declaration of hooks. */
const DECLARED = ["cursor", "grok"] as const;
type Declared = (typeof DECLARED)[number];

/** The variables that Grok Build sets for the hooks of one session, with a new data directory for the plugin. */
const grokSession = (id = "a-session"): NodeJS.ProcessEnv =>
  ({ CLAUDE_PLUGIN_DATA: `${slashed(mkdtempSync(join(tmpdir(), "sheriff-grok-")))}/data`, GROK_SESSION_ID: id });

/** Runs a hook as Cursor or Grok Build does, in a session started in a subfolder of `project`. */
function inHarness(harness: Declared, kind: string, project: string, input = "", { plugin = PLUGIN, env = plugins().env, more = harness === "grok" ? grokSession() : {}, shell = "sh" as Shell } = {}) {
  const sub = join(project, "sub");
  mkdirSync(sub, { recursive: true });
  return harnessHook(harness, kind, env, sub, input, plugin, more, shell);
}

/** The text that a hook gives the harness: the reason for a refusal, or what is handed to the agent. The answer must be one JSON object in the harness's form. */
function saidIn(harness: Declared, kind: string, run: { status: number | null; stdout: string; stderr: string }): string {
  assert.equal(run.status, 0, run.stderr);
  const answer = JSON.parse(run.stdout);
  if (harness === "grok") {
    if (kind !== "session-start") return errorOf(kind, run);
    assert.deepEqual(Object.keys(answer), ["systemMessage"]);
    return answer.systemMessage;
  }
  if (kind === "session-start" || kind === "after-edit") {
    assert.deepEqual(Object.keys(answer), ["additional_context"]);
    return answer.additional_context;
  }
  assert.deepEqual(answer, { permission: "deny", user_message: answer.agent_message, agent_message: answer.agent_message });
  return answer.agent_message;
}

/** What each harness passes for an edit that writes `path`, and for a shell command. */
const editIn = (harness: Declared, path: string) =>
  JSON.stringify({ session_id: "a-session", tool_name: harness === "cursor" ? "Write" : "write", tool_input: { file_path: path, content: "x\n" } });
const commandIn = (harness: Declared, command: string) =>
  JSON.stringify({ session_id: "a-session", tool_name: harness === "cursor" ? "Shell" : "run_terminal_command", tool_input: { command } });
const inputsIn = (harness: Declared, root: string): Record<string, string> => ({
  "before-edit": editIn(harness, join(root, "a.ts")), "before-command": commandIn(harness, "npm test"), "after-edit": JSON.stringify({ session_id: "a-session" }),
});

test("@spec s-zh2vcr3xjumppg5 the plugin contains a manifest for Cursor and a manifest for Grok Build, and each names a declaration of the agent's hooks. Each declaration contains only the hook that runs when a session starts, and the hooks that run before and after each edit or shell command carried out with a tool that the hook protocol of the respective harness lists", () => {
  // The names under which each harness compares a tool with a matcher. Grok Build also uses Claude Code's names for its tools.
  const tools = {
    cursor: { edits: [["Write"], ["Delete"]], commands: [["Shell"]], others: [["Read"], ["Grep"], ["TodoWrite"], ["MCP:WriteFile"]] },
    grok: {
      edits: [["search_replace", "Edit", "MultiEdit", "Write"], ["write", "Write"], ["Delete"]], commands: [["run_terminal_command", "Bash"]],
      others: [["read_file", "Read"], ["grep", "Grep"], ["files__write"]],
    },
  };
  for (const harness of DECLARED) {
    const manifest = json(`${PLUGIN}/.${harness}-plugin/plugin.json`);
    assert.equal(manifest.hooks, `./hooks/${harness}.json`);
    // Cursor searches a tool's name for its matcher, a regular expression. Grok Build compares each name in a list with the whole name.
    const matches = (matcher: string, names: string[]) => names.some((name) => (harness === "cursor" ? new RegExp(matcher).test(name) : matcher.split("|").includes(name)));
    const kinds = (event: string, names: string[]) =>
      declaredHooks(harness).filter((h) => h.event.toLowerCase() === event && matches(h.matcher!, names)).map((h) => / ([\w-]+);/.exec(h.command)![1]);
    assert.equal(declaredHook(harness, "session-start").event.toLowerCase(), "sessionstart");
    for (const names of tools[harness].edits) assert.deepEqual([kinds("pretooluse", names), kinds("posttooluse", names)], [["before-edit"], ["after-edit"]], `${harness}: ${names[0]}`);
    for (const names of tools[harness].commands) assert.deepEqual([kinds("pretooluse", names), kinds("posttooluse", names)], [["before-command"], ["after-edit"]], `${harness}: ${names[0]}`);
    for (const names of tools[harness].others) assert.deepEqual([kinds("pretooluse", names), kinds("posttooluse", names)], [[], []], `${harness}: ${names[0]}`);
  }
});

test("@spec s-th8crfjnkbugbzy the plugin declares its hooks to Cursor for the events sessionStart, preToolUse and postToolUse", () => {
  assert.deepEqual([...new Set(declaredHooks("cursor").map(({ event }) => event))], ["sessionStart", "preToolUse", "postToolUse"]);
});

test("@spec s-u29jvhueah3b2cp each command that the plugin declares to Cursor and to Grok Build starts the hook's script with Node.js, then has git run another script, to which it passes the result of the hook's script, and ends with exit code 0. The time limit is 60 seconds for each hook that runs before an edit or a shell command, and 600 seconds for every other hook. Only the hooks that run before an edit or a shell command have failClosed set to true", () => {
  for (const [harness, root] of [["cursor", "${CURSOR_PLUGIN_ROOT}"], ["grok", "${CLAUDE_PLUGIN_ROOT}"]] as const) {
    assert.equal(declaredHooks(harness).length, 4, harness);
    for (const kind of ["session-start", "before-edit", "before-command", "after-edit"]) {
      const { command, timeout, failClosed } = declaredHook(harness, kind);
      assert.equal(command, `node "${root}/hooks/hook.mjs" ${kind}; git -c alias.sh=!sh sh "${root}/hooks/without-node.sh" ${kind} $?; exit 0`);
      const before = kind.startsWith("before-");
      assert.equal(timeout, before ? 60 : 600, `${harness}, ${kind}`);
      assert.equal(failClosed, before ? true : undefined, `${harness}, ${kind}`);
    }
  }
});

/** The shells in which the tests run a command declared to Cursor or to Grok Build. On Windows, both harnesses run it in PowerShell. */
const SHELLS: Shell[] = process.platform === "win32" ? ["sh", "powershell"] : ["sh"];

test("@spec s-u29jvhueah3b2cp in Cursor and in Grok Build, each declared command works in Windows PowerShell 5.1 and in sh. Where Node.js runs the hook's script, the hook does its work even with no sh on the PATH, and the command's other script does nothing. Where Node.js is missing or the hook's script fails, git runs the other script, which turns the git hooks on when a session starts, gives the reason why the hook's script did not work, and refuses an edit", () => {
  const failing = pluginWithTools("claude", "");
  writeFileSync(`${failing}/hooks/hook.mjs`, "process.exit(1);\n");
  for (const harness of DECLARED) {
    for (const shell of SHELLS) {
      const name = `${harness}, ${shell}`;
      const root = initialised();
      git(root, "config", "--unset", "core.hooksPath");
      const forged = editIn(harness, join(root, "specs", "_approvals.jsonl"));
      const env = shell === "powershell" ? withoutSh(plugins().env) : plugins().env;
      const start = saidIn(harness, "session-start", inHarness(harness, "session-start", root, "", { env, shell }));
      assert.match(start, /^SpecSheriff: the git hooks are turned on.*\n.*These settings of its runner claude are not confirmed on this machine/s, name);
      assert.match(saidIn(harness, "before-edit", inHarness(harness, "before-edit", root, forged, { env, shell })), /^sheriff hook before-edit: .*specs\/_approvals\.jsonl/, name);

      const bare = gitRepo(true);
      const noNode = withoutNode(env);
      const told = saidIn(harness, "session-start", inHarness(harness, "session-start", bare, "", { env: noNode, shell }));
      assert.match(told, /^SpecSheriff: the git hooks are turned on.*\n.*Node\.js is missing, so the SpecSheriff tools cannot run/s, name);
      assert.equal(git(bare, "config", "core.hooksPath").stdout.trim(), ".githooks", name);
      assert.match(saidIn(harness, "before-edit", inHarness(harness, "before-edit", bare, forged, { env: noNode, shell })), /Node\.js is missing/, name);
      assert.match(saidIn(harness, "before-edit", inHarness(harness, "before-edit", bare, forged, { env, shell, plugin: failing })), /the hook's script failed/, name);
    }
  }
});

test("@spec s-u29jvhueah3b2cp in Cursor and in Grok Build, in a repository without sheriff.config.json, the command's other script does nothing where Node.js is missing or the hook's script fails, except that it writes {} in Cursor", () => {
  const failing = pluginWithTools("claude", "");
  writeFileSync(`${failing}/hooks/hook.mjs`, "process.exit(1);\n");
  const root = gitRepo(false);
  for (const harness of DECLARED) {
    for (const [name, plugin, env] of [["no Node.js", PLUGIN, withoutNode(plugins().env)], ["a script that fails", failing, plugins().env]] as const) {
      for (const kind of ["session-start", ...Object.keys(REFUSALS)]) {
        const run = inHarness(harness, kind, root, inputsIn(harness, root)[kind], { plugin, env });
        assert.deepEqual([run.status, run.stdout], [0, harness === "cursor" ? "{}" : ""], `${harness}, ${name}, ${kind}`);
      }
    }
  }
  assert.equal(git(root, "config", "core.hooksPath").stdout, "", "the git hooks are not turned on");
});

test("@spec s-gp5r2hrv4bdjpyu the scripts of the plugin for Claude Code pass to sheriff hook the name that corresponds to the first variable that is set, in the order COPILOT_PLUGIN_ROOT, GROK_PLUGIN_ROOT, CURSOR_PLUGIN_ROOT. Where none of them is set, they pass the name in the file named agent", () => {
  const root = gitRepo(true);
  // A stand-in for sheriff that answers with the arguments that it was given.
  const plugin = pluginWithTools("claude", "process.stdout.write(JSON.stringify(process.argv.slice(2)));\n");
  const variables = ["COPILOT_PLUGIN_ROOT", "GROK_PLUGIN_ROOT", "CURSOR_PLUGIN_ROOT"];
  for (const [set, name] of [
    [[], "claude"], [["CURSOR_PLUGIN_ROOT"], "cursor"], [["GROK_PLUGIN_ROOT"], "grok"], [["GROK_PLUGIN_ROOT", "CURSOR_PLUGIN_ROOT"], "grok"],
    [["COPILOT_PLUGIN_ROOT"], "copilot"], [variables, "copilot"],
  ] as const) {
    const env = { ...process.env, ...Object.fromEntries(variables.map((variable) => [variable, (set as readonly string[]).includes(variable) ? plugin : undefined])) };
    for (const kind of Object.keys(REFUSALS)) {
      const run = runAs("claude", plugin, kind, root, inputs(root)[kind]!, env);
      assert.equal(run.status, 0, run.stderr);
      assert.deepEqual(JSON.parse(run.stdout), ["hook", kind, "--agent", name], set.join(", "));
    }
  }
});

test("@spec s-gp5r2hrv4bdjpyu in Cursor and in Grok Build, each hook of the plugin for Claude Code judges the edit or the shell command, or runs the checks, in the project in which the session was started, and answers as the hook protocol of the respective harness specifies", () => {
  for (const harness of DECLARED) {
    const root = gitRepo(true);
    assert.match(saidIn(harness, "before-edit", inHarness(harness, "before-edit", root, editIn(harness, join(root, "specs", "_approvals.jsonl")))), /^sheriff hook before-edit: .*specs\/_approvals\.jsonl/);
    assert.match(saidIn(harness, "before-command", inHarness(harness, "before-command", root, commandIn(harness, "git commit --no-verify -m x"))), /bypass the git hooks/);
    const allowed = inHarness(harness, "before-edit", root, editIn(harness, join(root, "notes.md")));
    assert.equal(allowed.status, 0, allowed.stderr);
    assert.equal(allowed.stdout, harness === "cursor" ? "{}" : "", harness);
    const approval = inHarness(harness, "before-command", root, commandIn(harness, "npx sheriff approve s-1"));
    if (harness === "cursor") assert.match(saidIn(harness, "before-command", approval), /sheriff approve s-1/);
    else assert.equal(JSON.parse(approval.stdout).hookSpecificOutput.permissionDecision, "ask");
    mkdirSync(join(root, "specs", "base"), { recursive: true });
    writeFileSync(join(root, "specs", "base", "records.json"), "{ not json\n");
    assert.match(saidIn(harness, "after-edit", inHarness(harness, "after-edit", root, inputsIn(harness, root)["after-edit"])), /records\.json/);
  }
});

test("@spec s-zgt989rnrc9nvhj in Cursor and in Grok Build, where sheriff hook stops with an error or cannot start, the scripts refuse the edit or the shell command or, after either of them, hand the agent the error. They answer in the form that the hook protocol of the respective harness specifies, and only in a repository whose root contains sheriff.config.json", () => {
  const root = gitRepo(true);
  const other = gitRepo(false);
  const broken = String.raw`process.stderr.write('the "tools" are broken in C:\\tools\n'); process.exit(1);`;
  const failing = pluginWithTools("claude", broken);
  writeFileSync(`${failing}/hooks/hook.mjs`, "process.exit(1);\n");
  const cases = [
    [pluginWithTools("claude", broken), process.env, /the "tools" are broken in C:\\tools/],
    [pluginWithTools("claude", ""), withoutNode(process.env), /Node\.js is missing/],
    [failing, process.env, /the hook's script failed/],
  ] as const;
  for (const harness of DECLARED) {
    for (const [plugin, env, error] of cases) {
      for (const kind of Object.keys(REFUSALS)) {
        const reason = saidIn(harness, kind, inHarness(harness, kind, root, inputsIn(harness, root)[kind], { plugin, env }));
        assert.match(reason, REFUSALS[kind]!, `${harness}, ${kind}`);
        assert.match(reason, error, `${harness}, ${kind}`);
        const elsewhere = inHarness(harness, kind, other, inputsIn(harness, other)[kind], { plugin, env });
        assert.equal(elsewhere.status, 0, `${harness}, ${kind}: ${elsewhere.stderr}`);
        assert.equal(elsewhere.stdout, harness === "cursor" ? "{}" : "", `${harness}, ${kind}`);
      }
    }
    const unknown = inHarness(harness, "before-edit", root, JSON.stringify({ tool_name: "Edit", tool_input: { file: "a.ts", insert: "x" } }));
    assert.match(saidIn(harness, "before-edit", unknown), REFUSALS["before-edit"]!, `${harness}: an input in a form that sheriff hook does not know`);
  }
});

test("@spec s-th8crfjnkbugbzy when a session starts in Cursor, the hook gives everything that it has to tell the agent as one JSON object with the field additional_context, whether Node.js runs the hook's script, is missing or is too old", () => {
  const root = initialised();
  git(root, "config", "--unset", "core.hooksPath");
  const text = saidIn("cursor", "session-start", inHarness("cursor", "session-start", root));
  assert.match(text, /^SpecSheriff: the git hooks are turned on/);
  assert.match(text, /\n.*These settings of its runner claude are not confirmed on this machine/);
  assert.equal(git(root, "config", "core.hooksPath").stdout.trim(), ".githooks");
  const base = plugins().env;
  for (const [env, notice] of [[withoutNode(base), /Node\.js is missing, so the SpecSheriff tools cannot run/], [{ ...base, PATH: pathWithNode("18.0.0") }, /this machine runs Node\.js 18\.0\.0/]] as const) {
    const report = saidIn("cursor", "session-start", inHarness("cursor", "session-start", gitRepo(true), "", { env }));
    assert.match(report, /^SpecSheriff: the git hooks are turned on: core\.hooksPath is \.githooks\n/);
    assert.match(report, notice);
  }
});

test("@spec s-th8crfjnkbugbzy where a hook has nothing to tell Cursor, its command writes {}, in a repository with sheriff.config.json, in one without it and outside any git repository, whether Node.js runs the hook's script, Node.js is missing or the script fails", () => {
  const kinds = ["session-start", ...Object.keys(REFUSALS)];
  const failing = pluginWithTools("claude", "");
  for (const script of ["hook.mjs", "session-start.mjs"]) writeFileSync(`${failing}/hooks/${script}`, "process.exit(1);\n");
  const cases = [["Node.js", PLUGIN, plugins().env], ["no Node.js", PLUGIN, withoutNode(plugins().env)], ["a script that fails", failing, plugins().env]] as const;
  for (const project of [gitRepo(false), mkdtempSync(join(tmpdir(), "sheriff-no-repository-"))]) {
    for (const [name, plugin, env] of cases) {
      for (const kind of kinds) assert.equal(inHarness("cursor", kind, project, inputsIn("cursor", project)[kind], { plugin, env }).stdout, "{}", `${name}, ${kind}`);
    }
  }
  const root = initialised();
  const env = plugins().env;
  // The first session start asks for the reviewer's settings, which it does once on a machine.
  assert.notEqual(inHarness("cursor", "session-start", root, "", { env }).stdout, "{}");
  for (const kind of kinds) assert.equal(inHarness("cursor", kind, root, inputsIn("cursor", root)[kind], { env }).stdout, "{}", kind);
});

test("@spec s-5yejpmsuqsndd5z when a session starts in Grok Build, the hook writes a text with everything that it has to tell the agent, as one JSON object with the field systemMessage. The first hook of that session that refuses an edit or a shell command after the text has been saved adds that text to the reason for the refusal, and no later hook hands it over. A hook that asks the user to confirm a command, or lets an edit through, does not hand it over", () => {
  for (const refused of ["before-edit", "before-command"]) {
    const root = initialised();
    const env = plugins().env;
    const more = grokSession();
    const run = (kind: string, input: string, session = more) => inHarness("grok", kind, root, input, { env, more: session });
    const refusal = refused === "before-edit" ? editIn("grok", join(root, "specs", "_approvals.jsonl")) : commandIn("grok", "git commit --no-verify -m x");
    // Grok Build does not wait for the hook that runs when a session starts, so another hook can refuse an edit or a shell command first.
    const early = saidIn("grok", refused, run(refused, refusal));
    const text = saidIn("grok", "session-start", run("session-start", "")).trim();
    assert.match(text, /These settings of its runner claude are not confirmed on this machine/);
    assert.equal(run("before-edit", editIn("grok", join(root, "notes.md"))).stdout, "");
    const asked = JSON.parse(run("before-command", commandIn("grok", "npx sheriff approve s-1")).stdout).hookSpecificOutput;
    assert.equal(asked.permissionDecision, "ask");
    assert.ok(!JSON.stringify(asked).includes("not confirmed on this machine"));
    const own = saidIn("grok", refused, run(refused, refusal, { ...more, GROK_SESSION_ID: "another-session" }));
    assert.equal(early, own, "a hook that refuses before the text has been saved has no text to hand over");
    assert.ok(!own.includes(text), "a hook of another session does not hand the text over");
    assert.equal(saidIn("grok", refused, run(refused, refusal)).trim(), `${own}\n\n${text}`);
    assert.equal(saidIn("grok", refused, run(refused, refusal)), own, "the text is handed over once");
    assert.equal(run("after-edit", inputs(root)["after-edit"]!).stdout, "");
  }
});

test("@spec s-5yejpmsuqsndd5z in Grok Build, where no hook has refused anything since the session started, the first hook that runs after an edit or a shell command hands the agent, as additionalContext, the text that was written when the session started. Where sheriff hook also has something to hand the agent, that first hook writes one JSON object with the fields of both answers", () => {
  for (const findings of [false, true]) {
    const root = initialised();
    const env = plugins().env;
    const more = grokSession();
    const run = (kind: string) => inHarness("grok", kind, root, inputs(root)[kind] ?? "", { env, more });
    const text = saidIn("grok", "session-start", run("session-start"));
    if (findings) {
      mkdirSync(join(root, "specs", "base"), { recursive: true });
      writeFileSync(join(root, "specs", "base", "records.json"), "{ not json\n");
    }
    const answer = JSON.parse(run("after-edit").stdout);
    assert.deepEqual(answer.hookSpecificOutput, { hookEventName: "PostToolUse", additionalContext: text });
    assert.deepEqual(Object.keys(answer).sort(), findings ? ["decision", "hookSpecificOutput", "reason"] : ["hookSpecificOutput"]);
    if (findings) {
      assert.equal(answer.decision, "block");
      assert.match(answer.reason, /records\.json/);
      writeFileSync(join(root, "specs", "base", "records.json"), "{ still not json\n");
    }
    const next = run("after-edit").stdout;
    assert.ok(!next.includes("not confirmed on this machine"), "the text is handed over once");
    if (!findings) assert.equal(next, "");
  }
});

test("@spec s-5yejpmsuqsndd5z in Grok Build, the text that is written when a session starts is kept in the plugin's data directory and handed to the agent only once, even where Node.js is missing when the text is written, when it is handed over, or both times", () => {
  const env = plugins().env;
  const plugin = pluginWithTools("claude", "process.exit(1);\n");
  const failing = pluginWithTools("claude", "");
  writeFileSync(`${failing}/hooks/hook.mjs`, "process.exit(1);\n");
  for (const [keeps, hands] of [["missing", "missing"], ["missing", "runs"], ["runs", "missing"]] as const) {
    for (const kind of Object.keys(REFUSALS)) {
      const name = `${keeps}, ${hands}, ${kind}`;
      const root = initialised();
      const more = grokSession();
      const start = inHarness("grok", "session-start", root, "", { env: keeps === "missing" ? withoutNode(env) : plugins().env, more });
      const text = saidIn("grok", "session-start", start).trim();
      assert.match(text, keeps === "missing" ? /Node\.js is missing, so the SpecSheriff tools cannot run/ : /These settings of its runner claude/, name);
      const data = more.CLAUDE_PLUGIN_DATA!;
      const kept = () => readdirSync(data, { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && !e.parentPath.includes("node_modules") && read(join(e.parentPath, e.name)).trim() === text);
      assert.equal(kept().length, 1, `${name}: the text is kept in the plugin's data directory`);
      const run = () => inHarness("grok", kind, root, inputsIn("grok", root)[kind], { env, more, plugin: hands === "missing" ? failing : plugin });
      const first = run();
      const reason = saidIn("grok", kind, first);
      assert.match(reason, REFUSALS[kind]!, name);
      const handedOver = kind === "after-edit" ? JSON.parse(first.stdout).hookSpecificOutput.additionalContext : reason.slice(reason.indexOf("\n\n") + 2);
      assert.equal(handedOver.trim(), text, name);
      const second = run().stdout;
      assert.match(second, /sheriff hook could not/, name);
      assert.ok(!second.includes(text.slice(0, 40)), `${name}: handed over once`);
      assert.equal(kept().length, 0, `${name}: the text that was handed over is no longer kept`);
    }
  }
});

/** What Antigravity passes to a hook in a session that runs in `project`. The fields of the hook's event are in `fields`. */
const antigravityInput = (project: string, fields: object = {}) => JSON.stringify({ conversationId: "a-session", cwd: project, workspacePaths: [project], ...fields });

/** The fields that Antigravity passes for an edit that writes `path`, and for a shell command. */
const antigravityEdit = (path: string) => ({ toolCall: { name: "write_file", args: { Path: path, Content: "x\n" } } });
const antigravityCommand = (command: string) => ({ toolCall: { name: "run_command", args: { CommandLine: command } } });

/** What a tool returned, with characters that JSON escapes. */
const RESULT = 'the "result"\nof C:\\a & b';
const antigravityFields = (root: string): Record<string, object> => ({
  "session-start": {}, "before-edit": antigravityEdit(join(root, "a.ts")), "before-command": antigravityCommand("npm test"),
  "after-edit": { ...antigravityCommand("npm test"), result: RESULT },
});

/** Runs a hook as Antigravity does, in a session started in a subfolder of `project`, with a data directory of its own. */
function inAntigravity(kind: string, project: string, { fields = antigravityFields(project)[kind], input, plugin = PLUGIN, env = plugins().env, data = `${slashed(mkdtempSync(join(tmpdir(), "sheriff-antigravity-")))}/data`, shell }:
  { fields?: object; input?: string; plugin?: string; env?: NodeJS.ProcessEnv; data?: string; shell?: "sh" } = {}) {
  const sub = join(project, "sub");
  mkdirSync(sub, { recursive: true });
  return antigravityHook(kind, env, data, input ?? antigravityInput(sub, fields), plugin, shell);
}

/** The text that a hook gives Antigravity. The answer must be one JSON object in the format that Antigravity expects. After a tool call, the text must begin with the tool's result, which this function leaves out of the text that it returns. */
function saidInAntigravity(kind: string, run: { status: number | null; stdout: string; stderr: string }): string {
  assert.equal(run.status, 0, run.stderr);
  const answer = JSON.parse(run.stdout);
  if (kind === "session-start") {
    const text = answer.injectSteps?.[0]?.systemMessage?.systemMessage;
    assert.deepEqual(answer, { injectSteps: [{ systemMessage: { systemMessage: text } }] });
    return text;
  }
  if (kind === "after-edit") {
    assert.deepEqual(Object.keys(answer), ["overwriteResult"]);
    assert.ok(answer.overwriteResult.startsWith(`${RESULT}\n\n`), answer.overwriteResult);
    return answer.overwriteResult.slice(RESULT.length + 2);
  }
  assert.deepEqual(answer, { decision: "deny", reason: answer.reason });
  return answer.reason;
}

/** A copy of the environment `env` in which every Node.js process first runs the module whose text is `code`. */
function withModule(code: string, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const file = join(mkdtempSync(join(tmpdir(), "sheriff-module-")), "module.mjs");
  writeFileSync(file, code);
  return { ...env, NODE_OPTIONS: [env.NODE_OPTIONS, `--import=${pathToFileURL(file).href}`].filter(Boolean).join(" ") };
}

/** Makes hook.mjs fail once it has read its input: it throws when it looks for sheriff.config.json. */
const FAILS_AFTER_READING = [
  'import fs from "node:fs";', 'import { syncBuiltinESMExports } from "node:module";', "const { existsSync } = fs;",
  'fs.existsSync = (path) => { if (/hook[.]mjs$/.test(process.argv[1]) && /sheriff[.]config[.]json$/.test(path)) throw new Error("broken on purpose"); return existsSync(path); };',
  "syncBuiltinESMExports();", "",
].join("\n");

const ANTIGRAVITY_KINDS = ["session-start", ...Object.keys(REFUSALS)];

test("@spec s-zh2vcr3xjumppg5 the plugin contains a manifest for Antigravity, and declares to it, in hooks.json at the plugin's root, only the hook that runs when a session starts, and the hooks that run before and after each edit or shell command carried out with a tool that Antigravity's hook protocol lists", () => {
  const { name, version, hooks } = json(`${PLUGIN}/.antigravity-plugin/plugin.json`);
  assert.deepEqual([name, version, hooks], ["specsheriff", json(`${PLUGIN}/.claude-plugin/plugin.json`).version, undefined]);
  assert.deepEqual(Object.keys(json(`${PLUGIN}/hooks.json`)), ["specsheriff"]);
  const kinds = (event: string, tool: string) =>
    antigravityHooks().filter((h) => h.event === event && new RegExp(`^(${h.matcher})$`).test(tool)).map((h) => /hook[.]mjs ([\w-]+) /.exec(h.command)![1]);
  const starts = antigravityHooks().filter(({ event }) => event === "SessionStart");
  assert.deepEqual(starts.map(({ command, matcher }) => [/hook[.]mjs ([\w-]+) /.exec(command)![1], matcher]), [["session-start", undefined]]);
  for (const tool of ["write_file", "edit_file"]) assert.deepEqual([kinds("PreToolUse", tool), kinds("PostToolUse", tool)], [["before-edit"], ["after-edit"]], tool);
  assert.deepEqual([kinds("PreToolUse", "run_command"), kinds("PostToolUse", "run_command")], [["before-command"], ["after-edit"]]);
  for (const tool of ["read_file", "list_dir", "call_mcp_tool", "mcp_files_write_file"]) assert.deepEqual([kinds("PreToolUse", tool), kinds("PostToolUse", tool)], [[], []], tool);
});

test("@spec s-zxj7zu5attznvtd the plugin declares its hooks to Antigravity for the events SessionStart, PreToolUse and PostToolUse", () => {
  assert.deepEqual([...new Set(antigravityHooks().map(({ event }) => event))], ["SessionStart", "PreToolUse", "PostToolUse"]);
});

test("@spec s-22swtqvtgs8249j the command of each hook that the plugin declares to Antigravity starts the hook's script with Node.js or, where that fails, runs git with the option --git-dir=none, and git runs the other script with sh. The command names both scripts by their paths relative to the plugin's folder, and gives each of them the hook's kind and the option --agent antigravity", () => {
  assert.deepEqual(antigravityHooks().map(({ command }) => command).sort(), ANTIGRAVITY_KINDS.map((kind) =>
    `node ./hooks/hook.mjs ${kind} --agent antigravity || git --git-dir=none -c alias.sh=!sh sh ./hooks/without-node.sh ${kind} --agent antigravity`).sort());
  for (const script of ["hook.mjs", "without-node.sh"]) assert.ok(existsSync(`${PLUGIN}/hooks/${script}`), script);
});

test("@spec s-ev7ra9sz287qjfd the plugin declares to Antigravity a time limit of 60 seconds for each hook that runs before an edit or a shell command, and of 600 seconds for every other hook", () => {
  assert.equal(antigravityHooks().length, 4);
  for (const { command, timeout } of antigravityHooks()) assert.equal(timeout, / before-/.test(command) ? 60 : 600, command);
});

test("@spec s-ev7ra9sz287qjfd in Antigravity, where sheriff hook has not finished within 50 seconds, the script of a hook that runs before an edit or a shell command stops sheriff hook and refuses the edit or the shell command. In the hook that runs after either of them, the script sets no such limit", () => {
  const root = gitRepo(true);
  const dir = slashed(mkdtempSync(join(tmpdir(), "sheriff-limits-")));
  // Each limit that hook.mjs sets is recorded, and lasts a fiftieth of its time, so that the test does not wait for 50 seconds.
  const env = withModule([
    'import child from "node:child_process";', 'import { appendFileSync } from "node:fs";', 'import { syncBuiltinESMExports } from "node:module";', "const { spawnSync } = child;",
    "child.spawnSync = (program, args, options = {}) => {", "  if (!options.timeout) return spawnSync(program, args, options);",
    `  appendFileSync(${JSON.stringify(`${dir}/limits`)}, options.timeout + "\\n");`, "  return spawnSync(program, args, { ...options, timeout: options.timeout / 50 });", "};", "syncBuiltinESMExports();", "",
  ].join("\n"), plugins().env);
  const plugin = pluginWithTools("claude", `import("node:fs").then((fs) => fs.writeFileSync(${JSON.stringify(`${dir}/pid`)}, String(process.pid))); setTimeout(() => process.stdout.write('{"late":true}'), 5000);\n`);
  for (const kind of ["before-edit", "before-command"]) {
    const reason = saidInAntigravity(kind, inAntigravity(kind, root, { plugin, env }));
    assert.match(reason, REFUSALS[kind]!);
    assert.match(reason, /did not finish within 50 seconds/);
    assert.throws(() => process.kill(Number(read(`${dir}/pid`)), 0), `${kind}: sheriff hook still runs`);
  }
  assert.equal(inAntigravity("after-edit", root, { plugin, env }).stdout, '{"late":true}');
  assert.equal(read(`${dir}/limits`), "50000\n50000\n");
});

test("@spec s-gp5r2hrv4bdjpyu the scripts of the plugin for Claude Code pass to sheriff hook the name that the option --agent in the hook's command gives, whichever of the harnesses' variables are set", () => {
  const root = gitRepo(true);
  const plugin = pluginWithTools("claude", "process.stdout.write(JSON.stringify(process.argv.slice(2)));\n");
  const variables = { COPILOT_PLUGIN_ROOT: plugin, GROK_PLUGIN_ROOT: plugin, CURSOR_PLUGIN_ROOT: plugin };
  for (const set of [{}, variables]) {
    const env = { ...plugins().env, ...set };
    for (const kind of Object.keys(REFUSALS)) {
      assert.deepEqual(JSON.parse(inAntigravity(kind, root, { plugin, env }).stdout), ["hook", kind, "--agent", "antigravity"]);
      // Without Node.js, the other script answers. The form of its answer shows which harness it has recognised.
      assert.match(saidInAntigravity(kind, inAntigravity(kind, root, { env: withoutNode(env) })), /Node\.js is missing/);
    }
  }
});

test("@spec s-zxj7zu5attznvtd in Antigravity, each hook of the plugin for Claude Code judges the edit or the shell command, or runs the checks, in the project that the field cwd of the hook's input names, although Antigravity runs the hook in the plugin's folder. The hook answers in the format that Antigravity expects", () => {
  const root = gitRepo(true);
  assert.match(saidInAntigravity("before-edit", inAntigravity("before-edit", root, { fields: antigravityEdit(join(root, "specs", "_approvals.jsonl")) })), /^sheriff hook before-edit: .*specs\/_approvals\.jsonl/);
  assert.match(saidInAntigravity("before-command", inAntigravity("before-command", root, { fields: antigravityCommand("git commit --no-verify -m x") })), /bypass the git hooks/);
  assert.match(saidInAntigravity("before-command", inAntigravity("before-command", root, { fields: antigravityCommand("npx sheriff approve s-1") })), /sheriff approve s-1/);
  for (const kind of ["before-edit", "before-command"]) {
    const allowed = inAntigravity(kind, root);
    assert.deepEqual([allowed.status, allowed.stdout], [0, "{}"], allowed.stderr);
  }
  mkdirSync(join(root, "specs", "base"), { recursive: true });
  writeFileSync(join(root, "specs", "base", "records.json"), "{ not json\n");
  assert.match(saidInAntigravity("after-edit", inAntigravity("after-edit", root)), /records\.json/);
});

test("@spec s-zgt989rnrc9nvhj in Antigravity, where sheriff hook stops with an error or cannot start, the scripts refuse the edit or the shell command. In the hook that runs after either of them, the scripts instead add the error to the end of the tool's result. In a repository whose root lacks sheriff.config.json, the scripts do neither", () => {
  const root = gitRepo(true);
  const other = gitRepo(false);
  const broken = String.raw`process.stderr.write('the "tools" are broken in C:\\tools\n'); process.exit(1);`;
  const failing = pluginWithTools("claude", broken);
  writeFileSync(`${failing}/hooks/hook.mjs`, "process.exit(1);\n");
  const cases = [
    [pluginWithTools("claude", broken), process.env, /the "tools" are broken in C:\\tools/],
    [pluginWithTools("claude", ""), withoutNode(process.env), /Node\.js is missing/],
    [failing, process.env, /the hook's script failed/],
  ] as const;
  for (const [plugin, env, error] of cases) {
    for (const kind of Object.keys(REFUSALS)) {
      const reason = saidInAntigravity(kind, inAntigravity(kind, root, { plugin, env }));
      assert.match(reason, REFUSALS[kind]!, kind);
      assert.match(reason, error, kind);
      const elsewhere = inAntigravity(kind, other, { plugin, env });
      assert.deepEqual([elsewhere.status, elsewhere.stdout], [0, "{}"], `${kind}: ${elsewhere.stderr}`);
    }
  }
  const unknown = inAntigravity("before-edit", root, { fields: { toolCall: { name: "edit_file", args: { File: "a.ts" } } } });
  assert.match(saidInAntigravity("before-edit", unknown), REFUSALS["before-edit"]!, "an input in a form that sheriff hook does not know");
});

test("@spec s-zxj7zu5attznvtd when a session starts in Antigravity, the hook gives everything that it has to tell the agent as one JSON object, with exit code 0, in the field injectSteps, whether Node.js runs the hook's script, is missing or is too old", () => {
  const root = initialised("antigravity");
  git(root, "config", "--unset", "core.hooksPath");
  const text = saidInAntigravity("session-start", inAntigravity("session-start", root));
  assert.match(text, /^SpecSheriff: the git hooks are turned on/);
  assert.match(text, /\n.*These settings of its runner claude are not confirmed on this machine/);
  assert.equal(git(root, "config", "core.hooksPath").stdout.trim(), ".githooks");
  const base = plugins().env;
  // The stand-in for an old Node.js is a script for sh, which cmd.exe cannot run.
  for (const [env, notice, shell] of [[withoutNode(base), /Node\.js is missing, so the SpecSheriff tools cannot run/, undefined], [{ ...base, PATH: pathWithNode("18.0.0") }, /this machine runs Node\.js 18\.0\.0/, "sh"]] as const) {
    const other = gitRepo(true);
    const report = saidInAntigravity("session-start", inAntigravity("session-start", other, { env, shell }));
    assert.match(report, /^SpecSheriff: the git hooks are turned on: core\.hooksPath is \.githooks\n/);
    assert.match(report, notice);
    assert.equal(git(other, "config", "core.hooksPath").stdout.trim(), ".githooks");
  }
});

test("@spec s-zxj7zu5attznvtd where a hook has nothing to tell Antigravity, its command writes {}, in a repository with sheriff.config.json, in one without it, outside any git repository and where the field cwd is empty, whether Node.js runs the hook's script, Node.js is missing or the script fails", () => {
  const failing = pluginWithTools("claude", "");
  for (const script of ["hook.mjs", "session-start.mjs"]) writeFileSync(`${failing}/hooks/${script}`, "process.exit(1);\n");
  const cases = [["Node.js", PLUGIN, plugins().env], ["no Node.js", PLUGIN, withoutNode(plugins().env)], ["a script that fails", failing, plugins().env]] as const;
  const bare = gitRepo(false);
  for (const [name, plugin, env] of cases) {
    for (const kind of ANTIGRAVITY_KINDS) {
      for (const project of [bare, mkdtempSync(join(tmpdir(), "sheriff-no-repository-"))]) {
        const run = inAntigravity(kind, project, { plugin, env });
        assert.deepEqual([run.status, run.stdout], [0, "{}"], `${name}, ${kind}: ${run.stderr}`);
      }
      // The hook runs in the plugin's folder. PLUGIN is in this repository, whose root contains sheriff.config.json, so a script that
      // looked for the project from that folder would find one.
      const nowhere = inAntigravity(kind, bare, { plugin, env, input: antigravityInput("", antigravityFields(bare)[kind]) });
      assert.deepEqual([nowhere.status, nowhere.stdout], [0, "{}"], `${name}, ${kind}: ${nowhere.stderr}`);
    }
  }
  assert.equal(git(bare, "config", "core.hooksPath").stdout, "", "the git hooks are not turned on");
  const root = initialised("antigravity");
  const env = plugins().env;
  // The first session start asks for the reviewer's settings, which it does once on a machine.
  assert.notEqual(inAntigravity("session-start", root, { env }).stdout, "{}");
  for (const kind of ANTIGRAVITY_KINDS) assert.equal(inAntigravity(kind, root, { env }).stdout, "{}", kind);
});

test("@spec s-22swtqvtgs8249j each command declared to Antigravity works in the shell in which Antigravity runs it and in sh, where the plugin's folder is inside a git repository and where it is outside one. Where Node.js runs the hook's script, and on Windows in every case, the command needs no sh on the PATH. Where Node.js is missing or the hook's script fails, the other script finds the project's root", () => {
  // This repository contains the folder of the plugin that it builds. A copy of the plugin is outside any repository.
  for (const plugin of [PLUGIN, pluginCopy(PLUGIN, true)]) {
    const failing = pluginCopy(plugin);
    writeFileSync(`${failing}/hooks/hook.mjs`, "process.exit(1);\n");
    for (const shell of process.platform === "win32" ? [undefined, "sh"] as const : [undefined]) {
      const noSh = shell ? plugins().env : withoutSh(plugins().env);
      // On Windows, git finds its own sh and the programs that its scripts use. On other systems, both are on the PATH.
      const env = process.platform === "win32" ? noSh : plugins().env;
      const bare = gitRepo(true);
      const forged = antigravityEdit(join(bare, "specs", "_approvals.jsonl"));
      assert.match(saidInAntigravity("before-edit", inAntigravity("before-edit", bare, { fields: forged, plugin, env: noSh, shell })), /^sheriff hook before-edit: .*specs\/_approvals\.jsonl/);
      assert.match(saidInAntigravity("before-edit", inAntigravity("before-edit", bare, { fields: forged, plugin, env: withoutNode(env), shell })), /Node\.js is missing/);
      assert.match(saidInAntigravity("before-edit", inAntigravity("before-edit", bare, { fields: forged, plugin: failing, env, shell })), /the hook's script failed/);
      assert.match(saidInAntigravity("session-start", inAntigravity("session-start", bare, { plugin, env: withoutNode(env), shell })), /^SpecSheriff: the git hooks are turned on.*\n.*Node\.js is missing/s);
      assert.equal(git(bare, "config", "core.hooksPath").stdout.trim(), ".githooks");
    }
  }
});

test("@spec s-u29jvhueah3b2cp in Antigravity, where Node.js is missing or the hook's script fails, the command's other script turns the git hooks on when a session starts and, where Node.js is missing, has the agent tell the user so. Before an edit, before a shell command and after either of them, it answers with an error. In a repository without sheriff.config.json, it only writes {}", () => {
  const failing = pluginWithTools("claude", "");
  writeFileSync(`${failing}/hooks/hook.mjs`, "process.exit(1);\n");
  for (const [plugin, env, why] of [[PLUGIN, withoutNode(plugins().env), /Node\.js is missing/], [failing, plugins().env, /the hook's script failed/]] as const) {
    const [root, other] = [gitRepo(true), gitRepo(false)];
    const told = saidInAntigravity("session-start", inAntigravity("session-start", root, { plugin, env }));
    assert.match(told, /^SpecSheriff: the git hooks are turned on/);
    assert.equal(/Node\.js is missing/.test(told), plugin === PLUGIN, told);
    assert.equal(git(root, "config", "core.hooksPath").stdout.trim(), ".githooks");
    for (const kind of Object.keys(REFUSALS)) {
      const reason = saidInAntigravity(kind, inAntigravity(kind, root, { plugin, env }));
      assert.match(reason, REFUSALS[kind]!, kind);
      assert.match(reason, why, kind);
    }
    for (const kind of ANTIGRAVITY_KINDS) assert.equal(inAntigravity(kind, other, { plugin, env }).stdout, "{}", kind);
    assert.equal(git(other, "config", "core.hooksPath").stdout, "", "the git hooks are not turned on");
  }
});

test("@spec s-22swtqvtgs8249j in Antigravity, both scripts find a project whose path contains a letter outside ASCII, an ampersand, an apostrophe and spaces, with the ampersand written in the input as an escape sequence, as Antigravity writes it", () => {
  const root = join(gitRepo(false), "Проект & it's one");
  mkdirSync(root);
  git(root, "init", "-q");
  writeFileSync(join(root, "sheriff.config.json"), '{ "code": [], "tests": [] }\n');
  const input = antigravityInput(root, antigravityEdit(join(root, "specs", "_approvals.jsonl"))).replaceAll("&", "\\u0026");
  assert.match(input, /\\u0026/);
  assert.match(saidInAntigravity("before-edit", inAntigravity("before-edit", root, { input })), /^sheriff hook before-edit: /);
  assert.match(saidInAntigravity("before-edit", inAntigravity("before-edit", root, { input, env: withoutNode(plugins().env) })), /Node\.js is missing/);
});

test("@spec s-22swtqvtgs8249j in Antigravity, where the hook's script has read the input and then fails, it runs the other script once, passes the input on to it, writes its answer and exits with code 0", () => {
  const root = gitRepo(true);
  const plugin = pluginCopy(PLUGIN, true);
  const log = `${slashed(mkdtempSync(join(tmpdir(), "sheriff-runs-")))}/log`;
  cpSync(`${plugin}/hooks/without-node.sh`, `${plugin}/hooks/other.sh`);
  writeFileSync(`${plugin}/hooks/without-node.sh`, `echo "$1" >> "${log}"\nexec sh "$(dirname "$0")/other.sh" "$@"\n`);
  const env = withModule(FAILS_AFTER_READING, plugins().env);
  for (const kind of Object.keys(REFUSALS)) {
    const reason = saidInAntigravity(kind, inAntigravity(kind, root, { plugin, env }));
    assert.match(reason, REFUSALS[kind]!);
    assert.match(reason, /the hook's script failed/);
  }
  // When a session starts, the other script turns the git hooks on, and has nothing to tell about a Node.js that can run the SpecSheriff tools.
  git(root, "config", "--unset", "core.hooksPath");
  writeFileSync(`${plugin}/hooks/session-start.mjs`, 'throw new Error("broken on purpose");\n');
  assert.match(saidInAntigravity("session-start", inAntigravity("session-start", root, { plugin })), /^SpecSheriff: the git hooks are turned on/);
  assert.equal(git(root, "config", "core.hooksPath").stdout.trim(), ".githooks");
  assert.deepEqual(read(log).trim().split("\n"), [...Object.keys(REFUSALS), "session-start"], "the command does not run the other script again");
  // Where git cannot run the other script, the hook's script itself refuses the edit or the shell command.
  writeFileSync(`${plugin}/hooks/without-node.sh`, "exit 1\n");
  for (const kind of ["before-edit", "before-command"]) assert.match(saidInAntigravity(kind, inAntigravity(kind, root, { plugin, env })), REFUSALS[kind]!);
});

test("@spec s-22swtqvtgs8249j in Antigravity, where a hook gets no input, or an input that lacks the field cwd, the hook's script and the other script each refuse the edit or the shell command that the hook runs before. In a hook that runs at any other time, each script writes {}", () => {
  const root = gitRepo(true);
  const base = plugins().env;
  for (const env of [base, withoutNode(base)]) {
    for (const input of ["", "{}", "{ not json", JSON.stringify({ workspacePaths: [root], toolCall: { name: "run_command", args: { CommandLine: '"cwd":"."' } } })]) {
      for (const kind of ANTIGRAVITY_KINDS) {
        const run = inAntigravity(kind, root, { input, env });
        if (!kind.startsWith("before-")) assert.deepEqual([run.status, run.stdout], [0, "{}"], `${kind}, ${input}: ${run.stderr}`);
        else {
          const reason = saidInAntigravity(kind, run);
          assert.match(reason, REFUSALS[kind]!, input);
          assert.match(reason, /cwd/, input);
        }
      }
    }
  }
});

/**
 * The environment `env` with a PATH on which there is no `sh`. The PATH contains only what is needed to find Node.js and git. On
 * Windows, it contains the directories where they are installed. On other systems, it contains a new directory with a symbolic link to each.
 */
function withoutSh(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const rest = Object.fromEntries(Object.entries(env).filter(([key]) => key.toUpperCase() !== "PATH"));
  const find = (program: string) => (env.PATH ?? env.Path ?? "").split(delimiter).map((d) => join(d, program)).find((path) => existsSync(path))!;
  if (process.platform === "win32") {
    // Git for Windows holds git.exe in cmd/ and in bin/, and only bin/ holds sh.exe as well.
    const cmd = join(git(REPO, "--exec-path").stdout.trim(), "..", "..", "..", "cmd");
    return { ...rest, PATH: [dirname(process.execPath), cmd].join(delimiter) };
  }
  const dir = mkdtempSync(join(tmpdir(), "sheriff-without-sh-"));
  symlinkSync(process.execPath, join(dir, "node"));
  symlinkSync(find("git"), join(dir, "git"));
  return { ...rest, PATH: dir };
}

test("@spec s-u29jvhueah3b2cp where Node.js runs the hook's script, each hook of the plugin for Claude Code does its work on a machine that has no sh", () => {
  const root = initialised();
  git(root, "config", "--unset", "core.hooksPath");
  const p = plugins();
  const env = withoutSh({ ...current(p.env), CLAUDE_PLUGIN_ROOT: PLUGIN, CLAUDE_PLUGIN_DATA: p.data, CLAUDE_PROJECT_DIR: slashed(root) });
  assert.ok(spawnSync("sh", ["-c", "exit 0"], { env, encoding: "utf8" }).error, "no sh is on the PATH");
  // The part of the declared command that Node.js runs, started without any shell.
  const run = (kind: string, input = "") => {
    const script = /^node "([^"]+)" ([\w-]+) \|\| /.exec(hookCommand(kind))!;
    return spawnSync(process.execPath, [script[1]!.replace("${CLAUDE_PLUGIN_ROOT}", PLUGIN), script[2]!], { cwd: root, input, encoding: "utf8", env });
  };
  const start = run("session-start");
  assert.equal(start.status, 0, start.stderr);
  assert.match(start.stdout, /the git hooks are turned on/);
  assert.match(start.stdout, /These settings of its runner claude are not confirmed on this machine/);
  assert.equal(read(`${p.data}/release`), read(`${TOOLS}/release`));
  const forged = JSON.stringify({ tool_name: "Write", tool_input: { file_path: join(root, "specs", "_approvals.jsonl"), content: "forged\n" } });
  assert.match(errorOf("before-edit", run("before-edit", forged)), /^sheriff hook before-edit: .*specs\/_approvals\.jsonl/);
  assert.match(errorOf("before-command", run("before-command", shellCommand("git commit --no-verify -m x"))), /git hooks/);
  mkdirSync(join(root, "specs", "base"), { recursive: true });
  writeFileSync(join(root, "specs", "base", "records.json"), "{ not json\n");
  assert.match(errorOf("after-edit", run("after-edit", inputs(root)["after-edit"])), /records\.json/);
});

test("@spec s-u29jvhueah3b2cp where Node.js cannot run the hook's script or the script fails, the declared command runs another script with sh. When a session starts, that script turns the git hooks on and, where Node.js is missing or too old, has the agent tell the user so. Before an edit, before a shell command and after either of them, it answers with an error. In a repository without sheriff.config.json it does nothing", () => {
  const plugin = pluginWithTools("claude", "");
  const cases: Array<[string, NodeJS.ProcessEnv, RegExp | null, RegExp]> = [
    ["no Node.js", withoutNode(plugins().env), /Node\.js is missing, so the SpecSheriff tools cannot run/, /Node\.js is missing/],
    ["an old Node.js", { ...plugins().env, PATH: pathWithNode("18.0.0") }, /this machine runs Node\.js 18\.0\.0/, /./],
    ["a script that fails", plugins().env, null, /the hook's script failed/],
  ];
  for (const [name, env, told, error] of cases) {
    if (name === "a script that fails") for (const script of ["hook.mjs", "session-start.mjs"]) writeFileSync(`${plugin}/hooks/${script}`, "process.exit(1);\n");
    const root = gitRepo(true);
    const start = runAs("claude", plugin, "session-start", root, "", env);
    assert.equal(git(root, "config", "core.hooksPath").stdout.trim(), ".githooks", name);
    assert.match(start.stdout, /the git hooks are turned on/, name);
    if (told) {
      assert.equal(start.status, 0, `${name}: ${start.stderr}`);
      assert.match(start.stdout, told, name);
    } else {
      assert.doesNotMatch(start.stdout, /Node\.js/, name);
    }
    if (name !== "an old Node.js") {
      for (const [kind, input] of Object.entries(inputs(root))) {
        const reason = errorOf(kind, runAs("claude", plugin, kind, root, input, env));
        assert.match(reason, REFUSALS[kind]!, `${name}, ${kind}`);
        assert.match(reason, error, `${name}, ${kind}`);
      }
    }
    const other = gitRepo(false);
    for (const kind of ["session-start", ...Object.keys(REFUSALS)]) {
      const ran = runAs("claude", plugin, kind, other, inputs(other)[kind] ?? "", env);
      if (name === "a script that fails" || name === "no Node.js") assert.equal(ran.status, 0, `${name}, ${kind}: ${ran.stderr}`);
      assert.equal(ran.stdout, "", `${name}, ${kind}`);
    }
    assert.equal(git(other, "config", "core.hooksPath").stdout.trim(), "", name);
  }
});

test("@spec s-u29jvhueah3b2cp what the hook that runs when a session starts leaves undone on a machine without Node.js, it does at the next session start at which Node.js runs its script", () => {
  const root = initialised();
  const p = withNpm(plugins(), fakeNpm());
  const plugin = pluginCopy();
  const without = pluginHook("session-start", { ...p, env: withoutNode(p.env) }, root, "", plugin);
  assert.equal(without.status, 0, without.stderr);
  assert.ok(!existsSync(`${plugin}/node_modules`) && !existsSync(p.data));
  assert.equal(userSetting(p, "specsheriff.claudePluginData"), null);
  assert.doesNotMatch(without.stdout, /are not confirmed on this machine/);
  const next = pluginHook("session-start", p, root, "", plugin);
  assert.equal(next.status, 0, next.stderr);
  assert.ok(existsSync(`${plugin}/node_modules`), "the SpecSheriff tools are installed");
  assert.equal(read(`${p.data}/release`), read(`${toolsOf(plugin)}/release`));
  assert.equal(userSetting(p, "specsheriff.claudePluginData"), p.data);
  assert.match(next.stdout, /These settings of its runner claude are not confirmed on this machine/);
});

test("@spec s-gp5r2hrv4bdjpyu the hook scripts that run before an edit, after an edit or a shell command, and before a shell command all call sheriff hook with the agent's name from the plugin's agent file", () => {
  const root = gitRepo(true);
  const forged = JSON.stringify({ tool_name: "Write", tool_input: { file_path: join(root, "specs", "_approvals.jsonl"), content: "forged\n" } });
  const run = (plugin: string, hook: string, input: string) =>
    spawnSync("sh", plugin === PLUGIN ? ["-c", hookCommand(hook)] : [`${plugin}/hooks/${hook}`], { cwd: root, input, encoding: "utf8", env: { ...process.env, CLAUDE_PLUGIN_ROOT: plugin } });
  const decision = (stdout: string) => JSON.parse(stdout).hookSpecificOutput.permissionDecision;
  // hook.mjs, which every hook in both plugins runs, takes the agent's name from the plugin's file `agent`.
  assert.equal(read(`${PLUGIN}/agent`).trim(), "claude");
  assert.equal(read(`${CODEX_PLUGIN}/agent`).trim(), "codex");
  const claudeEdit = run(PLUGIN, "before-edit", forged);
  assert.equal(claudeEdit.status, 0, claudeEdit.stderr);
  assert.equal(decision(claudeEdit.stdout), "deny");
  assert.match(JSON.parse(claudeEdit.stdout).hookSpecificOutput.permissionDecisionReason, /^sheriff hook before-edit: .*specs\/_approvals\.jsonl/);
  const codexEdit = run(CODEX_PLUGIN, "guard.sh", forged);
  assert.equal(codexEdit.status, 0, codexEdit.stderr);
  assert.equal(decision(codexEdit.stdout), "deny");
  assert.equal(decision(run(PLUGIN, "before-command", shellCommand("npx sheriff approve s-1")).stdout), "ask");
  assert.equal(decision(run(CODEX_PLUGIN, "before-command.sh", shellCommand("npx sheriff approve s-1")).stdout), "deny");
  // A file of the specification that is not valid JSON makes sheriff reindex refuse after the edit, whatever else the checks find.
  mkdirSync(join(root, "specs", "base"), { recursive: true });
  writeFileSync(join(root, "specs", "base", "records.json"), "{ not json\n");
  const claudeAfter = run(PLUGIN, "after-edit", "");
  assert.equal(claudeAfter.status, 0, claudeAfter.stderr);
  assert.match(handed(claudeAfter), /records\.json/);
  writeFileSync(join(root, "specs", "base", "records.json"), "{ still not json\n");
  const codexAfter = run(CODEX_PLUGIN, "after-edit.sh", "");
  assert.equal(codexAfter.status, 0, codexAfter.stderr);
  assert.equal(JSON.parse(codexAfter.stdout).decision, "block");
  assert.match(JSON.parse(codexAfter.stdout).reason, /records\.json/);
});

test("@spec s-zh2vcr3xjumppg5 in a repository that has no sheriff.config.json, the plugin's hooks do nothing but install the SpecSheriff tools where the plugin's root lacks them, keep the plugin's copy of the tools up to date, record where that copy is, write the options the user set into the user's git configuration and record that the user has been asked about them", () => {
  const root = gitRepo(false);
  const plugin = pluginCopy();
  const p = withNpm(userMachine(), fakeNpm());
  Object.assign(p.env, { CLAUDE_PLUGIN_OPTION_CLAUDEMODEL: "opus", CLAUDE_PLUGIN_OPTION_CLAUDEFALLBACKMODEL: "sonnet", CLAUDE_PLUGIN_OPTION_CLAUDEEFFORT: "high" });
  const edit = JSON.stringify({ tool_name: "Write", tool_input: { file_path: join(root, "a.ts"), content: "export const a = 1;\n" } });
  // Every answer of a hook to Claude Code has the exit code 0, so only an empty standard output shows that the hook gave none.
  const edited = pluginHook("before-edit", p, root, edit, plugin);
  assert.equal(edited.status, 0, edited.stderr);
  assert.equal(edited.stdout, "");
  const before = pluginHook("before-command", p, root, shellCommand("npx sheriff approve s-1"), plugin);
  assert.equal(before.status, 0, before.stderr);
  assert.equal(before.stdout, "");
  const after = pluginHook("after-edit", p, root, "", plugin);
  assert.equal(after.status, 0, after.stderr);
  assert.equal(after.stdout, "");
  const start = pluginHook("session-start", p, root, "", plugin);
  assert.equal(start.status, 0, start.stderr);
  assert.equal(start.stdout, "");
  const locked = lockedVersions(plugin);
  assert.deepEqual(installedVersions(plugin, locked), locked, "the SpecSheriff tools are installed in the plugin's root");
  assert.ok(existsSync(`${p.data}/hooks/pre-commit`));
  assert.equal(userSetting(p, "specsheriff.claudePluginData"), p.data);
  assert.deepEqual(["claudeModel", "claudeFallbackModel", "claudeEffort"].map(p.setting), ["opus", "sonnet", "high"]);
  assert.equal(p.setting("claudeAsked"), "true");
  assert.equal(p.setting("claudeComparedWithDefaults"), null);
  assert.equal(git(root, "config", "core.hooksPath").stdout.trim(), "");
  assert.deepEqual(readdirSync(root), [".git"]);
});

test("@spec s-zh2vcr3xjumppg5 in a repository that has no sheriff.config.json, the plugin's hooks do not record that the user has been asked about the settings of the runner claude where the user has set none or only some of them in the plugin's options", () => {
  for (const options of [{}, { CLAUDE_PLUGIN_OPTION_CLAUDEMODEL: "opus" }, { CLAUDE_PLUGIN_OPTION_CLAUDEMODEL: "opus", CLAUDE_PLUGIN_OPTION_CLAUDEEFFORT: "high" }]) {
    const p = userMachine();
    Object.assign(p.env, options);
    const start = pluginHook("session-start", p, gitRepo(false));
    assert.equal(start.status, 0, start.stderr);
    assert.equal(userSetting(p, "specsheriff.claudePluginData"), p.data, "the hook has done its work");
    assert.equal(p.setting("claudeAsked"), null, JSON.stringify(options));
  }
});

test("@spec s-nu2cspnmzvkbfdd the marketplace lists the plugin by the relative path of its directory", () => {
  const marketplace = json(join(REPO, ".claude-plugin", "marketplace.json"));
  assert.equal(marketplace.name, "specsheriff-marketplace");
  assert.deepEqual(marketplace.plugins.map((p: any) => [p.name, p.source]), [["specsheriff", "./skills/claude-code"]]);
});

test("@spec s-zh2vcr3xjumppg5 the plugin's skills run sheriff through the plugin's script hooks/sheriff.mjs, and name no other file of the plugin that runs it", () => {
  for (const skill of readdirSync(`${PLUGIN}/skills`)) {
    const text = read(`${PLUGIN}/skills/${skill}/SKILL.md`);
    assert.match(text, /node "\$\{CLAUDE_PLUGIN_ROOT\}\/hooks\/sheriff\.mjs"/, skill);
    assert.doesNotMatch(text, /cli\.js|node_modules|\/tools\//, skill);
  }
});

test("@spec s-zh2vcr3xjumppg5 each skill of the plugin for Claude Code tells the agent to put the path to the plugin's root into the skill's commands itself wherever the agent's harness has not done so, and to derive that path from the path of the skill's SKILL.md. The instruction contains no placeholder that Claude Code would replace", () => {
  for (const skill of readdirSync(`${PLUGIN}/skills`)) {
    const file = `${PLUGIN}/skills/${skill}/SKILL.md`;
    const text = read(file);
    const instruction = text.split("\n\n").map((paragraph) => paragraph.replace(/\s+/g, " ")).find((paragraph) => paragraph.startsWith("If the path in that command begins with `$`"));
    assert.ok(instruction, `${skill} tells the agent what to do where the path is not filled in`);
    assert.match(instruction, /put the path to the plugin's root in place of `\$`, the braces after it and the name inside them\. Do the same in every other command of this skill, and change nothing else in the commands/, skill);
    assert.match(instruction, /Derive that path from the path of this file, `<plugin>\/skills\/<skill>\/SKILL\.md`, in which `<plugin>` is the plugin's root/, skill);
    assert.doesNotMatch(instruction, /CLAUDE_PLUGIN/, skill);
    assert.ok(text.indexOf("If the path in that command") > text.indexOf('node "${CLAUDE_PLUGIN_ROOT}/hooks/sheriff.mjs"'), `${skill} names the command first`);
    assert.ok(existsSync(join(dirname(dirname(dirname(file))), "hooks", "sheriff.mjs")), `the path derived in ${skill} leads to the script that runs sheriff`);
  }
});

test("@spec s-4mej6ccn7xu3d3p when a session starts, the plugin copies its SpecSheriff tools into its data directory where the copy there is missing or of a lower version than the plugin's own, and keeps a copy of the same or a higher version, the versions compared as semantic versions", () => {
  const root = gitRepo(false);
  const p = plugins();
  const own = read(`${TOOLS}/release`);
  const version = own.split(" ")[0]!;
  const [major, minor] = version.split(".").map(Number);
  pluginHook("session-start", p, root);
  assert.equal(read(`${p.data}/release`), own);
  for (const path of ["hooks/pre-commit", "hooks/commit-msg", "hooks/pre-push", "dist/cli.js", "guidelines/spec.json"]) assert.ok(existsSync(`${p.data}/${path}`), path);
  writeFileSync(`${p.data}/kept`, "");
  pluginHook("session-start", p, root);
  assert.ok(existsSync(`${p.data}/kept`), "the same release is not copied again");
  // A copy that is kept is left exactly as it is, its release file included.
  for (const release of [`${version} built 2000-01-01T00:00:00.000Z\n`, "99.0.0 a later release\n", `${major}.${minor! + 10}.0 a later release, though lower as text\n`]) {
    writeFileSync(`${p.data}/release`, release);
    pluginHook("session-start", p, root);
    assert.ok(existsSync(`${p.data}/kept`), `a copy of ${release.trim()} is kept`);
    assert.equal(read(`${p.data}/release`), release);
  }
  writeFileSync(`${p.data}/release`, "0.0.0 an earlier release\n");
  pluginHook("session-start", p, root);
  assert.ok(!existsSync(`${p.data}/kept`), "a copy of an earlier release is replaced whole");
  assert.equal(read(`${p.data}/release`), own);
});

/** A repository that adopts the method, set up by the command `sheriff init` of the SpecSheriff tools installed in the plugin for Claude Code. */
function initialised(agent = "claude"): string {
  const root = gitRepo(true);
  git(root, "config", "user.email", "owner@example.org");
  spawnSync(process.execPath, [`${TOOLS}/dist/cli.js`, "init", "--agent", agent], { cwd: root, encoding: "utf8" });
  return root;
}

test("@spec s-4mej6ccn7xu3d3p each git hook that sheriff init writes contains the code that finds the tools of both plugins, a call to the script for that hook, and a call that runs the project's own tools where the SpecSheriff tools cannot run", () => {
  const root = initialised();
  const hooks = ["pre-commit", "commit-msg", "pre-push"].map((h) => read(join(root, ".githooks", h)));
  assert.equal(new Set(hooks).size, 1, "one call, naming its script by the hook's own name");
  assert.match(hooks[0]!, /git config --global --get-regexp '\^specsheriff/);
  assert.match(hooks[0]!, /CLAUDE_CODE_PLUGIN_CACHE_DIR:-\$\{CLAUDE_CONFIG_DIR:-\$HOME\/\.claude\}\/plugins\}\/data\/specsheriff-specsheriff-marketplace/);
  assert.match(hooks[0]!, /CODEX_HOME:-\$HOME\/\.codex\}/);
  assert.match(hooks[0]!, /\/plugins\/cache\/\*\/specsheriff\/\*; do\n\s*consider "\$dir\/tools" "\$dir\/node_modules"/);
  assert.doesNotMatch(hooks[0]!, /sheriff (validate|binding|commit-message|review)/);
  assert.match(hooks[0]!, /engines field of their package\.json/);
  assert.match(hooks[0]!, /\$hook\.d/);
});

/** Tools as a plugin keeps them at `dir`, of the release `version`, whose script for each git hook says whose it is. */
function toolsAt(dir: string, version: string, whose: string): void {
  mkdirSync(join(dir, "hooks"), { recursive: true });
  writeFileSync(join(dir, "release"), `${version} built 2026-11-02T00:00:00.000Z\n`);
  for (const hook of ["pre-commit", "commit-msg", "pre-push"]) writeFileSync(join(dir, "hooks", hook), `echo "${whose} $(basename "$0")"\n`);
}

test("@spec s-4mej6ccn7xu3d3p a git hook that finds both plugins runs the tools of the higher release, or of either plugin where the two releases are equal, and one that finds a single plugin runs its tools", () => {
  const root = initialised();
  const p = plugins();
  const codex = codexHome(false);
  const env = { ...p.env, CODEX_HOME: codex.home };
  const ran = () => spawnSync("sh", [join(root, ".githooks", "pre-push")], { cwd: root, encoding: "utf8", input: "", env }).stdout.trim();
  toolsAt(p.data, "0.9.0", "claude");
  assert.equal(ran(), "claude pre-push");
  toolsAt(`${codexCache(codex.home)}/0.10.0/tools`, "0.10.0", "codex");
  assert.equal(ran(), "codex pre-push", "compared as semantic versions");
  toolsAt(p.data, "0.10.0", "claude");
  assert.equal(ran(), "claude pre-push");
  toolsAt(p.data, "0.10.1", "claude");
  assert.equal(ran(), "claude pre-push");
  rmSync(p.data, { recursive: true });
  assert.equal(ran(), "codex pre-push");
});

test("@spec s-4mej6ccn7xu3d3p a git hook finds the tools of the plugin for Codex CLI under the directory of every marketplace in Codex's cache, such as that of OpenAI's plugin directory, and takes the tools of the highest release among the copies it finds", () => {
  const root = initialised();
  const codex = codexHome(false);
  const env = { ...plugins().env, CODEX_HOME: codex.home };
  const ran = () => spawnSync("sh", [join(root, ".githooks", "pre-push")], { cwd: root, encoding: "utf8", input: "", env }).stdout.trim();
  toolsAt(`${codex.home}/plugins/cache/openai-curated-remote/specsheriff/1.10.1/tools`, "1.10.0", "openai");
  assert.equal(ran(), "openai pre-push", "a marketplace other than SpecSheriff's own");
  toolsAt(`${codexCache(codex.home)}/1.9.0/tools`, "1.9.0", "ours");
  assert.equal(ran(), "openai pre-push", "compared as semantic versions");
  toolsAt(`${codex.home}/plugins/cache/my-marketplace/specsheriff/local/tools`, "1.11.0", "mine");
  mkdirSync(`${codex.home}/plugins/cache/my-marketplace/specsheriff/local/node_modules`);
  assert.equal(ran(), "mine pre-push");
});

/** The value of `key` in the global git configuration that the environment of `p` names, or null. */
function userSetting(p: ReturnType<typeof plugins>, key: string): string | null {
  const read = spawnSync("git", ["config", "--file", p.env.GIT_CONFIG_GLOBAL!, "--get", key], { encoding: "utf8" });
  return read.status === 0 ? read.stdout.replace(/\n$/, "") : null;
}

test("@spec s-4mej6ccn7xu3d3p at each session start the plugin records the path to its data directory in the user's git configuration, whenever the configuration lacks the key or holds a different path", () => {
  const root = gitRepo(true);
  const p = plugins();
  assert.equal(pluginHook("session-start", p, root).status, 0);
  assert.equal(userSetting(p, "specsheriff.claudePluginData"), p.data);
  spawnSync("git", ["config", "--file", p.env.GIT_CONFIG_GLOBAL!, "specsheriff.claudePluginData", "/elsewhere"]);
  assert.equal(pluginHook("session-start", p, root).status, 0);
  assert.equal(userSetting(p, "specsheriff.claudePluginData"), p.data);
});

test("@spec s-4mej6ccn7xu3d3p a git hook finds the tools of the plugin for Claude Code in the directory that the user's git configuration names in specsheriff.claudePluginData", () => {
  const root = initialised();
  const p = plugins();
  const recorded = mkdtempSync(join(tmpdir(), "sheriff-recorded-")).replaceAll("\\", "/");
  toolsAt(recorded, "0.9.0", "recorded");
  spawnSync("git", ["config", "--file", p.env.GIT_CONFIG_GLOBAL!, "specsheriff.claudePluginData", recorded]);
  const ran = spawnSync("sh", [join(root, ".githooks", "pre-push")], { cwd: root, encoding: "utf8", input: "", env: p.env });
  assert.equal(ran.stdout.trim(), "recorded pre-push", ran.stderr);
});

test("@spec s-4mej6ccn7xu3d3p a git hook looks for the tools of the plugin for Claude Code in every directory that the user's git configuration names under a key of the form specsheriff.<harness>PluginData, and takes the highest release among them", () => {
  const root = initialised();
  const p = plugins();
  const set = (key: string, value: string) => spawnSync("git", ["config", "--file", p.env.GIT_CONFIG_GLOBAL!, key, value]);
  const ran = () => spawnSync("sh", [join(root, ".githooks", "pre-push")], { cwd: root, encoding: "utf8", input: "", env: p.env }).stdout.trim();
  const dirs = Object.fromEntries(["claude", "copilot", "another"].map((harness) => {
    // The name of a user's folder may contain a space.
    const dir = join(mkdtempSync(join(tmpdir(), "sheriff-recorded-")), `data of ${harness}`);
    return [harness, dir];
  }));
  // On Windows, Copilot names its directory with backslashes.
  for (const [harness, dir] of Object.entries(dirs)) set(`specsheriff.${harness}PluginData`, dir);
  set("specsheriff.review.claudeModel", "opus");
  toolsAt(dirs.copilot!, "0.9.0", "copilot");
  assert.equal(ran(), "copilot pre-push");
  toolsAt(dirs.claude!, "0.10.0", "claude");
  assert.equal(ran(), "claude pre-push", "compared as semantic versions");
  toolsAt(dirs.another!, "0.10.1", "another");
  assert.equal(ran(), "another pre-push");
});

test("@spec s-4mej6ccn7xu3d3p in Copilot, each session start copies the tools into Copilot's data directory and records its path under specsheriff.copilotPluginData, whenever the configuration lacks the key or holds a different path, and leaves specsheriff.claudePluginData as it is", () => {
  const root = gitRepo(true);
  const p = plugins();
  const data = `${slashed(mkdtempSync(join(tmpdir(), "sheriff-copilot-")))}/plugin-data/specsheriff`;
  assert.equal(pluginHook("session-start", p, root).status, 0);
  for (const before of [null, "/elsewhere"]) {
    if (before) spawnSync("git", ["config", "--file", p.env.GIT_CONFIG_GLOBAL!, "specsheriff.copilotPluginData", before]);
    const start = copilotHook("session-start", p.env, data, root);
    assert.equal(start.status, 0, start.stderr);
    assert.equal(userSetting(p, "specsheriff.copilotPluginData"), data);
    assert.equal(userSetting(p, "specsheriff.claudePluginData"), p.data);
  }
  assert.equal(read(`${data}/release`), read(`${TOOLS}/release`));
  assert.ok(existsSync(`${data}/node_modules`), "node_modules/ lies beside the copy's dist/");
});

test("@spec s-4mej6ccn7xu3d3p in Grok Build, each session start copies the tools into Grok Build's data directory and records its path under specsheriff.grokPluginData, whenever the configuration lacks the key or holds a different path, and leaves specsheriff.claudePluginData as it is", () => {
  const root = gitRepo(true);
  const p = plugins();
  const more = grokSession();
  assert.equal(pluginHook("session-start", p, root).status, 0);
  for (const before of [null, "/elsewhere"]) {
    if (before) spawnSync("git", ["config", "--file", p.env.GIT_CONFIG_GLOBAL!, "specsheriff.grokPluginData", before]);
    const start = inHarness("grok", "session-start", root, "", { env: p.env, more });
    assert.equal(start.status, 0, start.stderr);
    assert.equal(userSetting(p, "specsheriff.grokPluginData"), more.CLAUDE_PLUGIN_DATA);
    assert.equal(userSetting(p, "specsheriff.claudePluginData"), p.data);
  }
  assert.equal(read(`${more.CLAUDE_PLUGIN_DATA}/release`), read(`${TOOLS}/release`));
  assert.ok(existsSync(`${more.CLAUDE_PLUGIN_DATA}/node_modules`), "node_modules/ lies beside the copy's dist/");
});

test("@spec s-4mej6ccn7xu3d3p in Antigravity, the hook that runs when a session starts copies the tools into the directory that PLUGIN_DATA names. If the configuration lacks the key specsheriff.antigravityPluginData or contains a different path under it, the hook records the directory's path there. The hook leaves specsheriff.claudePluginData as it is", () => {
  const root = gitRepo(true);
  const p = plugins();
  const data = `${slashed(mkdtempSync(join(tmpdir(), "sheriff-antigravity-")))}/plugin_data/specsheriff`;
  assert.equal(pluginHook("session-start", p, root).status, 0);
  for (const before of [null, "/elsewhere"]) {
    if (before) spawnSync("git", ["config", "--file", p.env.GIT_CONFIG_GLOBAL!, "specsheriff.antigravityPluginData", before]);
    // A variable that Claude Code sets, left over from a session in which Antigravity was started, changes nothing.
    const start = inAntigravity("session-start", root, { env: { ...p.env, CLAUDE_PROJECT_DIR: slashed(gitRepo(false)) }, data });
    assert.equal(start.status, 0, start.stderr);
    assert.equal(userSetting(p, "specsheriff.antigravityPluginData"), data);
    assert.equal(userSetting(p, "specsheriff.claudePluginData"), p.data);
  }
  assert.equal(read(`${data}/release`), read(`${TOOLS}/release`));
  assert.ok(existsSync(`${data}/node_modules`), "node_modules/ lies beside the copy's dist/");
});

test("@spec s-4mej6ccn7xu3d3p in Cursor, each session start copies the tools into the directory that the user's git configuration names under specsheriff.claudePluginData or, where the configuration lacks that key, into the plugin's default data directory in Claude Code, and records the path under that key", () => {
  for (const recorded of [null, `${slashed(mkdtempSync(join(tmpdir(), "sheriff-recorded-")))}/data`]) {
    const p = plugins();
    if (recorded) spawnSync("git", ["config", "--file", p.env.GIT_CONFIG_GLOBAL!, "specsheriff.claudePluginData", recorded]);
    const start = inHarness("cursor", "session-start", gitRepo(false), "", { env: p.env });
    assert.equal(start.status, 0, start.stderr);
    const data = recorded ?? p.data;
    assert.equal(userSetting(p, "specsheriff.claudePluginData"), data);
    assert.equal(read(`${data}/release`), read(`${TOOLS}/release`));
    assert.ok(existsSync(`${data}/node_modules`), "node_modules/ lies beside the copy's dist/");
    assert.equal(existsSync(p.data), !recorded, "one copy is made");
  }
});

test("@spec s-4mej6ccn7xu3d3p a git hook looks in the plugins/ subdirectory of the configuration directory that CLAUDE_CONFIG_DIR names, when CLAUDE_CODE_PLUGIN_CACHE_DIR is not set", () => {
  const root = initialised();
  const { CLAUDE_CODE_PLUGIN_CACHE_DIR: _, ...env } = plugins().env;
  const config = mkdtempSync(join(tmpdir(), "sheriff-claude-config-")).replaceAll("\\", "/");
  toolsAt(`${config}/plugins/data/specsheriff-specsheriff-marketplace`, "0.9.0", "configured");
  const ran = spawnSync("sh", [join(root, ".githooks", "pre-push")], { cwd: root, encoding: "utf8", input: "", env: { ...env, CLAUDE_CONFIG_DIR: config } });
  assert.equal(ran.stdout.trim(), "configured pre-push", ran.stderr);
});

test("@spec s-4mej6ccn7xu3d3p a git hook that finds the tools of the plugin for Claude Code both in the directory that specsheriff.claudePluginData names and in the default directory takes the higher release", () => {
  const root = initialised();
  const p = plugins();
  const recorded = mkdtempSync(join(tmpdir(), "sheriff-recorded-")).replaceAll("\\", "/");
  spawnSync("git", ["config", "--file", p.env.GIT_CONFIG_GLOBAL!, "specsheriff.claudePluginData", recorded]);
  const ran = () => spawnSync("sh", [join(root, ".githooks", "pre-push")], { cwd: root, encoding: "utf8", input: "", env: p.env }).stdout.trim();
  toolsAt(recorded, "0.9.0", "recorded");
  toolsAt(p.data, "0.10.0", "default");
  assert.equal(ran(), "default pre-push");
  toolsAt(recorded, "0.11.0", "recorded");
  assert.equal(ran(), "recorded pre-push");
  rmSync(recorded, { recursive: true });
  assert.equal(ran(), "default pre-push", "a key that names a removed directory leaves the default directory");
});

test("@spec s-4mej6ccn7xu3d3p a git hook that finds the tools of neither plugin lets the commit through, keeps the git hooks on, and says at every commit that no check of SpecSheriff ran", () => {
  const root = initialised();
  assert.equal(git(root, "config", "core.hooksPath").stdout.trim(), ".githooks");
  git(root, "add", "-A");
  const env = { ...plugins().env, CODEX_HOME: codexHome(false).home };
  const run = spawnSync("git", ["commit", "-qm", "first"], { cwd: root, encoding: "utf8", env });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stderr, /no check of SpecSheriff ran: the hook found no plugin's SpecSheriff tools in the directories where it looks for them/);
  assert.equal(git(root, "config", "core.hooksPath").stdout.trim(), ".githooks");
  const again = spawnSync("git", ["commit", "-q", "--allow-empty", "-m", "second"], { cwd: root, encoding: "utf8", env });
  assert.equal(again.status, 0, again.stderr);
  assert.match(again.stderr, /no check of SpecSheriff ran/);
  assert.equal(git(root, "log", "--oneline").stdout.trim().split("\n").length, 2);
});

test("@spec s-477gtdrkw34dzxw the hook that runs when a session starts runs the checks of the repository's setup, and has the agent tell the user about each check that fails", () => {
  const root = initialised();
  writeFileSync(join(root, ".githooks", "pre-commit"), git(REPO, "show", "v0.2.2:skills/tools/assets/githook").stdout.replaceAll("\n", "\r\n"));
  const start = pluginHook("session-start", plugins(), root);
  assert.equal(start.status, 0, start.stderr);
  assert.match(start.stdout, /found the faults below\. Tell the user about each of them\./);
  assert.match(start.stdout, /\.githooks\/pre-commit contains what an earlier release of sheriff init wrote\. Running sheriff init again replaces it/);
  assert.doesNotMatch(start.stdout, /\.githooks\/(commit-msg|pre-push).*earlier/);
});

test("@spec s-y8rg2exffxayph4 in a repository that sheriff init has set up, the hook that runs when a session starts reports no fault, and writes the missing snapshot of the instruction files without reporting a change to the instruction files", () => {
  const root = initialised();
  const start = pluginHook("session-start", plugins(), root);
  assert.equal(start.status, 0, start.stderr);
  assert.doesNotMatch(start.stdout, /faults below/);
  assert.ok(existsSync(join(root, ".git", "specsheriff", "instruction-files.json")));
  writeFileSync(join(root, "CLAUDE.md"), `# Our instructions\n\n${read(join(root, "CLAUDE.md"))}`);
  const changed = pluginHook("session-start", plugins(), root);
  assert.match(changed.stdout, /the instruction files for agents have changed since the snapshot of the instruction files was written: CLAUDE\.md/);
  assert.match(changed.stdout, /sheriff doctor --read/);
});

test("@spec s-y8rg2exffxayph4 the hook that runs when a session starts runs the checks of the repository's setup for the agent named in its plugin's agent file", () => {
  const root = initialised();
  assert.equal(read(`${PLUGIN}/agent`).trim(), "claude");
  assert.equal(read(`${CODEX_PLUGIN}/agent`).trim(), "codex");
  const claude = pluginHook("session-start", plugins(), root);
  assert.doesNotMatch(claude.stdout, /\.codex\/hooks\.json/);
  const codex = spawnSync("sh", [`${CODEX_PLUGIN}/hooks/session-start.sh`], { cwd: root, encoding: "utf8", env: { ...current(codexHome().env), CLAUDE_PROJECT_DIR: slashed(root) } });
  assert.equal(codex.status, 0, codex.stderr);
  assert.match(codex.stdout, /the SessionStart hook in \.codex\/hooks\.json is missing\. Running sheriff init --agent codex again writes it/);
  assert.match(codex.stdout, /AGENTS\.md lacks SpecSheriff's block of instructions/);
});

test("@spec s-y8rg2exffxayph4 in Antigravity, the hook that runs when a session starts runs the checks of the repository's setup for antigravity, although the plugin's file `agent` names claude", () => {
  const faults = (root: string) => (saidInAntigravity("session-start", inAntigravity("session-start", root)).split("faults below.")[1] ?? "").match(/^- .*$/gm) ?? [];
  assert.deepEqual(faults(initialised("antigravity")), []);
  assert.deepEqual(faults(initialised("claude")), ["- AGENTS.md lacks SpecSheriff's block of instructions. Running sheriff init --agent antigravity again writes it."]);
});

test("@spec s-y8rg2exffxayph4 sheriff doctor runs the checks of the repository's setup for one of the agents that sheriff init supports", () => {
  const root = initialised();
  const doctor = (agent: string) =>
    spawnSync(process.execPath, [`${TOOLS}/dist/cli.js`, "doctor", "--agent", agent], { cwd: root, encoding: "utf8", env: current(plugins().env) }).stdout;
  // sheriff init has set the repository up for Claude Code only, so only the checks for codex find the hooks of Codex CLI missing.
  assert.match(doctor("codex"), /the SessionStart hook in \.codex\/hooks\.json is missing/);
  for (const agent of ["claude", "antigravity", "opencode", "pi", "gemini", "qwen"]) assert.doesNotMatch(doctor(agent), /\.codex\/hooks\.json is missing/, agent);
  // The checks for claude find the declaration of the plugin missing, which the checks for codex do not look for.
  rmSync(join(root, ".claude", "settings.json"));
  assert.match(doctor("claude"), /\.claude\/settings\.json/);
  for (const agent of ["codex", "antigravity", "opencode", "pi", "gemini", "qwen"]) assert.doesNotMatch(doctor(agent), /\.claude\/settings\.json/, agent);
  for (const [agent, path] of [["opencode", ".opencode/plugins/specsheriff.js"], ["pi", ".pi/extensions/specsheriff.js"]] as const) {
    assert.ok(doctor(agent).includes(`${path}, through which`), agent);
    for (const other of ["claude", "codex", "antigravity"]) assert.ok(!doctor(other).includes(path), other);
  }
  for (const agent of ["gemini", "qwen"]) assert.ok(doctor(agent).includes(`.${agent}/specsheriff.mjs, which`), agent);
});

test("@spec s-y8rg2exffxayph4 the hook that runs when a session starts runs the checks of the repository's setup only where Node.js is at least the version that the SpecSheriff tools need", () => {
  const root = initialised();
  rmSync(join(root, ".githooks", "commit-msg"));
  const p = plugins();
  const old = pluginHook("session-start", { ...p, env: { ...p.env, PATH: pathWithNode("18.0.0") } }, root);
  assert.equal(old.status, 0, old.stderr);
  assert.match(old.stdout, /this machine runs Node\.js 18\.0\.0/);
  assert.doesNotMatch(old.stdout, /commit-msg/);
  assert.match(pluginHook("session-start", plugins(), root).stdout, /\.githooks\/commit-msg, which sheriff init writes, is missing/);
});

test("@spec s-y8rg2exffxayph4 in Claude Code, the hook that runs when a session starts runs the checks of the repository's setup only after the plugin has brought its copy of the SpecSheriff tools up to date", () => {
  const root = initialised();
  const p = plugins();
  assert.ok(!existsSync(`${p.data}/release`));
  const start = pluginHook("session-start", p, root);
  assert.equal(start.status, 0, start.stderr);
  assert.ok(existsSync(`${p.data}/release`));
  assert.doesNotMatch(start.stdout, /find no SpecSheriff tools/, "the checks find the copy that the plugin has just made");
});

test("@spec s-4mej6ccn7xu3d3p a git hook that finds Node.js missing or older than the version the tools need runs the project's own tools, lets the commit through unless one of them fails, and says why no SpecSheriff check ran", () => {
  const root = initialised();
  const p = plugins();
  pluginHook("session-start", p, root);
  const need = json(`${TOOLS}/package.json`).engines.node.replace(/^>=\s*/, "");
  mkdirSync(join(root, ".githooks", "pre-commit.d"));
  writeFileSync(join(root, ".githooks", "pre-commit.d", "10-ok.sh"), "#!/bin/sh\necho ran >> ran.txt\n");
  git(root, "add", "-A");
  const fake = mkdtempSync(join(tmpdir(), "sheriff-node-"));
  writeFileSync(join(fake, "node"), "#!/bin/sh\necho 18.0.0\n", { mode: 0o755 });
  const withoutNode = (process.env.PATH ?? "").split(delimiter).filter((d) => !existsSync(join(d, "node")) && !existsSync(join(d, "node.exe")));
  const cases: Array<[string, RegExp]> = [
    [[fake, process.env.PATH].join(delimiter), new RegExp(`no check of SpecSheriff ran: the SpecSheriff tools need Node\\.js ${need.replaceAll(".", "\\.")} or later, and this machine runs Node\\.js 18\\.0\\.0`)],
    [withoutNode.join(delimiter), new RegExp(`no check of SpecSheriff ran: Node\\.js is missing, and the SpecSheriff tools need Node\\.js ${need.replaceAll(".", "\\.")} or later`)],
  ];
  for (const [path, why] of cases) {
    const run = spawnSync("git", ["commit", "-q", "--allow-empty", "-m", "a commit"], { cwd: root, encoding: "utf8", env: { ...p.env, PATH: path } });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stderr, why);
  }
  assert.equal(readFileSync(join(root, "ran.txt"), "utf8").trim().split(/\r?\n/).length, 2, "the project's own tool ran at each commit");
  writeFileSync(join(root, ".githooks", "pre-commit.d", "20-fail.sh"), "#!/bin/sh\nexit 1\n");
  const failed = spawnSync("git", ["commit", "-q", "--allow-empty", "-m", "a failing tool"], { cwd: root, encoding: "utf8", env: { ...p.env, PATH: cases[0]![0] } });
  assert.notEqual(failed.status, 0);
  assert.match(failed.stderr, /20-fail\.sh failed/);
});

const withPath = (p: ReturnType<typeof plugins>, path: string) => ({ ...p, env: { ...p.env, PATH: path } });
/** Returns the result of `plugins()` with its environment replaced by the one that `withoutNode` builds: a machine without Node.js on which `uname` prints the value of `system`. */
const onMachineWithoutNode = (system = "Linux") => {
  const p = plugins();
  return { ...p, env: withoutNode(p.env, system) };
};
const needed = () => json(`${TOOLS}/package.json`).engines.node.replace(/^>=\s*/, "") as string;

test("@spec s-3pn9jcjwsuhs649 in a repository that uses SpecSheriff on a machine without Node.js, the hook that runs when a session starts has the agent tell the user that the SpecSheriff tools cannot run until Node.js is installed and give the user the command that installs the latest LTS release of Node.js. The agent says what that command changes and does not run the command itself. It tells the user to run the command in their own terminal and then start the agent again from a new terminal", () => {
  const root = initialised();
  const start = pluginHook("session-start", onMachineWithoutNode(), root);
  assert.equal(start.status, 0, start.stderr);
  assert.match(start.stdout, /Node\.js is missing, so the SpecSheriff tools cannot run on this machine until Node\.js is installed\. Tell the user so/);
  assert.match(start.stdout, /give the user this command, which installs the latest LTS release of Node\.js, to run in their own terminal:\n[^\n]*nvm install --lts\n/);
  assert.match(start.stdout, /What the command changes on this machine: \S/);
  assert.match(start.stdout, /Tell the user what the command changes/);
  assert.match(start.stdout, /Do not run the command yourself/);
  assert.match(start.stdout, /start the agent again from a new terminal once the command has finished/);
});

test("@spec s-3pn9jcjwsuhs649 where no command that installs Node.js exists for the user's machine, the hook that runs when a session starts has the agent tell the user why and give the URL of the Node.js download page", () => {
  const root = initialised();
  const start = pluginHook("session-start", onMachineWithoutNode("FreeBSD"), root);
  assert.equal(start.status, 0, start.stderr);
  assert.match(start.stdout, /Node\.js is missing, so the SpecSheriff tools cannot run on this machine until Node\.js is installed/);
  assert.match(start.stdout, /No command that installs Node\.js can be given for this machine: \S[^\n]*FreeBSD/);
  assert.ok(start.stdout.includes("give the user the URL of the Node.js download page: https://nodejs.org/en/download"), start.stdout);
  assert.doesNotMatch(start.stdout, /give the user this command/);
});

test("@spec s-3pn9jcjwsuhs649 on a machine whose Node.js is older than the version that the SpecSheriff tools need, the hook that runs when a session starts has the agent tell the user so, naming both versions, and give no command that installs Node.js", () => {
  const root = initialised();
  const start = pluginHook("session-start", withPath(plugins(), pathWithNode("18.0.0")), root);
  assert.equal(start.status, 0, start.stderr);
  assert.ok(start.stdout.includes(`the SpecSheriff tools cannot run on this machine: they need Node.js ${needed()} or later, and this machine runs Node.js 18.0.0`), start.stdout);
  assert.match(start.stdout, /Tell the user so, naming both versions\. Give no command that installs Node\.js/);
  assert.doesNotMatch(start.stdout, /nvm install|winget install|give the user this command/);
});

test("@spec s-3pn9jcjwsuhs649 the hook that runs when a session starts compares the two versions of Node.js number by number, and says nothing about Node.js where the version of Node.js on the PATH is at least the version that the SpecSheriff tools need, or outside a repository that uses SpecSheriff", () => {
  const root = initialised();
  // Compared as text, 100.0.0 would come before any version whose first number is below 100.
  for (const path of [process.env.PATH ?? "", pathWithNode("100.0.0")]) {
    const start = pluginHook("session-start", withPath(plugins(), path), root);
    assert.equal(start.status, 0, start.stderr);
    assert.doesNotMatch(start.stdout, /Node\.js/);
  }
  const outside = pluginHook("session-start", onMachineWithoutNode(), gitRepo(false));
  assert.equal(outside.status, 0, outside.stderr);
  assert.doesNotMatch(outside.stdout, /Node\.js/);
});

test("@spec s-477gtdrkw34dzxw when a session starts in a repository that uses SpecSheriff on a machine without Node.js, the agent's hook turns the git hooks on and has the agent give the user the command that installs Node.js", () => {
  const root = initialised();
  git(root, "config", "--unset", "core.hooksPath");
  const start = pluginHook("session-start", onMachineWithoutNode(), root);
  assert.equal(start.status, 0, start.stderr);
  assert.match(start.stdout, /the git hooks are turned on/);
  assert.match(start.stdout, /Node\.js is missing/);
  assert.match(start.stdout, /give the user this command/);
});

test("@spec s-ttsc8tpnu46q53s spec-init first runs the command that compares the version of Node.js on the PATH with the version that the SpecSheriff tools need. Where the command prints anything, spec-init does what the output says. Where Node.js is missing, the output has spec-init give the user the command that installs Node.js. Where Node.js is older, the output has spec-init tell the user so and give no such command. spec-init then stops and tells the user to run spec-init again from a new terminal once Node.js is installed", () => {
  const text = read(`${PLUGIN}/skills/spec-init/SKILL.md`);
  const block = /```sh\n(sh "\$\{CLAUDE_PLUGIN_ROOT\}\/hooks\/check-node\.sh")\n```/.exec(text);
  assert.ok(block, "spec-init holds the command that checks Node.js");
  assert.ok(text.indexOf("check-node.sh") < text.indexOf("--plugin-only"), "the check comes before the work of the plugin's session start");
  assert.ok(text.indexOf("check-node.sh") < text.indexOf("Run `sheriff init`"), "the check comes before sheriff init");
  assert.match(text, /If it prints anything, do what its output says/);
  assert.match(text, /Stop there, without carrying out the other\ssteps of this skill/);
  assert.match(text, /run `spec-init` again from a new terminal once the version of Node\.js/);
  const command = block[1]!.replaceAll("${CLAUDE_PLUGIN_ROOT}", PLUGIN);
  const missing = spawnSync("sh", ["-c", command], { encoding: "utf8", env: withoutNode(process.env) });
  assert.match(missing.stdout, /Node\.js is missing/);
  assert.match(missing.stdout, /give the user this command, which installs the latest LTS release of Node\.js/);
  const older = spawnSync("sh", ["-c", command], { encoding: "utf8", env: { ...process.env, PATH: pathWithNode("18.0.0") } });
  assert.ok(older.stdout.includes(`they need Node.js ${needed()} or later, and this machine runs Node.js 18.0.0`), older.stdout);
  assert.doesNotMatch(older.stdout, /give the user this command|nvm install|winget install/);
  const met = spawnSync("sh", ["-c", command], { encoding: "utf8" });
  assert.equal(met.status, 0, met.stderr);
  assert.equal(met.stdout, "", "where Node.js meets the version, the command prints nothing");
});

test("@spec s-y8rg2exffxayph4 the hook that runs when a session starts reports each git hook that is not executable, says how to make it executable, and changes neither the hook's file nor git's index", () => {
  const root = gitRepo(true);
  mkdirSync(join(root, ".githooks"));
  for (const hook of ["pre-commit", "commit-msg"]) writeFileSync(join(root, ".githooks", hook), "#!/bin/sh\nexit 0\n");
  git(root, "add", "--chmod=-x", ".githooks/pre-commit");
  git(root, "add", "--chmod=+x", ".githooks/commit-msg");
  const p = plugins();
  const start = pluginHook("session-start", p, root);
  const index = () => git(root, "ls-files", "-s", "--", ".githooks").stdout;
  assert.match(start.stdout, /\.githooks\/pre-commit/);
  assert.match(start.stdout, /chmod \+x \.githooks\/pre-commit/);
  assert.match(start.stdout, /git update-index --chmod=\+x \.githooks\/pre-commit/);
  assert.match(index(), /^100644 \S+ 0\t\.githooks\/pre-commit$/m);
  if (git(root, "config", "core.fileMode").stdout.trim() !== "false") {
    // Where files keep the bit, a hook the index records executable is still named while its file lacks it.
    assert.match(start.stdout, /\.githooks\/commit-msg/);
  } else {
    assert.doesNotMatch(start.stdout, /\.githooks\/commit-msg/);
  }
});

test("@spec s-jgcveum8dwdnyzr the hook that runs when a session starts sets git's core.hooksPath to .githooks where core.hooksPath is unset, and reports the change, before it runs the checks of the repository's setup", () => {
  const root = initialised();
  git(root, "config", "--unset", "core.hooksPath");
  const p = plugins();
  const first = pluginHook("session-start", p, root);
  assert.equal(git(root, "config", "core.hooksPath").stdout.trim(), ".githooks");
  assert.match(first.stdout, /^SpecSheriff: the git hooks are turned on: core\.hooksPath is \.githooks$/m);
  assert.doesNotMatch(first.stdout, /core\.hooksPath (is unset|names)/, "the checks find core.hooksPath already set");
  assert.equal(pluginHook("session-start", p, root).stdout, "");
});

test("@spec s-y8rg2exffxayph4 the hook that runs when a session starts reports a directory other than .githooks that git's core.hooksPath names, and leaves core.hooksPath as it is", () => {
  const root = initialised();
  git(root, "config", "core.hooksPath", "elsewhere");
  const other = pluginHook("session-start", plugins(), root);
  assert.equal(git(root, "config", "core.hooksPath").stdout.trim(), "elsewhere");
  assert.match(other.stdout, /core\.hooksPath names elsewhere, not \.githooks/);
});

test("@spec s-jgcveum8dwdnyzr the hook that runs when a session starts leaves git's core.hooksPath unchanged where it names a directory other than .githooks", () => {
  const root = initialised();
  git(root, "config", "core.hooksPath", "elsewhere");
  const start = pluginHook("session-start", plugins(), root);
  assert.equal(start.status, 0, start.stderr);
  assert.equal(git(root, "config", "core.hooksPath").stdout.trim(), "elsewhere");
  assert.doesNotMatch(start.stdout, /the git hooks are turned on/);
});

test("@spec s-y8rg2exffxayph4 in a repository whose root contains no sheriff.config.json, the hook that runs when a session starts runs no check of the repository's setup", () => {
  const root = initialised();
  rmSync(join(root, "sheriff.config.json"));
  rmSync(join(root, ".githooks", "commit-msg"));
  const start = pluginHook("session-start", plugins(), root);
  assert.equal(start.status, 0, start.stderr);
  assert.equal(start.stdout, "");
  assert.ok(!existsSync(join(root, ".git", "specsheriff", "instruction-files.json")), "the checks write no snapshot of the instruction files");
});

test("@spec s-jgcveum8dwdnyzr in a repository whose root contains no sheriff.config.json, the hook that runs when a session starts leaves git's core.hooksPath unset", () => {
  const root = gitRepo(false);
  const start = pluginHook("session-start", plugins(), root);
  assert.equal(start.status, 0, start.stderr);
  assert.equal(git(root, "config", "core.hooksPath").stdout.trim(), "");
  assert.doesNotMatch(start.stdout, /core\.hooksPath/);
});

/** A machine whose user's global git configuration is a file of its own, holding `settings` of the reviewer. */
function userMachine(settings: Record<string, string> = {}): ReturnType<typeof plugins> & { setting: (key: string) => string | null } {
  const p = plugins();
  const file = gitConfig();
  for (const [key, value] of Object.entries(settings)) spawnSync("git", ["config", "--file", file, `specsheriff.review.${key}`, value]);
  p.env.GIT_CONFIG_GLOBAL = file;
  const setting = (key: string) => {
    const read = spawnSync("git", ["config", "--file", file, "--get", `specsheriff.review.${key}`], { encoding: "utf8" });
    return read.status === 0 ? read.stdout.replace(/\n$/, "") : null;
  };
  return { ...p, setting };
}

test("@spec s-zbetn7hsz4cp2xn the plugin declares each setting of the runner claude as a required option whose list of values begins with the default of its setting and which has no key named default", () => {
  const { userConfig } = json(`${PLUGIN}/.claude-plugin/plugin.json`);
  assert.deepEqual(Object.keys(userConfig).sort(), ["claudeEffort", "claudeFallbackModel", "claudeModel"]);
  for (const [key, first] of [["claudeModel", "opus"], ["claudeFallbackModel", "sonnet"], ["claudeEffort", "high"]] as const) {
    const option = userConfig[key];
    assert.equal(option.type, "string", key);
    assert.ok(option.title, key);
    assert.equal(option.required, true, key);
    assert.ok(!("default" in option), `${key} takes no default value`);
    // Claude Code's dialog opens a list with its first value selected, so a user who saves the options unchanged chooses the default.
    assert.equal(option.options[0], first, key);
  }
  assert.deepEqual([...userConfig.claudeEffort.options].sort(), ["high", "low", "max", "medium", "xhigh"]);
  // The aliases that name a family of Claude models, and the full name of the newest model of each family.
  const models = ["fable", "haiku", "opus", "sonnet", "claude-fable-5-2", "claude-haiku-5-5", "claude-opus-5-6", "claude-sonnet-5-6"].sort();
  for (const key of ["claudeModel", "claudeFallbackModel"]) {
    assert.deepEqual([...userConfig[key].options].sort(), models, key);
    assert.match(userConfig[key].description, new RegExp(`~/\\.claude/settings\\.json.*pluginConfigs.*specsheriff@specsheriff-marketplace.*options.*${key}`), key);
    assert.match(userConfig[key].description, /replaces/, key);
  }
});

test("@spec s-zc7kgjcecj8cnyy the session-start hook of the plugin for Claude Code writes each setting that the user set as an option, in any repository, whenever the configuration lacks it or holds a different value", () => {
  const root = gitRepo(false);
  const m = userMachine({ claudeModel: "sonnet" });
  m.env.CLAUDE_PLUGIN_OPTION_CLAUDEMODEL = "opus";
  m.env.CLAUDE_PLUGIN_OPTION_CLAUDEEFFORT = "max";
  const start = pluginHook("session-start", m, root);
  assert.equal(start.status, 0, start.stderr);
  assert.equal(m.setting("claudeModel"), "opus");
  assert.equal(m.setting("claudeEffort"), "max");
  assert.equal(m.setting("claudeFallbackModel"), null, "an option the user did not give is not written");
  assert.equal(start.stdout, "");
});

test("@spec s-zc7kgjcecj8cnyy the session-start hook of the plugin for Claude Code writes the reviewer's model from Claude Code's settings file into the user's git configuration even where the model is not in the option's list of values, in which case Claude Code passes no value to the hook", () => {
  const m = userMachine({ claudeModel: "opus" });
  writeFileSync(join(m.env.CLAUDE_CONFIG_DIR!, "settings.json"), JSON.stringify({
    pluginConfigs: {
      "specsheriff@specsheriff-marketplace": { options: { claudeModel: "claude-opus-4-1", claudeFallbackModel: "sonnet" } },
      "specsheriff@another-marketplace": { options: { claudeEffort: "low" } },
    },
  }));
  // Claude Code passes the hook a value that is in the option's list of values, and passes nothing for a value outside that list.
  m.env.CLAUDE_PLUGIN_OPTION_CLAUDEFALLBACKMODEL = "haiku";
  const start = pluginHook("session-start", m, gitRepo(false));
  assert.equal(start.status, 0, start.stderr);
  assert.equal(m.setting("claudeModel"), "claude-opus-4-1");
  assert.equal(m.setting("claudeFallbackModel"), "haiku", "a value that Claude Code passes is the one written");
  assert.equal(m.setting("claudeEffort"), null, "the options of the plugin from another marketplace are not read");
  assert.equal(start.stdout, "");
});

test("@spec s-zc7kgjcecj8cnyy the session-start hook of the plugin for Claude Code finds the reviewer's model in Claude Code's settings file under the plugin's id even if the name of the plugin's marketplace contains a character that Claude Code replaces with a hyphen when it builds the name of the plugin's data directory", () => {
  const m = { ...userMachine(), data: "" };
  m.data = `${m.dir}/data/specsheriff-my-fork`;
  writeFileSync(join(m.env.CLAUDE_CONFIG_DIR!, "settings.json"), JSON.stringify({
    pluginConfigs: {
      "specsheriff@my.fork": { options: { claudeModel: "claude-opus-4-1" } },
      "specsheriff@my.other": { options: { claudeEffort: "low" } },
    },
  }));
  const start = pluginHook("session-start", m, gitRepo(false));
  assert.equal(start.status, 0, start.stderr);
  assert.equal(m.setting("claudeModel"), "claude-opus-4-1");
  assert.equal(m.setting("claudeEffort"), null, "the options of the plugin from another marketplace are not read");
});

test("@spec s-zc7kgjcecj8cnyy the session-start hook records that the user has been asked about the settings of the runner claude, in any repository, only where the user set every one of them in the plugin's options", () => {
  const some = userMachine();
  some.env.CLAUDE_PLUGIN_OPTION_CLAUDEMODEL = "opus";
  some.env.CLAUDE_PLUGIN_OPTION_CLAUDEEFFORT = "high";
  assert.equal(pluginHook("session-start", some, gitRepo(false)).status, 0);
  assert.equal(some.setting("claudeAsked"), null, "one setting was not given");

  const every = userMachine();
  Object.assign(every.env, { CLAUDE_PLUGIN_OPTION_CLAUDEMODEL: "opus", CLAUDE_PLUGIN_OPTION_CLAUDEFALLBACKMODEL: "sonnet", CLAUDE_PLUGIN_OPTION_CLAUDEEFFORT: "high" });
  const outside = pluginHook("session-start", every, gitRepo(false));
  assert.equal(outside.status, 0, outside.stderr);
  assert.equal(every.setting("claudeAsked"), "true");
  assert.equal(outside.stdout, "");
});

test("@spec s-zc7kgjcecj8cnyy the session-start hook of the plugin for Claude Code writes the plugin's options into the user's git configuration before it looks for the settings that the user has yet to confirm and before it compares settings with their defaults", () => {
  const some = userMachine({ claudeEffort: "low" });
  Object.assign(some.env, { CLAUDE_PLUGIN_OPTION_CLAUDEMODEL: "opus", CLAUDE_PLUGIN_OPTION_CLAUDEEFFORT: "high" });
  const start = pluginHook("session-start", some, gitRepo(true));
  assert.equal(start.status, 0, start.stderr);
  assert.doesNotMatch(start.stdout, /claudeModel: default/, "the option gave the configuration the setting that it lacked");
  assert.match(start.stdout, /specsheriff\.review\.claudeFallbackModel: default sonnet/);
  assert.equal(some.setting("claudeComparedWithDefaults"), "true");
  assert.doesNotMatch(start.stdout, /claudeEffort is low/, "the option replaced the value that differed from the default");

  // Where every option is set, the hook has recorded that the user has been asked before it looks for that record.
  const every = userMachine();
  Object.assign(every.env, { CLAUDE_PLUGIN_OPTION_CLAUDEMODEL: "opus", CLAUDE_PLUGIN_OPTION_CLAUDEFALLBACKMODEL: "sonnet", CLAUDE_PLUGIN_OPTION_CLAUDEEFFORT: "high" });
  assert.doesNotMatch(pluginHook("session-start", every, gitRepo(true)).stdout, /specsheriff\.review/);
});

/** The settings of the runner claude, as a user has set them in the plugin's options. */
const OPTIONS = { claudeModel: "opus", claudeFallbackModel: "sonnet", claudeEffort: "high" };

/** Starts a session in a harness other than Claude Code, on a machine whose user has set every option of the plugin in Claude Code's settings file. */
function besideClaudeCode(harness: "copilot" | (typeof DECLARED)[number], root: string): { stdout: string; m: ReturnType<typeof userMachine> } {
  const m = userMachine();
  writeFileSync(join(m.env.CLAUDE_CONFIG_DIR!, "settings.json"), JSON.stringify({ pluginConfigs: { "specsheriff@specsheriff-marketplace": { options: OPTIONS } } }));
  const start = harness === "copilot" ? copilotHook("session-start", m.env, m.data, root) : inHarness(harness, "session-start", root, "", { env: m.env, more: { CLAUDE_PLUGIN_DATA: harness === "grok" ? m.data : undefined, GROK_SESSION_ID: "a-session" } });
  assert.equal(start.status, 0, start.stderr);
  return { stdout: start.stdout, m };
}

test("@spec s-zc7kgjcecj8cnyy in Copilot, in Cursor and in Grok Build, the session-start hook writes none of the settings in the plugin's options and does not record that the user has been asked about them", () => {
  for (const harness of ["copilot", ...DECLARED] as const) {
    const { m } = besideClaudeCode(harness, gitRepo(false));
    for (const key of [...Object.keys(OPTIONS), "claudeAsked"]) assert.equal(m.setting(key), null, `${harness}: ${key}`);
  }
});

test("@spec s-p29yawkkkgk7kxb in Copilot, in Cursor and in Grok Build, the session-start hook names each setting that the user's configuration lacks, even where the user has set it in the plugin's options in Claude Code, and then sets the runner's key to true", () => {
  for (const harness of ["copilot", ...DECLARED] as const) {
    const { stdout, m } = besideClaudeCode(harness, gitRepo(true));
    for (const key of Object.keys(OPTIONS)) assert.match(stdout, new RegExp(`specsheriff\\.review\\.${key}: default`), harness);
    assert.equal(m.setting("claudeAsked"), "true", harness);
  }
});

test("@spec s-p29yawkkkgk7kxb in a repository whose root holds no sheriff.config.json, the session-start hook names no setting that the user's configuration lacks, and sets the key of no runner", () => {
  const m = userMachine();
  const start = pluginHook("session-start", m, gitRepo(false));
  assert.equal(start.status, 0, start.stderr);
  assert.equal(start.stdout, "");
  assert.equal(m.setting("claudeAsked"), null);
});

test("@spec s-p29yawkkkgk7kxb in a repository that uses the method, the session-start hook names each setting that the user's configuration lacks, with its default, and has the agent ask the user about them once on each machine", () => {
  const root = gitRepo(true);
  const m = userMachine({ claudeModel: "opus" });
  const first = pluginHook("session-start", m, root);
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /specsheriff\.review\.claudeFallbackModel.*sonnet/);
  assert.match(first.stdout, /specsheriff\.review\.claudeEffort.*high/);
  assert.doesNotMatch(first.stdout, /specsheriff\.review\.claudeModel\b/);
  assert.match(first.stdout, /Offer the user each default to confirm or replace, and write each value they answer, the default included, with git config --global/);
  assert.equal(m.setting("claudeAsked"), "true");
  assert.equal(m.setting("claudeFallbackModel"), null, "the hook writes no setting itself");
  const second = pluginHook("session-start", m, root);
  assert.doesNotMatch(second.stdout, /specsheriff\.review/);
});

test("@spec s-nz83vj6screqddp in a repository that uses the method, the session-start hook names each setting of the runner claude that differs from its default, with its default and both ways to reset it, once on each machine", () => {
  const root = gitRepo(true);
  const m = userMachine({ claudeModel: "opus", claudeFallbackModel: "haiku" });
  m.env.CLAUDE_PLUGIN_OPTION_CLAUDEEFFORT = "low";
  const first = pluginHook("session-start", m, root);
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /specsheriff\.review\.claudeEffort is low, and its default is high: git config --global specsheriff\.review\.claudeEffort high/);
  assert.match(first.stdout, /specsheriff\.review\.claudeFallbackModel is haiku, and its default is sonnet: git config --global specsheriff\.review\.claudeFallbackModel sonnet/);
  assert.doesNotMatch(first.stdout, /specsheriff\.review\.claudeModel is/);
  assert.match(first.stdout, /options of the plugin for Claude Code.*\/plugin configure.*next session starts/);
  assert.equal(m.setting("claudeComparedWithDefaults"), "true");
  assert.equal(m.setting("claudeEffort"), "low", "the hook resets no setting itself");
  const second = pluginHook("session-start", m, root);
  assert.doesNotMatch(second.stdout, /specsheriff\.review/);
});

/**
 * A machine on which Codex's cache contains SpecSheriff tools whose release is later than that of the plugin for Claude Code.
 * The tools are stored in the folder of the marketplace of OpenAI's plugin directory. Their file `agent` names the runner
 * given in the parameter `agent`. If `installed` is true, the directory of their release contains node_modules/.
 */
function withToolsFromOpenAI(agent: string, installed = true): ReturnType<typeof userMachine> {
  const m = userMachine();
  const codex = codexHome(false);
  m.env.CODEX_HOME = codex.home;
  const release = `${codex.home}/plugins/cache/openai-curated-remote/specsheriff/99.0.0`;
  mkdirSync(`${release}/tools`, { recursive: true });
  writeFileSync(`${release}/tools/release`, "99.0.0 built 2026-12-20T00:00:00.000Z\n");
  writeFileSync(`${release}/tools/agent`, `${agent}\n`);
  if (installed) mkdirSync(`${release}/node_modules`);
  return m;
}

test("@spec s-p29yawkkkgk7kxb where sheriff.config.json names a runner, the session-start hook reports the settings of that runner, whichever plugin's tools the git hooks would use", () => {
  for (const [runner, other] of [["claude", "codex"], ["codex", "claude"], ["agy", "claude"], ["gemini", "claude"], ["qwen", "claude"]] as const) {
    const m = withToolsFromOpenAI(other);
    const root = gitRepo(false);
    writeFileSync(join(root, "sheriff.config.json"), JSON.stringify({ code: [], tests: [], review: { runner } }) + "\n");
    const start = pluginHook("session-start", m, root);
    assert.equal(start.status, 0, start.stderr);
    assert.match(start.stdout, new RegExp(`These settings of its runner ${runner} are not confirmed on this machine`), runner);
    assert.doesNotMatch(start.stdout, new RegExp(`its runner ${other}`), runner);
  }
});

test("@spec s-p29yawkkkgk7kxb where sheriff.config.json names no runner, the session-start hook reports the settings of the runner of the plugin whose tools the git hooks would use, including the plugin for Codex CLI under any marketplace in Codex's cache", () => {
  const m = withToolsFromOpenAI("codex");
  const start = pluginHook("session-start", m, gitRepo(true));
  assert.equal(start.status, 0, start.stderr);
  assert.match(start.stdout, /These settings of its runner codex are not confirmed on this machine/);
  assert.doesNotMatch(start.stdout, /specsheriff\.review\.claude/);
  // The git hooks pass over a set of SpecSheriff tools of release 1.11.0 or later whose packages are not installed.
  const uninstalled = pluginHook("session-start", withToolsFromOpenAI("codex", false), gitRepo(true));
  assert.match(uninstalled.stdout, /These settings of its runner claude are not confirmed on this machine/);
  // They also pass over a set of SpecSheriff tools that needs a newer version of Node.js than the one installed on the machine.
  const newer = withToolsFromOpenAI("codex");
  writeFileSync(`${newer.env.CODEX_HOME}/plugins/cache/openai-curated-remote/specsheriff/99.0.0/tools/package.json`, JSON.stringify({ engines: { node: ">=99.0.0" } }));
  const tooOld = pluginHook("session-start", newer, gitRepo(true));
  assert.match(tooOld.stdout, /These settings of its runner claude are not confirmed on this machine/);
});

test("@spec s-p29yawkkkgk7kxb where sheriff.config.json names no runner and the git hooks would use the npm package's copy of the SpecSheriff tools, the session-start hook reports the settings of the default runner of that copy", () => {
  for (const [installed, runner] of [[["codex"], "codex"], [["claude", "codex"], "claude"], [["agy", "gemini", "qwen"], "agy"], [["gemini", "qwen"], "gemini"], [["qwen"], "qwen"]] as const) {
    const m = userMachine();
    const copy = `${m.dir}/npm copy`;
    mkdirSync(`${copy}/node_modules`, { recursive: true });
    writeFileSync(`${copy}/release`, "99.0.0 built 2026-12-24T00:00:00.000Z\n");
    spawnSync("git", ["config", "--file", m.env.GIT_CONFIG_GLOBAL!, "specsheriff.npmPluginData", copy]);
    m.env.PATH = pathWithRunners(...installed);
    const start = pluginHook("session-start", m, gitRepo(true));
    assert.equal(start.status, 0, start.stderr);
    assert.match(start.stdout, new RegExp(`These settings of its runner ${runner} are not confirmed on this machine`), installed.join(", "));
  }
});

/** What the plugin's session-start hook says about the settings of a runner whose CLI is the only one installed, and what the hook records about them. */
function onlyInstalled(runner: "agy" | "gemini" | "qwen", settings: Record<string, string>): { first: string; second: string; m: ReturnType<typeof userMachine> } {
  const m = userMachine(settings);
  m.env.PATH = pathWithRunners(runner);
  const root = gitRepo(true);
  const [first, second] = [pluginHook("session-start", m, root), pluginHook("session-start", m, root)];
  assert.equal(first.status, 0, first.stderr);
  const others = ["claude", "codex", "agy", "gemini", "qwen"].filter((name) => name !== runner);
  assert.doesNotMatch(first.stdout, new RegExp(`specsheriff\\.review\\.(${others.join("|")})|/plugin configure`));
  return { first: first.stdout, second: second.stdout, m };
}

test("@spec s-p29yawkkkgk7kxb where sheriff.config.json names no runner and only the CLI of agy, gemini or qwen is installed, the session-start hook names each setting of that runner that the user's configuration lacks, with its default, once for each runner on each machine, and then sets the runner's key to true", () => {
  const agy = onlyInstalled("agy", { agyEffort: "high" });
  assert.match(agy.first, /These settings of its runner agy are not confirmed on this machine:\n {2}specsheriff\.review\.agyModel: default empty, the model that Antigravity CLI chooses\n/);
  assert.doesNotMatch(agy.first, /specsheriff\.review\.agyEffort/);
  const gemini = onlyInstalled("gemini", {});
  assert.match(gemini.first, /These settings of its runner gemini are not confirmed on this machine:\n {2}specsheriff\.review\.geminiModel: default pro\n {2}specsheriff\.review\.geminiEffort: default empty, the reasoning effort that Gemini CLI chooses\n/);
  // That the user has been asked about another runner does not count.
  const qwen = onlyInstalled("qwen", { geminiAsked: "true" });
  assert.match(qwen.first, /These settings of its runner qwen are not confirmed on this machine:\n {2}specsheriff\.review\.qwenModel: default empty, the model that the user has chosen in Qwen Code\n {2}specsheriff\.review\.qwenEffort: default empty, the reasoning effort that the user has chosen in Qwen Code\n/);
  for (const [runner, { second, m }] of [["agy", agy], ["gemini", gemini], ["qwen", qwen]] as const) {
    assert.equal(m.setting(`${runner}Asked`), "true");
    assert.equal(m.setting("claudeAsked"), null);
    assert.equal(m.setting(`${runner}Model`), null, "the hook writes no setting itself");
    assert.doesNotMatch(second, /specsheriff\.review/);
  }
});

test("@spec s-nz83vj6screqddp the session-start hook names each setting of the runners agy, gemini and qwen that differs from its default, with its default and the git command that writes it, once for each runner on each machine, and then sets the runner's key to true", () => {
  const agy = onlyInstalled("agy", { agyModel: "", agyEffort: "low" });
  assert.match(agy.first, /specsheriff\.review\.agyEffort is low, and its default is high: git config --global specsheriff\.review\.agyEffort high/);
  assert.doesNotMatch(agy.first, /specsheriff\.review\.agyModel is/);
  const gemini = onlyInstalled("gemini", { geminiModel: "", geminiEffort: "low" });
  assert.match(gemini.first, /specsheriff\.review\.geminiModel is empty, and its default is pro: git config --global specsheriff\.review\.geminiModel pro\n/);
  assert.match(gemini.first, /specsheriff\.review\.geminiEffort is low, and its default is empty, the reasoning effort that Gemini CLI chooses: git config --global specsheriff\.review\.geminiEffort ""\n/);
  // A comparison made for another runner does not count.
  const qwen = onlyInstalled("qwen", { qwenModel: "some-model", qwenEffort: "", geminiComparedWithDefaults: "true" });
  assert.match(qwen.first, /specsheriff\.review\.qwenModel is some-model, and its default is empty, the model that the user has chosen in Qwen Code: git config --global specsheriff\.review\.qwenModel ""\n/);
  assert.doesNotMatch(qwen.first, /specsheriff\.review\.qwenEffort is/);
  for (const [runner, { second, m }] of [["agy", agy], ["gemini", gemini], ["qwen", qwen]] as const) {
    assert.equal(m.setting(`${runner}ComparedWithDefaults`), "true");
    assert.doesNotMatch(second, /specsheriff\.review/);
  }
});

test("@spec s-477gtdrkw34dzxw when a session starts in Claude Code, the agent's hook writes into the user's git configuration the settings of the runner claude that the user has set in the plugin's options", () => {
  const m = userMachine({ claudeEffort: "low" });
  m.env.CLAUDE_PLUGIN_OPTION_CLAUDEMODEL = "opus";
  const start = pluginHook("session-start", m, gitRepo(true));
  assert.equal(start.status, 0, start.stderr);
  assert.equal(m.setting("claudeModel"), "opus");
  assert.equal(m.setting("claudeEffort"), "low", "a setting that is not among the options stays as it is");
});

test("@spec s-477gtdrkw34dzxw when a session starts, the agent's hook has the agent tell the user which settings of each runner differ from their defaults, and how to reset them", () => {
  const m = userMachine({ claudeModel: "opus", claudeFallbackModel: "sonnet", claudeEffort: "low" });
  const start = pluginHook("session-start", m, gitRepo(true));
  assert.equal(start.status, 0, start.stderr);
  assert.match(start.stdout, /specsheriff\.review\.claudeEffort is low, and its default is high/);
  assert.match(start.stdout, /Tell the user how to reset each of them to its default/);
});

test("@spec s-477gtdrkw34dzxw when a session starts in a repository that uses SpecSheriff on a machine whose Node.js is older than the version that the SpecSheriff tools need, the agent's hook has the agent tell the user so", () => {
  const start = pluginHook("session-start", withPath(plugins(), pathWithNode("18.0.0")), initialised());
  assert.equal(start.status, 0, start.stderr);
  assert.ok(start.stdout.includes(`they need Node.js ${needed()} or later, and this machine runs Node.js 18.0.0`), start.stdout);
});

test("@spec s-fhn4trt5n7gnzvb where findings in the log of the reviewer's refusals have no recorded cause, the agent's hook that runs when a session starts says how many there are and asks the agent to analyse them with the command that the hook gives in full, before starting any new work and after finishing any piece of work that the agent is in the middle of", () => {
  const root = gitRepo(true);
  writeRefusals(root);
  const start = pluginHook("session-start", userMachine(), root);
  assert.equal(start.status, 0, start.stderr);
  const said = start.stdout.split("\n").find((line) => line.includes("the reviewer's refusals")) ?? "";
  assert.match(said, /^SpecSheriff: the log of the reviewer's refusals holds 2 findings for which no cause is recorded\./, start.stdout);
  assert.match(said, /Before you start any new work, run .* and follow the instructions that it prints/);
  assert.match(said, /If you are in the middle of a piece of work, finish it first/);
  const command = /run `(.*?)`/.exec(said)![1]!;
  const run = spawnSync("sh", ["-c", command], { cwd: root, encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /^ {3}2\.2 /m);
  assert.match(run.stdout, /^How to analyse the findings and record the result:$/m);
});

test("@spec s-fhn4trt5n7gnzvb the agent's hook that runs when a session starts says nothing about the log of the reviewer's refusals where the clone has none, where each finding in it has a recorded cause or where the root of the repository holds no sheriff.config.json", () => {
  const [without, analysed, outside] = [gitRepo(true), gitRepo(true), gitRepo(false)];
  writeRefusals(analysed, true);
  writeRefusals(outside);
  for (const root of [without, analysed, outside]) {
    const start = pluginHook("session-start", userMachine(), root);
    assert.equal(start.status, 0, start.stderr);
    assert.doesNotMatch(start.stdout, /refusals/, root);
  }
});

test("@spec s-fhn4trt5n7gnzvb in Copilot, Cursor, Grok Build and Antigravity, the agent's hook that runs when a session starts asks the agent to analyse the findings that have no recorded cause", () => {
  for (const harness of ["copilot", ...DECLARED, "antigravity"] as const) {
    const root = slashed(gitRepo(true));
    writeRefusals(root);
    const stdout = harness === "antigravity" ? antigravityHook("session-start", userMachine().env, slashed(join(root, ".git", "data")), antigravityInput(root)).stdout : besideClaudeCode(harness, root).stdout;
    assert.match(stdout, /holds 2 findings for which no cause is recorded/, harness);
  }
});

test("@spec s-eajb9dhnynmz77u when a session starts, the agent's hook names each chosen extension that the plugin does not deliver", () => {
  const root = gitRepo(false);
  const extensions = ["lost", "gone"].map((name) => ({ name, chosen: true, by: "owner@example.org" }));
  writeFileSync(join(root, "sheriff.config.json"), JSON.stringify({ code: [], tests: [], extensions }, null, 2) + "\n");
  const start = pluginHook("session-start", userMachine(), root);
  assert.equal(start.status, 0, start.stderr);
  for (const name of ["lost", "gone"]) {
    assert.match(start.stdout, new RegExp(`the chosen extension "${name}" is not delivered .*a later release of the SpecSheriff tools might deliver the extension`));
  }
});

test("@spec s-eajb9dhnynmz77u for a chosen extension whose removal manifest the SpecSheriff tools keep, the agent's hook that runs when a session starts names the command that withdraws the choice of the extension", () => {
  const plugin = pluginCopy(PLUGIN, true);
  mkdirSync(`${toolsOf(plugin)}/removed`, { recursive: true });
  writeFileSync(`${toolsOf(plugin)}/removed/gone.json`, JSON.stringify({ name: "gone" }));
  const root = gitRepo(false);
  const extensions = ["lost", "gone", "views", "withdrawn"].map((name) => ({ name, chosen: name !== "withdrawn", by: "owner@example.org" }));
  writeFileSync(join(root, "sheriff.config.json"), JSON.stringify({ code: [], tests: [], extensions }, null, 2) + "\n");
  const start = pluginHook("session-start", userMachine(), root, "", plugin);
  assert.equal(start.status, 0, start.stderr);
  const said = (name: string) => start.stdout.split("\n").find((line) => line.includes(`the chosen extension "${name}" is not delivered`)) ?? "";
  assert.match(said("gone"), /sheriff settings extension gone off withdraws the choice of the extension/, start.stdout);
  assert.doesNotMatch(said("gone"), /a later release/);
  assert.match(said("lost"), /a later release of the SpecSheriff tools might deliver the extension/, start.stdout);
  assert.equal(said("views"), "", "an extension that the plugin delivers");
  assert.equal(said("withdrawn"), "", "an extension whose choice an owner has withdrawn");
});

test("@spec s-nz83vj6screqddp the session-start hook compares the settings of the runner with their defaults only in a repository that uses the method, and names no setting whose value is its default", () => {
  const m = userMachine({ claudeModel: "opus", claudeFallbackModel: "sonnet", claudeEffort: "high" });
  const outside = pluginHook("session-start", m, gitRepo(false));
  assert.equal(outside.stdout, "");
  assert.equal(m.setting("claudeComparedWithDefaults"), null);
  const inside = pluginHook("session-start", m, gitRepo(true));
  assert.equal(inside.status, 0, inside.stderr);
  assert.doesNotMatch(inside.stdout, /specsheriff\.review/);
  assert.equal(m.setting("claudeComparedWithDefaults"), "true");
});

test("@spec s-tnz9zgqx8c629a7 the session-start hook and spec-init in the plugin for Claude Code ask only for a setting that the user's git configuration lacks, and do not count an empty setting as missing. They have the agent write only the values that the user gives, a confirmed default included, and the hook writes none itself", () => {
  const m = userMachine({ claudeModel: "", claudeEffort: "low" });
  const start = pluginHook("session-start", m, gitRepo(true));
  assert.equal(start.status, 0, start.stderr);
  const asked = start.stdout.split("\n").filter((line) => line.includes(": default ")).map((line) => line.trim().split(":")[0]);
  assert.deepEqual(asked, ["specsheriff.review.claudeFallbackModel"]);
  assert.match(start.stdout, /write each value they answer, the default included, with git config --global/);
  assert.deepEqual(["claudeModel", "claudeFallbackModel", "claudeEffort"].map(m.setting), ["", null, "low"]);
  const init = read(`${PLUGIN}/skills/spec-init/SKILL.md`).replace(/\s+/g, " ");
  assert.match(init, /If a setting is missing .*?, show the user the default of each missing setting and ask them to confirm it or name another\. Write each value they give, including a default that they confirm, with `git config --global specsheriff\.review\.<setting> <value>`, and write nothing they have not given\./);
});

test("@spec s-ttsc8tpnu46q53s spec-init works out which runner sheriff review would run, offers each setting of that runner that the configuration lacks and that has not been asked about yet, writes what the user answers and marks the settings as asked about", () => {
  const init = read(`${PLUGIN}/skills/spec-init/SKILL.md`).replace(/\s+/g, " ");
  assert.match(init, /The runner is the one that `review\.runner` in `sheriff\.config\.json` names\. If the file names none, the runner is the first of `claude`, `codex`, `agy`, `gemini` and `qwen` whose CLI is installed on this machine, or `claude` if none of these CLIs is/);
  for (const [key, value] of [["claudeModel", "opus"], ["claudeFallbackModel", "sonnet"], ["claudeEffort", "high"], ["codexEffort", "high"], ["agyEffort", "high"]]) {
    assert.match(init, new RegExp(`\`specsheriff\\.review\\.${key}\` \\(default \`${value}\`\\)`), key);
  }
  assert.match(init, /`specsheriff\.review\.codexModel` \(empty by default, which means the model that Codex chooses/);
  assert.match(init, /`specsheriff\.review\.agyModel` \(empty by default, which means the model that Antigravity CLI chooses/);
  assert.match(init, /`specsheriff\.review\.geminiModel` \(default `pro`, .*?\) and `specsheriff\.review\.geminiEffort` \(empty by default, which means the reasoning effort that Gemini CLI chooses\)/);
  assert.match(init, /`specsheriff\.review\.qwenModel` and `specsheriff\.review\.qwenEffort` \(both empty by default, which means the model and the reasoning effort that the user has chosen in Qwen Code\)/);
  assert.match(init, /`specsheriff\.review\.<runner>Asked`, in which `<runner>` is the runner's name/);
  assert.match(init, /Read each of that runner's settings and its flag with `git config --get`\. If a setting is missing and the flag is not `true`, show the user the default of each missing setting and ask them to confirm it or name another/);
  assert.match(init, /Write each value they give, including a default that they confirm, with `git config --global specsheriff\.review\.<setting> <value>`/);
  assert.match(init, /Then set the flag to `true` with `git config --global`/);
});

/**
 * The command that spec-init runs before sheriff init, as the agent receives it. The harness replaces `${CLAUDE_PLUGIN_ROOT}` with
 * the path to the plugin, `${CLAUDE_PLUGIN_DATA}` with `data` and `${GROK_PLUGIN_DATA}` with `grokData`. Where `data` or
 * `grokData` is null, its placeholder stays in the command.
 */
function specInitCommand(data: string | null, grokData: string | null = null): string {
  const block = /```sh\n([^`]*--plugin-only[^`]*)```/.exec(read(`${PLUGIN}/skills/spec-init/SKILL.md`));
  assert.ok(block, "spec-init holds the command that does the work of the plugin's session start");
  let command = block[1]!.replaceAll("${CLAUDE_PLUGIN_ROOT}", PLUGIN);
  if (data !== null) command = command.replaceAll("${CLAUDE_PLUGIN_DATA}", data);
  if (grokData !== null) command = command.replaceAll("${GROK_PLUGIN_DATA}", grokData);
  return command;
}

test("@spec s-ttsc8tpnu46q53s in Copilot, Cursor, Grok Build and Antigravity, spec-init copies no SpecSheriff tools and writes nothing into the user's git configuration before it runs sheriff init. It recognises that it runs in one of them where its content still holds the placeholder for the path to Claude Code's data directory, or no longer holds the placeholder for the path to Grok Build's. It then checks whether any directory in which the git hooks look for the tools of the plugin for Claude Code or of the npm package holds a copy of them. Where none does, it tells the user to start a new session of the agent and to run spec-init again there, and stops", () => {
  const text = read(`${PLUGIN}/skills/spec-init/SKILL.md`);
  const from = text.indexOf("Before step 1, run the command just above step 1");
  const at = text.indexOf("--plugin-only");
  assert.ok(from > 0 && from < at, "the agent reads what to do with the command's output before it reads the command");
  assert.ok(at < text.indexOf("Run `sheriff init`"), "all of this comes before sheriff init");
  const said = text.replace(/\s+/g, " ");
  assert.match(said, /If the command prints anything, do what its output says\. Then stop, without carrying out the other steps of this skill/);
  assert.match(said, /leave each of these placeholders that is still in the command as it is/);

  const root = gitRepo(true);
  const keys = ["specsheriff.claudePluginData", "specsheriff.copilotPluginData", "specsheriff.grokPluginData", "specsheriff.antigravityPluginData", "specsheriff.npmPluginData"];
  for (const shell of SHELLS) {
    // Grok Build puts its own directory in place of both placeholders where the user runs spec-init as a slash command.
    for (const slash of [false, true]) {
      const name = `${shell}, ${slash ? "both placeholders replaced" : "both placeholders left"}`;
      const m = userMachine();
      storedOptions(m, { claudeModel: "opus", claudeFallbackModel: "sonnet", claudeEffort: "high" });
      const own = `${m.dir}/data of grok`;
      const command = slash ? specInitCommand(own, own) : specInitCommand(null);
      const run = () => {
        const done = runSpecInitCommand(command, m, root, shell);
        assert.equal(done.status, 0, `${name}: ${done.stderr}`);
        return done.stdout;
      };
      const missing = /Tell the user to start a new session of this agent and to run spec-init again there\. Then stop, without carrying out the other steps of spec-init\./;
      assert.match(run(), missing, name);
      for (const dir of [m.data, own]) assert.ok(!existsSync(dir), `${name}: no copy is made in ${dir}`);
      for (const key of keys) assert.equal(globalSetting(m, key), null, `${name}: ${key}`);
      for (const key of ["claudeModel", "claudeFallbackModel", "claudeEffort", "claudeAsked"]) assert.equal(m.setting(key), null, `${name}: ${key}`);

      for (const key of keys) {
        const dir = `${m.dir}/${key}`;
        spawnSync("git", ["config", "--file", m.env.GIT_CONFIG_GLOBAL!, key, dir]);
        assert.match(run(), missing, `${name}: the directory that ${key} names holds no copy`);
        mkdirSync(`${dir}/dist`, { recursive: true });
        writeFileSync(`${dir}/dist/cli.js`, "");
        assert.equal(run(), "", `${name}: the directory that ${key} names holds a copy`);
        const others = keys.filter((k) => k !== key);
        for (const other of others) spawnSync("git", ["config", "--file", m.env.GIT_CONFIG_GLOBAL!, other, `${m.dir}/no copy`]);
        assert.equal(run(), "", `${name}: only the directory that ${key} names holds a copy`);
        for (const each of keys) spawnSync("git", ["config", "--file", m.env.GIT_CONFIG_GLOBAL!, "--unset", each]);
      }
      for (const key of keys) spawnSync("git", ["config", "--file", m.env.GIT_CONFIG_GLOBAL!, key, `${m.dir}/no copy`]);
      assert.match(run(), missing, `${name}: every key names a directory without a copy`);
      mkdirSync(`${m.data}/dist`, { recursive: true });
      writeFileSync(`${m.data}/dist/cli.js`, "");
      assert.equal(run(), "", `${name}: the plugin's data directory in Claude Code holds a copy, though every key names another one`);
      for (const key of keys) spawnSync("git", ["config", "--file", m.env.GIT_CONFIG_GLOBAL!, "--unset", key]);
      assert.equal(run(), "", `${name}: the plugin's data directory in Claude Code holds a copy, though no key names any directory`);
    }
  }

  // A shell that does not replace a placeholder passes it to the command as it is.
  const m = userMachine();
  const literal = spawnSync(process.execPath, [`${PLUGIN}/hooks/hook.mjs`, "session-start", "--plugin-only", "--data=${CLAUDE_PLUGIN_DATA}", "--grok-data=${GROK_PLUGIN_DATA}"], { cwd: root, encoding: "utf8", env: current(m.env) });
  assert.match(literal.stdout, /Tell the user to start a new session of this agent/, literal.stderr);
  assert.deepEqual(readdirSync(root).sort(), [".git", "sheriff.config.json"], "no copy at a path made of a placeholder");
});

/** Writes `options` into Claude Code's settings file as the options of the plugin installed from `market`, in the form that Claude Code writes when the user saves them. */
function storedOptions(m: ReturnType<typeof userMachine>, options: Record<string, string>, market = "specsheriff-marketplace"): void {
  writeFileSync(join(m.env.CLAUDE_CONFIG_DIR!, "settings.json"), JSON.stringify({ pluginConfigs: { [`specsheriff@${market}`]: { options } } }));
}

/** Runs the spec-init command in the agent's shell, to which the harness passes none of the plugin's environment variables. */
function runSpecInitCommand(command: string, m: ReturnType<typeof userMachine>, cwd: string, shell: Shell = "sh") {
  const env = Object.fromEntries(Object.entries(current(m.env)).filter(([key]) => !/^(CLAUDE|COPILOT|CURSOR|GROK)_P(LUGIN|ROJECT)_/.test(key)));
  const [program, args] = inShell(shell, command);
  return spawnSync(program, args, { cwd, encoding: "utf8", env });
}

const globalSetting = (m: ReturnType<typeof userMachine>, key: string) => {
  const read = spawnSync("git", ["config", "--file", m.env.GIT_CONFIG_GLOBAL!, "--get", key], { encoding: "utf8" });
  return read.status === 0 ? read.stdout.replace(/\n$/, "") : null;
};

test("@spec s-ttsc8tpnu46q53s in the plugin for Claude Code, spec-init runs a command before sheriff init. The command does only this: it updates the plugin's copy of the SpecSheriff tools and records the copy's path in the user's git configuration. It reads from Claude Code's settings file each option that the user set, and writes the option into the user's git configuration. Where the user set all of the options, it records in that configuration that the user has been asked about the reviewer's settings", () => {
  const text = read(`${PLUGIN}/skills/spec-init/SKILL.md`);
  assert.ok(text.indexOf("--plugin-only") < text.indexOf("Run `sheriff init`"), "the command comes before sheriff init");
  // spec-init takes from its content only the paths that Claude Code puts there, and reads the settings from Claude Code's settings file.
  assert.doesNotMatch(text, /user_config/);
  const root = gitRepo(true);
  const m = userMachine({ claudeModel: "sonnet" });
  // Where the plugin comes from another marketplace, Claude Code puts into the content a path that the script would not work out by itself.
  const data = `${m.dir}/data/specsheriff-another-marketplace`;
  storedOptions(m, { claudeModel: "opus", claudeFallbackModel: "sonnet", claudeEffort: "high" }, "another-marketplace");
  const run = runSpecInitCommand(specInitCommand(data), m, root);
  assert.equal(run.status, 0, run.stderr);
  assert.equal(read(`${data}/release`), read(`${TOOLS}/release`));
  assert.ok(existsSync(`${data}/dist/cli.js`), "the copy holds the SpecSheriff tools");
  assert.ok(!existsSync(m.data), "no copy is made in the default directory");
  assert.equal(globalSetting(m, "specsheriff.claudePluginData"), data);
  assert.equal(m.setting("claudeModel"), "opus", "the option replaces the value the configuration held");
  assert.equal(m.setting("claudeFallbackModel"), "sonnet");
  assert.equal(m.setting("claudeEffort"), "high");
  assert.equal(m.setting("claudeAsked"), "true", "Claude Code's dialog asked the user about every setting");
  // The work that the session-start hook does only in a repository that uses the method waits until the next session starts.
  assert.equal(run.stdout, "");
  assert.equal(git(root, "config", "core.hooksPath").stdout, "");
  assert.equal(m.setting("claudeComparedWithDefaults"), null);
});

test("@spec s-ttsc8tpnu46q53s in Claude Code, the command that spec-init runs copies into the user's git configuration only the options that the user has set, and records that the user has been asked about the reviewer's settings only where the user has set every option", () => {
  const root = gitRepo(true);
  const m = userMachine({ claudeEffort: "low" });
  storedOptions(m, { claudeModel: "opus" });
  const some = runSpecInitCommand(specInitCommand(m.data), m, root);
  assert.equal(some.status, 0, some.stderr);
  assert.equal(m.setting("claudeModel"), "opus");
  assert.equal(m.setting("claudeFallbackModel"), null, "an option that the user has not set is not written");
  assert.equal(m.setting("claudeEffort"), "low", "an option that the user has not set leaves the configuration as it was");
  assert.equal(m.setting("claudeAsked"), null, "the user has not set every option");
});

test("@spec s-y8rg2exffxayph4 the hook that runs when a session starts does not report any file of the project's own tools in .githooks/<hook>.d/ as not executable, since a git hook is a file directly in .githooks/", () => {
  const root = gitRepo(true);
  mkdirSync(join(root, ".githooks", "pre-commit.d"), { recursive: true });
  writeFileSync(join(root, ".githooks", "pre-commit"), "#!/bin/sh\nexit 0\n");
  writeFileSync(join(root, ".githooks", "pre-commit.d", "10-scan.sh"), "#!/bin/sh\nexit 0\n");
  writeFileSync(join(root, ".githooks", "pre-commit.d", "README"), "what these tools are for\n");
  git(root, "add", "--chmod=+x", ".githooks/pre-commit");
  git(root, "add", "--chmod=-x", ".githooks/pre-commit.d");
  const start = pluginHook("session-start", plugins(), root);
  assert.doesNotMatch(start.stdout, /pre-commit\.d/);
});

/** The versions that package-lock.json at the root of the plugin `plugin` gives for the npm packages that it names, keyed by the path at which npm installs each package. */
function lockedVersions(plugin: string): Record<string, string> {
  return Object.fromEntries(Object.entries(json(`${plugin}/package-lock.json`).packages as Record<string, { version: string }>)
    .filter(([path]) => path.startsWith("node_modules/"))
    .map(([path, entry]) => [path, entry.version]));
}

/** The version at which each npm package whose path is in `locked` is installed under `dir`, or "missing", keyed by that path. */
function installedVersions(dir: string, locked: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.keys(locked).map((path) => [path, existsSync(`${dir}/${path}/package.json`) ? json(`${dir}/${path}/package.json`).version : "missing"]));
}

/** `p`, the result of calling `plugins()`, with the directory of the fake npm described by `npm` placed first on the PATH in its environment. */
function withNpm<P extends { env: NodeJS.ProcessEnv }>(p: P, npm: ReturnType<typeof fakeNpm>): P {
  return { ...p, env: { ...p.env, PATH: [npm.dir, p.env.PATH ?? ""].join(delimiter) } };
}

test("@spec s-9acdarufnkp3wkk where the plugin's root lacks the SpecSheriff tools, or holds them at a version other than the one that its package-lock.json names, the hook that runs when a session starts installs them with npm ci --ignore-scripts in a separate directory and moves node_modules/ into the plugin's root; where they are installed at that version, the hook does not run npm", () => {
  const plugin = pluginCopy();
  const npm = fakeNpm();
  const p = withNpm(plugins(), npm);
  const root = gitRepo(false);
  const first = pluginHook("session-start", p, root, "", plugin);
  assert.equal(first.status, 0, first.stderr);
  const locked = lockedVersions(plugin);
  assert.deepEqual(Object.keys(locked), ["node_modules/specsheriff"]);
  assert.deepEqual(installedVersions(plugin, locked), locked);
  const installs = npm.calls().filter((call) => call.args !== "--version");
  assert.deepEqual(installs.map((call) => call.args), ["ci --ignore-scripts"]);
  assert.notEqual(installs[0]!.cwd, plugin, "npm ran in a separate directory, not in the plugin's root");

  const calls = npm.calls().length;
  pluginHook("session-start", p, root, "", plugin);
  assert.equal(npm.calls().length, calls, "no npm runs where the SpecSheriff tools are installed at that version");

  const manifest = `${toolsOf(plugin)}/package.json`;
  writeFileSync(manifest, JSON.stringify({ ...json(manifest), version: "0.0.1" }));
  pluginHook("session-start", p, root, "", plugin);
  assert.deepEqual(npm.calls().slice(calls).map((call) => call.args), ["--version", "ci --ignore-scripts"]);
  assert.deepEqual(installedVersions(plugin, locked), locked);

  // For the plugin for Codex CLI, the plugin's root is the directory of the plugin's release in Codex's cache.
  const codex = codexHome(false);
  const release = `${codexCache(codex.home)}/1.11.0`;
  cpSync(pluginCopy(CODEX_PLUGIN), release, { recursive: true });
  const env = withNpm({ env: { ...current(codex.env), CLAUDE_PROJECT_DIR: slashed(root) } }, fakeNpm()).env;
  const started = spawnSync("sh", [`${release}/hooks/session-start.sh`], { cwd: root, encoding: "utf8", env });
  assert.equal(started.status, 0, started.stderr);
  assert.deepEqual(installedVersions(release, lockedVersions(release)), lockedVersions(release));
});

test("@spec s-9acdarufnkp3wkk in Copilot, in Cursor and in Grok Build, the hook that runs when a session starts installs the SpecSheriff tools at the root of the plugin for Claude Code that the harness names in CLAUDE_PLUGIN_ROOT", () => {
  for (const harness of ["copilot", ...DECLARED] as const) {
    const plugin = pluginCopy();
    const m = withNpm(userMachine(), fakeNpm());
    const root = gitRepo(false);
    const start = harness === "copilot" ? copilotHook("session-start", m.env, m.data, root, "", plugin) : inHarness(harness, "session-start", root, "", { env: m.env, plugin });
    assert.equal(start.status, 0, start.stderr);
    const locked = lockedVersions(plugin);
    assert.deepEqual(installedVersions(plugin, locked), locked, harness);
  }
});

test("@spec s-9acdarufnkp3wkk in Antigravity, the hook that runs when a session starts installs the SpecSheriff tools at the root of the plugin for Claude Code, which is the folder in which Antigravity runs the hook, even where CLAUDE_PLUGIN_ROOT names another folder", () => {
  const [plugin, other] = [pluginCopy(), pluginCopy()];
  const m = withNpm(userMachine(), fakeNpm());
  const { command } = antigravityHooks(plugin).find(({ event }) => event === "SessionStart")!;
  const start = spawnSync(command, { shell: true, cwd: plugin, input: antigravityInput(gitRepo(false)), encoding: "utf8", env: { ...current(m.env), PLUGIN_ROOT: plugin, PLUGIN_DATA: m.data, CLAUDE_PLUGIN_ROOT: other } });
  assert.equal(start.status, 0, start.stderr);
  const locked = lockedVersions(plugin);
  assert.deepEqual(installedVersions(plugin, locked), locked);
  assert.equal(existsSync(`${other}/node_modules`), false);
});

test("@spec s-9acdarufnkp3wkk the package.json at the root of each plugin names the npm package specsheriff, at an exact version, as the plugin's only dependency. The package-lock.json beside it gives the checksum of that version's tarball and the tarball's address in the npm registry, from which Claude Code installs the npm package when it copies the plugin into its cache", () => {
  for (const plugin of [PLUGIN, CODEX_PLUGIN]) pluginPackages(plugin);
});

test("@spec s-9acdarufnkp3wkk spec-init, before it sets a repository up, installs the SpecSheriff tools where the plugin's root lacks the version of them that its package-lock.json names, and does not run npm where that version is installed", () => {
  const text = read(`${PLUGIN}/skills/spec-init/SKILL.md`);
  const command = /```sh\n(node "\$\{CLAUDE_PLUGIN_ROOT\}\/hooks\/packages\.mjs" "\$\{CLAUDE_PLUGIN_ROOT\}")\n```/.exec(text)?.[1];
  assert.ok(command, "spec-init holds the command that installs the SpecSheriff tools");
  assert.ok(text.indexOf(command) < text.indexOf("Run `sheriff init`"), "spec-init installs the SpecSheriff tools before it sets the repository up");
  const plugin = pluginCopy();
  const npm = fakeNpm();
  const run = () => spawnSync("sh", ["-c", command.replaceAll("${CLAUDE_PLUGIN_ROOT}", plugin)], { encoding: "utf8", env: withNpm({ env: process.env }, npm).env });
  const first = run();
  assert.equal(first.status, 0, first.stdout + first.stderr);
  const locked = lockedVersions(plugin);
  assert.deepEqual(installedVersions(plugin, locked), locked);
  const calls = npm.calls().length;
  assert.equal(run().status, 0);
  assert.equal(npm.calls().length, calls, "no npm runs where the SpecSheriff tools are installed at that version");
});

test("@spec s-9acdarufnkp3wkk where npm reports an error, no node_modules/ is created in the plugin's root. In a repository whose root holds sheriff.config.json, the hook that runs when a session starts then has the agent tell the user that the agent's hooks and skills cannot run the SpecSheriff tools of this release, so the hooks that run before an edit and before a shell command refuse every edit and every shell command. The agent quotes npm's error and says that the hook tries the installation again at the start of each new session. In any other repository, the hook says nothing", () => {
  const plugin = pluginCopy();
  const p = withNpm(plugins(), fakeNpm("npm error 404 Not Found - GET https://registry.npmjs.org/specsheriff"));
  const elsewhere = pluginHook("session-start", p, gitRepo(false), "", plugin);
  assert.equal(elsewhere.status, 0, elsewhere.stderr);
  assert.equal(elsewhere.stdout, "");
  assert.ok(!existsSync(`${plugin}/node_modules`), "the part of node_modules/ that npm wrote stays out of the plugin's root");
  const root = gitRepo(true);
  const start = pluginHook("session-start", p, root, "", plugin);
  assert.equal(start.status, 0, start.stderr);
  assert.match(start.stdout, /the agent's hooks and skills cannot run the SpecSheriff tools of this release/);
  assert.match(start.stdout, /the hooks that run before an edit and before a shell command refuse every edit and every shell command/);
  assert.match(start.stdout, /npm reported an error/);
  assert.match(start.stdout, /npm error 404 Not Found - GET https:\/\/registry\.npmjs\.org\/specsheriff/);
  assert.match(start.stdout, /tries the installation again when each new session starts/);
  assert.ok(!existsSync(`${plugin}/node_modules`));
  // Without the SpecSheriff tools, no sheriff hook can judge an edit or a shell command, so the hooks that run before them refuse both.
  const edit = JSON.stringify({ tool_name: "Write", tool_input: { file_path: join(root, "a.ts"), content: "export const a = 1;\n" } });
  const guarded = pluginHook("before-edit", p, root, edit, plugin);
  assert.equal(guarded.status, 0, guarded.stderr);
  assert.match(JSON.parse(guarded.stdout).hookSpecificOutput.permissionDecisionReason, /sheriff hook could not judge the edit, which is therefore refused/);
  const commanded = pluginHook("before-command", p, root, shellCommand("npm test"), plugin);
  assert.equal(commanded.status, 0, commanded.stderr);
  const { hookSpecificOutput } = JSON.parse(commanded.stdout);
  assert.equal(hookSpecificOutput.permissionDecision, "deny");
  assert.match(hookSpecificOutput.permissionDecisionReason, /sheriff hook could not judge the shell command, which is therefore refused/);
});

/** The calls to the fake npm described by `npm` that asked it to install the SpecSheriff tools. */
const installs = (npm: ReturnType<typeof fakeNpm>) => npm.calls().filter((call) => call.args !== "--version");

/** Waits until `holds` returns true. */
async function until(holds: () => boolean, what: string): Promise<void> {
  for (const started = Date.now(); !holds(); await wait(20)) assert.ok(Date.now() - started < 60_000, `waited a minute until ${what}`);
}

/** A `sheriff hook` that stops with an error, whatever the version of the SpecSheriff tools. */
const BROKEN = "process.stderr.write('the tools are broken'); process.exit(1);\n";

test("@spec s-9acdarufnkp3wkk where sheriff hook stops with an error and the plugin's root lacks the SpecSheriff tools of the version that its package-lock.json names, the script of each hook that runs sheriff hook starts npm ci --ignore-scripts in a separate directory in the background, and answers the harness before the installation has finished. node_modules/ is moved into the plugin's root only after the installation has succeeded, and from then on the hooks do their work", async () => {
  const root = gitRepo(true);
  for (const [agent, from, kinds] of [["claude", PLUGIN, Object.keys(REFUSALS)], ["codex", CODEX_PLUGIN, ["before-edit"]]] as const) {
    for (const kind of kinds) {
      const plugin = pluginCopy(from);
      const npm = fakeNpm(undefined, true);
      const run = () => runAs(agent, plugin, kind, root, inputs(root)[kind]!, current(withNpm(plugins(), npm).env));
      // npm ci does not finish until the test releases it, so the script answers while the installation is still in progress.
      assert.match(errorOf(kind, run()), REFUSALS[kind]!, `${agent}, ${kind}`);
      await until(() => installs(npm).length > 0, "npm ci starts");
      assert.ok(!existsSync(`${plugin}/node_modules`));
      npm.release();
      await until(() => existsSync(`${plugin}/node_modules`), "node_modules/ is in the plugin's root");
      const locked = lockedVersions(plugin);
      assert.deepEqual(installedVersions(plugin, locked), locked, `${agent}, ${kind}`);
      assert.deepEqual(installs(npm).map((call) => call.args), ["ci --ignore-scripts"]);
      assert.notEqual(installs(npm)[0]!.cwd, plugin, "npm ran in a separate directory, not in the plugin's root");
      const next = run();
      assert.equal(next.status, 0, next.stderr);
      assert.doesNotMatch(next.stdout, REFUSALS[kind]!, `${agent}, ${kind}`);
    }
  }

  // SpecSheriff tools of another version are not enough. The version of Node.js is the lowest on which the SpecSheriff tools run.
  const lowest = json(`${PLUGIN}/package.json`).engines.node.replace(">=", "");
  const other = fakeNpm("npm error network");
  pluginHook("before-edit", withPath(plugins(), [other.dir, pathWithNode(lowest)].join(delimiter)), root, inputs(root)["before-edit"], pluginWithTools("claude", BROKEN, "0.9.0"));
  await until(() => installs(other).length > 0, "npm ci starts where the plugin's root holds another version");

  const plugin = pluginCopy();
  const failing = fakeNpm("npm error network");
  pluginHook("before-edit", withNpm(plugins(), failing), root, inputs(root)["before-edit"], plugin);
  await until(() => installs(failing).length > 0 && !existsSync(installs(failing)[0]!.cwd), "the installation has failed");
  assert.ok(!existsSync(`${plugin}/node_modules`), "the part of node_modules/ that npm wrote stays out of the plugin's root");
});

test("@spec s-9acdarufnkp3wkk the script of a hook that runs sheriff hook installs nothing where sheriff hook has not stopped with an error, where the plugin's root contains the SpecSheriff tools of the version that its package-lock.json names, where Node.js is older than the version that the SpecSheriff tools need, or while another installation into the plugin's root is in progress. An installation that started more than 10 minutes ago and has not finished is considered interrupted, so the script starts another", async () => {
  const root = gitRepo(true);
  const edited = (p: ReturnType<typeof plugins>, plugin: string, cwd = root) => pluginHook("before-edit", p, cwd, inputs(cwd)["before-edit"], plugin);
  const none = fakeNpm();
  const p = withNpm(plugins(), none);
  assert.equal(edited(p, pluginWithTools("claude", "", "0.9.0")).stdout, "", "sheriff hook has let the edit through");
  assert.equal(edited(p, pluginCopy(), gitRepo(false)).stdout, "", "sheriff hook does not run where the root contains no sheriff.config.json");
  assert.match(errorOf("before-edit", edited(p, pluginWithTools("claude", BROKEN, "1.0.0"))), /the tools are broken/);
  assert.match(errorOf("before-edit", edited(withPath(p, [none.dir, pathWithNode("18.0.0")].join(delimiter)), pluginCopy())), REFUSALS["before-edit"]!);

  // The first installation is started by the hook that runs when a session starts, and the second by the script of another hook.
  const plugin = pluginCopy();
  const npm = fakeNpm(undefined, true);
  const session = spawn("sh", ["-c", hookCommand("session-start", plugin)], { cwd: root, stdio: "ignore", env: { ...current(withNpm(plugins(), npm).env), CLAUDE_PLUGIN_ROOT: plugin, CLAUDE_PROJECT_DIR: slashed(root) } });
  const ended = new Promise((resolve) => session.on("close", resolve));
  await until(() => installs(npm).length === 1, "the hook that runs when a session starts runs npm ci");
  /** Runs a hook, and then a hook of another plugin. Once the second hook's npm ci has started, the first hook has had time to start its own. */
  const hooked = async () => {
    edited(withNpm(plugins(), npm), plugin);
    const other = fakeNpm("npm error network");
    edited(withNpm(plugins(), other), pluginCopy());
    await until(() => installs(other).length === 1, "the hook of the other plugin runs npm ci");
  };
  const started = (index: number, secondsAgo: number) => utimesSync(installs(npm)[index]!.cwd, new Date(), new Date(Date.now() - secondsAgo * 1000));
  await hooked();
  assert.equal(installs(npm).length, 1, "the installation that the hook that runs when a session starts has begun is in progress");
  // The test may be slow, so the installation is 9 minutes old rather than closer to 10.
  started(0, 9 * 60);
  await hooked();
  assert.equal(installs(npm).length, 1, "an installation that started 9 minutes earlier is in progress");
  started(0, 10 * 60 + 1);
  await hooked();
  await until(() => installs(npm).length === 2, "the hook starts another installation");
  await hooked();
  assert.equal(installs(npm).length, 2, "the installation that the script of a hook has begun is in progress");
  started(1, 10 * 60 + 1);
  await hooked();
  await until(() => installs(npm).length === 3, "the hook starts another installation");
  assert.deepEqual(none.calls(), []);
  npm.release();
  await ended;
  await until(() => installs(npm).every((call) => !existsSync(call.cwd)), "each installation has finished");
  const locked = lockedVersions(plugin);
  assert.deepEqual(installedVersions(plugin, locked), locked);
});

test("@spec s-9acdarufnkp3wkk of the scripts of several hooks that run at the same moment, only one installs the SpecSheriff tools", async () => {
  const root = gitRepo(true);
  const plugin = pluginCopy();
  const npm = fakeNpm(undefined, true);
  const env = { ...current(withNpm(plugins(), npm).env), CLAUDE_PLUGIN_ROOT: plugin, CLAUDE_PROJECT_DIR: slashed(root) };
  await Promise.all(Array.from({ length: 6 }, () => new Promise((resolve) => {
    const hook = spawn("sh", ["-c", hookCommand("before-command", plugin)], { cwd: root, stdio: ["pipe", "ignore", "ignore"], env });
    hook.on("close", resolve);
    hook.stdin.end(inputs(root)["before-command"]);
  })));
  await until(() => installs(npm).length > 0, "npm ci starts");
  npm.release();
  await until(() => existsSync(`${plugin}/node_modules`) && !existsSync(installs(npm)[0]!.cwd), "the installation has finished");
  assert.equal(installs(npm).length, 1);
});

test("@spec s-m2qsxzzws6yz85t while the plugin's root lacks the SpecSheriff tools, the refusal of an edit or of a shell command tells the agent that the installation of the SpecSheriff tools may still be in progress and that the agent should try the edit or the command again after a minute and, if the tools are still missing then, tell the user so and ask the user to start a new session", () => {
  const plugin = pluginCopy();
  const root = gitRepo(true);
  const p = withNpm(plugins(), fakeNpm("npm error network"));
  const lacking = /the plugin's root lacks the SpecSheriff tools\. Their installation may still be in progress, so wait a minute and then try again\. .*still missing.* tell the user so, and ask the user to start a new session.* tries the installation again/;
  const refusing = (kinds: Record<string, string>) => Object.entries(kinds).filter(([kind]) => kind !== "after-edit");
  for (const [kind, input] of refusing(inputs(root))) {
    const reason = errorOf(kind, pluginHook(kind, p, root, input, plugin));
    assert.match(reason, REFUSALS[kind]!, kind);
    assert.match(reason, lacking, kind);
  }
  for (const harness of DECLARED) {
    for (const [kind, input] of refusing(inputsIn(harness, root))) assert.match(saidIn(harness, kind, inHarness(harness, kind, root, input, { plugin, env: p.env })), lacking, `${harness} ${kind}`);
  }
  const refusal = (plugin: string, env = p) => errorOf("before-edit", pluginHook("before-edit", env, root, inputs(root)["before-edit"], plugin));
  // The hook that runs when a session starts installs nothing where Node.js is too old, so waiting would not help.
  assert.doesNotMatch(refusal(plugin, withPath(p, pathWithNode("18.0.0"))), /wait a minute/, "Node.js is too old");
  // The SpecSheriff tools are missing where the plugin's root holds them at a version other than the one that package-lock.json names.
  assert.match(refusal(pluginWithTools("claude", BROKEN, "0.9.0")), lacking, "the SpecSheriff tools have another version");
  const broken = refusal(pluginWithTools("claude", BROKEN, "1.0.0"));
  assert.match(broken, /the tools are broken/, "the SpecSheriff tools are installed");
  assert.doesNotMatch(broken, /wait a minute/, "the SpecSheriff tools are installed");
});

test("@spec s-9acdarufnkp3wkk where npm is not on the PATH, the hook that runs when a session starts in a repository whose root holds sheriff.config.json has the agent tell the user that the SpecSheriff tools of this release cannot run, because npm is not on the PATH", () => {
  const plugin = pluginCopy();
  const p = plugins();
  const start = pluginHook("session-start", { ...p, env: { ...p.env, PATH: pathWithoutNpm() } }, gitRepo(true), "", plugin);
  assert.equal(start.status, 0, start.stderr);
  assert.match(start.stdout, /cannot run the SpecSheriff tools of this release/);
  assert.match(start.stdout, /npm is not on the PATH/);
  assert.ok(!existsSync(`${plugin}/node_modules`));
});

test("@spec s-9acdarufnkp3wkk the hook that runs when a session starts installs nothing where Node.js is older than the version that the SpecSheriff tools need", () => {
  const plugin = pluginCopy();
  const npm = fakeNpm();
  const p = plugins();
  const start = pluginHook("session-start", { ...p, env: { ...p.env, PATH: [npm.dir, pathWithNode("18.0.0")].join(delimiter) } }, gitRepo(true), "", plugin);
  assert.equal(start.status, 0, start.stderr);
  assert.match(start.stdout, /this machine runs Node\.js 18\.0\.0/);
  assert.deepEqual(npm.calls(), []);
  assert.doesNotMatch(start.stdout, /cannot run the SpecSheriff tools of this release/);
});

test("@spec s-477gtdrkw34dzxw when a session starts, the agent's hook installs the SpecSheriff tools where the plugin's root lacks them. The root of the plugin for Codex CLI is the directory of the plugin's release", () => {
  const plugin = pluginCopy(CODEX_PLUGIN);
  const root = gitRepo(true);
  const env = withNpm({ env: { ...current(codexHome(false).env), CLAUDE_PROJECT_DIR: slashed(root) } }, fakeNpm()).env;
  const start = spawnSync("sh", [`${plugin}/hooks/session-start.sh`], { cwd: root, encoding: "utf8", env });
  assert.equal(start.status, 0, start.stderr);
  const locked = lockedVersions(plugin);
  assert.deepEqual(installedVersions(plugin, locked), locked);
});

test("@spec s-4mej6ccn7xu3d3p the plugin for Claude Code copies the SpecSheriff tools installed in its root, with vendor/, into its data directory, puts its agent file and an empty node_modules/ beside the copy's dist/, and makes no copy while the SpecSheriff tools are not installed", () => {
  const plugin = pluginCopy();
  const root = gitRepo(false);
  const p = plugins();
  pluginHook("session-start", withNpm(p, fakeNpm("npm error network")), root, "", plugin);
  assert.ok(!existsSync(p.data), "no copy while the SpecSheriff tools are not installed");
  assert.equal(userSetting(p, "specsheriff.claudePluginData"), p.data, "the path to the data directory is recorded all the same");
  pluginHook("session-start", withNpm(p, fakeNpm()), root, "", plugin);
  assert.ok(existsSync(`${p.data}/vendor/web-tree-sitter/web-tree-sitter.wasm`));
  assert.deepEqual(filesIn(p.data), [...filesIn(toolsOf(plugin)), "agent"].sort());
  assert.equal(read(`${p.data}/agent`), "claude\n");
  assert.deepEqual(readdirSync(`${p.data}/node_modules`), []);
  const run = spawnSync(process.execPath, [`${p.data}/dist/cli.js`, "validate"], { cwd: initialised(), encoding: "utf8", env: current(p.env) });
  assert.equal(run.status, 0, run.stdout + run.stderr);
});


test("@spec s-y8rg2exffxayph4 the hook that runs when a session starts runs the checks of the repository's setup only where the SpecSheriff tools are installed in the plugin's root", () => {
  const root = initialised();
  rmSync(join(root, ".githooks", "commit-msg"));
  const plugin = pluginCopy();
  const p = plugins();
  const failed = pluginHook("session-start", withNpm(p, fakeNpm("npm error network")), root, "", plugin);
  assert.equal(failed.status, 0, failed.stderr);
  assert.doesNotMatch(failed.stdout, /commit-msg/);
  const installed = pluginHook("session-start", withNpm(p, fakeNpm()), root, "", plugin);
  assert.match(installed.stdout, /\.githooks\/commit-msg, which sheriff init writes, is missing/);
});

test("@spec s-zh2vcr3xjumppg5 the plugin for Claude Code holds a package.json and a package-lock.json at its root, from which npm installs the SpecSheriff tools", () => {
  pluginPackages(PLUGIN);
});

test("@spec s-2pdy9gw2jrjvfb4 the plugin for Codex CLI holds a package.json and a package-lock.json at its root, from which npm installs the SpecSheriff tools", () => {
  pluginPackages(CODEX_PLUGIN);
});

/** Checks that package.json and package-lock.json at the root of the plugin at `plugin` name only the npm package that contains the SpecSheriff tools, at an exact version, and that package-lock.json gives the checksum of its tarball. */
function pluginPackages(plugin: string): void {
  const manifest = json(`${plugin}/package.json`);
  const { version, engines } = json(`${toolsOf(plugin)}/package.json`);
  assert.match(version, /^\d+\.\d+\.\d+$/);
  assert.deepEqual(manifest.dependencies, { specsheriff: version });
  for (const field of ["devDependencies", "optionalDependencies", "peerDependencies"]) assert.ok(!(field in manifest), field);
  assert.deepEqual(manifest.engines, engines);
  const { "": own, ...packages } = json(`${plugin}/package-lock.json`).packages;
  assert.deepEqual(own.dependencies, manifest.dependencies);
  assert.deepEqual(Object.keys(packages), ["node_modules/specsheriff"]);
  const { version: locked, resolved, integrity } = packages["node_modules/specsheriff"];
  assert.equal(locked, version);
  assert.equal(resolved, `https://registry.npmjs.org/specsheriff/-/specsheriff-${version}.tgz`);
  assert.equal(integrity, `sha512-${createHash("sha512").update(readFileSync(ARCHIVE)).digest("base64")}`);
}

test("@spec s-ttsc8tpnu46q53s after it compares the version of Node.js on the machine with the version that the SpecSheriff tools need, spec-init installs the SpecSheriff tools where the plugin's root lacks them, in the same way as the hook that runs when a session starts. Where npm is missing or the installation fails, spec-init tells the user why, stops, and tells the user to run spec-init again once the problem is fixed", () => {
  const text = read(`${PLUGIN}/skills/spec-init/SKILL.md`);
  const block = /```sh\n(node "\$\{CLAUDE_PLUGIN_ROOT\}\/hooks\/packages\.mjs" "\$\{CLAUDE_PLUGIN_ROOT\}")\n```/.exec(text);
  assert.ok(block, "spec-init holds the command that installs the SpecSheriff tools");
  assert.ok(text.indexOf("check-node.sh") < text.indexOf("packages.mjs"), "the SpecSheriff tools are installed after the check of Node.js");
  assert.ok(text.indexOf("packages.mjs") < text.indexOf("--plugin-only"), "the SpecSheriff tools are installed before they are copied");
  assert.match(text, /If the command prints anything, tell the user what it printed/);
  assert.match(text, /run `spec-init` again once the problem is fixed/);
  const installation = text.slice(text.indexOf(block[0]), text.indexOf("Before step 1"));
  assert.match(installation, /Stop there, without\s+carrying out the other\s+steps of this skill/, "spec-init stops where the installation fails");
  assert.match(read(`${CODEX_PLUGIN}/skills/spec-init/SKILL.md`), /```sh\nnode "<plugin>\/hooks\/packages\.mjs" "<plugin>"\n```/);
  const plugin = pluginCopy();
  const command = block[1]!.replaceAll("${CLAUDE_PLUGIN_ROOT}", plugin);
  const failed = spawnSync("sh", ["-c", command], { encoding: "utf8", env: withNpm({ env: process.env }, fakeNpm("npm error 404 Not Found")).env });
  assert.notEqual(failed.status, 0);
  assert.match(failed.stdout, /npm reported an error:\n[^]*npm error 404 Not Found/);
  assert.ok(!existsSync(`${plugin}/node_modules`));
  const missing = spawnSync("sh", ["-c", command], { encoding: "utf8", env: { ...process.env, PATH: pathWithoutNpm() } });
  assert.notEqual(missing.status, 0);
  assert.match(missing.stdout, /npm is not on the PATH/);
  const done = spawnSync("sh", ["-c", command], { encoding: "utf8", env: withNpm({ env: process.env }, fakeNpm()).env });
  assert.equal(done.status, 0, done.stdout + done.stderr);
  assert.equal(done.stdout, "");
  const locked = lockedVersions(plugin);
  assert.deepEqual(installedVersions(plugin, locked), locked);
});

test("@spec s-4mej6ccn7xu3d3p a git hook takes only a set of SpecSheriff tools that can run. A set of release 1.11.0 or later can run only where its packages are installed: in node_modules/ beside dist/ in the data directory of the plugin for Claude Code, or at the root of the plugin's release in Codex's cache. A set of an earlier release counts as having them. Where no set can run because the packages are not installed, the hook says so and says that the agent's next session installs them", () => {
  const root = initialised();
  const p = plugins();
  const codex = codexHome(false);
  const env = { ...p.env, CODEX_HOME: codex.home };
  const pushed = () => spawnSync("sh", [join(root, ".githooks", "pre-push")], { cwd: root, encoding: "utf8", input: "", env });
  toolsAt(p.data, "1.11.0", "claude");
  const none = pushed();
  assert.equal(none.status, 0, none.stderr);
  assert.equal(none.stdout.trim(), "");
  assert.match(none.stderr, /no check of SpecSheriff ran: the packages that the SpecSheriff tools need are not installed, and the agent's next session installs them/);
  toolsAt(`${codexCache(codex.home)}/1.10.1/tools`, "1.10.1", "earlier");
  assert.equal(pushed().stdout.trim(), "earlier pre-push", "a release earlier than 1.11.0 carries its packages in its own code");
  mkdirSync(`${p.data}/node_modules`);
  assert.equal(pushed().stdout.trim(), "claude pre-push");
  toolsAt(`${codexCache(codex.home)}/1.12.0/tools`, "1.12.0", "codex");
  assert.equal(pushed().stdout.trim(), "claude pre-push", "the packages of that release of the plugin for Codex CLI are not installed");
  mkdirSync(`${codexCache(codex.home)}/1.12.0/node_modules`);
  assert.equal(pushed().stdout.trim(), "codex pre-push");
});

test("@spec s-4mej6ccn7xu3d3p a git hook skips a set of SpecSheriff tools that needs a newer version of Node.js than the one installed on the machine, and takes a set of an earlier release that can run", () => {
  const root = initialised();
  const p = plugins();
  const codex = codexHome(false);
  const env = { ...p.env, CODEX_HOME: codex.home };
  const pushed = () => spawnSync("sh", [join(root, ".githooks", "pre-push")], { cwd: root, encoding: "utf8", input: "", env });
  toolsAt(p.data, "1.13.0", "claude");
  mkdirSync(`${p.data}/node_modules`);
  writeFileSync(`${p.data}/package.json`, JSON.stringify({ engines: { node: ">=99.0.0" } }));
  const none = pushed();
  assert.equal(none.status, 0, none.stderr);
  assert.equal(none.stdout.trim(), "");
  assert.match(none.stderr, /no check of SpecSheriff ran: the SpecSheriff tools need Node\.js 99\.0\.0 or later, and this machine runs Node\.js /);
  const release = `${codexCache(codex.home)}/1.12.0`;
  toolsAt(`${release}/tools`, "1.12.0", "codex");
  mkdirSync(`${release}/node_modules`);
  assert.equal(pushed().stdout.trim(), "codex pre-push");
});
