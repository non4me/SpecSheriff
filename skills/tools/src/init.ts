import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { AGENTS, initAgain, isAgent, type Agent } from "./agents.ts";
import { isUnionLine } from "./approvals.ts";
import { loadConfig } from "./config.ts";
import { git } from "./diff.ts";
import { removeBlock, writeBlock } from "./instructions-block.ts";
import { specificationOwners, testsRunRule } from "./model.ts";
import { hasHookFile, hasPluginFiles, HOOK_FILES, PLUGIN_FOLDERS, removePluginFiles, writePluginFiles, type HookFileAgent, type PluginFileAgent } from "./plugin-files.ts";
import { newSid } from "./reindex.ts";
import { append } from "./settings.ts";
import { removeSkillFiles, writeSkillFiles } from "./skill-files.ts";
import { canonical, loadSpecification } from "./spec-files.ts";
import { writtenVersion } from "./schema.ts";

export interface InitReport {
  written: string[];
  /** What init replaced: the git hooks, the declarations in an agent's settings, the plugin files and the hook files that an earlier release of sheriff init wrote, and the skill files whose text differed from what init writes. */
  replaced: string[];
  /** The files, and the declarations in an agent's settings, that differ from what init would write and that init left as they are. */
  left: string[];
  notes: string[];
}

export interface RemoveReport {
  removed: string[];
  /** What differs from what sheriff init writes, and the specification, left as they are. */
  left: string[];
  notes: string[];
}

const ASSETS = new URL("../assets/", import.meta.url);
const HOOKS = ["pre-commit", "commit-msg", "pre-push"];

/** Every git hook init writes: the lookup of the tools a plugin keeps on the machine and a call to the script for that hook. */
const HOOK = readFileSync(new URL("githook", ASSETS), "utf8");

/**
 * The texts of one kind that earlier releases of sheriff init wrote, each kept in the assets folder as
 * `earlier/<kind>-<the release that first wrote it>`. The assets folder defaults to the SpecSheriff tools' own assets folder.
 */
function earlier(kind: string, assets: URL = ASSETS): string[] {
  const dir = new URL("earlier/", assets);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.startsWith(`${kind}-`)).map((f) => readFileSync(new URL(f, dir), "utf8"));
}
const lf = (text: string) => text.replaceAll("\r\n", "\n");
/** Whether a text is one an earlier release wrote, line endings aside. */
const writtenBefore = (kind: string, text: string, assets: URL = ASSETS) => earlier(kind, assets).some((e) => lf(e) === lf(text));

/** What a project declares to Claude Code: the marketplace, read from the branch release, and the plugin. */
const DECLARED: Record<string, Record<string, unknown>> = {
  extraKnownMarketplaces: {
    "specsheriff-marketplace": { source: { source: "github", repo: "non4me/SpecSheriff", ref: "release" }, autoUpdate: true },
  },
  enabledPlugins: { "specsheriff@specsheriff-marketplace": true },
};

/**
 * The command of each of the agent's hooks for Codex. It looks for the plugin for Codex CLI in Codex's cache and calls
 * the plugin's script for the hook. Where there is no plugin, it does nothing. Codex passes the whole command to a
 * shell, so the command is a single invocation of sh, whatever shell Codex runs it with. The lookup reads the manifest of each copy of
 * the plugin under every marketplace in that cache. awk then takes the copy whose manifest gives the highest version,
 * comparing the three numbers of each version.
 */
