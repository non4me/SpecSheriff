// The hook protocol of Claude Code (s-hj5xnuvwub55mmz).
import type { HookInput } from "../guard.ts";
import { decisionJson, gitRoot, NOTHING, type HookProtocol } from "./protocol.ts";

export const claude: HookProtocol = {
  root: gitRoot,
  // Claude Code passes the input in the form that the checks read.
  read: (input) => input as HookInput,
  write(kind, outcome) {
    if (!outcome) return { ...NOTHING };
    // Claude Code reads a permission decision for a shell command as JSON on standard output.
    if (kind === "before-command") return { stdout: decisionJson(outcome), stderr: "", code: 0 };
    // On exit code 2, Claude Code hands the agent what the hook writes to its standard error, and before an edit it also stops the edit.
    return { stdout: "", stderr: `${outcome.reason}\n`, code: 2 };
  },
};
