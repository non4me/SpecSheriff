// The hook protocol of Codex CLI (s-ydsev4dacrnxrhe).
import type { HookInput } from "../guard.ts";
import { blockJson, decisionJson, gitRoot, NOTHING, systemShell, type HookProtocol } from "./protocol.ts";

export const codex: HookProtocol = {
  root: gitRoot,
  // Codex passes the input in the form that the checks read; a patch of `apply_patch` arrives as its command.
  read: (input) => input as HookInput,
  shell: systemShell,
  unconfirmed: () => ({ why: "Codex CLI cannot ask the user to confirm a command", namesRequestApproval: false }),
  write(kind, outcome) {
    if (outcome?.decision !== "deny") return { ...NOTHING };
    // After an edit or a shell command, Codex gives the agent the reason of a block in place of the tool's result.
    if (kind === "after-edit") return { stdout: blockJson(outcome), stderr: "", code: 0 };
    // Codex stops an edit or a shell command on a denial written as JSON; it ignores plain text written before a tool call.
    return { stdout: decisionJson(outcome), stderr: "", code: 0 };
  },
};