const codexCommand = (script: string) =>
  "sh -c 'h=${CODEX_HOME:-$HOME/.codex}; case $h in *\\\\*) h=$(printf %s \"$h\" | tr \"\\\\\\\\\" /) ;; esac; " +
  String.raw`p=$(awk -F\" "{ for (i = 2; i + 2 <= NF; i++) if (!(FILENAME in s) && \$i == \"version\" && \$(i + 1) ~ /^[ \t]*:[ \t]*\$/) ` +
  String.raw`{ s[FILENAME]; split(\$(i + 2), v, \".\"); k = sprintf(\"%09d%09d%09d\", v[1], v[2], v[3]); if (k > m) { m = k; f = FILENAME } } } ` +
  String.raw`END { sub(\"[.]codex-plugin/plugin[.]json\$\", \"\", f); print f }" "$h"/plugins/cache/*/specsheriff/*/.codex-plugin/plugin.json 2>/dev/null); ` +
  `if [ -n "$p" ] && [ -f "\${p}hooks/${script}" ]; then exec sh "\${p}hooks/${script}"; fi'`;

/** An entry in the list of hooks that a harness's settings file holds for an event. */
interface HookEntry {
  matcher?: string;
  hooks: Array<{ type: string; command: string; timeout?: number; onFailure?: string }>;
}
/** The agents whose hooks sheriff init declares in a settings file of the project. */
type HookAgent = "codex" | HookFileAgent;
interface Declared {
  /** The settings file. */
  path: string;
  /** The entries that sheriff init writes, each with the event for which it is declared and the part of its command that names the hook that it runs. */
  entries: Array<{ event: string; runs: string; entry: HookEntry }>;
  /** Whether an entry runs one of SpecSheriff's hooks, as every entry that sheriff init writes does. */
  ours(entry: unknown): boolean;
}

const codexEntry = (event: string, script: string, matcher?: string) => ({ event, runs: script, entry: { ...(matcher ? { matcher } : {}), hooks: [{ type: "command", command: codexCommand(script) }] } });

/** The time limits of the agent's hooks, in seconds (s-ev7ra9sz287qjfd). */
const LIMITS = { before: 60, other: 600 };

/**
 * The declarations of the agent's hooks for Gemini CLI or Qwen Code (s-587nhdwch2m86re). `edits` and `commands` are the harness's tools that edit a file and
 * those that run a shell command, `second` is the length of one second in the unit in which the harness reads a time limit, and `before` is what else the harness needs to
 * be told about a hook that runs before an edit or a shell command.
 */
function hookFileDeclared(agent: HookFileAgent, events: { before: string; after: string }, edits: string[], commands: string[], second: number, before: object = {}): Declared {
  const file = HOOK_FILES[agent];
  // Each harness looks for the matcher, a regular expression, anywhere in a tool's name.
  const entry = (event: string, kind: string, limit: number, tools?: string[], more: object = {}) =>
    ({ event, runs: kind, entry: { ...(tools ? { matcher: `^(${tools.join("|")})$` } : {}), hooks: [{ type: "command", command: `node ${file} ${kind}`, timeout: limit * second, ...more }] } });
  return {
    path: `.${agent}/settings.json`,
    entries: [
      entry("SessionStart", "session-start", LIMITS.other),
      entry(events.before, "before-edit", LIMITS.before, edits, before),
      entry(events.before, "before-command", LIMITS.before, commands, before),
      entry(events.after, "after-edit", LIMITS.other, [...edits, ...commands]),
    ],
    ours: (e) => JSON.stringify(e).includes(file),
  };
}

