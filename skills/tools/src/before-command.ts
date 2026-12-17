// The agent's hook runs this script before a shell command. The script carries out s-bv6sfnm7q65pwk2 and s-jgn5784wyv78tg7. It
// reads the command, the tool that runs it and the session's permission mode from its standard input, in the form in which the
// agent's harness provides them. It reads the name of the agent from its first argument and the repository's root from its
// second argument. It writes to its standard output a permission decision in the form that the harness expects, or nothing.
//
// A command whose text contains a call to git with arguments that tell it to bypass the git hooks is denied, in every permission
// mode and in every harness, with a reason that tells the agent to ask the user to run the command themselves. The script finds
// such a call in the simple commands of the text, which it parses with the grammar of PowerShell for Claude Code's PowerShell tool
// and for Codex CLI on Windows, and with the grammar of Bash otherwise (s-wmzzwuqkjwdjx7m).
//
// For any other command that approves a node, Claude Code is told to ask the user to confirm the command, unless the session's
// permission mode is bypassPermissions, in which Claude Code runs every command without asking. In that mode, and in Codex CLI,
// which ignores a hook's `ask`, the command is denied, with a reason that tells the agent to ask the user to run the command
// themselves. While the specification's strict flag is off, that reason, when the harness is Claude Code, also names the command
// `sheriff request-approval`.
import { readFileSync } from "node:fs";
import { approvesNode } from "./approve-command.ts";
import { bypassesHooks } from "./bypass-command.ts";
import { loadConfig, ownerSettings, strictDefault } from "./config.ts";
import { simpleCommands, type Shell } from "./shell-commands.ts";

let command = "";
let mode = "";
let tool = "";
try {
  const input = JSON.parse(readFileSync(0, "utf8"));
  const given = input?.tool_input?.command;
  command = Array.isArray(given) ? given.join(" ") : typeof given === "string" ? given : "";
  mode = typeof input?.permission_mode === "string" ? input.permission_mode : "";
  tool = typeof input?.tool_name === "string" ? input.tool_name : "";
} catch {}
const codex = process.argv[2] === "codex";

/** Whether the specification's strict flag is off in the repository at `root`. Where the settings cannot be read, the flag counts as on. */
function strictOff(root: string | undefined): boolean {
  if (!root) return false;
  try {
    return !ownerSettings(loadConfig(root), strictDefault(root)).strict;
  } catch {
    return false;
  }
}

/** Whether the command's text contains a call to git with arguments that tell it to bypass the git hooks. Where the text cannot be parsed at all, the answer is no. */
async function bypassing(): Promise<boolean> {
  const shell: Shell = tool === "PowerShell" || (codex && process.platform === "win32") ? "powershell" : "bash";
  try {
    return bypassesHooks(await simpleCommands(command, shell));
  } catch {
    return false;
  }
}

const decide = (decision: { permissionDecision: string; permissionDecisionReason: string }) =>
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", ...decision } }));

if (command && (await bypassing())) {
  decide({
    permissionDecision: "deny",
    permissionDecisionReason: `This command tells git to bypass the git hooks, which run the checks on a commit and on a push. Ask the user to run it themselves: ${command}`,
  });
} else if (approvesNode(command)) {
  decide(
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
        },
  );
}
