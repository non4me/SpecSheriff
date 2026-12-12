// Installs the plugin for Claude Code as its guide tells a user to, and sets a project up with the plugin's `sheriff init`.
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { claude, git, run } from "./agent.mjs";
import { ROOT } from "./release.mjs";

/** The guide of the plugin for Claude Code, which tells a user how to install the plugin. */
const GUIDE = join(ROOT, "skills", "claude-code", "README.md");

/** The `claude plugin` commands in the code blocks of the plugin's guide, each given as a list of its arguments, without `claude`. */
export function guideCommands() {
  const blocks = readFileSync(GUIDE, "utf8").split("```").filter((_, i) => i % 2 === 1);
  return blocks.flatMap((block) => block.split(/\r?\n/)).filter((line) => line.startsWith("claude plugin ")).map((line) => line.trim().split(/\s+/).slice(1));
}

/**
 * Installs the plugin with the two commands of the plugin's guide: the one that adds the marketplace and the one that
 * installs the plugin. If `options` is true, the install command is the guide's command that passes the settings of
 * SpecSheriff's independent reviewer as the plugin's options. `id` replaces the plugin's id in the install command, as the
 * guide says to do if the marketplace has a name other than `specsheriff-marketplace`.
 */
export async function installPlugin(profile, { options = false, id } = {}) {
  const commands = guideCommands();
  const add = commands.find((c) => c[1] === "marketplace" && c[2] === "add");
  const install = commands.find((c) => c[1] === "install" && c.includes("--config") === options);
  for (const args of [add, id ? install.map((a) => (a.startsWith("specsheriff@") ? id : a)) : install]) {
    const r = await claude(profile, profile.dir, args);
    if (r.status !== 0) throw new Error(`claude ${args.join(" ")} failed:\n${r.stdout}${r.stderr}`);
  }
}

/**
 * The folder in Claude Code's cache that contains the release of the plugin that Claude Code installed in its user scope,
 * from the marketplace whose name is given by `marketplace`. Claude Code's list of installed plugins records the folder's
 * path. After an update, the cache also contains the release installed before the update.
 */
export function pluginRoot(profile, marketplace = "specsheriff-marketplace") {
  const installed = JSON.parse(readFileSync(join(profile.claude, "plugins", "installed_plugins.json"), "utf8"));
  const entries = installed.plugins[`specsheriff@${marketplace}`];
  return (entries.find((entry) => entry.scope === "user") ?? entries[0]).installPath;
}

/** The plugin's data directory, which Claude Code names after the plugin's id, with each character other than an ASCII letter, a digit, `_` or `-` replaced by `-`. */
export function pluginData(profile, marketplace = "specsheriff-marketplace") {
  return join(profile.claude, "plugins", "data", `specsheriff-${marketplace.replace(/[^A-Za-z0-9_-]/g, "-")}`);
}

/** A new repository set up by the installed plugin's `sheriff init`, with what it wrote committed. */
export async function initProject(profile, name = "project") {
  const dir = join(profile.dir, name);
  mkdirSync(dir);
  await git(profile, dir, "init", "-q");
  const r = await run(process.execPath, [join(pluginRoot(profile), "tools", "dist", "cli.js"), "init"], { cwd: dir, env: profile.env });
  if (r.status !== 0) throw new Error(`sheriff init failed:\n${r.stdout}${r.stderr}`);
  for (const args of [["add", "-A"], ["commit", "-q", "-m", "SpecSheriff: the repository set up by sheriff init"]]) {
    const done = await git(profile, dir, ...args);
    if (done.status !== 0) throw new Error(`git ${args[0]} failed:\n${done.stdout}${done.stderr}`);
  }
  return dir;
}
