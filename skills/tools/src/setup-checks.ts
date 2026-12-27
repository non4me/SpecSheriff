import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { HARNESSES, initAgain, type Agent } from "./agents.ts";
import { git } from "./diff.ts";
import { earlierDeclarations, hookFaults, missingDeclarations } from "./init.ts";
import { blockFault } from "./instructions-block.ts";
import { currentTexts, readSnapshot, writeSnapshot } from "./instruction-snapshot.ts";
import { earlierPluginFiles, hasHookFile, hasPluginFiles, missingPluginFiles } from "./plugin-files.ts";
import { missingSkillFiles, replaceableSkillFiles } from "./skill-files.ts";
import { parentSpecification } from "./binding.ts";
import { validate } from "./validate.ts";

// The checks of a repository's setup (s-y8rg2exffxayph4): each fault in what the SpecSheriff tools need in a repository whose root
// contains sheriff.config.json, and whether the repository's instruction files for agents have changed. The checks leave the
// repository's files, its git configuration and git's index as they are, and write only a missing snapshot of the instruction files.

/** One check of a repository's setup. */
export interface SetupCheck {
  /** The name of the check. The name says what the check verifies. */
  name: string;
  /** What the SpecSheriff tools say about each fault that the check finds. The list is empty where the check passes. */
  faults: string[];
}

export interface SetupOptions {
  /** The assets folder whose subfolder `earlier/` contains what earlier releases of sheriff init wrote. It defaults to the SpecSheriff tools' own assets folder. */
  assets?: URL;
  /** The environment in which the git hooks look for the SpecSheriff tools. It defaults to this process's environment. */
  env?: NodeJS.ProcessEnv;
  /** The version of Node.js that runs the git hooks. It defaults to the version that runs this process. */
  node?: string;
}

/** The names of the hooks that git runs. A file directly in `.githooks/` with one of these names is a git hook. */
const GIT_HOOKS = new Set([
  "applypatch-msg", "pre-applypatch", "post-applypatch", "pre-commit", "pre-merge-commit", "prepare-commit-msg", "commit-msg",
  "post-commit", "pre-rebase", "post-checkout", "post-merge", "pre-push", "pre-receive", "update", "proc-receive", "post-receive",
  "post-update", "reference-transaction", "push-to-checkout", "pre-auto-gc", "post-rewrite", "sendemail-validate",
  "fsmonitor-watchman", "p4-changelist", "p4-prepare-changelist", "p4-post-changelist", "p4-pre-submit", "post-index-change",
]);

/**
 * Runs the checks of the repository's setup for the agent, in the order in which the rule on these checks (s-y8rg2exffxayph4) lists them. For
 * Antigravity, sheriff init declares no plugin, so there is no declaration to check.
 */
export function setupChecks(root: string, agent: Agent, options: SetupOptions = {}): SetupCheck[] {
  return [
    { name: "git's core.hooksPath names .githooks", faults: hooksPathFaults(root, agent) },
    { name: "the git hooks that sheriff init writes are in .githooks/, as this release writes them", faults: hookFaults(root, agent, options.assets) },
    { name: "the git hooks in .githooks/ are executable", faults: executableFaults(root) },
    ...(agent === "antigravity" ? [] : hasPluginFiles(agent)
      ? [{ name: `the project's plugin files for ${HARNESSES[agent]} that sheriff init writes are present`, faults: missingPluginFiles(root, agent) }]
      : hasHookFile(agent)
      ? [{ name: `the project's hook file, declarations of hooks and skill files for ${HARNESSES[agent]} that sheriff init writes are present`, faults: [...missingPluginFiles(root, agent), ...missingDeclarations(root, agent), ...missingSkillFiles(root, agent)] }]
      : [{ name: `the declarations of the plugin for ${HARNESSES[agent]} that sheriff init writes are present`, faults: missingDeclarations(root, agent) }]),
    { name: "no declaration or hook in the agents' settings contains what an earlier release of sheriff init wrote", faults: earlierDeclarations(root, options.assets) },
    { name: "no plugin file of the project for OpenCode or Pi and no hook file for Gemini CLI or Qwen Code contains what only an earlier release of sheriff init wrote", faults: earlierPluginFiles(root, options.assets) },
    { name: "sheriff init would replace no skill file of the project for Gemini CLI or Qwen Code", faults: replaceableSkillFiles(root, options.assets) },
    { name: "the git hooks find SpecSheriff tools that can run", faults: toolsFaults(options.env ?? process.env, options.node ?? process.versions.node) },
    { name: "sheriff validate accepts the specification", faults: validateFaults(root) },
    { name: "SpecSheriff's block of instructions is in the file into which sheriff init writes it, as this release writes it", faults: [blockFault(root, agent, options.assets)].filter((f): f is string => f !== null) },
    { name: "the instruction files for agents are unchanged since the snapshot of the instruction files was written", faults: snapshotFaults(root) },
  ];
}

