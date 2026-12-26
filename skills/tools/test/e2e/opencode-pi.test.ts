// The scripts of the agent's hooks as OpenCode and Pi use them: in the folder plugin/hooks/ beside the SpecSheriff tools of the npm package `specsheriff`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BASE, file, node, OWN, repo } from "../fixture.ts";
import { PLUGIN, slashed } from "../plugin.ts";
import { REPO } from "../repo.ts";

const HARNESSES = ["opencode", "pi"] as const;

/** The npm package, as this repository builds it. */
const PACKAGE = slashed(join(REPO, "skills", "tools", "npm", "package"));

const folder = (name: string) => slashed(mkdtempSync(join(tmpdir(), `sheriff-${name}-`)));

/**
 * A machine on which no SpecSheriff plugin is installed in any harness: a new home folder. The variables that Claude Code sets for the hooks of its own
 * plugins are set, as they are where OpenCode or Pi is started from a session of Claude Code. They name folders that do not exist.
 */
function machine(): { home: string; env: Record<string, string> } {
  const home = folder("home");
  writeFileSync(`${home}/gitconfig`, "[user]\n\tname = Owner\n\temail = owner@example.org\n");
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(npm_|CLAUDE|CODEX|SPECSHERIFF_|GIT_|OPENCODE|PI_)/i.test(key))) as Record<string, string>;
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

/** Runs the script of a hook as the plugin's code does, in a folder other than the project's. */
const hook = (tools: string, kind: string, harness: string, input: unknown, env: Record<string, string>) =>
  spawnSync(process.execPath, [`${tools}/plugin/hooks/hook.mjs`, kind, "--agent", harness], { cwd: env.HOME, env, input: JSON.stringify(input), encoding: "utf8" });

/** The text that the script gives the plugin's code. The script must answer with one JSON object that has no field other than `text`. */
function said(run: ReturnType<typeof hook>): string {
  assert.equal(run.status, 0, run.stderr);
  const answer = JSON.parse(run.stdout);
  assert.deepEqual(Object.keys(answer), ["text"]);
  return answer.text;
}

const read = (path: string) => readFileSync(path, "utf8");

test("@spec s-gp5r2hrv4bdjpyu the plugin for OpenCode and Pi contains the same scripts of the agent's hooks as the plugin for Claude Code", () => {
  for (const name of ["hook.mjs", "harness.mjs", "session-start.mjs"]) assert.equal(read(`${PACKAGE}/plugin/hooks/${name}`), read(`${PLUGIN}/hooks/${name}`), name);
});

test("@spec s-gp5r2hrv4bdjpyu the scripts of the plugin for OpenCode and Pi pass to sheriff hook the name that the option --agent gives", () => {
  const { home, env } = machine();
  const tools = kept(home, "process.stdout.write(JSON.stringify({ text: process.argv.slice(2).join(' ') }));\n");
  const root = project();
  for (const harness of HARNESSES) {
    for (const kind of ["before-edit", "before-command", "after-edit"]) assert.equal(said(hook(tools, kind, harness, { cwd: root, tool: "bash", input: { command: "ls" } }, env)), `hook ${kind} --agent ${harness}`);
  }
});

