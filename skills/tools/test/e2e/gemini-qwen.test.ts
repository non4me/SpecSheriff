// The scripts of the agent's hooks as the project's hook file for Gemini CLI or Qwen Code runs them: in the folder plugin/hooks/ beside the SpecSheriff tools of the npm package `specsheriff`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { BASE, file, node, OWN, repo } from "../fixture.ts";
import { slashed } from "../plugin.ts";
import { REPO } from "../repo.ts";

const HARNESSES = ["gemini", "qwen"] as const;
type Harness = (typeof HARNESSES)[number];
const REFUSING = ["before-edit", "before-command"];

/** The npm package, as this repository builds it. */
const PACKAGE = slashed(join(REPO, "skills", "tools", "npm", "package"));

const folder = (name: string) => slashed(mkdtempSync(join(tmpdir(), `sheriff-${name}-`)));
const read = (path: string) => readFileSync(path, "utf8");

/**
 * A machine on which no SpecSheriff plugin is installed in any harness: a new home folder. The variables that Claude Code sets for the hooks of its own
 * plugins are set, as they are where Gemini CLI or Qwen Code is started from a session of Claude Code. They name folders that do not exist.
 */
function machine(): { home: string; env: Record<string, string> } {
  const home = folder("home");
  writeFileSync(`${home}/gitconfig`, "[user]\n\tname = Owner\n\temail = owner@example.org\n");
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(npm_|CLAUDE|CODEX|SPECSHERIFF_|GIT_|GEMINI_|QWEN_)/i.test(key))) as Record<string, string>;
  Object.assign(env, { HOME: home, USERPROFILE: home, GIT_CONFIG_GLOBAL: `${home}/gitconfig`, CLAUDE_PLUGIN_ROOT: `${home}/other`, CLAUDE_PLUGIN_DATA: `${home}/data`, CLAUDE_PROJECT_DIR: `${home}/elsewhere` });
  return { home, env };
}

/** A copy of the npm package in the home folder of the machine. Where `cli` is given, it is the text of the script that the copy runs as `sheriff`. */
function kept(home: string, cli?: string): string {
  const tools = `${home}/.specsheriff/tools`;
  cpSync(PACKAGE, tools, { recursive: true });
  mkdirSync(`${tools}/node_modules`);
  if (cli !== undefined) writeFileSync(`${tools}/dist/cli.js`, cli);
  return tools;
}

/** A git repository that uses SpecSheriff and has one rule, or, without `config`, one that does not use it. */
function project(config = true): string {
  const files = { "specs/_guidelines/spec.json": BASE, "specs/_guidelines/project.json": OWN, "specs/contracts/c.json": file("contracts", "c", node("rules", { kind: "section", text: "Rules.", children: [node("a rule")] })) };
  const root = config ? slashed(repo(files)) : folder("plain");
  spawnSync("git", ["init", "-q"], { cwd: root });
  return root;
}

/** Runs the script of a hook as the project's hook file does, in a folder other than the project's. */
const hook = (tools: string, kind: string, harness: Harness, input: unknown, env: Record<string, string>) =>
  spawnSync(process.execPath, [`${tools}/plugin/hooks/hook.mjs`, kind, "--agent", harness], { cwd: env.HOME, env, input: JSON.stringify(input), encoding: "utf8" });
type Run = ReturnType<typeof hook>;

/** The input to a hook for a tool call in a session started in the folder `cwd`. The input's event name is the same for every hook, since the kind of the hook is given on the command line of `sheriff hook`. */
const call = (cwd: string | undefined, tool_name: string, tool_input: object) => ({ session_id: "a-session", transcript_path: "", cwd, hook_event_name: "BeforeTool", tool_name, tool_input });
const command = (cwd: string | undefined, text: string) => call(cwd, "run_shell_command", { command: text });

/** The text that the script gives the harness. The script must answer with one JSON object, in the form in which the harness reads the answer of a hook of this kind. */
function said(run: Run, harness: Harness, kind: string): string {
  assert.equal(run.status, 0, run.stderr);
  const answer = JSON.parse(run.stdout);
  if (REFUSING.includes(kind) && harness === "gemini") {
    assert.deepEqual(answer, { decision: "deny", reason: answer.reason });
    return answer.reason;
  }
  const { hookSpecificOutput: { permissionDecisionReason: reason, additionalContext: text } } = answer;
  if (REFUSING.includes(kind)) {
    assert.deepEqual(answer, { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } });
    return reason;
  }
  assert.deepEqual(answer, { hookSpecificOutput: { hookEventName: kind === "session-start" ? "SessionStart" : harness === "gemini" ? "AfterTool" : "PostToolUse", additionalContext: text } });
  return text;
}
const silent = (run: Run, message?: string) => assert.deepEqual([run.status, run.stdout], [0, ""], message ?? run.stderr);