function hooksPathFaults(root: string, agent: Agent): string[] {
  const path = git(root, "config", "core.hooksPath").out.trim();
  if (path === ".githooks") return [];
  if (!path) return [`git's core.hooksPath is unset, so git runs none of the git hooks in .githooks/. ${initAgain(agent)} sets it to .githooks.`];
  return [`git's core.hooksPath names ${path}, not .githooks, so git runs none of the git hooks that sheriff init writes. ${initAgain(agent)} sets it to .githooks.`];
}

/**
 * Each git hook in `.githooks/` that is not executable. A hook is not executable where git's index contains it without the executable
 * mode, or where the file system keeps the executable bit and the hook's file lacks that bit.
 */
function executableFaults(root: string): string[] {
  const keepsBit = git(root, "config", "--bool", "core.fileMode").out.trim() !== "false";
  const modes = new Map(git(root, "ls-files", "-s", "--", ".githooks").out.split("\n").filter(Boolean).map((line) => {
    const [info, file] = line.split("\t") as [string, string];
    return [file, info.split(" ")[0]!] as const;
  }));
  const dir = join(root, ".githooks");
  const files = new Set([...modes.keys(), ...(existsSync(dir) ? readdirSync(dir).map((name) => `.githooks/${name}`) : [])]);
  return [...files].filter((file) => {
    const name = file.slice(".githooks/".length);
    if (name.includes("/") || !GIT_HOOKS.has(name)) return false;
    const mode = modes.get(file);
    if (mode !== undefined && mode !== "100755") return true;
    const full = join(root, file);
    return keepsBit && existsSync(full) && statSync(full).isFile() && (statSync(full).mode & 0o111) === 0;
  }).sort().map((file) =>
    `the git hook ${file} is not executable, so git skips it. To make it executable on every system, run chmod +x ${file} and git update-index --chmod=+x ${file}, then commit the change.`);
}

/** The first version number in a text, as a list of its numeric parts. */
const versionOf = (text: string) => (/\d+(\.\d+)*/.exec(text)?.[0] ?? "0").split(".").map(Number);
/** Whether the version `a` is higher than the version `b`, the two compared as semantic versions. */
function higher(a: number[], b: number[]): boolean {
  for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return false;
}

/** The first release of the SpecSheriff tools whose packages are installed from npm rather than carried in their own code. */
const PACKAGES_INSTALLED_FROM = versionOf("1.11.0");

/**
 * Whether the git hooks would find SpecSheriff tools that can run. The directories searched are those in which the git hooks that
 * sheriff init writes look (s-4mej6ccn7xu3d3p). Whether a set of SpecSheriff tools can run is decided in the same
 * way as those git hooks decide it. Where no set can run, the fault that this check reports gives the reason why the set whose `release` file begins with the
 * highest version cannot run.
 */
