// The hook protocols of Gemini CLI (s-j3ytkvzn6uwby3d) and of Qwen Code (s-k8qphu739ragm5t). Qwen Code derives from Gemini CLI, so the two
// name their tools and arguments in nearly the same way. Qwen Code reads a refusal in the form in which Claude Code reads it.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { HookInput } from "../guard.ts";
import { absolute, fromRoot, outside } from "../patch.ts";
import { decisionJson, gitRoot, NOTHING, systemShell, type HookProtocol, type Outcome } from "./protocol.ts";

/** What differs between the two harnesses. */
interface Differences {
  /** The harness's name, as it appears in messages. */
  harness: string;
  /** The harness's tools that run a shell command. */
  shells: readonly string[];
  /** The tool that replaces text in a file, and its argument that makes it replace every occurrence. */
  edit: string;
  all: string;
  /** Whether the harness may resolve the path `given` to a file other than `path`, the absolute path that the check before an edit would judge. */
  elsewhere(given: string, path: string): boolean;
  /** The text that the harness replaces when the tool `edit` is called with the given arguments, `path` being the absolute path of the file in the repository at `root`. */
  replaced?(old: string, put: string, path: string, root: string | null): string;
  /** The JSON of a refusal. */
  refusal(outcome: Outcome): string;
  /** The event of the hook that runs after an edit or a shell command. */
  after: string;
  shell: HookProtocol["shell"];
}

const protocolOf = ({ harness, shells, edit, all, elsewhere, replaced, refusal, after, shell }: Differences): HookProtocol => {
  const folder = (input: unknown): string => {
    const { cwd } = (input ?? {}) as { cwd?: unknown };
    if (typeof cwd !== "string" || !cwd) throw new Error(`${harness} passed the input of a hook without the field cwd, which names the folder in which the session was started`);
    return cwd;
  };
  return {
    root: (_, input) => gitRoot(folder(input())),
    read(input): HookInput {
      const cwd = folder(input);
      const { tool_name: tool, tool_input } = input as { tool_name?: unknown; tool_input?: unknown };
      const args = (tool_input ?? {}) as Record<string, unknown>;
      const { command, content, old_string: old, new_string: put } = args;
      if (shells.includes(tool as string) && typeof command === "string") return { cwd, tool_name: "Bash", tool_input: { command } };
      const writes = tool === "write_file" && typeof content === "string";
      const replaces = tool === edit && typeof old === "string" && typeof put === "string";
      if ((writes || replaces) && typeof args.file_path === "string" && args.file_path) {
        const file_path = absolute(cwd, args.file_path);
        if (elsewhere(args.file_path, file_path)) {
          throw new Error(`${harness} may resolve the path ${JSON.stringify(args.file_path)} to another file, so sheriff hook cannot tell which file the edit changes. Give the path of the file exactly as the file system stores it. If the file's own name causes this, ask the user to make the edit`);
        }
        if (writes) return { cwd, tool_name: "Write", tool_input: { file_path, content } };
        // With an empty text to replace, the tool creates the file.
        if (!old) return { cwd, tool_name: "Write", tool_input: { file_path, content: put as string } };
        // The tool may also replace text that only resembles the given one, so the check itself refuses an edit whose text is not in the file.
        const old_string = replaced?.(old as string, put as string, file_path, gitRoot(cwd)) ?? (old as string);
        return { cwd, tool_name: "Edit", tool_input: { file_path, old_string, new_string: put as string, replace_all: args[all] === true, exact: true } };
      }
      throw new Error(`${harness} passed the input of the tool ${String(tool)} in a form that sheriff hook does not know`);
    },
    shell,
    unconfirmed: () => ({ why: `a program that runs ${harness} can answer a request for confirmation in the user's place`, namesRequestApproval: true }),
    write(kind, outcome) {
      if (!outcome) return { ...NOTHING };
      const stdout = kind === "after-edit" ? JSON.stringify({ hookSpecificOutput: { hookEventName: after, additionalContext: outcome.reason } }) : refusal(outcome);
      return { stdout, stderr: "", code: 0 };
    },
  };
};

export const gemini = protocolOf({
  harness: "Gemini CLI",
  shells: ["run_shell_command"],
  edit: "replace",
  all: "allow_multiple",
  // Gemini CLI drops a leading @ and each U+0000, and decodes %XX in the absolute path.
  elsewhere: (given, path) => given.startsWith("@") || given.includes("\0") || /%[0-9a-f]{2}/i.test(path),
  refusal: ({ reason }) => JSON.stringify({ decision: "deny", reason }),
  after: "AfterTool",
  shell: systemShell,
});

export const qwen = protocolOf({
  harness: "Qwen Code",
  shells: ["run_shell_command", "monitor"],
  edit: "edit",
  all: "replace_all",
  // Qwen Code removes whitespace around a path and, outside Windows, a backslash before some characters.
  elsewhere: (given) => given !== given.trim() || (process.platform !== "win32" && given.includes("\\")),
  replaced(old, put, path, root) {
    if (put || old.endsWith("\n")) return old;
    // Only a file in the repository is read, since the check judges no other.
    const held = root === null ? ".." : fromRoot(root, path);
    if (outside(held) || !existsSync(join(root!, held))) return old;
    const deleted = `${old.replaceAll("\r\n", "\n")}\n`;
    return readFileSync(join(root!, held), "utf8").replaceAll("\r\n", "\n").includes(deleted) ? deleted : old;
  },
  refusal: decisionJson,
  after: "PostToolUse",
  // On Windows, the way in which Qwen Code was started decides which shell runs a command, and a hook's input does not name that shell.
  shell: () => (process.platform === "win32" ? ["powershell", "bash"] : "bash"),
});