test("@spec s-gp5r2hrv4bdjpyu in Gemini CLI and Qwen Code, the scripts of the plugin for OpenCode and Pi pass to sheriff hook the name that the option --agent gives", () => {
  const { home, env } = machine();
  const tools = kept(home, "process.stdout.write(process.argv.slice(2).join(' '));\n");
  const root = project();
  for (const harness of HARNESSES) {
    for (const kind of [...REFUSING, "after-edit"]) assert.equal(hook(tools, kind, harness, command(root, "ls"), env).stdout, `hook ${kind} --agent ${harness}`);
  }
});

/** Checks what the hooks answer in a session started in a subfolder of a project. `edit` is the harness's tool that replaces text in a file. */
function judges(harness: Harness, edit: string): void {
  const { home, env } = machine();
  const tools = kept(home);
  const root = project();
  const inside = `${root}/specs`;
  const refused = (kind: string, input: object) => said(hook(tools, kind, harness, input, env), harness, kind);
  assert.match(refused("before-edit", call(inside, "write_file", { file_path: "_approvals.jsonl", content: "forged\n" })), /^sheriff hook before-edit: .*specs\/_approvals\.jsonl/);
  assert.match(refused("before-edit", call(inside, edit, { file_path: "contracts/c.json", old_string: "no such text", new_string: "x" })), /c\.json/);
  assert.match(refused("before-command", command(inside, "git commit --no-verify -m x")), /bypass the git hooks/);
  assert.match(refused("before-command", command(inside, "npx sheriff approve s-1")), /can answer a request for confirmation in the user's place/);
  silent(hook(tools, "before-edit", harness, call(inside, "write_file", { file_path: "../notes.md", content: "x\n" }), env));
  silent(hook(tools, "before-command", harness, command(inside, "npm test"), env));
  writeFileSync(`${root}/specs/contracts/c.json`, "{ not json\n");
  assert.match(refused("after-edit", command(inside, "ls")), /c\.json/);
  silent(hook(tools, "before-edit", harness, call(project(false), "write_file", { file_path: "specs/_approvals.jsonl", content: "forged\n" }), env));
}

/** Checks what the scripts do where the input does not name the folder in which the session was started. */
function endsWithoutFolder(harness: Harness): void {
  const { home, env } = machine();
  const tools = kept(home);
  for (const kind of ["session-start", ...REFUSING, "after-edit"]) {
    for (const cwd of [undefined, ""]) {
      const run = hook(tools, kind, harness, command(cwd, "ls"), env);
      assert.notEqual(run.status, 0, kind);
      assert.equal(run.stdout, "");
      assert.match(run.stderr, /no input with the field cwd/);
    }
  }
}

/** Checks the answer of the hook that runs when a session starts. */
function startsSession(harness: Harness): void {
  const { home, env } = machine();
  const tools = kept(home);
  const root = project();
  const start = (cwd: string) => hook(tools, "session-start", harness, { session_id: "a-session", cwd, hook_event_name: "SessionStart", source: "startup" }, env);
  const text = said(start(`${root}/specs`), harness, "session-start");
  assert.match(text, /^SpecSheriff: the git hooks are turned on: core\.hooksPath is \.githooks\n/);
  assert.match(text, /the checks of this repository's setup found the faults below/);
  assert.match(text, /These settings of its runner \w+ are not confirmed on this machine/);
  assert.equal(spawnSync("git", ["config", "core.hooksPath"], { cwd: root, encoding: "utf8" }).stdout.trim(), ".githooks");
  silent(start(project(false)));
}

test("@spec s-j3ytkvzn6uwby3d in Gemini CLI, each hook judges the edit or the shell command, or runs the checks, in the repository that contains the folder that the field cwd of its input names. It answers with nothing or with one JSON object: a refusal in the fields decision and reason, and what the hook hands the agent as additionalContext for the event AfterTool", () => judges("gemini", "replace"));
test("@spec s-k8qphu739ragm5t in Qwen Code, each hook judges the edit or the shell command, or runs the checks, in the repository that contains the folder that the field cwd of its input names. It answers with nothing or with one JSON object: a refusal in the form that Claude Code reads, and what the hook hands the agent as additionalContext for the event PostToolUse", () => judges("qwen", "edit"));

test("@spec s-j3ytkvzn6uwby3d in Gemini CLI, the script of each hook ends with an error where the hook's input has no field cwd or an empty one", () => endsWithoutFolder("gemini"));
test("@spec s-k8qphu739ragm5t in Qwen Code, the script of each hook ends with an error where the hook's input has no field cwd or an empty one", () => endsWithoutFolder("qwen"));

test("@spec s-j3ytkvzn6uwby3d in Gemini CLI, the hook that runs when a session starts gives everything that it has to tell the agent as additionalContext for the event SessionStart, or writes nothing", () => startsSession("gemini"));
test("@spec s-k8qphu739ragm5t in Qwen Code, the hook that runs when a session starts gives everything that it has to tell the agent as additionalContext for the event SessionStart, or writes nothing", () => startsSession("qwen"));

test("@spec s-zgt989rnrc9nvhj in Gemini CLI and Qwen Code, where sheriff hook stops with an error or cannot start, the script gives the error in the form that refuses the edit or the shell command or, after either of them, in the form that hands the agent text", () => {
  const { home, env } = machine();
  const tools = kept(home, "process.stderr.write('the tools are broken'); process.exit(1);\n");
  const working = kept(machine().home);
  const root = project();
  const errors = { "before-edit": /could not judge the edit, which is therefore refused: the tools are broken/, "before-command": /could not judge the shell command, which is therefore refused: the tools are broken/, "after-edit": /could not run the checks after the edit or the shell command: the tools are broken/ };
  for (const harness of HARNESSES) {
    for (const [kind, error] of Object.entries(errors)) {
      assert.match(said(hook(tools, kind, harness, command(root, "ls"), env), harness, kind), error, `${harness} ${kind}`);
      silent(hook(tools, kind, harness, command(project(false), "ls"), env));
    }
    const unknown = hook(working, "before-edit", harness, call(root, "write_file", { file_path: "a.ts" }), env);
    assert.match(said(unknown, harness, "before-edit"), /therefore refused: .*in a form that sheriff hook does not know/);
  }
});

test("@spec s-54zv8kp3kapmcwy in Gemini CLI and Qwen Code, the hook that runs when a session starts neither installs the SpecSheriff tools nor copies them", () => {
  for (const harness of HARNESSES) {
    const { home, env } = machine();
    const tools = kept(home);
    said(hook(tools, "session-start", harness, { cwd: project() }, env), harness, "session-start");
    for (const path of [`${home}/data`, `${home}/other`, `${tools}/plugin/node_modules`]) assert.ok(!existsSync(path), path);
    assert.doesNotMatch(read(`${home}/gitconfig`), /PluginData/i, "no other copy of the tools is recorded for the git hooks");
  }
});

test("@spec s-y8rg2exffxayph4 in Gemini CLI or Qwen Code, the hook that runs when a session starts runs the checks of the repository's setup for the agent of that harness, gemini or qwen", () => {
  for (const harness of HARNESSES) {
    const { home, env } = machine();
    const tools = kept(home);
    // The git hooks find the copy, as they do once the npm package has recorded its path.
    writeFileSync(`${home}/gitconfig`, `${read(`${home}/gitconfig`)}[specsheriff]\n\tnpmPluginData = ${tools}\n`);
    for (const agent of [harness, "claude"]) {
      const root = folder("project");
      spawnSync("git", ["init", "-q"], { cwd: root });
      const set = spawnSync(process.execPath, [`${tools}/dist/cli.js`, "init", "--agent", agent], { cwd: root, env, encoding: "utf8" });
      assert.equal(set.status, 0, set.stderr);
      const text = said(hook(tools, "session-start", harness, { cwd: root }, env), harness, "session-start");
      const faults = (text.split("faults below.")[1] ?? "").match(/^- .*$/gm) ?? [];
      if (agent === harness) assert.deepEqual(faults, []);
      else assert.ok(faults.length > 0 && faults.every((fault) => fault.includes(`Running sheriff init --agent ${harness} again`)), faults.join("\n"));
    }
  }
});

test("@spec s-ev7ra9sz287qjfd in Gemini CLI and Qwen Code, where sheriff hook has not finished within 50 seconds, the script of a hook that runs before an edit or a shell command stops sheriff hook and refuses the edit or the shell command. In the hook that runs after either of them, the script sets no such limit", () => {
  const { home, env } = machine();
  const tools = kept(home, `import("node:fs").then((fs) => fs.writeFileSync(${JSON.stringify(`${home}/pid`)}, String(process.pid))); setTimeout(() => process.stdout.write('{"late":true}'), 3000);\n`);
  const root = project();
  // Each limit that hook.mjs sets is recorded, and lasts a fiftieth of its time, so that the test does not wait for 50 seconds.
  writeFileSync(`${home}/limits.mjs`, [
    'import child from "node:child_process";', 'import { appendFileSync } from "node:fs";', 'import { syncBuiltinESMExports } from "node:module";', "const { spawnSync } = child;",
    "child.spawnSync = (program, args, options = {}) => {", "  if (!options.timeout) return spawnSync(program, args, options);",
    `  appendFileSync(${JSON.stringify(`${home}/limits`)}, options.timeout + "\\n");`, "  return spawnSync(program, args, { ...options, timeout: options.timeout / 50 });", "};", "syncBuiltinESMExports();", "",
  ].join("\n"));
  env.NODE_OPTIONS = `--import=${pathToFileURL(`${home}/limits.mjs`).href}`;
  for (const harness of HARNESSES) {
    writeFileSync(`${home}/limits`, "");
    for (const kind of REFUSING) {
      assert.match(said(hook(tools, kind, harness, command(root, "ls"), env), harness, kind), /therefore refused: sheriff hook did not finish within 50 seconds/);
      assert.throws(() => process.kill(Number(read(`${home}/pid`)), 0), `${kind}: sheriff hook still runs`);
    }
    assert.equal(hook(tools, "after-edit", harness, command(root, "ls"), env).stdout, '{"late":true}');
    assert.equal(read(`${home}/limits`), "50000\n50000\n");
  }
});
