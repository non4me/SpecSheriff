// The project's hook files for Gemini CLI and Qwen Code, as `sheriff init` writes them. Each hook is run as the harness runs it: by the command that is declared in the project's settings
// file, in the project's root folder, on a machine with a new home folder. In most tests, a stand-in takes the place of npx and of the hook's script in the copy of the SpecSheriff tools.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { init } from "../../src/init.ts";
import { slashed } from "../plugin.ts";
import { REPO } from "../repo.ts";

const PACKAGE = slashed(join(REPO, "skills", "tools", "npm", "package"));
const { version: TOOLS, engines } = JSON.parse(readFileSync(join(REPO, "skills", "tools", "package.json"), "utf8")) as { version: string; engines: { node: string } };
const HARNESSES = ["gemini", "qwen"] as const;
type Harness = (typeof HARNESSES)[number];
const KINDS = ["session-start", "before-edit", "before-command", "after-edit"] as const;
type Kind = (typeof KINDS)[number];
const HOOK_FILE = { gemini: ".gemini/specsheriff.mjs", qwen: ".qwen/specsheriff.mjs" };
const SETTINGS = { gemini: ".gemini/settings.json", qwen: ".qwen/settings.json" };
const ASKS = "\nTell the user why, and ask the user to start a new session once the problem is fixed.";

const folder = (name: string) => slashed(mkdtempSync(join(tmpdir(), `sheriff-${name}-`)));
const put = (path: string, text: string) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};

/** What the stand-in for a hook's script does: it answers with its arguments and its input. Where there is a file named `fails` beside it, it fails with the text of that file. */
const SCRIPT = `import { existsSync, readFileSync } from "node:fs";
const fails = new URL("fails", import.meta.url);
if (existsSync(fails)) {
  process.stderr.write(readFileSync(fails, "utf8"));
  process.exit(3);
}
process.stdout.write(JSON.stringify({ args: process.argv.slice(2), input: readFileSync(0, "utf8") }));
`;

/** What the stand-in for npx does: it notes its arguments and the folder it runs in, and then does what the file \`mode\` beside it says. */
const NPX = `import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
const beside = (name) => new URL(name, import.meta.url);
const args = process.argv.slice(2);
appendFileSync(beside("runs.jsonl"), JSON.stringify({ args, cwd: process.cwd() }) + "\\n");
const mode = readFileSync(beside("mode"), "utf8");
if (mode === "fail") {
  process.stderr.write("npm error 404 Not Found");
  process.exit(1);
}
if (mode === "hang") setInterval(() => appendFileSync(beside("alive"), "."), 50);
else {
  const tools = homedir() + "/.specsheriff/tools";
  mkdirSync(tools + "/plugin/hooks", { recursive: true });
  writeFileSync(tools + "/release", args.find((arg) => arg.startsWith("specsheriff@")).slice("specsheriff@".length) + " built\\n");
  writeFileSync(tools + "/plugin/hooks/hook.mjs", readFileSync(beside("script.mjs")));
}
`;

/** A machine with a new home folder, on which npx is a stand-in. `copy` is the version of the copy of the SpecSheriff tools in the home folder. If no version is given, there is no copy. */
function machine({ npx = "install", copy }: { npx?: "install" | "fail" | "hang"; copy?: string } = {}) {
  const home = folder("home");
  const bin = folder("bin");
  const windows = process.platform === "win32";
  put(`${bin}/npx${windows ? ".cmd" : ""}`, windows ? `@echo off\r\n"${process.execPath}" "${bin}/npx.mjs" %*\r\n` : `#!/bin/sh\nexec "${process.execPath}" "${bin}/npx.mjs" "$@"\n`);
  if (!windows) chmodSync(`${bin}/npx`, 0o755);
  put(`${bin}/npx.mjs`, NPX);
  put(`${bin}/mode`, npx);
  put(`${bin}/script.mjs`, SCRIPT);
  const tools = `${home}/.specsheriff/tools`;
  if (copy) {
    put(`${tools}/release`, `${copy} built\n`);
    put(`${tools}/plugin/hooks/hook.mjs`, SCRIPT);
  }
  const kept = Object.entries(process.env).filter(([key]) => key.toUpperCase() !== "PATH" && !/^(npm_|CLAUDE|SPECSHERIFF_|GIT_)/i.test(key));
  // The Node.js that runs the tests is the first one on the PATH.
  const env: NodeJS.ProcessEnv = { ...Object.fromEntries(kept), PATH: [bin, dirname(process.execPath), process.env.PATH].join(delimiter), HOME: home, USERPROFILE: home };
  const runs = (): Array<{ args: string[]; cwd: string }> => (existsSync(`${bin}/runs.jsonl`) ? readFileSync(`${bin}/runs.jsonl`, "utf8").trim().split("\n").map((line) => JSON.parse(line)) : []);
  return { home, bin, tools, env, runs };
}
type Machine = ReturnType<typeof machine>;