const DECLARED_HOOKS: Record<HookAgent, Declared> = {
  codex: {
    path: ".codex/hooks.json",
    entries: [
      codexEntry("SessionStart", "session-start.sh"),
      codexEntry("PreToolUse", "guard.sh", "Edit|Write"),
      codexEntry("PreToolUse", "before-command.sh", "Bash"),
      codexEntry("PostToolUse", "after-edit.sh", "Edit|Write|Bash"),
    ],
    // An entry for Codex names the plugin's directory in Codex's cache, under one marketplace or under any of them.
    ours: (entry) => /plugins\/cache\/[^/"]+\/specsheriff\//.test(JSON.stringify(entry)),
  },
  gemini: hookFileDeclared("gemini", { before: "BeforeTool", after: "AfterTool" }, ["write_file", "replace"], ["run_shell_command"], 1000),
  // Without onFailure, Qwen Code lets an edit or a shell command through where the hook fails or exceeds its time limit.
  qwen: hookFileDeclared("qwen", { before: "PreToolUse", after: "PostToolUse" }, ["write_file", "edit"], ["run_shell_command", "monitor"], 1, { onFailure: "block" }),
};
const HOOK_AGENTS = Object.keys(DECLARED_HOOKS) as HookAgent[];
const eventsOf = (agent: HookAgent) => [...new Set(DECLARED_HOOKS[agent].entries.map(({ event }) => event))];
/** The entries that sheriff init writes for the event into the agent's settings file. */
const entriesOf = (agent: HookAgent, event: string) => DECLARED_HOOKS[agent].entries.filter((e) => e.event === event).map(({ entry }) => entry);
const sameEntry = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** The entries among `entries` that the project changed and that run the same SpecSheriff hook as `ours`, an entry that sheriff init writes. */
const changedFrom = (agent: HookAgent, ours: HookEntry, entries: unknown[]) => {
  const { runs } = DECLARED_HOOKS[agent].entries.find(({ entry }) => entry === ours)!;
  return entries.filter((e) => DECLARED_HOOKS[agent].ours(e) && !sameEntry(e, ours) && JSON.stringify(e).includes(runs));
};
/** Whether an entry in the agent's settings file is one an earlier release of sheriff init wrote for the event. */
const entryBefore = (agent: HookAgent, event: string, entry: unknown, assets: URL = ASSETS) => writtenBefore(`${agent}-${event}`, JSON.stringify(entry), assets);
/** How sheriff init and sheriff remove name a declaration in `.claude/settings.json`: by its name and the key that holds it. */
const claudeDeclaration = (key: string, name: string) => `the declaration "${name}" under ${key} in .claude/settings.json`;
/** How sheriff init and sheriff remove name an entry in the agent's settings file: by its event and its matcher. The matcher names the agent's tools for which the harness runs the entry. */
const hookName = (agent: HookAgent, event: string, entry: unknown) => {
  const matcher = (entry as { matcher?: unknown } | null)?.matcher;
  return `the ${event} hook${typeof matcher === "string" ? ` for ${matcher}` : ""} in ${DECLARED_HOOKS[agent].path}`;
};

/** Reads a JSON file of settings: its object, none where it is missing, or null where it is not JSON, noted. */
function readSettings(root: string, path: string, notes: string[], left: string[]): Record<string, any> | null {
  const full = join(root, path);
  if (!existsSync(full)) return {};
  try {
    return JSON.parse(readFileSync(full, "utf8"));
  } catch {
    left.push(path);
    notes.push(`${path} is not JSON: left as it is`);
    return null;
  }
}
const writeSettings = (root: string, path: string, settings: object) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), JSON.stringify(settings, null, 2) + "\n");
};

const ATTRIBUTES = ".gitattributes";

/** The command that installs the plugin for Claude Code in Antigravity. A project cannot declare the plugin to Antigravity for every clone. */
const ANTIGRAVITY_INSTALL = "agy plugin install https://github.com/non4me/SpecSheriff/tree/release/skills/claude-code";

/** What sheriff init tells the user of a harness that loads the project's plugin file or runs its hook file only under some conditions. */
const CONDITIONS: Partial<Record<Agent, string>> = {
  pi: "Pi loads the SpecSheriff plugin only where both of these conditions hold: you have trusted the project in Pi, and you start Pi in the project's root folder",
  gemini: "Gemini CLI runs SpecSheriff's hooks only where both of these conditions hold: you have trusted the project's root folder in Gemini CLI, and you start Gemini CLI in that folder",
  qwen: "Qwen Code runs SpecSheriff's hooks only where both of these conditions hold: you have trusted the project's root folder in Qwen Code or approved the hooks there, and you start Qwen Code in that folder. An approval of the hooks holds only until their declaration in .qwen/settings.json changes",
};

