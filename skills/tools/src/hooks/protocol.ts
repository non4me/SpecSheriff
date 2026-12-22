// What the hook protocols of the agents' harnesses share: the kinds of hook that `sheriff hook` serves, the outcome of a check
// and the answer to the harness (s-gp5r2hrv4bdjpyu).
import { spawnSync } from "node:child_process";
import type { HookInput } from "../guard.ts";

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

/** The hook protocol of an agent's harness: where the project's root is, how the input is read, and how the answer is written. */
export interface HookProtocol {
  /** The project's root for a hook that the harness runs in `cwd`, or null where there is none. */
  root(cwd: string): string | null;
  /** The hook's input in the form that the checks before an edit and before a shell command read. */
  read(input: unknown): HookInput;
  /** The answer to the harness for the outcome of the check; null stands for an outcome that neither refuses nor decides anything. */
  write(kind: HookKind, outcome: Outcome | null): Answer;
}

/** The answer that writes nothing and exits with code 0. */
export const NOTHING: Readonly<Answer> = { stdout: "", stderr: "", code: 0 };

/** The root of the git repository that contains `cwd`, or null where `cwd` is in none. */
export function gitRoot(cwd: string): string | null {
  const run = spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd, encoding: "utf8" });
  const root = run.status === 0 ? run.stdout.trim() : "";
  return root || null;
}

/** A permission decision as the JSON that Claude Code and Codex CLI read from a hook that runs before a tool call. */
export const decisionJson = (outcome: Outcome) =>
  JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: outcome.decision, permissionDecisionReason: outcome.reason } });

/** What a hook hands the agent after an edit or a shell command, as the JSON that Claude Code and Codex CLI read. */
export const blockJson = (outcome: Outcome) => JSON.stringify({ decision: "block", reason: outcome.reason });