/** A repository that `sheriff init` has set up for the agent. */
function project(agent: Harness): string {
  const root = folder("project");
  spawnSync("git", ["init", "-q"], { cwd: root });
  init(root, agent);
  return root;
}

type Entry = { matcher?: string; hooks: Array<{ type: string; command: string; timeout: number; onFailure?: string }> };
const declared = (root: string, agent: Harness) => JSON.parse(readFileSync(`${root}/${SETTINGS[agent]}`, "utf8")).hooks as Record<string, Entry[]>;

/** Runs the hook of kind `kind` with the command that is declared for it in the project at `root`, through a shell, and returns what the hook answers. */
function hook(root: string, agent: Harness, kind: Kind, m: Machine, input = "{}") {
  const commands = Object.values(declared(root, agent)).flat().flatMap((entry) => entry.hooks.map((h) => h.command)).filter((command) => command.endsWith(` ${kind}`));
  assert.equal(commands.length, 1, `${agent} ${kind}`);
  const run = spawnSync(commands[0]!, { cwd: root, env: m.env, input, encoding: "utf8", shell: true });
  assert.equal(run.status, 0, run.stderr);
  return run.stdout;
}

/** The text that a hook gives instead of the answer of its script. The hook must answer in the form in which the harness reads a refusal of an edit or a shell command, or in which it reads text for the agent. */
function errorOf(answer: string, agent: Harness, kind: Kind): string {
  const given = JSON.parse(answer);
  const refuses = kind === "before-edit" || kind === "before-command";
  const text: string = given.reason ?? given.hookSpecificOutput.permissionDecisionReason ?? given.hookSpecificOutput.additionalContext;
  const events = { gemini: "AfterTool", qwen: "PostToolUse" };
  assert.deepEqual(given, !refuses ? { hookSpecificOutput: { hookEventName: kind === "session-start" ? "SessionStart" : events[agent], additionalContext: text } }
    : agent === "gemini" ? { decision: "deny", reason: text }
    : { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: text } });
  if (refuses) assert.match(text, /^SpecSheriff refuses this /);
  assert.ok(text.endsWith(ASKS), text);
  return text;
}

test("@spec s-587nhdwch2m86re sheriff init --agent gemini and sheriff init --agent qwen write the project's hook file, which names the version of the SpecSheriff tools that wrote it and the lowest version of Node.js on which they run, and declare it as each of the agent's hooks, keeping every other hook and every other key in the settings file", () => {
  const lowest = engines.node.replace(">=", "");
  for (const agent of HARNESSES) {
    const root = folder("project");
    spawnSync("git", ["init", "-q"], { cwd: root });
    const theirs = { matcher: "write_file", hooks: [{ type: "command", command: "echo theirs" }] };
    const [before, after] = agent === "gemini" ? ["BeforeTool", "AfterTool"] : ["PreToolUse", "PostToolUse"];
    put(`${root}/${SETTINGS[agent]}`, JSON.stringify({ theme: "Dark", hooks: { [before!]: [theirs], SessionEnd: [theirs] } }));
    init(root, agent);
    const text = readFileSync(`${root}/${HOOK_FILE[agent]}`, "utf8");
    assert.ok(text.includes(`\nconst TOOLS = "${TOOLS}";\n`) && text.includes(`\nconst NODE = "${lowest}";\n`), text.slice(0, 900));
    assert.doesNotMatch(text, /\/\/ include /);
    assert.equal(existsSync(`${root}/${HOOK_FILE[agent === "gemini" ? "qwen" : "gemini"]}`), false);
    const second = agent === "gemini" ? 1000 : 1;
    const entry = (kind: Kind, limit: number, matcher?: string): Entry =>
      ({ ...(matcher ? { matcher } : {}), hooks: [{ type: "command", command: `node ${HOOK_FILE[agent]} ${kind}`, timeout: limit * second, ...(agent === "qwen" && limit === 60 ? { onFailure: "block" } : {}) }] });
    const [edits, commands] = agent === "gemini" ? ["write_file|replace", "run_shell_command"] : ["write_file|edit", "run_shell_command|monitor"];
    assert.deepEqual(JSON.parse(readFileSync(`${root}/${SETTINGS[agent]}`, "utf8")), {
      theme: "Dark",
      hooks: {
        [before!]: [theirs, entry("before-edit", 60, `^(${edits})$`), entry("before-command", 60, `^(${commands})$`)],
        SessionEnd: [theirs],
        SessionStart: [entry("session-start", 600)],
        [after!]: [entry("after-edit", 600, `^(${edits}|${commands})$`)],
      },
    });
  }
});

