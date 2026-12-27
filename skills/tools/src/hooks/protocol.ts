// What the hook protocols of the agents' harnesses share: the kinds of hook that `sheriff hook` serves, the outcome of a check
// and the answer to the harness (s-gp5r2hrv4bdjpyu).
import { spawnSync } from "node:child_process";
import type { HookInput } from "../guard.ts";
import type { Shell } from "../shell-commands.ts";

/** The kinds of hook that `sheriff hook` handles. */
export const KINDS = ["before-edit", "after-edit", "before-command"] as const;
export type HookKind = (typeof KINDS)[number];

/**
 * The decision of a check, with its reason. Before an edit it is a refusal, and before a shell command a permission decision. After an
 * edit or a shell command it is the decision `deny`, whose reason holds the refusals that the hook hands the agent.
 */
export interface Outcome {
  decision: "deny" | "ask";
  reason: string;
}

/** What `sheriff hook` writes to its standard output and to its standard error, and the code with which it exits. */
export interface Answer {
  stdout: string;
  stderr: string;
  code: number;
}

/** Why a harness runs a shell command without the user's confirmation, although a hook answered with the permission decision `ask`. */
export interface Unconfirmed {
  why: string;
  /** Whether the reason given for denying the command also names `sheriff request-approval` while the specification's strict flag is off. */
  namesRequestApproval: boolean;
}

/**
 * The hook protocol of an agent's harness: where the project's root is, how the input is read, which shell runs a command, whether
 * the harness asks the user to confirm a command, and how the answer is written.
 */
export interface HookProtocol {
  /** The project's root for a hook that the harness runs in `cwd`, or null where there is none. `input` reads the hook's input, for a harness that names the project only there. */
  root(cwd: string, input: () => unknown): string | null;
  /** The input of the hook of kind `kind`, in the form that the checks before an edit and before a shell command read. */
  read(input: unknown, kind: HookKind): HookInput;
  /** The shell that runs the command that the input describes, or, where the hook cannot tell which shell does, each shell that may run it. The checks parse the command with the grammar of each shell given. */
  shell(input: HookInput): Shell | readonly Shell[];
  /** Null where the harness responds to the permission decision `ask` by asking the user to confirm the command. Otherwise, the reason why it does not. */
  unconfirmed(input: HookInput): Unconfirmed | null;
  /** The answer to the harness for the outcome of the check; null stands for an outcome that neither refuses nor decides anything. `input` reads the hook's input, for a harness whose answer repeats a part of that input. */
  write(kind: HookKind, outcome: Outcome | null, input: () => unknown): Answer;
}

/** The answer that writes nothing and exits with code 0. */
export const NOTHING: Readonly<Answer> = { stdout: "", stderr: "", code: 0 };

/** The shell of a harness that runs every shell command with PowerShell on Windows and with a POSIX shell elsewhere. */
export const systemShell = (): Shell => (process.platform === "win32" ? "powershell" : "bash");

/** The root of the git repository that contains `cwd`, or null where `cwd` is in none. */
export function gitRoot(cwd: string): string | null {
  const run = spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd, encoding: "utf8" });
  const root = run.status === 0 ? run.stdout.trim() : "";
  return root || null;
}

/** The patch that deletes the file at `path`, in the form that `apply_patch` applies. */
export const deletionPatch = (path: string) => `*** Begin Patch\n*** Delete File: ${path}\n*** End Patch`;

/** A permission decision as the JSON that Claude Code, Codex CLI, Copilot and Grok Build read from a hook that runs before a tool call. */
export const decisionJson = (outcome: Outcome) =>
  JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: outcome.decision, permissionDecisionReason: outcome.reason } });

/** What a hook hands the agent after an edit or a shell command, as the JSON that Claude Code, Codex CLI and Grok Build read. */
export const blockJson = (outcome: Outcome) => JSON.stringify({ decision: "block", reason: outcome.reason });
