// The hook protocol of Cursor, the editor and the command-line agent `cursor-agent` (s-th8crfjnkbugbzy). Cursor runs the hooks that
// the plugin for Claude Code declares to it, in the plugin's folder.
import type { HookInput } from "../guard.ts";
import { absolute } from "../patch.ts";
import { deletionPatch, gitRoot, NOTHING, systemShell, type HookProtocol } from "./protocol.ts";

/** The folder in which the session was started. The hook itself runs in another folder. */
const sessionFolder = () => process.env.CURSOR_PROJECT_DIR || "";

export const cursor: HookProtocol = {
  root: (cwd) => gitRoot(sessionFolder() || cwd),
  read(input) {
    const given = input as HookInput;
    const { file_path, content, command } = (given.tool_input ?? {}) as Record<string, unknown>;
    if (given.tool_name === "Shell" && typeof command === "string") return { ...given, tool_name: "Bash", tool_input: { command } };
    if (typeof file_path === "string" && file_path) {
      const path = absolute(sessionFolder(), file_path);
      // Cursor gives the whole file as the edit would leave it, whichever way the agent edits the file.
      if (given.tool_name === "Write" && typeof content === "string") return { ...given, tool_input: { file_path: path, content } };
      if (given.tool_name === "Delete") return { ...given, tool_name: "apply_patch", tool_input: { command: deletionPatch(path) } };
    }
    throw new Error(`Cursor passed the input of the tool ${String(given.tool_name)} in a form that sheriff hook does not know`);
  },
  shell: systemShell,
  unconfirmed: () => ({ why: "Cursor runs a command without asking the user when a hook answers ask", namesRequestApproval: false }),
  write(kind, outcome) {
    if (!outcome) return { ...NOTHING };
    const { reason } = outcome;
    return { stdout: JSON.stringify(kind === "after-edit" ? { additional_context: reason } : { permission: "deny", user_message: reason, agent_message: reason }), stderr: "", code: 0 };
  },
};