/**
 * Sets a repository up for the SpecSheriff tools and for the agent passed as `agent`. It replaces a hook, a
 * declaration or a plugin file that an earlier release of sheriff init wrote. It replaces no other file that differs from what it would
 * write. The texts that earlier releases wrote are read from the subfolder `earlier/` of the folder passed as `assets`.
 * By default, that folder is the SpecSheriff tools' own assets folder.
 */
export function init(root: string, agent: string = "claude", assets: URL = ASSETS): InitReport {
  if (!isAgent(agent)) throw new Error(`sheriff init sets a repository up for the agent ${AGENTS.slice(0, -1).join(", ")} or ${AGENTS.at(-1)}, not ${agent}`);
  const report: InitReport = { written: [], replaced: [], left: [], notes: [] };
  const write = (path: string, text: string, executable = false, kind?: string) => {
    const full = join(root, path);
    if (existsSync(full)) {
      const held = readFileSync(full, "utf8");
      if (lf(held) === lf(text)) return;
      if (!kind || !writtenBefore(kind, held, assets)) return void report.left.push(path);
      report.replaced.push(path);
    } else report.written.push(path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, text);
    if (executable) chmodSync(full, 0o755);
  };
  for (const hook of HOOKS) write(`.githooks/${hook}`, HOOK, true, "githook");

  // A hook's mode reaches the clones only through git's index, which on Windows takes no mode from the
  // file: each hook holding what init writes is staged executable where the index does not hold it so.
  for (const hook of HOOKS) {
    const path = `.githooks/${hook}`;
    if (lf(readFileSync(join(root, path), "utf8")) !== lf(HOOK)) continue;
    if (git(root, "ls-files", "-s", "--", path).out.startsWith("100755 ")) continue;
    if (git(root, "add", "--chmod=+x", "--", path).ok) report.notes.push(`staged executable: ${path}`);
    else report.notes.push(`${path} is not staged executable: git add --chmod=+x ${path} once git can stage it`);
  }

  if (agent === "claude") declareToClaude(root, report, assets);
  else if (agent === "codex") declareHooks(root, agent, report, assets);
  else if (hasPluginFiles(agent)) writePluginFiles(root, agent, report, assets);
  else if (hasHookFile(agent)) {
    writePluginFiles(root, agent, report, assets);
    declareHooks(root, agent, report, assets);
    writeSkillFiles(root, agent, report, assets);
  }
  else report.notes.push(`each user has to install the plugin for Claude Code in Antigravity, since a project cannot declare it there: ${ANTIGRAVITY_INSTALL}`);
  if (CONDITIONS[agent]) report.notes.push(CONDITIONS[agent]);
  writeBlock(root, agent, report, assets);

  // Taking up the method moves where git looks for hooks, so a hook the repository ran before stops running: each is
  // named, with where to move it to keep it running (s-n4m5zvh96yb299p).
  const hooksPath = git(root, "config", "core.hooksPath").out.trim();
  if (hooksPath !== ".githooks") {
    // Where git looked: core.hooksPath, absolute or from the root, else the hooks of the repository's git directory,
    // which a linked worktree shares with the clone it was added to.
    const dir = (hooksPath || git(root, "rev-parse", "--git-path", "hooks").out.trim() || ".git/hooks").replaceAll("\\", "/");
    const full = isAbsolute(dir) ? dir : join(root, dir);
    if (existsSync(full)) {
      for (const name of readdirSync(full).filter((n) => !n.endsWith(".sample")).sort()) {
        report.notes.push(`${dir}/${name} no longer runs, since the git hooks now run from .githooks; move it into .githooks/${name}.d/ to keep it running`);
      }
    }
  }
  if (git(root, "config", "core.hooksPath").out.trim() !== ".githooks") {
    if (git(root, "config", "core.hooksPath", ".githooks").ok) report.notes.push("the git hooks are turned on: core.hooksPath is .githooks");
    else report.notes.push("not a git repository: turn the hooks on with git config core.hooksPath .githooks");
  }

  if (!existsSync(join(root, "sheriff.config.json"))) write("sheriff.config.json", JSON.stringify({ code: [], tests: [] }, null, 2) + "\n");
  const lacks = settingsNote(root);
  if (lacks) report.notes.push(lacks);
  if (!existsSync(join(root, "specs", "_guidelines", "project.json"))) {
    const owner = git(root, "config", "user.email").out.trim();
    if (!owner) report.notes.push("git names no email: specs/_guidelines/project.json was not written; set git config user.email and run sheriff init again");
    else {
      const project = { schemaVersion: writtenVersion(), scope: "_guidelines", section: "project", nodes: [{
        location: ["_guidelines", "project"].join("/"), sid: newSid(new Set()), kind: "section", title: "The project's own guidelines", status: "draft",
        text: "What only this project's specification needs beyond the SpecSheriff guidelines.", owners: [owner], refs: [],
        // Every project holds the rule on when the tests run, a draft until its owners approve it (s-7unxytshhc4md54).
        children: [{ location: ["_guidelines", "project", "1"].join("/"), sid: newSid(new Set()), ...testsRunRule() }],
      }] };
      write("specs/_guidelines/project.json", canonical(project));
    }
  }
  chooseViews(root, report);
  return report;
}

