// The work of the agent's hook that runs when a session starts (s-477gtdrkw34dzxw). hook.mjs imports it. It uses only what
// Node.js itself provides, since the SpecSheriff tools may not be installed yet.
//
// In every repository, it installs the SpecSheriff tools at the plugin's root wherever that root lacks them. The plugin for
// Claude Code then copies them into its data directory, where the git hooks find them, and writes the
// reviewer's settings that the user set in the plugin's options where the git hooks read them. In the plugin for Codex CLI, packages.mjs
// makes the copy for the git hooks. The plugin for OpenCode and Pi is part of such a copy, and Gemini CLI and Qwen Code run the scripts of that plugin, so in these four harnesses this script neither installs nor copies the tools. With --plugin-only, as the skill spec-init runs it, only this is done, and
// only in Claude Code. In any other harness, the script then only checks whether the git hooks have a copy to run.
//
// In a repository that uses the method, it also turns the git hooks on, checks the repository's setup, and has the agent
// tell the user what is wrong and which of the reviewer's settings are not confirmed or differ from their defaults.
//
// Everything that it tells the agent is written at the end, in the form that the harness reads: as text or, in Copilot
// (s-4h648t7483wv67w), Cursor (s-th8crfjnkbugbzy), Grok Build (s-5yejpmsuqsndd5z), Antigravity (s-zxj7zu5attznvtd), OpenCode and Pi
// (s-dj9er8zyus2p42z), Gemini CLI (s-j3ytkvzn6uwby3d) and Qwen Code (s-k8qphu739ragm5t), as one JSON object. Grok Build only shows that text to the user, so the text is also kept for a later hook, which hands it to the agent.
//
// It throws where Node.js is older than the SpecSheriff tools need. The hook's command then runs without-node.sh, which has
// the agent tell the user so.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { cp } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { agent, inPackage, input, keep, madeFor, needed, newer, plugin, project, tools } from "./harness.mjs";

const env = process.env;
const home = env.HOME || homedir();
const claudeConfig = env.CLAUDE_CONFIG_DIR || `${home}/.claude`;
/** The default for the plugin's data directory in Claude Code, used where the user's git configuration names none. */
const defaultData = `${env.CLAUDE_CODE_PLUGIN_CACHE_DIR || `${claudeConfig}/plugins`}/data/specsheriff-specsheriff-marketplace`;

/** What the agent is told: the lines in the order in which they are added. */
export let report = "";
const tell = (line) => {
  report += `${line}\n`;
};

/** The text of the file, or "" where it cannot be read. */
const read = (path) => {
  try {
    return readFileSync(path, "utf8").replace(/^\uFEFF/, "");
  } catch {
    return "";
  }
};
/** The JSON that the file holds, or {} where it cannot be read. */
const json = (path) => {
  try {
    return JSON.parse(read(path)) ?? {};
  } catch {
    return {};
  }
};
/** What git prints, without the last line break, or null where git fails. */
const git = (...args) => {
  const run = spawnSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
  return run.status === 0 ? run.stdout.replace(/\r?\n$/, "") : null;
};
/** Whether the skill spec-init runs this script. */
const forSkill = process.argv.includes("--plugin-only");
/**
 * The path that spec-init passes as `--<name>=<path>`, or "" where the harness left the placeholder for that path in the skill's
 * text. A shell replaces such a placeholder with nothing, or leaves it as it is.
 */
const passed = (name) => {
  const path = process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) ?? "";
  return path.startsWith("${") ? "" : path;
};
/**
 * The plugin's data directory. Cursor gives the plugin none, so in Cursor the plugin uses the directory that Claude Code gives the
 * plugin (s-4mej6ccn7xu3d3p).
 *
 * Where spec-init runs this script, the data directory is the path that Claude Code put into the skill's text. In any other harness,
 * it is "". Grok Build can also put a path into that text, but it then replaces ${GROK_PLUGIN_DATA} too, which Claude Code never does
 * (s-ttsc8tpnu46q53s).
 */
