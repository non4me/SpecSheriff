// What the hook protocols of the agents' harnesses share: the kinds of hook that `sheriff hook` serves, the outcome of a check
// and the answer to the harness (s-gp5r2hrv4bdjpyu).
import { spawnSync } from "node:child_process";
/** The kinds of hook that `sheriff hook` handles. */
export const KINDS = ["before-edit", "after-edit", "before-command"];
/** The answer that writes nothing and exits with code 0. */
export const NOTHING = { stdout: "", stderr: "", code: 0 };
/** The shell of a harness that runs every shell command with PowerShell on Windows and with a POSIX shell elsewhere. */
export const systemShell = () => (process.platform === "win32" ? "powershell" : "bash");
/** The root of the git repository that contains `cwd`, or null where `cwd` is in none. */
export function gitRoot(cwd) {
    const run = spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd, encoding: "utf8" });
    const root = run.status === 0 ? run.stdout.trim() : "";
    return root || null;
}
/** The patch that deletes the file at `path`, in the form that `apply_patch` applies. */
export const deletionPatch = (path) => `*** Begin Patch\n*** Delete File: ${path}\n*** End Patch`;
/** A permission decision as the JSON that Claude Code, Codex CLI, Copilot and Grok Build read from a hook that runs before a tool call. */
export const decisionJson = (outcome) => JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: outcome.decision, permissionDecisionReason: outcome.reason } });
/** What a hook hands the agent after an edit or a shell command, as the JSON that Claude Code, Codex CLI and Grok Build read. */
export const blockJson = (outcome) => JSON.stringify({ decision: "block", reason: outcome.reason });
