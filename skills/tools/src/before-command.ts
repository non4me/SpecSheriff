// The check that `sheriff hook before-command` makes before an agent's shell command (s-gp5r2hrv4bdjpyu). It implements
// s-bv6sfnm7q65pwk2 and s-jgn5784wyv78tg7: it reads the command from the hook's input and chooses the permission decision for the
// command, if any. What differs between harnesses, it takes from the hook protocol of the agent's harness.
//
// A command whose text contains a call to git with arguments that tell it to bypass the git hooks is denied, in every permission
// mode and in every harness, with a reason that tells the agent to ask the user to run the command themselves. The check finds
// such a call in the simple commands of the text, which it parses with the grammar of each shell that the protocol names
// (s-wmzzwuqkjwdjx7m).
//
// For any other command that approves a node, a harness that asks the user on the decision `ask` is told to ask. Where the
// protocol says that the harness would not ask, the command is denied, with a reason that tells the agent to ask the user to run
// the command themselves.
import { approvesNode } from "./approve-command.ts";
import { bypassesHooks } from "./bypass-command.ts";
import { loadConfig, ownerSettings, strictDefault } from "./config.ts";
import type { HookInput } from "./guard.ts";
import type { HookProtocol, Outcome } from "./hooks/protocol.ts";
import { simpleCommands, type Shell } from "./shell-commands.ts";

/** Whether the specification's strict flag is off in the repository at `root`. Where the settings cannot be read, the flag counts as on. */
function strictOff(root: string): boolean {
  try {
    return !ownerSettings(loadConfig(root), strictDefault(root)).strict;
  } catch {
    return false;
  }
}

/** Whether the command's text, as at least one of the shells `shells` reads it, contains a call to git with arguments that tell it to bypass the git hooks. A shell whose grammar cannot parse the text at all is passed over. */
async function bypassing(command: string, shells: readonly Shell[]): Promise<boolean> {
  for (const shell of shells) {
    try {
      if (bypassesHooks(await simpleCommands(command, shell))) return true;
    } catch {
      // The next shell's grammar may still parse the text.
    }
  }
  return false;
}

/** The permission decision for the shell command that `input` describes, under the hook protocol `protocol`, in the repository at `root`, or null where the command needs none. */
export async function decideCommand(input: HookInput, protocol: HookProtocol, root: string): Promise<Outcome | null> {
  const given: unknown = input?.tool_input?.command;
  const command = Array.isArray(given) ? given.join(" ") : typeof given === "string" ? given : "";
  if (command && (await bypassing(command, [protocol.shell(input)].flat()))) {
    return {
      decision: "deny",
      reason: `This command tells git to bypass the git hooks, which run the checks on a commit and on a push. Ask the user to run it themselves: ${command}`,
    };
  }
  if (!approvesNode(command)) return null;
  const unconfirmed = protocol.unconfirmed(input);
  if (!unconfirmed) return { decision: "ask", reason: "This command records the approval of a node with sheriff approve." };
  return {
    decision: "deny",
    reason:
      `This command records the approval of a node with sheriff approve, which the user must confirm, and ${unconfirmed.why}. Ask the user to run it themselves: ${command}` +
      (unconfirmed.namesRequestApproval && strictOff(root) ? " While the specification's strict flag is off, you can instead ask the independent reviewer to approve these nodes on an owner's behalf with sheriff request-approval." : ""),
  };
}