/**
 * Says which of the following `sheriff.config.json` lacks, and how to set each one that it lacks: the glob patterns for the code, the
 * glob patterns for the tests and the `testCommand`. The result is "" where the file lacks none of them.
 */
function settingsNote(root: string): string {
  let settings: { code?: unknown[]; tests?: unknown[]; testCommand?: unknown };
  try {
    settings = JSON.parse(readFileSync(join(root, "sheriff.config.json"), "utf8"));
  } catch {
    return ""; // the checks report a settings file that cannot be read
  }
  const lacking = [
    !settings.code?.length && { what: "the system's code", set: '"code" to a list of glob patterns, such as ["src/**"]' },
    !settings.tests?.length && { what: "the tests", set: '"tests" to a list of glob patterns, such as ["test/**"]' },
  ].filter((entry) => !!entry);
  const lacks = lacking.length ? [`no glob pattern for ${lacking.map((g) => g.what).join(" or ")}`] : [];
  const set = lacking.map((g) => g.set);
  if (!settings.testCommand) {
    lacks.push("no command that runs the tests");
    set.push('"testCommand" to the command that runs the tests, such as "npm test"');
  }
  return set.length ? `sheriff.config.json names ${lacks.join(", and ")}. In that file, set ${[...set.slice(0, -1), ""].join(", ")}${set.length > 1 ? "and " : ""}${set.at(-1)}.` : "";
}

/**
 * Records the choice of the Views extension, the only extension chosen by default, on behalf of the person whose email
 * address is set in git's configuration (s-7unxytshhc4md54). It does so only where all of the following are true:
 * - the SpecSheriff tools accept `sheriff.config.json`, which sheriff init has written by this point if it was missing;
 * - `sheriff.config.json` contains no entry for that extension yet;
 * - `project.json` lists that email address among the owners of the specification.
 */
function chooseViews(root: string, report: InitReport): void {
  const me = git(root, "config", "user.email").out.trim();
  if (!me) return;
  try {
    if (loadConfig(root).extensions.some((e) => e.name === "views")) return;
    if (!specificationOwners(loadSpecification(root)).includes(me)) return;
  } catch {
    return;
  }
  append(root, "extensions", { name: "views", chosen: true, by: me });
  report.notes.push(`the Views extension has been chosen on behalf of ${me}: run sheriff view to see the specification in the viewer, or sheriff settings extension views off to withdraw the choice`);
}

/**
 * The marketplace and the plugin are added to `.claude/settings.json` alongside every other key, and a declaration that an
 * earlier release wrote is replaced. Each declaration that is replaced, and each that is left as it is because it differs from
 * what init would write, is named.
 */
