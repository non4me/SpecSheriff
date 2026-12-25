// The hook protocol of Antigravity, Google's coding agent, for the hooks that Antigravity calls native (s-zxj7zu5attznvtd).
import { randomBytes } from "node:crypto";
import { isAbsolute } from "node:path";
import type { Edit, HookInput } from "../guard.ts";
import { gitRoot, systemShell, type HookProtocol } from "./protocol.ts";

/** The fields that `sheriff hook` reads from the input that Antigravity passes to a hook. */
interface Input {
  /** The folder in which the agent works. The hook itself runs in another folder. */
  cwd?: unknown;
  toolCall?: { name?: unknown; args?: unknown };
  /** After a tool call, what the tool returned. */
  result?: unknown;
}

/**
 * The absolute path that the argument `Path` names, or null where it is neither an absolute path nor a URI that begins with `file://`.
 * Each `..` in a URI stays in the path, because the check before an edit judges both ways of resolving a `..` that follows a link
 * (s-4d7neeqqdhspdfw). Node's `fileURLToPath` would resolve the `..` first.
 */
function pathOf(given: unknown): string | null {
  if (typeof given !== "string") return null;
  const path = given.startsWith("file://") ? pathOfUri(given) : given;
  return isAbsolute(path) ? path : null;
}

/** The path that a URI beginning with `file://` names. On Windows, a machine's name in the URI becomes the start of a network path, as in Antigravity. */
function pathOfUri(uri: string): string {
  const path = decodeURIComponent(uri.slice("file://".length)).replace(/^localhost(?=[\\/])/i, "");
  if (process.platform !== "win32") return path;
  return path.replace(/^[\\/]+(?=[a-z]:)/i, "").replace(/^(?![a-z]:)(?=[^\\/])/i, "//");
}

/**
 * The replacements that the arguments of `edit_file` describe, each different from the others, or null where the arguments are in no
 * known form. Each line break is written as LF, the form in which the checks look for the text to replace.
 */
function replacements(args: Record<string, unknown>): Edit[] | null {
  const given = args.Edits ?? [];
  if (!Array.isArray(given)) return null;
  const edits = new Map<string, Edit>();
  for (const pair of given.length ? given : [args]) {
    const { Target, Replacement } = (pair ?? {}) as Record<string, unknown>;
    if (typeof Target !== "string" || !Target || typeof Replacement !== "string") return null;
    const edit = { old_string: Target.replaceAll("\r\n", "\n"), new_string: Replacement.replaceAll("\r\n", "\n"), replace_all: true };
    edits.set(JSON.stringify(edit), edit);
  }
  return [...edits.values()];
}

/**
 * The edits of a `MultiEdit` that have the effect of making all the replacements simultaneously, although the checks apply the edits
 * of a `MultiEdit` one after another. The first half of the edits puts a mark in place of each text to replace, and the second half puts
 * each new text in place of its mark. A mark consists of characters that Unicode sets aside for a program's internal use, and only of
 * those that none of the texts contains. The characters follow one another in a random order, so that nobody can write a mark into the
 * file beforehand.
 */
function atOnce(edits: Edit[]): Edit[] {
  const texts = edits.map((e) => e.old_string + e.new_string).join("");
  const free = Array.from({ length: 32 }, (_, i) => String.fromCharCode(0xfdd0 + i)).filter((c) => !texts.includes(c));
  if (free.length < 2) throw new Error("Antigravity passed an edit whose texts contain the characters that sheriff hook needs to judge it");
  const marks = edits.map(() => Array.from(randomBytes(128), (byte) => free[byte % free.length]).join(""));
  return [...edits.map((e, i) => ({ ...e, new_string: marks[i]! })), ...edits.map((e, i) => ({ ...e, old_string: marks[i]! }))];
}

export const antigravity: HookProtocol = {
  root(_, input) {
    const { cwd } = input() as Input;
    if (typeof cwd !== "string") throw new Error("Antigravity passed the input of a hook without the field cwd, which names the folder in which the agent works");
    return cwd ? gitRoot(cwd) : null;
  },
  read(input): HookInput {
    const { name, args: given } = (input as Input).toolCall ?? {};
    const args = (given ?? {}) as Record<string, unknown>;
    if (name === "run_command" && typeof args.CommandLine === "string") return { tool_name: "Bash", tool_input: { command: args.CommandLine } };
    const file_path = pathOf(args.Path);
    if (file_path && name === "write_file" && typeof args.Content === "string" && typeof (args.Append ?? false) === "boolean") {
      return { tool_name: "Write", tool_input: { file_path, content: args.Content, append: args.Append === true } };
    }
    const edits = file_path && name === "edit_file" ? replacements(args) : null;
    if (file_path && edits) {
      return edits.length === 1 ? { tool_name: "Edit", tool_input: { file_path, ...edits[0] } } : { tool_name: "MultiEdit", tool_input: { file_path, edits: atOnce(edits) } };
    }
    throw new Error(`Antigravity passed the input of the tool ${String(name)} in a form that sheriff hook does not know`);
  },
  shell: systemShell,
  // The input does not say whether the session was started with that option.
  unconfirmed: () => ({ why: "in a session started with --dangerously-skip-permissions Antigravity runs a command without asking the user", namesRequestApproval: false }),
  write(kind, outcome, input) {
    let answer = {};
    // The text replaces the tool's result, so it begins with that result.
    if (outcome && kind === "after-edit") answer = { overwriteResult: `${(input() as Input).result ?? ""}\n\n${outcome.reason}` };
    else if (outcome) answer = { decision: "deny", reason: outcome.reason };
    return { stdout: JSON.stringify(answer), stderr: "", code: 0 };
  },
};
