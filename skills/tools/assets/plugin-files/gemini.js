// Runs SpecSheriff's hooks in Gemini CLI. `sheriff init --agent gemini` writes this file and declares it in .gemini/settings.json. A later release
// of `sheriff init` replaces the file unless the project has changed it.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** The name of Gemini CLI in the option --agent. */
const AGENT = "gemini";
/** What Gemini CLI reads as a refusal of an edit or a shell command. */
const refusal = (reason) => ({ decision: "deny", reason });
/** The event for which Gemini CLI runs the hook after an edit or a shell command. */
const AFTER = "AfterTool";

// include copy.js

// include run.js

// include hook.js