test("@spec s-dj9er8zyus2p42z in OpenCode and Pi, each hook judges the edit or the shell command, or runs the checks, in the project that the field cwd of its input names, with the SpecSheriff tools of the copy of the npm package that contains the plugin, and answers with nothing or with one JSON object whose only field, text, contains what the agent is told", () => {
  for (const harness of HARNESSES) {
    const { home, env } = machine();
    const tools = kept(home);
    const root = project();
    const run = (kind: string, tool: string, input: object, cwd = `${root}/specs`) => hook(tools, kind, harness, { cwd, tool, input }, env);
    assert.match(said(run("before-edit", "write", { path: "_approvals.jsonl", content: "forged\n" })), /^sheriff hook before-edit: .*specs\/_approvals\.jsonl/);
    assert.match(said(run("before-command", "bash", { command: "git commit --no-verify -m x" })), /bypass the git hooks/);
    assert.match(said(run("before-command", "bash", { command: "npx sheriff approve s-1" })), /can answer a request for confirmation in the user's place\. Ask the user to run it themselves: npx sheriff approve s-1/);
    for (const [kind, tool, input] of [["before-edit", "write", { path: "../notes.md", content: "x\n" }], ["before-command", "bash", { command: "npm test" }]] as const) {
      const allowed = run(kind, tool, input);
      assert.deepEqual([allowed.status, allowed.stdout], [0, ""], allowed.stderr);
    }
    writeFileSync(`${root}/specs/contracts/c.json`, "{ not json\n");
    assert.match(said(run("after-edit", "bash", { command: "ls" })), /c\.json/);
    const plain = run("before-edit", "write", { path: "specs/_approvals.jsonl", content: "forged\n" }, project(false));
    assert.deepEqual([plain.status, plain.stdout], [0, ""], plain.stderr);
  }
});

test("@spec s-zgt989rnrc9nvhj in OpenCode and Pi, where sheriff hook stops with an error or cannot start, the script gives the error as the text of a refusal or, after an edit or a shell command, as the text for the agent", () => {
  const { home, env } = machine();
  const tools = kept(home, "process.stderr.write('the tools are broken'); process.exit(1);\n");
  const root = project();
  for (const harness of HARNESSES) {
    for (const [kind, error] of [["before-edit", /could not judge the edit, which is therefore refused: the tools are broken/], ["before-command", /could not judge the shell command, which is therefore refused: the tools are broken/], ["after-edit", /could not run the checks after the edit or the shell command: the tools are broken/]] as const) {
      assert.match(said(hook(tools, kind, harness, { cwd: root, tool: "bash", input: { command: "ls" } }, env)), error, `${harness} ${kind}`);
      const plain = hook(tools, kind, harness, { cwd: project(false), tool: "bash", input: { command: "ls" } }, env);
      assert.deepEqual([plain.status, plain.stdout], [0, ""], plain.stderr);
    }
  }
  const unknown = hook(kept(machine().home), "before-edit", "pi", { cwd: root, tool: "edit", input: { path: "a.ts" } }, env);
  assert.match(said(unknown), /therefore refused: .*in a form that sheriff hook does not know/, "arguments in a form that sheriff hook does not know");
});

test("@spec s-dj9er8zyus2p42z in OpenCode and Pi, the script of each hook ends with an error where the hook's input has no field cwd or an empty one", () => {
  const { home, env } = machine();
  const tools = kept(home);
  for (const harness of HARNESSES) {
    for (const kind of ["session-start", "before-edit", "before-command", "after-edit"]) {
      for (const cwd of [undefined, ""]) {
        const run = hook(tools, kind, harness, { cwd, tool: "bash", input: { command: "ls" } }, env);
        assert.notEqual(run.status, 0, `${harness} ${kind}`);
        assert.equal(run.stdout, "");
        assert.match(run.stderr, /without the field cwd|no input with the field cwd/);
      }
    }
  }
});

test("@spec s-dj9er8zyus2p42z in OpenCode and Pi, the hook that runs when a session starts takes only the field cwd as its input, and gives everything that it has to tell the agent as one JSON object with the field text, or writes nothing", () => {
  for (const harness of HARNESSES) {
    const { home, env } = machine();
    const tools = kept(home);
    const root = project();
    const text = said(hook(tools, "session-start", harness, { cwd: `${root}/specs` }, env));
    assert.match(text, /^SpecSheriff: the git hooks are turned on: core\.hooksPath is \.githooks\n/);
    assert.match(text, /the checks of this repository's setup found the faults below/);
    assert.match(text, /These settings of its runner \w+ are not confirmed on this machine/);
    assert.equal(spawnSync("git", ["config", "core.hooksPath"], { cwd: root, encoding: "utf8" }).stdout.trim(), ".githooks");
    const plain = hook(tools, "session-start", harness, { cwd: project(false) }, env);
    assert.deepEqual([plain.status, plain.stdout], [0, ""], plain.stderr);
  }
});

test("@spec s-54zv8kp3kapmcwy in OpenCode and Pi, the hook that runs when a session starts neither installs the SpecSheriff tools nor copies them, because the scripts run the tools of the copy of the npm package that contains the plugin", () => {
  for (const harness of HARNESSES) {
    const { home, env } = machine();
    const tools = kept(home);
    said(hook(tools, "session-start", harness, { cwd: project() }, env));
    for (const path of [`${home}/data`, `${home}/other`, `${tools}/plugin/node_modules`]) assert.ok(!existsSync(path), path);
    assert.doesNotMatch(read(`${home}/gitconfig`), /PluginData/i, "no other copy of the tools is recorded for the git hooks");
  }
});

test("@spec s-y8rg2exffxayph4 in OpenCode and Pi, the hook that runs when a session starts runs the checks of the repository's setup for the agent of that harness, opencode or pi", () => {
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
      const text = said(hook(tools, "session-start", harness, { cwd: root }, env));
      const faults = (text.split("faults below.")[1] ?? "").match(/^- .*$/gm) ?? [];
      if (agent === harness) assert.deepEqual(faults, []);
      else assert.ok(faults.length > 0 && faults.every((fault) => fault.includes(`Running sheriff init --agent ${harness} again`)), faults.join("\n"));
    }
  }
});
