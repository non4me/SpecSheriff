import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { HARNESSES, initAgain, type Agent } from "./agents.ts";
import type { InitReport, RemoveReport } from "./init.ts";
import { compareReleases } from "./viewer-life.ts";

// The files with code that sheriff init writes into a project: the plugin files for OpenCode and Pi (s-nabhskstujukpw5), through which the two harnesses
// load the plugin for OpenCode and Pi, and the hook files for Gemini CLI and Qwen Code (s-587nhdwch2m86re), which the two harnesses run as each of the agent's hooks.

/** The agents whose harness loads the plugin through a file in the project. */
export type PluginFileAgent = "opencode" | "pi";
export const hasPluginFiles = (agent: Agent): agent is PluginFileAgent => agent === "opencode" || agent === "pi";
/** The agents whose harness runs one file in the project for all of that agent's hooks. */
export type HookFileAgent = "gemini" | "qwen";
export const hasHookFile = (agent: Agent): agent is HookFileAgent => agent === "gemini" || agent === "qwen";
type FileAgent = PluginFileAgent | HookFileAgent;

/** The project's hook file for each agent whose harness runs one. */
export const HOOK_FILES: Record<HookFileAgent, string> = { gemini: ".gemini/specsheriff.mjs", qwen: ".qwen/specsheriff.mjs" };

const ASSETS = new URL("../assets/", import.meta.url);

/** The plugin files and the hook files, each with the agent for which sheriff init writes it and the name of the asset that contains its text. */
const FILES: ReadonlyArray<{ agent: FileAgent; path: string; name: string }> = [
  { agent: "opencode", path: ".opencode/plugins/specsheriff.js", name: "opencode" },
  { agent: "opencode", path: ".opencode/plugins/specsheriff/tui.js", name: "tui" },
  { agent: "pi", path: ".pi/extensions/specsheriff.js", name: "pi" },
  { agent: "gemini", path: HOOK_FILES.gemini, name: "gemini" },
  { agent: "qwen", path: HOOK_FILES.qwen, name: "qwen" },
];

/** The folders that contain the plugin files and that sheriff remove deletes if they are left empty, each before the folder that contains it. */
export const PLUGIN_FOLDERS = [".opencode/plugins/specsheriff", ".opencode/plugins", ".opencode", ".pi/extensions", ".pi"];

const { version, engines } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string; engines: { node: string } };

const lf = (text: string) => text.replaceAll("\r\n", "\n");
const asset = (name: string) => lf(readFileSync(new URL(`plugin-files/${name}.js`, ASSETS), "utf8"));

/** The two lines in which a plugin file or a hook file names a version each: that of the SpecSheriff tools whose sheriff init wrote it, and the lowest version of Node.js on which they run. */
const VERSIONS = /^(const (TOOLS|NODE) = ")([\d.]*)(";)$/gm;
/** The text of a plugin file or a hook file without the versions that it names. Two texts that differ only in their versions or line endings give the same result. */
const withoutVersions = (text: string) => lf(text).replace(VERSIONS, "$1$4");
/** The version of the SpecSheriff tools that a plugin file or a hook file names, or "" where it names none. */
const toolsNamed = (text: string) => [...lf(text).matchAll(VERSIONS)].find(([, , name]) => name === "TOOLS")?.[3] ?? "";

/** The text, without the versions that it names, that this release writes into the file whose asset is `name`. */
const bare = (name: string) => asset(name).replace(/^\/\/ include (\w+)\.js\n/gm, (_, part: string) => asset(part));
/** The text that this release writes into the file whose asset is `name`. */
const textOf = (name: string) => bare(name).replace(VERSIONS, (_, before: string, of: string, __, after: string) => before + (of === "TOOLS" ? version : /[\d.]+/.exec(engines.node)![0]) + after);

/** The texts, without the versions, that earlier releases wrote into the file whose asset is `name`, each kept as `earlier/plugin-file-<name>-<the release that first wrote it>`. */
function earlier(name: string, assets: URL): string[] {
  const dir = new URL("earlier/", assets);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((file) => file.startsWith(`plugin-file-${name}-`)).map((file) => withoutVersions(readFileSync(new URL(file, dir), "utf8")));
}

/** The plugin files and the hook files that the project holds, for `agent`, or for every agent if none is given, each with its text. */
const held = (root: string, agent?: FileAgent) =>
  FILES.filter((file) => (!agent || file.agent === agent) && existsSync(join(root, file.path))).map((file) => ({ ...file, text: readFileSync(join(root, file.path), "utf8") }));

/**
 * Writes the plugin files or the hook file for the agent, as `sheriff init` does, and names each. It replaces a file that an earlier release wrote, and leaves as it is any other file
 * that differs from what it would write. The texts that earlier releases wrote are read from the assets folder passed as `assets`.
 */
export function writePluginFiles(root: string, agent: FileAgent, report: InitReport, assets: URL = ASSETS): void {
  const there = new Map(held(root, agent).map(({ path, text }) => [path, text]));
  for (const { path, name } of FILES.filter((file) => file.agent === agent)) {
    const text = there.get(path);
    if (text === undefined) report.written.push(path);
    else if (lf(text) === textOf(name)) continue;
    else if ([bare(name), ...earlier(name, assets)].includes(withoutVersions(text)) && compareReleases(toolsNamed(text), version) < 0) report.replaced.push(path);
    else {
      report.left.push(path);
      continue;
    }
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), textOf(name));
  }
}

/** Deletes each plugin file and each hook file that holds, apart from the versions, what this release writes or an earlier one wrote, as `sheriff remove` does. Names each file that differs, and leaves it in place. */
export function removePluginFiles(root: string, report: RemoveReport, assets: URL = ASSETS): void {
  for (const { path, name, text } of held(root)) {
    if ([bare(name), ...earlier(name, assets)].includes(withoutVersions(text))) {
      rmSync(join(root, path));
      report.removed.push(path);
    } else report.left.push(`${path}, which differs from what sheriff init writes`);
  }
}

/** The faults that the checks of a repository's setup (s-y8rg2exffxayph4) find in the plugin files or the hook file for the agent: one for each file that is missing. */
export function missingPluginFiles(root: string, agent: FileAgent): string[] {
  const there = new Set(held(root, agent).map(({ path }) => path));
  return FILES.filter((file) => file.agent === agent && !there.has(file.path)).map(({ path }) =>
    `${path}, ${hasHookFile(agent) ? `which ${HARNESSES[agent]} runs as each of the agent's hooks` : `through which ${HARNESSES[agent]} loads the SpecSheriff plugin`}, is missing. ${initAgain(agent)} writes it.`);
}

/**
 * The faults that the checks of a repository's setup find in the plugin files and the hook files, whichever agent the checks are run for: one for each file that contains, apart from
 * the versions, a text that an earlier release wrote and this release does not.
 */
export function earlierPluginFiles(root: string, assets: URL = ASSETS): string[] {
  return held(root)
    .filter(({ name, text }) => withoutVersions(text) !== bare(name) && earlier(name, assets).includes(withoutVersions(text)))
    .map(({ path, agent }) => `${path} contains what an earlier release of sheriff init wrote. ${initAgain(agent)} replaces it.`);
}
