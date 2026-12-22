// The hook protocol of Claude Code (s-hj5xnuvwub55mmz).
import type { HookInput } from "../guard.ts";
import { blockJson, decisionJson, gitRoot, NOTHING, type HookProtocol } from "./protocol.ts";

export const claude: HookProtocol = {
  root: gitRoot,
  // Claude Code passes the input in the form that the checks read.
  read: (input) => input as HookInput,
  shell: (input) => (input.tool_name === "PowerShell" ? "powershell" : "bash"),
  // In the permission mode bypassPermissions, Claude Code ignores a hook's `ask`.
  unconfirmed: (input) =>
    input.permission_mode === "bypassPermissions"
      ? { why: "in the permission mode bypassPermissions Claude Code runs a command without asking the user", namesRequestApproval: true }
      : null,
  write(kind, outcome) {
    if (!outcome) return { ...NOTHING };
    // Every answer has exit code 0, so that any other code means that sheriff hook has failed.
    return { stdout: kind === "after-edit" ? blockJson(outcome) : decisionJson(outcome), stderr: "", code: 0 };
  },
};
