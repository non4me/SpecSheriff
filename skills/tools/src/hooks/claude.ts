// The hook protocol of Claude Code (s-hj5xnuvwub55mmz).
import type { HookInput } from "../guard.ts";
import { decisionJson, gitRoot, NOTHING, type HookProtocol } from "./protocol.ts";

export const claude: HookProtocol = {
  root: gitRoot,
  // Claude Code passes the input in the form that the checks read.
  read: (input) => input as HookInput,
  write(kind, outcome) {
    if (!outcome) return { ...NOTHING };
    // Claude Code stops an edit on exit code 2 and hands the agent what the hook writes to its standard error.
    if (kind === "before-edit") return { stdout: "", stderr: `${outcome.reason}\n`, code: 2 };
    return { stdout: decisionJson(outcome), stderr: "", code: 0 };
  },
};
