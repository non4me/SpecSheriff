// The hook protocol of Codex CLI (s-ydsev4dacrnxrhe).
import type { HookInput } from "../guard.ts";
import { decisionJson, gitRoot, NOTHING, type HookProtocol } from "./protocol.ts";

export const codex: HookProtocol = {
  root: gitRoot,
  // Codex passes the input in the form that the checks read; a patch of `apply_patch` arrives as its command.
  read: (input) => input as HookInput,
  // Codex stops an edit or a shell command on a denial written as JSON; it ignores plain text written before a tool call.
  write: (_kind, outcome) => (outcome?.decision === "deny" ? { stdout: decisionJson(outcome), stderr: "", code: 0 } : { ...NOTHING }),
};