function toolsFaults(env: NodeJS.ProcessEnv, node: string): string[] {
  const slashed = (path: string) => path.replaceAll("\\", "/");
  const home = env.HOME || env.USERPROFILE || homedir();
  // Each line that git prints holds a key in lower case, a space and the data directory that the plugin has in one harness.
  const recorded = (spawnSync("git", ["config", "--global", "--get-regexp", "^specsheriff[.][a-z0-9-]+plugindata$"], { env, encoding: "utf8", windowsHide: true }).stdout ?? "")
    .split(/\r?\n/).filter(Boolean).map((line) => slashed(line.slice(line.indexOf(" ") + 1)));
  const plugins = env.CLAUDE_CODE_PLUGIN_CACHE_DIR || `${env.CLAUDE_CONFIG_DIR || `${home}/.claude`}/plugins`;
  const cache = `${slashed(env.CODEX_HOME || `${home}/.codex`)}/plugins/cache`;
  // Each set of SpecSheriff tools with the directory in which its packages are installed: node_modules/ beside dist/ in a data
  // directory of the plugin for Claude Code, and node_modules/ at the root of each release of the plugin for Codex CLI under every
  // marketplace in Codex's cache.
  const claude = [...recorded, `${plugins}/data/specsheriff-specsheriff-marketplace`].map((dir) => ({ dir, packages: `${dir}/node_modules` }));
  const codex = (existsSync(cache) ? readdirSync(cache) : []).flatMap((marketplace) => {
    const plugin = `${cache}/${marketplace}/specsheriff`;
    return existsSync(plugin) ? readdirSync(plugin).map((version) => ({ dir: `${plugin}/${version}/tools`, packages: `${plugin}/${version}/node_modules` })) : [];
  });
  let runs: number[] | null = null;
  let blocked: { version: number[]; why: string } | null = null;
  for (const { dir, packages } of [...claude, ...codex]) {
    if (!existsSync(join(dir, "release"))) continue;
    const version = versionOf(readFileSync(join(dir, "release"), "utf8").split(/\s/)[0] ?? "");
    let need = "0";
    try {
      need = String(JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).engines?.node ?? "0");
    } catch {
      // A set of SpecSheriff tools without a readable package.json names no version of Node.js that it needs.
    }
    let why: string | null = null;
    if (higher(versionOf(need), versionOf(node))) {
      why = `the SpecSheriff tools that the git hooks find, in ${dir}, need Node.js ${versionOf(need).join(".")} or later, and this machine runs Node.js ${node}, so the git hooks run no check of SpecSheriff.`;
    } else if (!higher(PACKAGES_INSTALLED_FROM, version) && !existsSync(packages)) {
      why = `the packages that the SpecSheriff tools in ${dir} need are not installed, so the git hooks run no check of SpecSheriff. The agent's next session installs them.`;
    }
    if (!why) runs = !runs || higher(version, runs) ? version : runs;
    else if (!blocked || higher(version, blocked.version)) blocked = { version, why };
  }
  if (runs) return [];
  return [blocked?.why ?? "the git hooks find no SpecSheriff tools in the directories where they look for them, so they run no check of SpecSheriff."];
}

function validateFaults(root: string): string[] {
  try {
    const refused = validate(root, { before: parentSpecification(root) ?? undefined }).filter((f) => !f.reported);
    return refused.length ? [`sheriff validate refuses the specification, with ${refused.length} finding${refused.length > 1 ? "s" : ""}. Run sheriff validate to see them.`] : [];
  } catch (error) {
    return [`sheriff validate refuses the specification: ${(error as Error).message}`];
  }
}

/** Whether the instruction files have changed since the snapshot was written. Where the snapshot is missing, the function writes it and reports no change. */
function snapshotFaults(root: string): string[] {
  const snapshot = readSnapshot(root);
  if (!snapshot) {
    writeSnapshot(root, false);
    return [];
  }
  const now = currentTexts(root);
  const changed = [...new Set([...Object.keys(now), ...Object.keys(snapshot.files)])].filter((path) => now[path] !== snapshot.files[path]).sort();
  if (!changed.length) return [];
  return [`the instruction files for agents have changed since the snapshot of the instruction files was written: ${changed.join(", ")}. ` +
    "sheriff doctor --read has the reader of instruction files for agents read the change, and sheriff doctor --snapshot then writes the snapshot anew."];
}
