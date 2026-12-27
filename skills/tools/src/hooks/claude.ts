// The hook protocol of Claude Code (s-hj5xnuvwub55mmz).
import type { HookInput } from "../guard.ts";
import { blockJson, decisionJson, gitRoot, NOTHING, type HookKind, type HookProtocol } from "./protocol.ts";

/** The tools for which the plugin for Claude Code declares the hook that runs before an edit and the one that runs before a shell command (s-zh2vcr3xjumppg5). */
const DECLARED: Partial<Record<HookKind, readonly string[]>> = { "before-edit": ["Edit", "MultiEdit", "Write"], "before-command": ["Bash", "PowerShell"] };

export const claude: HookProtocol = {
  root: gitRoot,
  read(input, kind) {
    const { tool_name } = input as HookInput;
    if (DECLARED[kind]?.includes(tool_name ?? "") === false) {
      // Qwen Code can run the hooks of the plugin for Claude Code, but its tools have other names.
      throw new Error(`the hook that runs ${kind === "before-edit" ? "before an edit" : "before a shell command"} in Claude Code judges only the tools ${DECLARED[kind]!.join(", ")}, not ${String(tool_name)}. If this session runs in Qwen Code, tell the user that sheriff init --agent qwen sets SpecSheriff up there, and that the plugin for Claude Code has to be uninstalled from Qwen Code`);
    }
    // Claude Code passes the input in the form that the checks read.
    return input as HookInput;
  },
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