const data = (() => {
  if (inPackage) return "";
  if (forSkill) return passed("grok-data") ? "" : passed("data");
  if (agent === "cursor") return git("config", "--global", "--get", "specsheriff.claudePluginData") || defaultData;
  return (agent === "antigravity" ? env.PLUGIN_DATA : env.CLAUDE_PLUGIN_DATA) ?? "";
})();
/** Writes `value` to the user's git configuration, unless `key` holds it there already. */
const remember = (key, value) => {
  if (git("config", "--global", "--get", key) !== value) git("config", "--global", key, value);
};
/** Runs a script with this Node.js, and adds its standard output to what the agent is told. The script reads this hook's input. */
const script = (path, ...args) => {
  const run = spawnSync(process.execPath, [path, ...args], { input, encoding: "utf8", stdio: [input === undefined ? "inherit" : "pipe", "pipe", "ignore"], maxBuffer: Infinity, windowsHide: true });
  report += run.stdout ?? "";
};
/** The settings of each runner with their defaults. */
const RUNNERS = {
  claude: { claudeModel: "opus", claudeFallbackModel: "sonnet", claudeEffort: "high" },
  codex: { codexModel: "", codexEffort: "high" },
  agy: { agyModel: "", agyEffort: "high" },
  gemini: { geminiModel: "pro", geminiEffort: "" },
  qwen: { qwenModel: "", qwenEffort: "" },
};
/** What an empty default means, for each setting whose default is empty. */
const EMPTY = {
  codexModel: "empty, the model Codex chooses for the signed-in account",
  agyModel: "empty, the model that Antigravity CLI chooses",
  geminiEffort: "empty, the reasoning effort that Gemini CLI chooses",
  qwenModel: "empty, the model that the user has chosen in Qwen Code",
  qwenEffort: "empty, the reasoning effort that the user has chosen in Qwen Code",
};
/** The version that the release file of the set of SpecSheriff tools in `dir` states. */
const releaseOf = (dir) => read(`${dir}/release`).split(/\s/)[0];

const need = needed(inPackage ? tools : plugin);
if (newer(need, process.versions.node)) throw new Error(`the SpecSheriff tools need Node.js ${need} or later, and this machine runs Node.js ${process.versions.node}`);

if (forSkill && !data) {
  // The hook makes the copy when a session starts, so in a session older than the plugin there may be none yet (s-ttsc8tpnu46q53s).
  if (![...recorded(), defaultData].some((dir) => existsSync(`${dir}/dist/cli.js`))) {
    process.stdout.write("SpecSheriff: the git hooks would find no copy of the SpecSheriff tools on this machine. The plugin's hook makes that copy when a session starts. Tell the user to start a new session of this agent and to run spec-init again there. Then stop, without carrying out the other steps of spec-init.\n");
  }
  process.exit(0);
}

// The SpecSheriff tools (s-9acdarufnkp3wkk). The reason why they could not be installed is kept for
// the agent, which is told it only in a repository that uses the method.
const installation = inPackage ? { status: 0 } : spawnSync(process.execPath, [`${plugin}/hooks/packages.mjs`, plugin], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], windowsHide: true });
const installed = installation.status === 0;

if (data) {
  await copyTools();
  // Each harness that gives the plugin a data directory of its own has a key of its own (s-4mej6ccn7xu3d3p).
  remember(`specsheriff.${["copilot", "grok", "antigravity"].includes(agent) ? agent : "claude"}PluginData`, data);
}
// Only Claude Code asks the user for the plugin's options (s-zc7kgjcecj8cnyy).
if (agent === "claude") writeOptions();
if (!forSkill) {
  const folder = agent === madeFor ? env.CLAUDE_PROJECT_DIR || "." : project;
  const root = folder && git("-C", folder, "rev-parse", "--show-toplevel");
  if (root && existsSync(`${root}/sheriff.config.json`)) {
    let done = false;
    try {
      await inProject(root);
      done = true;
    } finally {
      // Where this script fails in Cursor or in Antigravity, without-node.sh writes an answer too, and each of these harnesses reads only one JSON object.
      // In OpenCode and Pi, the plugin's code then gives the agent the error, and in Gemini CLI and Qwen Code, the project's hook file does.
      if (report && (done || !(inPackage || ["cursor", "antigravity"].includes(agent)))) give(report);
    }
  }
}

/** Gives the harness `text` for the agent, in the form that the harness reads when a session starts. */
function give(text) {
  const started = { hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: text } };
  const form = {
    copilot: { additionalContext: text }, cursor: { additional_context: text }, grok: { systemMessage: text },
    antigravity: { injectSteps: [{ systemMessage: { systemMessage: text } }] }, opencode: { text }, pi: { text }, gemini: started, qwen: started,
  }[agent];
  keep(text);
  process.stdout.write(form ? JSON.stringify(form) : text);
}

/**
 * Copies the SpecSheriff tools into the data directory, and puts the plugin's file `agent` and an empty node_modules/ beside the copy's dist/. The
 * git hooks run a copy only where node_modules/ exists. The script makes the copy
 * only once the SpecSheriff tools are installed, and only where the directory holds no copy or one of an earlier release
 * (s-4mej6ccn7xu3d3p). A session may still run an earlier release, for example in a Claude Code process started before the
 * plugin was updated. This way, such a session never makes the git hooks of every project run its earlier release again.
 */
