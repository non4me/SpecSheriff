import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { pathToFileURL } from "node:url";
import { gitConfig, REPO } from "./repo.ts";

/** A path as Claude Code hands it to a hook, with forward slashes. */
export const slashed = (path: string) => path.replaceAll("\\", "/");

/**
 * The environment `env`, changed so that it describes a machine without Node.js whose `uname` prints `system`. The command
 * that installs Node.js must not depend on the machine that runs the test. So on the machine that `env` describes, the user's shell is bash,
 * the home directory is new and empty, and NVM_DIR is not set.
 */
export function withoutNode(env: NodeJS.ProcessEnv, system = "Linux"): NodeJS.ProcessEnv {
  const dir = slashed(mkdtempSync(join(tmpdir(), "sheriff-without-node-")));
  mkdirSync(`${dir}/bin`);
  mkdirSync(`${dir}/home`);
  writeFileSync(`${dir}/bin/uname`, `#!/bin/sh\necho ${system}\n`, { mode: 0o755 });
  const path = (env.PATH ?? "").split(delimiter).filter((d) => !existsSync(join(d, "node")) && !existsSync(join(d, "node.exe")));
  const rest = Object.fromEntries(Object.entries(env).filter(([key]) => !["PATH", "HOME", "SHELL", "NVM_DIR"].includes(key.toUpperCase())));
  return { ...rest, PATH: [`${dir}/bin`, ...path].join(delimiter), HOME: `${dir}/home`, SHELL: "/bin/bash" };
}

/** The plugin for Claude Code, as this repository builds it. */
export const PLUGIN = slashed(join(REPO, "skills", "claude-code"));

/** The plugin for Codex CLI, as this repository builds it. */
export const CODEX_PLUGIN = slashed(join(REPO, "skills", "codex"));

/** The folder of the SpecSheriff tools installed in the root of the plugin at `plugin`. */
export const toolsOf = (plugin: string) => `${plugin}/node_modules/specsheriff`;

/** The SpecSheriff tools that this repository's build installs in the root of the plugin for Claude Code. */
export const TOOLS = toolsOf(PLUGIN);

/** The SpecSheriff tools that this repository's build installs in the root of the plugin for Codex CLI. */
export const CODEX_TOOLS = toolsOf(CODEX_PLUGIN);

/** The tarball of the npm package `specsheriff`, as this repository's build packs it. */
export const ARCHIVE = slashed(join(REPO, "skills", "tools", "npm", "tarball", `specsheriff-${JSON.parse(readFileSync(join(REPO, "skills", "tools", "package.json"), "utf8")).version}.tgz`));

/** The paths of all files under `dir`, relative to it, except those that `without` matches. */
export const filesIn = (dir: string, without = /^$/): string[] =>
  readdirSync(dir, { recursive: true, encoding: "utf8" }).map(slashed).filter((path) => !without.test(path) && statSync(join(dir, path)).isFile()).sort();

/** This process's PATH preceded by a directory with stand-ins for the Claude Code CLI and the Codex CLI, so that the default runner does not depend on what the machine has. */
const withBothRunners = (() => {
  let dir = "";
  return () => {
    dir ||= runnersIn("claude", "codex");
    return [dir, process.env.PATH].join(delimiter);
  };
})();

const RUNNERS = ["claude", "codex", "agy", "gemini", "qwen"] as const;
type Runner = (typeof RUNNERS)[number];