test("@spec s-ev7ra9sz287qjfd sheriff init declares each of the agent's hooks to Gemini CLI and Qwen Code with a time limit of 60 seconds for the hooks that run before an edit or a shell command and of 600 seconds for the other hooks", () => {
  for (const agent of HARNESSES) {
    const hooks = Object.values(declared(project(agent), agent)).flat().flatMap((entry) => entry.hooks);
    // Gemini CLI reads a time limit in milliseconds, and Qwen Code in seconds.
    const limits = Object.fromEntries(hooks.map((h) => [h.command.split(" ").at(-1), h.timeout / (agent === "gemini" ? 1000 : 1)]));
    assert.deepEqual(limits, { "session-start": 600, "before-edit": 60, "before-command": 60, "after-edit": 600 }, agent);
  }
});

test("@spec s-587nhdwch2m86re where the version of the copy of the SpecSheriff tools is at least the one that the hook file names, the hook file installs nothing and runs the hook's script from the copy, passing the hook's input to the script and the script's answer to the harness", () => {
  for (const agent of HARNESSES) {
    const root = project(agent);
    for (const copy of [TOOLS, `${TOOLS.split(".")[0]}.100.0`]) {
      const m = machine({ copy, npx: "fail" });
      for (const kind of KINDS) assert.deepEqual(JSON.parse(hook(root, agent, kind, m, `{"of":"${kind}"}`)), { args: [kind, "--agent", agent], input: `{"of":"${kind}"}` });
      assert.deepEqual(m.runs(), []);
    }
  }
});

test("@spec s-587nhdwch2m86re where the copy of the SpecSheriff tools is missing or its version is lower than the one that the hook file names, the hook that runs when a session starts runs npx in the user's home directory to install the version that the hook file names, and then runs its script from the copy", () => {
  for (const agent of HARNESSES) {
    // The parts of a version are compared as numbers, so 1.9.0 is lower than 1.10.0.
    for (const [named, copy] of [[TOOLS, undefined], [TOOLS, "0.99.0"], ["1.10.0", "1.9.0"]] as const) {
      const root = project(agent);
      const file = `${root}/${HOOK_FILE[agent]}`;
      writeFileSync(file, readFileSync(file, "utf8").replace(/^const TOOLS = ".*"/m, `const TOOLS = "${named}"`));
      const m = machine({ copy });
      assert.deepEqual(JSON.parse(hook(root, agent, "session-start", m, '{"a":1}')), { args: ["session-start", "--agent", agent], input: '{"a":1}' });
      assert.deepEqual(m.runs().map(({ args, cwd }) => ({ args, cwd: realpathSync(cwd) })), [{ args: ["-y", "--fetch-retries=0", `specsheriff@${named}`, "install"], cwd: realpathSync(m.home) }]);
    }
  }
});

test("@spec s-587nhdwch2m86re where the copy of the SpecSheriff tools is missing or its version is too low, the hook file installs nothing before an edit, before a shell command or after either of them. Before an edit or a shell command, it refuses that edit or shell command. After either of them, it tells the agent that the checks could not run", () => {
  for (const agent of HARNESSES) {
    const root = project(agent);
    for (const copy of [undefined, "0.99.0"]) {
      const m = machine({ copy });
      for (const kind of ["before-edit", "before-command", "after-edit"] as const) {
        const text = errorOf(hook(root, agent, kind, m), agent, kind);
        assert.match(text, new RegExp(`this machine has no copy of the SpecSheriff tools of version ${TOOLS.replaceAll(".", "\\.")} or later in `), kind);
        assert.match(text, /SpecSheriff installs the copy when a session starts\n/, kind);
      }
      assert.deepEqual(m.runs(), []);
    }
  }
});

