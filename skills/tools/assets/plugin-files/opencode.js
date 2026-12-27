// Loads the SpecSheriff plugin into OpenCode. `sheriff init --agent opencode` writes this file, and a later release of it replaces the file
// unless the project has changed it.
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// include copy.js

// include run.js

// include load.js

/** The tools of OpenCode that edit files or run shell commands. */
const REFUSED = new Set(["write", "edit", "apply_patch", "patch", "bash", "shell"]);

/** What OpenCode loads when the plugin could not be loaded. OpenCode 1 calls `server`, and OpenCode 2 calls `setup`. */
function refusing(error) {
  const refuse = async ({ tool }) => {
    if (REFUSED.has(tool)) throw new Error(refusal("OpenCode", error));
  };
  return {
    id: "specsheriff",
    server: async () => ({ "tool.execute.before": refuse }),
    // OpenCode 1 calls `setup` too, but passes it no `tool`.
    setup: async ({ tool }) => {
      await tool?.hook("execute.before", refuse);
    },
  };
}

/** The project's root folder. This file is in the folder .opencode/plugins/ under it. */
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

export default existsSync(join(root, "sheriff.config.json"))
  ? await load("opencode.js").catch(refusing)
  : { id: "specsheriff", server: async () => ({}), setup: async () => {} };