async function copyTools() {
  if (!installed || (existsSync(`${data}/release`) && !newer(releaseOf(tools), releaseOf(data)))) return;
  const fresh = `${data}.new.${process.pid}`;
  mkdirSync(dirname(data), { recursive: true });
  rmSync(fresh, { recursive: true, force: true });
  await cp(tools, fresh, { recursive: true });
  copyFileSync(`${plugin}/agent`, `${fresh}/agent`);
  mkdirSync(`${fresh}/node_modules`);
  // The texts that wait there for other sessions of Grok Build are kept.
  if (existsSync(`${data}/sessions`)) renameSync(`${data}/sessions`, `${fresh}/sessions`);
  rmSync(data, { recursive: true, force: true });
  renameSync(fresh, data);
}

/**
 * Writes the settings of the runner claude that the user set in the plugin's options into the user's git configuration.
 * Each option offers a list of values. The user can write another value, such as the name of a model, in Claude Code's
 * settings file, but Claude Code does not pass such a value to the hook. This function reads it from pluginConfigs in that file, under the
 * plugin's id (s-zbetn7hsz4cp2xn). The id names a marketplace, and so does the name of the data directory, which has the form
 * specsheriff-<marketplace>. In that name, each character other than a letter, a digit, _ or - is replaced by -. An id
 * that names the marketplace exactly takes precedence.
 */
function writeOptions() {
  const market = basename(data.replaceAll("\\", "/")).replace(/^specsheriff-/, "");
  const configs = data ? (json(`${claudeConfig}/settings.json`).pluginConfigs ?? {}) : {};
  const ids = Object.keys(configs).filter((id) => id.startsWith("specsheriff@"));
  const id = ids.find((id) => id === `specsheriff@${market}`) ?? ids.find((id) => id.slice(12).replace(/[^A-Za-z0-9_-]/g, "-") === market);
  const keys = ["claudeModel", "claudeFallbackModel", "claudeEffort"];
  let given = 0;
  for (const key of keys) {
    const value = env[`CLAUDE_PLUGIN_OPTION_${key.toUpperCase()}`] || configs[id]?.options?.[key];
    if (!value || typeof value !== "string") continue;
    given++;
    remember(`specsheriff.review.${key}`, value);
  }
  // Claude Code's dialog has asked the user about every setting that the user set there, so where the user set all of them,
  // the agent is not to ask about them again.
  if (given === keys.length) remember("specsheriff.review.claudeAsked", "true");
}

/** Carries out the steps of a session start that apply only to a repository that uses SpecSheriff, here the one at `root`. */
async function inProject(root) {
  // The git hooks are turned on before the checks of the repository's setup (s-jgcveum8dwdnyzr).
  if (!git("-C", root, "config", "core.hooksPath") && git("-C", root, "config", "core.hooksPath", ".githooks") !== null) {
    tell("SpecSheriff: the git hooks are turned on: core.hooksPath is .githooks");
  }
  if (!installed) {
    tell(`SpecSheriff: the agent's hooks and skills cannot run the SpecSheriff tools of this release, because these tools could not be installed into ${plugin}. So the hooks that run before an edit and before a shell command refuse every edit and every shell command. Why: ${installation.stdout?.trim() || installation.error?.message}`);
    tell("Tell the user all of this, quoting why, and tell the user that this hook tries the installation again when each new session starts.");
  }
  // The checks of the repository's setup, for Antigravity, for a harness that runs the scripts of the npm package, or for the agent of this plugin, each fault named for the user (s-y8rg2exffxayph4).
  if (installed) script(`${tools}/dist/session-checks.js`, root, agent === "antigravity" || inPackage ? agent : madeFor);
  reviewerSettings(await runnerOf(root));
  if (!installed) return;
  // Each chosen extension of the guidelines that the plugin does not deliver, with what can be done about it (s-eajb9dhnynmz77u).
  script(`${tools}/dist/missing-extensions.js`, root);
  // The findings in the log of the reviewer's refusals that have no recorded cause, which the agent is asked to analyse (s-fhn4trt5n7gnzvb).
  script(`${tools}/dist/refusals-session.js`, root);
  // The viewer of the specification: started where the settings turn that on, and told about this session (s-8hp4kz9xthqc6u8).
  script(`${tools}/dist/viewer-session.js`, "start", root);
}

/**
 * The runner that `sheriff review` would use for a commit in the project at `root`. It is the project's review.runner or, where
 * the project names none, the default runner of the set of SpecSheriff tools that the git hooks use. The git hooks use the set with
 * the highest release number among those that can run.
 */
