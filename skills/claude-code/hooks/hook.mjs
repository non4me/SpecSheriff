// Runs one of the agent's hooks (s-u29jvhueah3b2cp): `node hook.mjs <kind>`, where <kind> is session-start, before-edit,
// before-command or after-edit. When a session starts, session-start.mjs does the work, given the arguments after <kind>.
// Before an edit, before a shell command and after either of them, in a repository whose root contains sheriff.config.json,
// `sheriff hook` does the work and answers in the hook protocol of the agent that the file `agent` of the plugin's tools
// names (s-gp5r2hrv4bdjpyu). Copilot runs the plugin for Claude Code too, but in the plugin's folder and with a hook protocol
// of its own (s-4h648t7483wv67w), so harness.mjs tells the two apart. Where `sheriff hook` cannot start, or exits with a code
// other than 0, which no hook protocol specifies for an answer, this script answers with the error (s-zgt989rnrc9nvhj).
// Claude Code, Codex CLI and Copilot read the same JSON for a refusal. For what the hook hands the agent after an edit or a
// shell command, Copilot reads a different JSON object from the one that Claude Code and Codex CLI read.
//
// An exit code other than 0 means that this script has failed. The command that runs it then runs without-node.sh.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { agent, plugin, project } from "./harness.mjs";

const FAILURES = {
  "before-edit": "sheriff hook could not judge the edit, which is therefore refused",
  "before-command": "sheriff hook could not judge the shell command, which is therefore refused",
  "after-edit": "sheriff hook could not run the checks after the edit or the shell command",
};
const kind = process.argv[2];

// Windows looks for a program in the current directory, here the project, before it looks on the PATH. This variable turns
// that off for every process that this script starts, so that no git.exe in a project runs in place of git.
process.env.NoDefaultCurrentDirectoryInExePath = "1";

/** The answer that gives the harness `reason`: a refusal before an edit or a shell command, and otherwise what is handed to the agent. */
const answer = (reason) =>
  JSON.stringify(
    kind === "after-edit"
      ? agent === "copilot" ? { additionalContext: reason } : { decision: "block", reason }
      : { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } },
  );

if (kind === "session-start") {
  await import("./session-start.mjs");
} else if (Object.hasOwn(FAILURES, kind)) {
  const found = spawnSync("git", ["-C", project, "rev-parse", "--show-toplevel"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
  const root = found.status === 0 ? found.stdout.trim() : "";
  if (root && existsSync(`${root}/sheriff.config.json`)) process.stdout.write(judged(root));
} else {
  throw new Error(`the kind of hook is session-start, before-edit, before-command or after-edit, not ${kind ?? "nothing"}`);
}

/** What `sheriff hook` answers in the project at `root`, or an answer that reports its error. */
function judged(root) {
  try {
    let input = "inherit";
    if (kind === "after-edit") {
      // The session is recorded for the viewer of the specification whatever the checks find (s-8hp4kz9xthqc6u8). That reads the
      // hook's input, which sheriff hook after-edit does not need.
      spawnSync(process.execPath, [`${plugin}/tools/dist/viewer-session.js`, "join", root], { stdio: ["inherit", "ignore", "ignore"], windowsHide: true });
      input = "ignore";
    }
    const run = spawnSync(process.execPath, [`${plugin}/tools/dist/cli.js`, "hook", kind, "--agent", agent], {
      encoding: "utf8", stdio: [input, "pipe", "pipe"], maxBuffer: Infinity, windowsHide: true,
    });
    if (run.status === 0) return run.stdout;
    return answer(`${FAILURES[kind]}: ${run.error?.message || run.stderr?.trim() || `exit code ${run.status ?? run.signal}`}`);
  } catch (error) {
    return answer(`${FAILURES[kind]}: ${error.message}`);
  }
}
