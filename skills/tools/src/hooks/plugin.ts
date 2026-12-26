// The hook protocol of OpenCode and Pi (s-dj9er8zyus2p42z). They run no commands as hooks. Instead, they call the code of the plugin for
// OpenCode and Pi, and that code runs the agent's hooks with the input that this protocol reads.
import type { Edit, HookInput } from "../guard.ts";
import { absolute, patchPaths } from "../patch.ts";
import type { Shell } from "../shell-commands.ts";
import { gitRoot, NOTHING, type HookProtocol } from "./protocol.ts";

/** What the plugin's code passes to a hook. The arguments of the tool call are as the harness gave them to the plugin's code. */
interface Input {
  /** The folder in which the agent works. */
  cwd?: unknown;
  tool?: unknown;
  input?: unknown;
}

/**
 * The replacements that the arguments of the tool `edit` describe, or null where the arguments are in no known form. OpenCode gives one
 * replacement in the arguments themselves, and Pi gives a list of them.
 */
function replacements({ oldString, newString, replaceAll = false, edits }: Record<string, unknown>): Edit[] | null {
  if (edits === undefined) {
    if (typeof oldString !== "string" || typeof newString !== "string" || typeof replaceAll !== "boolean") return null;
    return [{ old_string: oldString, new_string: newString, replace_all: replaceAll }];
  }
  if (oldString !== undefined || newString !== undefined || !Array.isArray(edits) || !edits.length) return null;
  const pairs = edits.map((pair) => (pair ?? {}) as Record<string, unknown>);
  if (!pairs.every((pair) => typeof pair.oldText === "string" && typeof pair.newText === "string")) return null;
  return pairs.map((pair) => ({ old_string: pair.oldText as string, new_string: pair.newText as string }));
}

/** The hook protocol for the harness called `harness`, in which each shell command that is not a call of the tool `powershell` runs in one of the shells `shells`. */
const protocolOf = (harness: string, shells: () => readonly Shell[]): HookProtocol => {
  /** Throws where the harness may rewrite the path `path`, so that it would edit a file other than the one that sheriff hook judges. */
  const keptAsWritten = (path: string): string => {
    if (/^(~|file:)/i.test(path) || (process.platform === "win32" && path.startsWith("/"))) {
      throw new Error(`${harness} may rewrite the path ${path}, so sheriff hook cannot tell which file the edit changes. Give the path relative to the folder in which you work, or as an absolute path of this operating system`);
    }
    return path;
  };
  return {
    root(_, input) {
      const { cwd } = input() as Input;
      if (typeof cwd !== "string" || !cwd) throw new Error(`the plugin for OpenCode and Pi passed the input of a hook without the field cwd, which names the folder in which the agent works`);
      return gitRoot(cwd);
    },
    read(input): HookInput {
      const { tool, input: given } = input as Input;
      const cwd = (input as { cwd: string }).cwd;
      const args = (given ?? {}) as Record<string, unknown>;
      const { command, patchText, content } = args;
      if (["bash", "shell", "powershell"].includes(tool as string) && typeof command === "string") {
        return { cwd, tool_name: tool === "powershell" ? "PowerShell" : "Bash", tool_input: { command } };
      }
      if (["apply_patch", "patch"].includes(tool as string) && typeof patchText === "string") {
        patchPaths(patchText).forEach(keptAsWritten);
        return { cwd, tool_name: "apply_patch", tool_input: { command: patchText } };
      }
      const paths = [args.path, args.filePath].filter((path) => path !== undefined);
      if (paths.length === 1 && typeof paths[0] === "string" && paths[0]) {
        const file_path = absolute(cwd, keptAsWritten(paths[0]));
        if (tool === "write" && typeof content === "string") return { cwd, tool_name: "Write", tool_input: { file_path, content } };
        const edits = tool === "edit" ? replacements(args) : null;
        // The tool itself may also change a text that only resembles the one it is given, so the check judges only an edit whose texts are in the file.
        if (edits) return { cwd, tool_name: "MultiEdit", tool_input: { file_path, edits, exact: true } };
      }
      throw new Error(`${harness} passed the input of the tool ${String(tool)} in a form that sheriff hook does not know`);
    },
    shell: (input) => (input.tool_name === "PowerShell" ? "powershell" : shells()),
    unconfirmed: () => ({ why: `a program that runs ${harness} can answer a request for confirmation in the user's place`, namesRequestApproval: false }),
    write: (_, outcome) => (outcome ? { stdout: JSON.stringify({ text: outcome.reason }), stderr: "", code: 0 } : { ...NOTHING }),
  };
};

/** On Windows, the user's settings decide whether PowerShell or Bash runs OpenCode's shell commands. A hook does not see those settings. */
export const opencode = protocolOf("OpenCode", () => (process.platform === "win32" ? ["powershell", "bash"] : ["bash"]));
export const pi = protocolOf("Pi", () => ["bash"]);
