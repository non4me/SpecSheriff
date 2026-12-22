// What the scripts of the agent's hooks need to know about the harness that runs them: the plugin's folder, the name of the
// agent whose hook protocol the harness has (s-gp5r2hrv4bdjpyu), and the folder in which the session runs.
import { readFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const env = process.env;

export const plugin = env.CLAUDE_PLUGIN_ROOT || dirname(dirname(fileURLToPath(import.meta.url)));

/** The agent that the plugin is made for, as the file `agent` in the plugin's folder tools/ names it, or "" where that file cannot be read. */
export const madeFor = (() => {
  try {
    return readFileSync(`${plugin}/tools/agent`, "utf8").trim();
  } catch {
    return "";
  }
})();

/** The name that is passed to `sheriff hook`. Copilot runs the plugin for Claude Code and sets COPILOT_PLUGIN_ROOT for each of the plugin's hooks. */
export const agent = madeFor === "claude" && env.COPILOT_PLUGIN_ROOT ? "copilot" : madeFor;

/** The folder in which the session runs. Copilot runs a hook in the plugin's folder and names the session's folder in a variable. */
export const project = (agent === "copilot" && env.COPILOT_PROJECT_DIR) || ".";
