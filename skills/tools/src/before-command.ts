// The agent's hook runs this script before a shell command. The script carries out s-bv6sfnm7q65pwk2. It reads the command and
// the session's permission mode from its standard input, in the form in which the agent's harness provides them. It reads the
// name of the agent from its first argument and the repository's root from its second argument. For a command that approves a
// node, it writes to its standard output a permission decision in the form that the harness expects. Claude Code is told to ask
// the user to confirm the command, unless the session's permission mode is bypassPermissions, in which Claude Code runs every
// command without asking. In that mode, and in Codex CLI, which ignores a hook's `ask`, the command is denied, with a reason
// that tells the agent to ask the user to run the command themselves. While the specification's strict flag is off, that reason,
// when the harness is Claude Code, also names the command `sheriff request-approval`. For any other command, the script writes nothing.
import { readFileSync } from "node:fs";
import { approvesNode } from "./approve-command.ts";
import { loadConfig, ownerSettings, strictDefault } from "./config.ts";

let command = "";
let mode = "";
try {
  const input = JSON.parse(readFileSync(0, "utf8"));
  const given = input?.tool_input?.command;
  command = Array.isArray(given) ? given.join(" ") : typeof given === "string" ? given : "";
  mode = typeof input?.permission_mode === "string" ? input.permission_mode : "";
} catch {}

/** Whether the specification's strict flag is off in the repository at `root`. Where the settings cannot be read, the flag counts as on. */
function strictOff(root: string | undefined): boolean {
  if (!root) return false;
  try {
    return !ownerSettings(loadConfig(root), strictDefault(root)).strict;
  } catch {
    return false;
  }
}

if (approvesNode(command)) {
  const codex = process.argv[2] === "codex";
  const decision =
    codex || mode === "bypassPermissions"
      ? {
          permissionDecision: "deny",
          permissionDecisionReason: codex
            ? `This command records the approval of a node with sheriff approve, which the user must confirm, and Codex CLI cannot ask the user to confirm a command. Ask the user to run it themselves: ${command}`
            : `This command records the approval of a node with sheriff approve, which the user must confirm, and in the permission mode bypassPermissions Claude Code runs a command without asking the user. Ask the user to run it themselves: ${command}` +
              (strictOff(process.argv[3])
                ? " While the specification's strict flag is off, you can instead ask the independent reviewer to approve these nodes on an owner's behalf with sheriff request-approval."
                : ""),
        }
      : {
          permissionDecision: "ask",
          permissionDecisionReason: "This command records the approval of a node with sheriff approve.",
        };
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", ...decision } }));
}
