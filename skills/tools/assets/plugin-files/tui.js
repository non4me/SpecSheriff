// Loads the part of the SpecSheriff plugin that runs in the terminal interface of OpenCode 2. `sheriff init --agent opencode` writes this file,
// and a later release of it replaces the file unless the project has changed it.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// include copy.js

/** Waits until the version of the copy of the SpecSheriff tools is at least the one that this file names, and then loads that part of the plugin from it. Another process of OpenCode 2 runs ../specsheriff.js, which installs the copy. */
async function load(context) {
  while (!upToDate()) await new Promise((done) => setTimeout(done, 1000).unref());
  const { default: plugin } = await import(pathToFileURL(join(copy, "plugin", "opencode-terminal.js")).href);
  plugin.setup(context);
}

/** The project's root folder. This file is in the folder .opencode/plugins/specsheriff/ under it. */
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

export default {
  id: "specsheriff.terminal",
  setup(context) {
    // The terminal interface starts without waiting for this part of the plugin, and goes on without it where it cannot be loaded.
    if (existsSync(join(root, "sheriff.config.json"))) load(context).catch(() => {});
  },
};
