// What the scripts of the agent's hooks need to know about the harness that runs them: the plugin's folder, the name of the
// agent whose hook protocol the harness has (s-gp5r2hrv4bdjpyu), and the folder in which the session runs. In Grok Build, the
// text written when a session starts also waits here for a hook that can hand it to the agent (s-5yejpmsuqsndd5z). The scripts
// also share the functions here that find which version of Node.js the SpecSheriff tools need, and whether the plugin's root lacks these tools.
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const env = process.env;

export const plugin = env.CLAUDE_PLUGIN_ROOT || dirname(dirname(fileURLToPath(import.meta.url)));

/** The folder of the SpecSheriff tools that npm installs in the plugin's root (s-9acdarufnkp3wkk). */
export const tools = `${plugin}/node_modules/specsheriff`;

/** The agent that the plugin is made for, as the plugin's file `agent` names it, or "" where that file cannot be read. */
export const madeFor = (() => {
  try {
    return readFileSync(`${plugin}/agent`, "utf8").trim();
  } catch {
    return "";
  }
})();

/**
 * The harnesses that run the plugin for Claude Code besides Claude Code itself. Each sets the variable that `root` names for each
 * hook of a plugin. Grok Build sets Cursor's variable too, so Grok Build comes before Cursor in this list. Copilot and Cursor run a
 * hook in the plugin's folder and give the session's folder in the variable that `project` names.
 */
const HARNESSES = [
  { name: "copilot", root: "COPILOT_PLUGIN_ROOT", project: "COPILOT_PROJECT_DIR" },
  { name: "grok", root: "GROK_PLUGIN_ROOT" },
  { name: "cursor", root: "CURSOR_PLUGIN_ROOT", project: "CURSOR_PROJECT_DIR" },
];
const harness = madeFor === "claude" ? HARNESSES.find(({ root }) => env[root]) : undefined;

/** The name that is passed to `sheriff hook`. */
export const agent = harness?.name ?? madeFor;

/** The folder in which the session runs. Where the harness names none, it is the folder in which the harness runs the hook. */
export const project = env[harness?.project] || ".";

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
