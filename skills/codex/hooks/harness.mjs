// What the scripts of the agent's hooks need to know about the harness that runs them: the plugin's folder, the name of the
// agent whose hook protocol the harness has (s-gp5r2hrv4bdjpyu), the folder in which the session runs and, in Antigravity, OpenCode, Pi, Gemini CLI
// and Qwen Code, the hook's input. In Grok Build, the text written when a session starts also waits here for a hook that can hand it to the agent
// (s-5yejpmsuqsndd5z). The scripts also share the functions here that find which version of Node.js the SpecSheriff tools need, and whether the plugin's root lacks these tools.
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const env = process.env;

/** The harness that the hook's command names with the option --agent, or undefined where it names none. Each command declared to Antigravity names one, and so do the code of the plugin for OpenCode and Pi and the project's hook file for Gemini CLI or Qwen Code. */
const named = process.argv.includes("--agent") ? process.argv[process.argv.indexOf("--agent") + 1] : undefined;

/**
 * Whether these scripts are those of the plugin for OpenCode and Pi, which the npm package `specsheriff` contains beside the SpecSheriff tools (s-54zv8kp3kapmcwy).
 * The project's hook file for Gemini CLI or Qwen Code runs the same scripts (s-587nhdwch2m86re).
 */
export const inPackage = ["opencode", "pi", "gemini", "qwen"].includes(named);

/** The plugin's root. Antigravity does not set CLAUDE_PLUGIN_ROOT. If that variable is set in the environment of a hook that Antigravity runs, it names the root of another plugin. Both statements also hold for OpenCode, Pi, Gemini CLI and Qwen Code. */
export const plugin = (named !== "antigravity" && !inPackage && env.CLAUDE_PLUGIN_ROOT) || dirname(dirname(fileURLToPath(import.meta.url)));

/** The folder of the SpecSheriff tools: for the plugin for OpenCode and Pi, the copy of the npm package that contains the plugin, and for any other plugin, the folder in the plugin's root into which npm installs the tools (s-9acdarufnkp3wkk). */
export const tools = inPackage ? dirname(plugin) : `${plugin}/node_modules/specsheriff`;

/** The script that runs `sheriff` from the SpecSheriff tools. */
export const sheriff = inPackage ? `${tools}/dist/cli.js` : `${plugin}/hooks/sheriff.mjs`;

/** The text of `file`, a path or the file descriptor of the standard input, or "" where it cannot be read. */
const contents = (file) => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
};

/** The agent that the plugin is made for, as the plugin's file `agent` names it, or "" where that file cannot be read. The plugin for OpenCode and Pi has no such file. */
export const madeFor = contents(`${plugin}/agent`).trim();

/**
 * The harnesses that run the plugin for Claude Code besides Claude Code itself and Antigravity. For each hook of a plugin, each of them
 * sets the variable that `root` names. Grok Build sets Cursor's variable too, so Grok Build comes before Cursor in this list. Copilot and Cursor run a
 * hook in the plugin's folder and give the session's folder in the variable that `project` names.
 */
const HARNESSES = [
  { name: "copilot", root: "COPILOT_PLUGIN_ROOT", project: "COPILOT_PROJECT_DIR" },
  { name: "grok", root: "GROK_PLUGIN_ROOT" },
  { name: "cursor", root: "CURSOR_PLUGIN_ROOT", project: "CURSOR_PROJECT_DIR" },
];
const harness = madeFor === "claude" ? HARNESSES.find(({ name, root }) => (named ? name === named : env[root])) : undefined;

/** The name that is passed to `sheriff hook`. A name that the hook's command gives takes precedence over the variables that the harnesses set. */
export const agent = ((madeFor === "claude" || inPackage) && named) || harness?.name || madeFor;

/**
 * The text of the hook's input in Antigravity, OpenCode, Pi, Gemini CLI and Qwen Code, where only the input names the project (s-zxj7zu5attznvtd, s-dj9er8zyus2p42z,
 * s-j3ytkvzn6uwby3d, s-k8qphu739ragm5t). The input can be read only once, so it is read here, and each program that needs it is given this text. In any other harness, the value is undefined, and the program that needs the input reads it itself.
 */
export const input = agent === "antigravity" || inPackage ? contents(0) : undefined;
const fields = (() => {
  try {
    return JSON.parse(input) ?? {};
  } catch {
    return {};
  }
})();

/** In Antigravity, after an edit or a shell command, what the tool returned. */
export const result = String(fields.result ?? "");

/**
 * The folder in which the session runs. Where the harness names none, it is the folder in which the harness runs the hook. In
 * Antigravity, it is "" where the session runs in no folder, and undefined where the input does not say. In OpenCode, Pi, Gemini CLI and Qwen Code, the input always names it.
 */
export const project = input === undefined ? env[harness?.project] || "." : typeof fields.cwd === "string" ? fields.cwd : undefined;
if (inPackage && !project) throw new Error("the hook got no input with the field cwd, which names the folder in which the agent works");

/** Whether the version `a` is higher than the version `b`, the two compared as semantic versions, number by number. */
export const newer = (a, b) => {
  const numbers = (version) => version.split(".").map((part) => parseInt(part, 10) || 0);
  const [x, y] = [numbers(a), numbers(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
};

/**
 * The lowest version of Node.js that the package.json in `dir` names, or "" where that file cannot be read or names none. The package.json of the
 * plugin names the version that the SpecSheriff tools in the plugin's root need, and so does the package.json of those tools.
 */
export const needed = (dir) => {
  try {
    return String(JSON.parse(readFileSync(`${dir}/package.json`, "utf8")).engines?.node ?? "").replace(/^>=\s*/, "");
  } catch {
    return "";
  }
};

/** The version of the SpecSheriff tools that package-lock.json names and that the plugin's root, the folder `root`, lacks, or "" where that version is installed there. */
export function lacking(root) {
  const path = "node_modules/specsheriff";
  const { version } = JSON.parse(readFileSync(`${root}/package-lock.json`, "utf8")).packages[path];
  try {
    return JSON.parse(readFileSync(`${root}/${path}/package.json`, "utf8")).version === version ? "" : version;
  } catch {
    return version;
  }
}

/** The file in which the text written when this session started waits in Grok Build, or "" in any other harness. */
const waiting = agent === "grok" && env.CLAUDE_PLUGIN_DATA && /^[\w-]+$/.test(env.GROK_SESSION_ID ?? "") ? `${env.CLAUDE_PLUGIN_DATA}/sessions/${env.GROK_SESSION_ID}` : "";

/** Keeps `text` for the agent of this session, and deletes each text that has waited for more than a week, because its session must have ended by then. */
export function keep(text) {
  if (!waiting) return;
  const dir = dirname(waiting);
  mkdirSync(dir, { recursive: true });
  for (const name of readdirSync(dir)) if (statSync(`${dir}/${name}`).mtimeMs < Date.now() - 7 * 24 * 3600 * 1000) rmSync(`${dir}/${name}`, { force: true });
  writeFileSync(waiting, text);
}

/** The text that waits for the agent of this session, or "". It is taken only once: of two hooks that run at the same time, only one can rename the file in which the text waits. */
export function takeKept() {
  const taken = `${waiting}.${process.pid}`;
  try {
    if (waiting) renameSync(waiting, taken);
    else return "";
  } catch {
    return "";
  }
  const text = readFileSync(taken, "utf8");
  rmSync(taken);
  return text;
}
