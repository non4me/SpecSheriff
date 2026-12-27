// Loads the SpecSheriff plugin into Pi. `sheriff init --agent pi` writes this file, and a later release of it replaces the file unless the
// project has changed it.
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// include copy.js

// include run.js

// include load.js

/** The tools of Pi that edit files or run shell commands. */
const REFUSED = new Set(["write", "edit", "bash", "powershell"]);

/** What Pi loads when the plugin could not be loaded. */
const refusing = (error) => (pi) => {
  pi.on("tool_call", ({ toolName }) => (REFUSED.has(toolName) ? { block: true, reason: refusal("Pi", error) } : undefined));
};

/** The project's root folder. This file is in the folder .pi/extensions/ under it. */
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

export default existsSync(join(root, "sheriff.config.json")) ? await load("pi.js").catch(refusing) : () => {};
