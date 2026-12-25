// Installs the plugin for Claude Code or the plugin for Codex CLI as the plugin's guide tells a user to, and sets a project
// up with the plugin's `sheriff init`.
import { existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { claude, codex, git, run } from "./agent.mjs";
import { ROOT } from "./release.mjs";

/** The guide of each plugin, which tells a user how to install the plugin and how to remove it. */
const GUIDES = { claude: join(ROOT, "skills", "claude-code", "README.md"), codex: join(ROOT, "skills", "codex", "README.md") };

/**
 * The `plugin` commands in the code blocks of the guide to the plugin for the agent named by the parameter `agent`, which is
 * `claude` or `codex`. `program` is the program that the commands run, where it is not that agent's own. Each command is
 * given as a list of its arguments, without the name of the program.
 */
export function guideCommands(agent = "claude", program = agent) {
  const blocks = readFileSync(GUIDES[agent], "utf8").split("```").filter((_, i) => i % 2 === 1);
  return blocks.flatMap((block) => block.split(/\r?\n/)).filter((line) => line.startsWith(`${program} plugin `)).map((line) => line.trim().split(/\s+/).slice(1));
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

/**
 * Installs the plugin for Codex CLI with the two commands given in its guide. The first adds the marketplace, and the second adds the plugin.
 *
 * In the first session after a user has installed the plugin, Codex upgrades the marketplace in the background. That upgrade replaces the
 * plugin's folder, and the SpecSheriff tools installed in the folder are lost. The tests install these tools before they start a session. So this
 * function also runs the command that upgrades the marketplace, and Codex has no reason to replace the folder later.
 */
export async function installCodexPlugin(profile) {
  const commands = guideCommands("codex");
  const upgrade = ["plugin", "marketplace", "upgrade", "specsheriff-marketplace"];
  for (const args of [commands.find((c) => c[1] === "marketplace" && c[2] === "add"), commands.find((c) => c[1] === "add"), upgrade]) {
    const r = await codex(profile, profile.dir, args);
    if (r.status !== 0) throw new Error(`codex ${args.join(" ")} failed:\n${r.stdout}${r.stderr}`);
  }
}

/** The folder in Codex CLI's cache that contains the installed release of the plugin. Codex keeps only the release that it installed most recently. */
export function codexPluginRoot(profile) {
  const releases = join(profile.codex, "plugins", "cache", "specsheriff-marketplace", "specsheriff");
  return join(releases, readdirSync(releases).sort().at(-1));
}

/**
 * The folder of the installed plugin whose SpecSheriff tools the tests run: the plugin for Claude Code if Claude Code has
 * installed any plugin in the profile, and otherwise the plugin for Codex CLI. No test installs both plugins in one profile.
 */
export function toolsRoot(profile) {
  return existsSync(join(profile.claude, "plugins", "installed_plugins.json")) ? pluginRoot(profile) : codexPluginRoot(profile);
}

/** The plugin's data directory, which Claude Code names after the plugin's id, with each character other than an ASCII letter, a digit, `_` or `-` replaced by `-`. */
export function pluginData(profile, marketplace = "specsheriff-marketplace") {
  return join(profile.claude, "plugins", "data", `specsheriff-${marketplace.replace(/[^A-Za-z0-9_-]/g, "-")}`);
}

/** The first of `paths`, relative to the folder `root` of an installed plugin, that exists there. */
const firstIn = (root, ...paths) => paths.map((path) => join(root, path)).find((path) => existsSync(path));

/** The program that runs `sheriff` from the plugin in the folder `root`. A release up to 1.12.0 contains the SpecSheriff tools in tools/ and has no script that runs them. */
export const sheriffIn = (root) => firstIn(root, "hooks/sheriff.mjs", "tools/dist/cli.js");

/**
 * A new repository set up by the installed plugin's `sheriff init`, with the files that `sheriff init` wrote committed. The
 * commands are run in the order in which the plugin's skill `spec-init` runs them. The first is the script that installs the
 * SpecSheriff tools if the plugin's root lacks them. The second is `sheriff init`, which gets
 * `--agent codex` when the installed plugin is the plugin for Codex CLI. A release before 1.11.0 contains everything that its
 * tools need and has no such script, so for such a release only `sheriff init` is run.
 */
export async function initProject(profile, name = "project") {
  const dir = join(profile.dir, name);
  mkdirSync(dir);
  await git(profile, dir, "init", "-q");
  const root = toolsRoot(profile);
  const script = join(root, "hooks", "packages.mjs");
  if (existsSync(script)) {
    const packages = await run(process.execPath, [script, root], { cwd: dir, env: profile.env });
    if (packages.status !== 0 || packages.stdout.trim()) throw new Error(`the SpecSheriff tools could not be installed:\n${packages.stdout}${packages.stderr}`);
  }
  // A release up to 1.12.0 contains the file `agent` in tools/.
  const agent = readFileSync(firstIn(root, "agent", "tools/agent"), "utf8").trim();
  const r = await run(process.execPath, [sheriffIn(root), "init", ...(agent === "codex" ? ["--agent", "codex"] : [])], { cwd: dir, env: profile.env });
  if (r.status !== 0) throw new Error(`sheriff init failed:\n${r.stdout}${r.stderr}`);
  for (const args of [["add", "-A"], ["commit", "-q", "-m", "SpecSheriff: the repository set up by sheriff init"]]) {
    const done = await git(profile, dir, ...args);
    if (done.status !== 0) throw new Error(`git ${args[0]} failed:\n${done.stdout}${done.stderr}`);
  }
  return dir;
}
