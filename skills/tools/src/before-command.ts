// The check that `sheriff hook before-command` makes before an agent's shell command (s-gp5r2hrv4bdjpyu). It implements
// s-bv6sfnm7q65pwk2 and s-jgn5784wyv78tg7: it reads the command, the tool that runs it and the session's permission mode from the
// hook's input, and chooses the permission decision for the command, if any.
//
// A command whose text contains a call to git with arguments that tell it to bypass the git hooks is denied, in every permission
// mode and in every harness, with a reason that tells the agent to ask the user to run the command themselves. The check finds
// such a call in the simple commands of the text, which it parses with the grammar of PowerShell for Claude Code's PowerShell tool
// and for Codex CLI on Windows, and with the grammar of Bash otherwise (s-wmzzwuqkjwdjx7m).
//
// For any other command that approves a node, Claude Code is told to ask the user to confirm the command, unless the session's
// permission mode is bypassPermissions, in which Claude Code runs every command without asking. In that mode, and in Codex CLI,
// which ignores a hook's `ask`, the command is denied, with a reason that tells the agent to ask the user to run the command
// themselves. While the specification's strict flag is off, that reason, when the harness is Claude Code, also names the command
// `sheriff request-approval`.
import { approvesNode } from "./approve-command.ts";
import { bypassesHooks } from "./bypass-command.ts";
import { loadConfig, ownerSettings, strictDefault } from "./config.ts";
import type { HookInput } from "./guard.ts";
import type { Outcome } from "./hooks/protocol.ts";
import { simpleCommands, type Shell } from "./shell-commands.ts";

/** Whether the specification's strict flag is off in the repository at `root`. Where the settings cannot be read, the flag counts as on. */
function strictOff(root: string): boolean {
  try {
    return !ownerSettings(loadConfig(root), strictDefault(root)).strict;
  } catch {
    return false;
  }
}

/** Whether the command's text contains a call to git with arguments that tell it to bypass the git hooks. Where the text cannot be parsed at all, the answer is no. */
async function bypassing(command: string, shell: Shell): Promise<boolean> {
  try {
    return bypassesHooks(await simpleCommands(command, shell));
  } catch {
    return false;
  }
}

/** The permission decision for the shell command that `input` describes, for the agent named `agent`, in the repository at `root`, or null where the command needs none. */
export async function decideCommand(input: HookInput, agent: string, root: string): Promise<Outcome | null> {
  const given: unknown = input?.tool_input?.command;
  const command = Array.isArray(given) ? given.join(" ") : typeof given === "string" ? given : "";
  const mode = typeof input?.permission_mode === "string" ? input.permission_mode : "";
  const tool = typeof input?.tool_name === "string" ? input.tool_name : "";
  const codex = agent === "codex";
  const shell: Shell = tool === "PowerShell" || (codex && process.platform === "win32") ? "powershell" : "bash";
  if (command && (await bypassing(command, shell))) {
    return {
      decision: "deny",
      reason: `This command tells git to bypass the git hooks, which run the checks on a commit and on a push. Ask the user to run it themselves: ${command}`,
    };
  }
  if (!approvesNode(command)) return null;
  if (codex) {
    return {
      decision: "deny",
      reason: `This command records the approval of a node with sheriff approve, which the user must confirm, and Codex CLI cannot ask the user to confirm a command. Ask the user to run it themselves: ${command}`,
    };
  }
  if (mode === "bypassPermissions") {
    return {
      decision: "deny",
      reason:
        `This command records the approval of a node with sheriff approve, which the user must confirm, and in the permission mode bypassPermissions Claude Code runs a command without asking the user. Ask the user to run it themselves: ${command}` +
        (strictOff(root) ? " While the specification's strict flag is off, you can instead ask the independent reviewer to approve these nodes on an owner's behalf with sheriff request-approval." : ""),
    };
  }
  return { decision: "ask", reason: "This command records the approval of a node with sheriff approve." };
}