/** A new directory with stand-ins for the CLIs of the reviewer's runners that `names` lists, laid out as npm lays out an installed CLI. */
function runnersIn(...names: Runner[]): string {
  const dir = mkdtempSync(join(tmpdir(), "sheriff-runners-"));
  for (const name of names) {
    writeFileSync(join(dir, name), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    if (process.platform === "win32") writeFileSync(join(dir, `${name}.cmd`), "@exit /b 1\r\n");
  }
  return dir;
}

/**
 * A separate plugins directory, as Claude Code keeps one, and the environment that points the git hooks at it, with a
 * global git configuration of its own, so that no key written by another test's session start points a git hook at a
 * different directory.
 */
export function plugins(): { dir: string; data: string; env: NodeJS.ProcessEnv } {
  const dir = slashed(mkdtempSync(join(tmpdir(), "sheriff-plugins-")));
  // A Codex home of its own, empty, so that no plugin for Codex CLI installed on the machine is found.
  const codex = slashed(mkdtempSync(join(tmpdir(), "sheriff-no-codex-")));
  // An empty folder for Claude Code's settings, separate from the user's own, so that the hooks read no option that the user set on this machine.
  const config = slashed(mkdtempSync(join(tmpdir(), "sheriff-claude-config-")));
  return {
    dir, data: `${dir}/data/specsheriff-specsheriff-marketplace`,
    env: { ...process.env, PATH: withBothRunners(), CLAUDE_CODE_PLUGIN_CACHE_DIR: dir, CLAUDE_CONFIG_DIR: config, CODEX_HOME: codex, GIT_CONFIG_GLOBAL: gitConfig() },
  };
}

/** The environment with SPECSHERIFF_GUIDELINES_REPO as the tests have last set it, or without it where they have unset it. */
export function current(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const { SPECSHERIFF_GUIDELINES_REPO: _, ...rest } = env;
  const repo = process.env.SPECSHERIFF_GUIDELINES_REPO;
  return repo ? { ...rest, SPECSHERIFF_GUIDELINES_REPO: repo } : rest;
}

/** The command that the plugin for Claude Code at `plugin` declares for its hook of kind `kind`. */
export function hookCommand(kind: string, plugin = PLUGIN): string {
  const { hooks } = JSON.parse(readFileSync(`${plugin}/hooks/hooks.json`, "utf8")) as { hooks: Record<string, Array<{ hooks: Array<{ command: string }> }>> };
  const commands = Object.values(hooks).flat().flatMap((entry) => entry.hooks.map((hook) => hook.command));
  const found = commands.filter((command) => command.includes(`hook.mjs" ${kind} `));
  if (found.length !== 1) throw new Error(`${found.length} commands declared for the hook ${kind}`);
  return found[0]!;
}

/** What a hook of the plugin for Claude Code hands the agent after an edit or a shell command, or "" where it hands nothing. */
export function handed(run: { stdout: string }): string {
  if (!run.stdout) return "";
  const answer = JSON.parse(run.stdout) as { decision: string; reason: string };
  if (answer.decision !== "block") throw new Error(`not what a hook hands the agent: ${run.stdout}`);
  return answer.reason;
}

/**
 * A PATH with a stand-in for Node.js at the front, which reports `version` as its version. The scripts that the stand-in runs see
 * that version too. Otherwise, the stand-in behaves like the Node.js that runs the tests.
 *
 * The version is changed by a module that is loaded with --import. Node.js loads that module after the modules named in
 * NODE_OPTIONS. One of those can be tsx, which registers itself with Node.js in a way that depends on the version that it sees. So
 * tsx must see the real version.
 */
export function pathWithNode(version: string): string {
  const fake = slashed(mkdtempSync(join(tmpdir(), "sheriff-node-")));
  writeFileSync(`${fake}/version.mjs`, `Object.defineProperty(process, "versions", { value: { ...process.versions, node: "${version}" } });\n`);
  writeFileSync(`${fake}/node`, `#!/bin/sh\nexec "${slashed(process.execPath)}" --import="${pathToFileURL(`${fake}/version.mjs`).href}" "$@"\n`, { mode: 0o755 });
  return [fake, process.env.PATH].join(delimiter);
}

/** Runs the hook of kind `kind` of the plugin for Claude Code at `plugin` as Claude Code does, in the project at `cwd`. */
export function pluginHook(kind: string, p: ReturnType<typeof plugins>, cwd: string, input = "", plugin = PLUGIN) {
  return spawnSync("sh", ["-c", hookCommand(kind, plugin)], {
    cwd, input, encoding: "utf8",
    env: { ...current(p.env), CLAUDE_PLUGIN_ROOT: plugin, CLAUDE_PLUGIN_DATA: p.data, CLAUDE_PROJECT_DIR: slashed(cwd) },
  });
}

/**
 * Runs the hook of kind `kind` of the plugin for Claude Code at `plugin` as Copilot does, in a session started in `project`.
 * The hook runs in the plugin's folder, with Copilot's variables alongside those of Claude Code. The plugin's data directory is `data`.
 */
export function copilotHook(kind: string, env: NodeJS.ProcessEnv, data: string, project: string, input = "", plugin = PLUGIN) {
  return spawnSync("sh", ["-c", hookCommand(kind, plugin)], {
    cwd: plugin, input, encoding: "utf8",
    env: {
      ...current(env), CLAUDE_PLUGIN_ROOT: plugin, CLAUDE_PLUGIN_DATA: data, CLAUDE_PROJECT_DIR: slashed(project),
      COPILOT_PLUGIN_ROOT: plugin, COPILOT_PLUGIN_DATA: data, COPILOT_PROJECT_DIR: slashed(project),
    },
  });
}

/** A hook that the plugin for Claude Code declares to Cursor or to Grok Build. */
export type DeclaredHook = { event: string; matcher?: string; command: string; timeout?: number; failClosed?: boolean };

/** The hooks that the plugin for Claude Code at `plugin` declares to `harness`, in the file that the plugin's manifest for that harness names. */
export function declaredHooks(harness: "cursor" | "grok", plugin = PLUGIN): DeclaredHook[] {
  const manifest = JSON.parse(readFileSync(`${plugin}/.${harness}-plugin/plugin.json`, "utf8")) as { hooks: string };
  const { hooks } = JSON.parse(readFileSync(join(plugin, manifest.hooks), "utf8")) as { hooks: Record<string, any[]> };
  // Cursor lists the hooks of an event directly. Grok Build groups them by matcher, as Claude Code does.
  return Object.entries(hooks).flatMap(([event, entries]) =>
    entries.flatMap(({ hooks: group, ...entry }) => (group ? group.map((hook: object) => ({ event, ...entry, ...hook })) : [{ event, ...entry }])));
}

/** The hook of kind `kind` among `declaredHooks`. */
export function declaredHook(harness: "cursor" | "grok", kind: string, plugin = PLUGIN): DeclaredHook {
  const found = declaredHooks(harness, plugin).filter(({ command }) => command.includes(`hook.mjs" ${kind};`));
  if (found.length !== 1) throw new Error(`${found.length} commands declared to ${harness} for the hook ${kind}`);
  return found[0]!;
}

/** The hooks that the plugin for Claude Code at `plugin` declares to Antigravity. */
export function antigravityHooks(plugin = PLUGIN): DeclaredHook[] {
  const { specsheriff } = JSON.parse(readFileSync(`${plugin}/hooks.json`, "utf8")) as { specsheriff: Record<string, any[]> };
  // Antigravity groups the hooks of a tool call by matcher, and lists those of the other events directly.
  return Object.entries(specsheriff).flatMap(([event, entries]) =>
    entries.flatMap(({ hooks: group, ...entry }) => (group ? group.map((hook: object) => ({ event, ...entry, ...hook })) : [{ event, ...entry }])));
}

/**
 * Runs the hook of kind `kind` of the plugin for Claude Code at `plugin` as Antigravity does: in the plugin's folder, with `cmd.exe` on Windows and
 * with `sh` on other systems. If `shell` is `sh`, the hook runs with `sh` on Windows too. Antigravity names the plugin's folder and its data directory in variables, and the project only in the input.
 */
export function antigravityHook(kind: string, env: NodeJS.ProcessEnv, data: string, input: string, plugin = PLUGIN, shell?: "sh") {
  const found = antigravityHooks(plugin).filter(({ command }) => command.includes(`hook.mjs ${kind} `));
  if (found.length !== 1) throw new Error(`${found.length} commands declared to Antigravity for the hook ${kind}`);
  const { command } = found[0]!;
  const { CLAUDE_PLUGIN_ROOT: _, CLAUDE_PLUGIN_DATA: __, ...rest } = { ...current(env), PLUGIN_ROOT: plugin, PLUGIN_DATA: data } as NodeJS.ProcessEnv;
  const options = { cwd: plugin, input, encoding: "utf8", env: rest } as const;
  if (!shell) return spawnSync(command, { ...options, shell: true });
  const [program, args] = inShell(shell, command);
  return spawnSync(program, args, options);
}

/** A shell that runs a hook's command: `sh`, or Windows PowerShell 5.1, which every Windows machine has. */
export type Shell = "sh" | "powershell";

/**
 * Runs the hook of kind `kind` of the plugin for Claude Code at `plugin` as `harness` does, in a session started in `project`:
 * - Cursor runs it in the plugin's folder, names the session's folder in a variable and gives the plugin no data directory;
 * - Grok Build runs it at the root of the git repository, and sets Cursor's variable for the plugin's root too.
 *
 * `more` holds further variables, such as those for Grok Build's data directory and session ID.
 */
export function harnessHook(harness: "cursor" | "grok", kind: string, env: NodeJS.ProcessEnv, project: string, input = "", plugin = PLUGIN, more: NodeJS.ProcessEnv = {}, shell: Shell = "sh") {
  const command = declaredHook(harness, kind, plugin).command.replace(/\$\{(CLAUDE|CURSOR|GROK)_PLUGIN_ROOT\}/g, plugin);
  const { CLAUDE_PLUGIN_DATA: _, ...rest } = current(env);
  const root = spawnSync("git", ["-C", project, "rev-parse", "--show-toplevel"], { encoding: "utf8" }).stdout.trim();
  const own = harness === "cursor"
    ? { CURSOR_PROJECT_DIR: project }
    : { GROK_PLUGIN_ROOT: plugin, GROK_PLUGIN_DATA: more.CLAUDE_PLUGIN_DATA };
  const [program, args] = inShell(shell, command);
  return spawnSync(program, args, {
    cwd: harness === "cursor" ? plugin : root, input, encoding: "utf8",
    env: { ...rest, CLAUDE_PLUGIN_ROOT: plugin, CLAUDE_PROJECT_DIR: slashed(project), CURSOR_PLUGIN_ROOT: plugin, ...own, ...more },
  });
}

/** The program and the arguments that run `command` in `shell`. The program is given by its full path, so that it starts even where the environment has no PATH on which to find it. */
export function inShell(shell: Shell, command: string): [string, string[]] {
  if (shell === "sh") return [shellPath(), ["-c", command]];
  return [join(process.env.SystemRoot!, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"), ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(command, "utf16le").toString("base64")]];
}

/** The full path to `sh`: on Windows, the one that is installed with git. That `sh` puts the commands installed with git, such as sed, on its own PATH. */
export function shellPath(): string {
  if (process.platform !== "win32") return "/bin/sh";
  return join(spawnSync("git", ["--exec-path"], { encoding: "utf8" }).stdout.trim(), "..", "..", "..", "bin", "sh.exe");
}

/**
 * A copy of the plugin `from`, as this repository builds it, in a separate directory. Unless `installed` is true, the copy is as a marketplace
 * delivers the plugin: it holds neither the SpecSheriff tools in node_modules/ nor, in the plugin for Codex CLI, the copy of them in tools/.
 */
export function pluginCopy(from = PLUGIN, installed = false): string {
  const dir = slashed(join(mkdtempSync(join(tmpdir(), "sheriff-plugin-")), "plugin"));
  cpSync(from, dir, { recursive: true, filter: (path) => installed || ![`${from}/node_modules`, `${from}/tools`].includes(slashed(path)) });
  return dir;
}

/**
 * A directory that contains a fake npm, to be put first on a test's PATH. `npm --version` prints a version. `npm ci` copies
 * node_modules/ from the plugin for Claude Code, as this repository builds it, into its working directory. Where `fails` is
 * given, `npm ci` instead writes part of node_modules/, prints `fails` and exits with 1. Where `held` is true, `npm ci` does
 * nothing until the test calls `release`. `calls` lists each call with its arguments and its working directory.
 */
export function fakeNpm(fails?: string, held = false): { dir: string; calls: () => Array<{ args: string; cwd: string }>; release: () => void } {
  const dir = slashed(mkdtempSync(join(tmpdir(), "sheriff-npm-")));
  const log = `${dir}/calls.jsonl`;
  writeFileSync(`${dir}/npm.mjs`, [
    'import { appendFileSync, cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";',
    `appendFileSync(${JSON.stringify(log)}, JSON.stringify({ args: process.argv.slice(2).join(" "), cwd: process.cwd().replaceAll("\\\\", "/") }) + "\\n");`,
    'if (process.argv[2] === "--version") { console.log("10.9.0"); process.exit(0); }',
    // A test that fails never calls `release`, so npm waits for no longer than two minutes.
    held ? `for (const end = Date.now() + 120_000; !existsSync(${JSON.stringify(`${dir}/released`)}) && Date.now() < end; ) await new Promise((next) => setTimeout(next, 20));` : "",
    fails === undefined
      ? `cpSync(${JSON.stringify(`${PLUGIN}/node_modules`)}, "node_modules", { recursive: true });`
      : `mkdirSync("node_modules/specsheriff", { recursive: true }); writeFileSync("node_modules/specsheriff/package.json", "{}"); console.error(${JSON.stringify(fails)}); process.exit(1);`,
    "",
  ].join("\n"));
  writeFileSync(`${dir}/npm`, `#!/bin/sh\nexec "${slashed(process.execPath)}" "${dir}/npm.mjs" "$@"\n`, { mode: 0o755 });
  writeFileSync(`${dir}/npm.cmd`, `@"${process.execPath}" "${dir}/npm.mjs" %*\r\n`);
  const calls = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : []);
  return { dir, calls, release: () => writeFileSync(`${dir}/released`, "") };
}

/**
 * A PATH on which Node.js can be found and no program in `names` can. It is the test's PATH without any directory that contains one of
 * those programs, preceded by a directory whose `node` runs this test's Node.js.
 */
function pathWithout(...names: string[]): string {
  const dir = slashed(mkdtempSync(join(tmpdir(), "sheriff-path-")));
  writeFileSync(`${dir}/node`, `#!/bin/sh\nexec "${slashed(process.execPath)}" "$@"\n`, { mode: 0o755 });
  const files = names.flatMap((name) => [name, `${name}.cmd`, `${name}.exe`]);
  const rest = (process.env.PATH ?? "").split(delimiter).filter((d) => !files.some((name) => existsSync(join(d, name))));
  return [dir, ...rest].join(delimiter);
}

/** A PATH on which npm is missing and Node.js can be found. */
export const pathWithoutNpm = () => pathWithout("npm");

/** A PATH on which Node.js can be found and, of the CLIs of the reviewer's runners, only those in `installed`. */
export function pathWithRunners(...installed: Runner[]): string {
  return [runnersIn(...installed), pathWithout(...RUNNERS)].join(delimiter);
}

/** Where Codex keeps the installed version of the plugin for Codex CLI, in the Codex home `home`. */
export const codexCache = (home: string) => `${home}/plugins/cache/specsheriff-marketplace/specsheriff`;

/** A Codex home of its own and the environment naming it, its cache holding the plugin for Codex CLI as this repository builds it where `installed`. */
export function codexHome(installed = true): { home: string; env: NodeJS.ProcessEnv } {
  const home = slashed(mkdtempSync(join(tmpdir(), "sheriff-codex-")));
  if (installed) {
    mkdirSync(codexCache(home), { recursive: true });
    symlinkSync(CODEX_PLUGIN, `${codexCache(home)}/0.0.0`, "junction");
  }
  // A plugins directory of Claude Code of its own, empty, so that no copy the plugin for Claude Code keeps on the machine is found.
  const claude = slashed(mkdtempSync(join(tmpdir(), "sheriff-no-claude-")));
  return { home, env: { ...process.env, PATH: withBothRunners(), CODEX_HOME: home, CLAUDE_CODE_PLUGIN_CACHE_DIR: claude, GIT_CONFIG_GLOBAL: gitConfig() } };
}

/** The names under which a matcher in Codex's hooks matches a tool that Codex names in a hook's input: `apply_patch` as `Edit` or `Write`. */
const MATCHED_AS: Record<string, string[]> = { apply_patch: ["apply_patch", "Edit", "Write"] };

/**
 * Runs the agent's hook for Codex that `event` names in the project's `.codex/hooks.json`, as Codex runs a hook's command. Where
 * the input names a tool, the hook that runs is the one whose matcher matches that tool.
 */
export function codexHook(event: string, codex: ReturnType<typeof codexHome>, cwd: string, input = "") {
  const { hooks } = JSON.parse(readFileSync(join(cwd, ".codex", "hooks.json"), "utf8"));
  let tool: string | undefined;
  try {
    tool = JSON.parse(input).tool_name;
  } catch {}
  const matches = (matcher?: string) => !matcher || !tool || (MATCHED_AS[tool] ?? [tool]).some((name) => new RegExp(`^(${matcher})$`).test(name));
  const ours = (hooks?.[event] ?? [])
    .filter((e: { matcher?: string }) => matches(e.matcher))
    .flatMap((e: { hooks: Array<{ command: string }> }) => e.hooks.map((h) => h.command))
    .filter((c: string) => c.includes("specsheriff"));
  if (ours.length !== 1) throw new Error(`${event}: ${ours.length} hooks of SpecSheriff`);
  return spawnSync("sh", ["-c", ours[0]], { cwd, input, encoding: "utf8", env: codex.env });
}

/** Lists each node in the parsed data of a file of the specification, including a node in a cell of a TableRule, and records whether the node is in such a cell. */
export function nodesIn(data: unknown, inCell = false): Array<{ node: Record<string, unknown>; inCell: boolean }> {
  if (Array.isArray(data)) return data.flatMap((value) => nodesIn(value, inCell));
  if (!data || typeof data !== "object") return [];
  const object = data as Record<string, unknown>;
  const own = typeof object.sid === "string" ? [{ node: object, inCell }] : [];
  return [...own, ...Object.entries(object).flatMap(([key, value]) => nodesIn(value, inCell || key === "cells"))];
}

/**
 * Returns the text of a file of the specification as the SpecSheriff tools contain it, in the format of the files under specs/. The `meta` of each node
 * contains only `readBefore`, and a node without `readBefore` has no `meta`.
 */
export function inTools(text: string): string {
  const data = JSON.parse(text);
  for (const { node } of nodesIn(data)) {
    const { readBefore } = (node.meta ?? {}) as { readBefore?: string[] };
    if (readBefore) node.meta = { readBefore };
    else delete node.meta;
  }
  return JSON.stringify(data, null, 2) + "\n";
}

/**
 * Asserts that the SpecSheriff plugin at `plugin` contains the following:
 * - in the folder `guidelines/`, the wording of every node of the SpecSheriff guidelines, of their extensions and of the appendix of the tools;
 * - a file `agent` that names `runner`;
 * - a script `hooks/check-node.sh` that prints a command that installs Node.js.
 */
export function assertHeldIn(plugin: string, runner: string): void {
  const nodes = (dir: string) => filesIn(dir, /(?<!\.json)$/).flatMap((path) => nodesIn(JSON.parse(readFileSync(join(dir, path), "utf8"))).map(({ node }) => node));
  const held = new Map(nodes(`${plugin}/guidelines`).map((node) => [node.sid, node]));
  const guidelines = join(REPO, "specs", "_guidelines");
  const extensions = readdirSync(join(guidelines, "extensions"));
  assert.ok(extensions.length > 0);
  for (const name of ["spec.json", "tools.json", ...extensions.map((extension) => `extensions/${extension}`)]) {
    for (const { node } of nodesIn(JSON.parse(readFileSync(join(guidelines, name), "utf8")))) {
      for (const field of ["title", "text", "reason"]) assert.equal(held.get(node.sid)?.[field], node[field], `${plugin}: ${field} of ${node.sid} in ${name}`);
    }
  }
  assert.equal(readFileSync(`${plugin}/agent`, "utf8"), `${runner}\n`);
  const printed = spawnSync("sh", [`${plugin}/hooks/check-node.sh`], { encoding: "utf8", env: withoutNode(process.env) }).stdout;
  assert.match(printed, /^mkdir -p .* && nvm install --lts$/m, plugin);
}