function declareToClaude(root: string, report: InitReport, assets: URL): void {
  const path = ".claude/settings.json";
  const settings = readSettings(root, path, report.notes, report.left);
  if (!settings) return;
  let changed = false;
  const replaced: string[] = [];
  for (const [key, entries] of Object.entries(DECLARED)) {
    const held = (settings[key] ??= {}) as Record<string, unknown>;
    for (const [name, value] of Object.entries(entries)) {
      if (!(name in held)) (held[name] = value), (changed = true);
      else if (JSON.stringify(held[name]) === JSON.stringify(value)) continue;
      else if (writtenBefore(`claude-${key}`, JSON.stringify(held[name]), assets)) (held[name] = value), replaced.push(claudeDeclaration(key, name));
      else report.left.push(claudeDeclaration(key, name));
    }
  }
  report.replaced.push(...replaced);
  if (!replaced.length && changed) report.written.push(path);
  if (changed || replaced.length) writeSettings(root, path, settings);
}

/**
 * The agent's hooks are added to the settings file of its harness alongside every other hook, and an entry that an earlier release
 * wrote is replaced. Each entry that is replaced, and each that is left as it is because it differs from what init would write,
 * is named.
 */
function declareHooks(root: string, agent: HookAgent, report: InitReport, assets: URL): void {
  const { path } = DECLARED_HOOKS[agent];
  const settings = readSettings(root, path, report.notes, report.left);
  if (!settings) return;
  const hooks = (settings.hooks ??= {}) as Record<string, HookEntry[]>;
  let changed = false;
  const replaced: string[] = [];
  const differing = new Set<string>();
  for (const event of eventsOf(agent)) {
    const entries = (hooks[event] ??= []);
    for (const ours of entriesOf(agent, event)) {
      if (entries.some((e) => sameEntry(e, ours))) continue;
      const before = entries.findIndex((e) => entryBefore(agent, event, e, assets));
      if (before >= 0) {
        entries[before] = ours;
        replaced.push(hookName(agent, event, ours));
        continue;
      }
      const theirs = changedFrom(agent, ours, entries);
      for (const e of theirs) differing.add(hookName(agent, event, e));
      if (!theirs.length) entries.push(ours), (changed = true);
    }
  }
  report.left.push(...differing);
  report.replaced.push(...replaced);
  if (!replaced.length && changed) report.written.push(path);
  if (changed || replaced.length) writeSettings(root, path, settings);
}

/**
 * The faults that the checks of a repository's setup (s-y8rg2exffxayph4) find in the git hooks that sheriff init writes: one for
 * each such git hook that is missing from `.githooks/` or contains what an earlier release of sheriff init wrote. The text of each fault gives the
 * command that sets the repository up again for the agent named by the parameter `agent`.
 */
export function hookFaults(root: string, agent: Agent, assets: URL = ASSETS): string[] {
  return HOOKS.flatMap((hook) => {
    const path = join(root, ".githooks", hook);
    if (!existsSync(path)) return [`the git hook .githooks/${hook}, which sheriff init writes, is missing. ${initAgain(agent)} writes it.`];
    const held = readFileSync(path, "utf8");
    if (lf(held) === lf(HOOK) || !writtenBefore("githook", held, assets)) return [];
    return [`the git hook .githooks/${hook} contains what an earlier release of sheriff init wrote. ${initAgain(agent)} replaces it.`];
  });
}

/**
 * The faults that the checks of a repository's setup find in the declarations of the plugin for the agent named by the parameter
 * `agent`: one for each declaration that sheriff init writes for that agent and that is missing. A declaration that the project has changed is not missing. For Antigravity, sheriff init
 * writes none, and for OpenCode and Pi, it writes plugin files instead (plugin-files.ts).
 */