async function runnerOf(root) {
  let runner = json(`${root}/sheriff.config.json`).review?.runner;
  if (!runner) {
    let found = inPackage ? tools : plugin;
    let version = "";
    // A set of tools can run as the git hooks judge it. A release earlier than 1.11.0 carries its packages in its own code.
    const consider = (dir, modules) => {
      if (!existsSync(`${dir}/release`) || newer(needed(dir), process.versions.node)) return;
      const release = releaseOf(dir);
      if (!newer("1.11.0", release) && !existsSync(modules)) return;
      if (!version || newer(release, version)) [found, version] = [dir, release];
    };
    for (const dir of [...recorded(), defaultData]) consider(dir, `${dir}/node_modules`);
    const cache = `${env.CODEX_HOME || `${home}/.codex`}/plugins/cache`;
    for (const market of entries(cache)) {
      for (const release of entries(`${cache}/${market}/specsheriff`)) {
        const dir = `${cache}/${market}/specsheriff/${release}`;
        consider(`${dir}/tools`, `${dir}/node_modules`);
      }
    }
    // Only the npm package's copy has no file `agent`. The code of the SpecSheriff tools chooses the runner by that file and by what is
    // installed on the machine (s-xr5xxa9cxf2mq5u). While the plugin's tools are not installed, there may be no such code to ask.
    runner = read(`${found}/agent`).trim();
    const code = [found, tools].map((dir) => `${dir}/dist/runner.js`).find((path) => existsSync(path));
    if (code) runner = (await import(pathToFileURL(code).href)).defaultRunner(runner || null);
  }
  return Object.hasOwn(RUNNERS, runner) ? runner : "claude";
}

/** The plugin's data directories that the user's git configuration names, one for each harness (s-4mej6ccn7xu3d3p). */
function recorded() {
  // Each line that git prints holds a key in lower case, a space and the directory.
  const lines = (git("config", "--global", "--get-regexp", "^specsheriff[.][a-z0-9-]+plugindata$") ?? "").split(/\r?\n/);
  return lines.map((line) => line.slice(line.indexOf(" ") + 1)).filter(Boolean);
}

/** The sorted names of what the directory `dir` contains, or none where it cannot be read. */
function entries(dir) {
  try {
    return readdirSync(dir).sort();
  } catch {
    return [];
  }
}

/**
 * Has the agent ask the user for the settings of `runner` that the user's git configuration lacks (s-p29yawkkkgk7kxb). It also has the agent tell
 * the user which settings differ from their defaults (s-nz83vj6screqddp). It does each of these two things once for each runner on each machine, and
 * changes none of the settings itself.
 */
function reviewerSettings(runner) {
  const defaults = Object.entries(RUNNERS[runner]).map(([name, value]) => ({ key: `specsheriff.review.${name}`, value, shown: value || EMPTY[name], now: git("config", "--get", `specsheriff.review.${name}`) }));
  const asked = `specsheriff.review.${runner}Asked`;
  const lacking = defaults.filter(({ now }) => now === null);
  if (git("config", "--get", asked) !== "true" && lacking.length) {
    tell(`SpecSheriff: the independent reviewer runs at this user's cost, on each commit that gives it something to judge, on each push that completes a task and when the agent asks it to approve nodes on this user's behalf. These settings of its runner ${runner} are not confirmed on this machine:`);
    for (const { key, shown } of lacking) tell(`  ${key}: default ${shown}`);
    tell("Offer the user each default to confirm or replace, and write each value they answer, the default included, with git config --global specsheriff.review.<setting> <value>. Write nothing they have not answered; until they do, each review runs at the default and says so. This is asked once on this machine.");
    git("config", "--global", asked, "true");
  }
  const compared = `specsheriff.review.${runner}ComparedWithDefaults`;
  if (git("config", "--get", compared) === "true") return;
  const differing = defaults.filter(({ now, value }) => now !== null && now !== value);
  if (differing.length) {
    tell(`SpecSheriff: on this machine, these settings of the independent reviewer's runner ${runner} differ from their defaults:`);
    for (const { key, value, shown, now } of differing) tell(`  ${key} is ${now || "empty"}, and its default is ${shown}: git config --global ${key} ${value || '""'}`);
    // The next session start writes an option of the plugin for Claude Code over the git configuration, so such a setting is reset
    // in the plugin's options. A hook in Codex cannot see those options, so for the runner claude the agent is given both ways.
    tell(
      runner === "claude"
        ? "Tell the user how to reset each of them to its default. Where the user set a setting in the options of the plugin for Claude Code, the user selects its default in the plugin's options, which /plugin configure opens for the plugin's id, such as specsheriff@specsheriff-marketplace. The selection takes effect when the next session starts. Otherwise, the git config command above resets the setting. This is said once on this machine."
        : "Tell the user how to reset each of them to its default with the git config command above. This is said once on this machine.",
    );
  }
  git("config", "--global", compared, "true");
}