test("@spec s-587nhdwch2m86re where the version of Node.js that runs the hook file is lower than the one that the file names, the hook file installs nothing and runs no script, and its error states the lowest version of Node.js that the file names and gives the URL of the Node.js download page", () => {
  for (const agent of HARNESSES) {
    const root = project(agent);
    const file = `${root}/${HOOK_FILE[agent]}`;
    const text = readFileSync(file, "utf8");
    for (const copy of [undefined, TOOLS]) {
      writeFileSync(file, text.replace(/^const NODE = ".*"/m, 'const NODE = "99.11"'));
      const m = machine({ copy });
      for (const kind of KINDS) {
        const found = errorOf(hook(root, agent, kind, m), agent, kind);
        assert.ok(found.includes(`the SpecSheriff tools need Node.js 99.11 or later, and the version of the Node.js on the PATH is ${process.versions.node}. Node.js can be downloaded from https://nodejs.org/en/download\n`), found);
      }
      assert.deepEqual(m.runs(), []);
      writeFileSync(file, text.replace(/^const NODE = ".*"/m, `const NODE = "${process.versions.node}"`));
      if (copy) assert.deepEqual(JSON.parse(hook(root, agent, "before-edit", m)).args, ["before-edit", "--agent", agent], "the lowest version is enough");
    }
  }
});

test("@spec s-3pn9jcjwsuhs649 in Gemini CLI and Qwen Code, the project's hook file finds, when a session starts, that Node.js is too old and has the agent tell the user so", () => {
  for (const agent of HARNESSES) {
    const root = project(agent);
    const file = `${root}/${HOOK_FILE[agent]}`;
    writeFileSync(file, readFileSync(file, "utf8").replace(/^const NODE = ".*"/m, 'const NODE = "99.11"'));
    assert.match(errorOf(hook(root, agent, "session-start", machine({ copy: TOOLS })), agent, "session-start"), /need Node\.js 99\.11 or later.*\nTell the user why/);
  }
});

test("@spec s-587nhdwch2m86re where the installation fails, the hook file runs no script, even if the machine has a copy of the SpecSheriff tools with a lower version, and the hook that runs when a session starts gives the agent the installation's error. When the next session starts, the hook file tries the installation again", () => {
  for (const agent of HARNESSES) {
    for (const copy of [undefined, "0.99.0"]) {
      const root = project(agent);
      const m = machine({ npx: "fail", copy });
      assert.match(errorOf(hook(root, agent, "session-start", m), agent, "session-start"), /failed: "npx -y --fetch-retries=0 specsheriff@[\d.]+ install" failed: npm error 404 Not Found\n/);
      errorOf(hook(root, agent, "before-edit", m), agent, "before-edit");
      put(`${m.bin}/mode`, "install");
      assert.deepEqual(JSON.parse(hook(root, agent, "session-start", m)).args, ["session-start", "--agent", agent]);
      assert.deepEqual(JSON.parse(hook(root, agent, "before-edit", m)).args, ["before-edit", "--agent", agent]);
    }
  }
});

