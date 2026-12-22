// The hook protocol of GitHub Copilot, in VS Code and in Copilot CLI (s-4h648t7483wv67w). Copilot runs the hooks of the plugin for
// Claude Code, but in the plugin's folder and with forms of its own for the input of an edit.
import { resolve } from "node:path";
import type { HookInput } from "../guard.ts";
import { decisionJson, gitRoot, NOTHING, systemShell, type HookProtocol } from "./protocol.ts";

/** The tools whose input is a shell command. Copilot also runs a hook before other tools, and all of them edit files. */
const SHELL_TOOLS = ["Bash", "PowerShell"];

/** The input of an edit in the form that the checks read. Throws where the input is in none of the forms that Copilot is known to use. */
function edit(input: { tool_name?: unknown; tool_input?: unknown; cwd?: string }): HookInput {
  const { tool_name: tool, tool_input: given, cwd } = input;
  if (tool === "Edit" && typeof given === "string" && given.trimStart().startsWith("*** Begin Patch")) return { ...input, tool_name: "apply_patch", tool_input: { command: given } };
  const { path, old_str, new_str, file_text } = (given ?? {}) as Record<string, unknown>;
  if (typeof path === "string" && path) {
    const file_path = resolve(cwd ?? "", path);
    if (tool === "Edit" && typeof old_str === "string" && typeof new_str === "string") {
      return { ...input, tool_name: tool, tool_input: { file_path, old_string: old_str, new_string: new_str } };
    }
    if (tool === "Write" && typeof file_text === "string") return { ...input, tool_name: tool, tool_input: { file_path, content: file_text } };
  }
  throw new Error(`Copilot passed the input of the tool ${String(tool)} in a form that sheriff hook does not know`);
}

export const copilot: HookProtocol = {
  root: (cwd) => gitRoot(process.env.COPILOT_PROJECT_DIR || cwd),
  read(input) {
    const given = input as HookInput;
    if (SHELL_TOOLS.includes(given.tool_name ?? "")) return given;
    // A relative path starts from the folder in which the session was started, never from the folder in which the hook runs.
    return edit({ ...given, cwd: process.env.COPILOT_PROJECT_DIR || given.cwd });
  },
  shell: systemShell,
  // On `ask`, Copilot asks the user, and denies the command where it cannot.
  unconfirmed: () => null,
  write(kind, outcome) {
    if (!outcome) return { ...NOTHING };
    return { stdout: kind === "after-edit" ? JSON.stringify({ additionalContext: outcome.reason }) : decisionJson(outcome), stderr: "", code: 0 };
  },
};