export function missingDeclarations(root: string, agent: Exclude<Agent, "antigravity" | PluginFileAgent>): string[] {
  const path = agent === "claude" ? ".claude/settings.json" : DECLARED_HOOKS[agent].path;
  const settings = readSettings(root, path, [], []);
  if (!settings) return [`${path} is not JSON, so it holds none of the declarations that sheriff init writes.`];
  const missing = (what: string) => `${what} is missing. ${initAgain(agent)} writes it.`;
  if (agent === "claude") {
    return Object.entries(DECLARED).flatMap(([key, entries]) =>
      Object.keys(entries).filter((name) => !(name in (settings[key] ?? {}))).map((name) => missing(claudeDeclaration(key, name))));
  }
  return eventsOf(agent).flatMap((event) => {
    const entries: unknown[] = settings.hooks?.[event] ?? [];
    // An entry that an earlier release wrote is not missing: sheriff init replaces it, and earlierDeclarations names it.
    if (entries.some((e) => entryBefore(agent, event, e))) return [];
    return entriesOf(agent, event).filter((ours) => !entries.some((e) => sameEntry(e, ours)) && !changedFrom(agent, ours, entries).length)
      .map((ours) => missing(hookName(agent, event, ours)));
  });
}

/**
 * The faults that the checks of a repository's setup find in the agents' settings, whichever agent the checks are run for: each
 * declaration in `.claude/settings.json` and each hook in the settings file of Codex CLI, Gemini CLI or Qwen Code that contains what an earlier release of sheriff init
 * wrote. The earlier releases' texts are read from the assets folder passed as an argument, which defaults to the SpecSheriff tools' own assets folder.
 */
export function earlierDeclarations(root: string, assets: URL = ASSETS): string[] {
  // sheriff init replaces a declaration only where it sets the repository up for the agent whose settings contain that declaration.
  const replaced = (what: string, agent: Agent) => `${what} contains what an earlier release of sheriff init wrote. ${initAgain(agent)} replaces it.`;
  const claude = readSettings(root, ".claude/settings.json", [], []) ?? {};
  return [
    ...Object.entries(DECLARED).flatMap(([key, entries]) => Object.entries(entries).flatMap(([name, value]) => {
      const held = claude[key]?.[name];
      if (held === undefined || JSON.stringify(held) === JSON.stringify(value)) return [];
      return writtenBefore(`claude-${key}`, JSON.stringify(held), assets) ? [replaced(claudeDeclaration(key, name), "claude")] : [];
    })),
    ...HOOK_AGENTS.flatMap((agent) => {
      const { hooks } = readSettings(root, DECLARED_HOOKS[agent].path, [], []) ?? {};
      return eventsOf(agent).flatMap((event) => ((hooks?.[event] ?? []) as unknown[])
        .filter((e) => entryBefore(agent, event, e, assets)).map((e) => replaced(hookName(agent, event, e), agent)));
    }),
  ];
}

/**
 * Removes from a repository what sheriff init writes outside `specs/` for each agent that it supports, as
 * s-7unxytshhc4md54 lists it. It leaves in place the specification and each hook, declaration, plugin file, hook file or skill file that differs
 * from what sheriff init writes now or wrote in an earlier release, and names each of them. It stages nothing. Like
 * sheriff init, it reads the texts written by earlier releases from the folder passed as `assets`.
 */