test("@spec s-587nhdwch2m86re the hook file gives the installation two minutes, as the project's plugin file for OpenCode or Pi does. If the installation has not finished by then, the hook file stops it and gives the agent an error that says so", async () => {
  for (const agent of HARNESSES) {
    const root = project(agent);
    const file = `${root}/${HOOK_FILE[agent]}`;
    const text = readFileSync(file, "utf8");
    // The test waits for two seconds in place of two minutes.
    assert.equal(text.split("install`, 120)").length, 2, agent);
    writeFileSync(file, text.replace("install`, 120)", "install`, 2)"));
    const m = machine({ npx: "hang" });
    assert.match(errorOf(hook(root, agent, "session-start", m), agent, "session-start"), /install" did not finish within 2 seconds\n/);
    const size = () => (existsSync(`${m.bin}/alive`) ? readFileSync(`${m.bin}/alive`).length : 0);
    let before = -1;
    for (let i = 0; i < 20 && before !== size(); i++) {
      before = size();
      await new Promise((done) => setTimeout(done, 500));
    }
    assert.ok(size() > 0, "the installation had started");
    assert.equal(size(), before, "the installation no longer runs");
  }
});

test("@spec s-587nhdwch2m86re where the hook's script cannot run or fails, the hook file gives the script's error: before an edit or a shell command as a refusal, and otherwise as text for the agent", () => {
  for (const agent of HARNESSES) {
    const root = project(agent);
    for (const missing of [false, true]) {
      const m = machine({ copy: TOOLS });
      put(`${m.tools}/plugin/hooks/fails`, "the copy is damaged\n");
      if (missing) rmSync(`${m.tools}/plugin/hooks/hook.mjs`);
      for (const kind of KINDS) assert.match(errorOf(hook(root, agent, kind, m), agent, kind), missing ? /failed: [\s\S]*Cannot find module/ : /failed: the copy is damaged\n/, kind);
    }
  }
});

test("@spec s-587nhdwch2m86re in a repository whose root contains no sheriff.config.json, the hook file does nothing", () => {
  for (const agent of HARNESSES) {
    const root = project(agent);
    rmSync(`${root}/sheriff.config.json`);
    for (const copy of [undefined, TOOLS]) {
      const m = machine({ copy });
      for (const kind of KINDS) assert.equal(hook(root, agent, kind, m), "", `${agent} ${kind}`);
      assert.deepEqual(m.runs(), []);
    }
  }
});

/**
 * A project that the npm package, as this repository builds it, has set up for `agent`, on a machine whose stand-in for npx runs that package.
 * `run` runs one of the project's hooks with the given input.
 */
function packaged(agent: Harness) {
  const m = machine();
  const root = folder("project");
  const env = { ...m.env, GIT_CONFIG_GLOBAL: `${m.home}/gitconfig` };
  put(`${m.home}/gitconfig`, "[user]\n\tname = Owner\n\temail = owner@example.org\n");
  put(`${m.bin}/npx.mjs`, `import { spawnSync } from "node:child_process";\nprocess.exitCode = spawnSync(process.execPath, [${JSON.stringify(`${PACKAGE}/dist/npm.js`)}, "install"], { stdio: "inherit" }).status;\n`);
  spawnSync("git", ["init", "-q"], { cwd: root, env });
  const added = spawnSync(process.execPath, [`${PACKAGE}/dist/npm.js`, "init", "--agent", agent], { cwd: root, env, encoding: "utf8" });
  assert.equal(added.status, 0, added.stderr);
  const run = (kind: Kind, input: object = {}) => hook(root, agent, kind, { ...m, env }, JSON.stringify({ cwd: root, ...input }));
  return { m, root, env, run };
}

test("@spec s-477gtdrkw34dzxw the agent's hooks that sheriff init writes into a project for Gemini CLI and Qwen Code turn the git hooks on when a session starts, refuse a forbidden edit and a shell command that would bypass the git hooks, and give the agent what the checks find after a shell command", () => {
  for (const agent of HARNESSES) {
    const { root, env, run } = packaged(agent);
    const git = (...args: string[]) => spawnSync("git", args, { cwd: root, env, encoding: "utf8" }).stdout.trim();
    const refusal = (answer: string) => {
      const { reason, hookSpecificOutput } = JSON.parse(answer);
      return reason ?? hookSpecificOutput.permissionDecisionReason;
    };
    git("config", "--unset", "core.hooksPath");
    run("session-start");
    assert.equal(git("config", "core.hooksPath"), ".githooks", agent);
    assert.match(refusal(run("before-edit", { tool_name: "write_file", tool_input: { file_path: `${root}/specs/_approvals.jsonl`, content: "forged\n" } })), /specs\/_approvals\.jsonl/, agent);
    const command = { tool_name: "run_shell_command", tool_input: { command: "git commit --no-verify -m x" } };
    assert.match(refusal(run("before-command", command)), /bypass the git hooks/, agent);
    put(`${root}/specs/broken.json`, "{ not json\n");
    assert.match(run("after-edit", { tool_name: "run_shell_command", tool_input: { command: "ls" }, tool_response: {} }), /broken\.json/, agent);
  }
});

test("@spec s-587nhdwch2m86re the command npx -y specsheriff@latest init --agent gemini or --agent qwen adds the hook file to a project. On a machine without a copy of the SpecSheriff tools, the hook that runs when a session starts then installs the npm package, and the hook that runs before an edit refuses an edit that forges an approval", () => {
  for (const agent of HARNESSES) {
    const { m, root, run } = packaged(agent);
    rmSync(m.tools, { recursive: true });
    const edit = (path: string) => ({ tool_name: "write_file", tool_input: { file_path: `${root}/${path}`, content: "forged\n" } });
    run("session-start");
    assert.ok(existsSync(`${m.tools}/release`), agent);
    const { reason, hookSpecificOutput } = JSON.parse(run("before-edit", edit("specs/_approvals.jsonl")));
    assert.match(reason ?? hookSpecificOutput.permissionDecisionReason, /specs\/_approvals\.jsonl/, agent);
    assert.equal(run("before-edit", edit("notes.txt")), "", agent);
  }
});
