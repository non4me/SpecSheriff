// Runs SpecSheriff's hooks in Qwen Code. `sheriff init --agent qwen` writes this file and declares it in .qwen/settings.json. A later release
// of `sheriff init` replaces the file unless the project has changed it.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** The name of Qwen Code in the option --agent. */
const AGENT = "qwen";
/** What Qwen Code reads as a refusal of an edit or a shell command. */
const refusal = (reason) => ({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } });
/** The event for which Qwen Code runs the hook after an edit or a shell command. */
const AFTER = "PostToolUse";

// include copy.js

// include run.js

// include hook.js