export function remove(root: string, assets: URL = ASSETS): RemoveReport {
  const report: RemoveReport = { removed: [], left: [], notes: [] };
  const drop = (path: string) => {
    rmSync(join(root, path));
    report.removed.push(path);
  };
  for (const hook of HOOKS) {
    const path = `.githooks/${hook}`;
    if (!existsSync(join(root, path))) continue;
    const text = readFileSync(join(root, path), "utf8");
    if (lf(text) === lf(HOOK) || writtenBefore("githook", text, assets)) drop(path);
    else report.left.push(`${path}, which differs from what sheriff init writes`);
  }

  const claudePath = ".claude/settings.json";
  const claude = existsSync(join(root, claudePath)) ? readSettings(root, claudePath, report.notes, report.left) : null;
  if (claude) {
    let took = false;
    for (const [key, entries] of Object.entries(DECLARED)) {
      const held = claude[key];
      if (!held || typeof held !== "object") continue;
      for (const [name, value] of Object.entries(entries)) {
        if (!(name in held)) continue;
        const text = JSON.stringify(held[name]);
        if (text === JSON.stringify(value) || writtenBefore(`claude-${key}`, text, assets)) delete held[name], (took = true);
        else report.left.push(`${claudeDeclaration(key, name)}, which differs from what sheriff init writes`);
      }
      if (!Object.keys(held).length) delete claude[key];
    }
    if (took) settle(root, claudePath, claude, report);
  }

  for (const agent of HOOK_AGENTS) {
    const { path, ours } = DECLARED_HOOKS[agent];
    const settings = existsSync(join(root, path)) ? readSettings(root, path, report.notes, report.left) : null;
    if (!settings?.hooks || typeof settings.hooks !== "object") continue;
    let took = false;
    for (const event of eventsOf(agent)) {
      const entries = settings.hooks[event];
      if (!Array.isArray(entries)) continue;
      const kept = entries.filter((e) => !entriesOf(agent, event).some((o) => sameEntry(e, o)) && !entryBefore(agent, event, e, assets));
      for (const e of kept.filter(ours)) report.left.push(`${hookName(agent, event, e)}, which differs from what sheriff init writes`);
      if (kept.length === entries.length) continue;
      took = true;
      if (kept.length) settings.hooks[event] = kept;
      else delete settings.hooks[event];
    }
    if (!Object.keys(settings.hooks).length) delete settings.hooks;
    if (took) settle(root, path, settings, report);
  }

  removePluginFiles(root, report, assets);
  removeSkillFiles(root, report, assets);

  // Removes the line that releases before 0.8.0 appended to tell git to merge the approvals file with the union merge driver, whoever
  // wrote it. `.gitattributes` itself is also removed where removing that line leaves only blank lines in it.
  if (existsSync(join(root, ATTRIBUTES))) {
    const lines = readFileSync(join(root, ATTRIBUTES), "utf8").split(/(?<=\n)/);
    const kept = lines.filter((l) => !isUnionLine(l));
    if (kept.length !== lines.length) {
      if (kept.join("").trim()) {
        writeFileSync(join(root, ATTRIBUTES), kept.join(""));
        report.removed.push(`from ${ATTRIBUTES}, what sheriff init writes there`);
      } else drop(ATTRIBUTES);
    }
  }

  if (git(root, "config", "--local", "core.hooksPath").out.trim() === ".githooks" && git(root, "config", "--local", "--unset", "core.hooksPath").ok) {
    report.notes.push("unset: core.hooksPath, which named .githooks");
  }
  // The project's own tools are left with their folders, and stop running with the hooks.
  if (existsSync(join(root, ".githooks"))) {
    for (const name of readdirSync(join(root, ".githooks")).filter((n) => n.endsWith(".d")).sort()) {
      report.notes.push(`.githooks/${name} is left, and the project's own tools in it no longer run`);
    }
  }
  removeBlock(root, report);
  if (existsSync(join(root, "sheriff.config.json"))) drop("sheriff.config.json");
  for (const dir of [".githooks", ".claude", ".codex", ...PLUGIN_FOLDERS, ".gemini", ".qwen"]) {
    if (existsSync(join(root, dir)) && !readdirSync(join(root, dir)).length) rmdirSync(join(root, dir));
  }
  if (existsSync(join(root, "specs"))) report.left.push("specs/, the project's specification, which remains its own");
  if (existsSync(join(root, "sheriff.bindings.json"))) report.left.push("sheriff.bindings.json, which binds files of the system's code to the rules that they implement");
  return report;
}

/** Writes settings that remove took something out of, or removes their file where they are left holding no key. */
function settle(root: string, path: string, settings: object, report: RemoveReport): void {
  if (Object.keys(settings).length) {
    writeSettings(root, path, settings);
    report.removed.push(`from ${path}, what sheriff init writes there`);
  } else {
    rmSync(join(root, path));
    report.removed.push(path);
  }
}
