// The core command of the agent's hooks, `sheriff hook <kind> --agent <name>` (s-gp5r2hrv4bdjpyu).
import { existsSync } from "node:fs";
import { join } from "node:path";
import { decideCommand } from "../before-command.ts";
import { guard } from "../guard.ts";
import { afterEdit, sheriffAt, type Sheriff } from "./after-edit.ts";
import { antigravity } from "./antigravity.ts";
import { claude } from "./claude.ts";
import { codex } from "./codex.ts";
import { copilot } from "./copilot.ts";
import { cursor } from "./cursor.ts";
import { gemini, qwen } from "./gemini-qwen.ts";
import { grok } from "./grok.ts";
import { opencode, pi } from "./plugin.ts";
import { KINDS, NOTHING, type Answer, type HookKind, type HookProtocol, type Outcome } from "./protocol.ts";

/** The hook protocol of each agent's harness, keyed by the name that the plugins' hook scripts pass to `sheriff hook`. */
export const PROTOCOLS: Readonly<Record<string, HookProtocol>> = { claude, codex, copilot, cursor, grok, antigravity, opencode, pi, gemini, qwen };

/** The items as a list in a sentence, with `or` before the last one. */
const either = (items: string[]) => `${items.slice(0, -1).join(", ")} or ${items.at(-1)}`;

/**
 * The answer that the hook of kind `kind` gives to the harness of the agent named `agent`. The harness runs the hook in `cwd`
 * and passes `input` to it. Throws where the kind or the name is not one that `sheriff hook` accepts, or where no name is given. The input is read
 * at most once, when a step first needs it. Where only the input names the project, it is read to find the root. Otherwise it is read only
 * before an edit or a shell command, and only in a project whose root contains `sheriff.config.json`. After an edit or a shell command, the
 * function `sheriff` runs each command of the SpecSheriff tools, by default as a process of its own.
 */
export async function runHook(kind: string, agent: string | undefined, input: string | (() => string), cwd: string, sheriff?: Sheriff): Promise<Answer> {
  if (!(KINDS as readonly string[]).includes(kind)) throw new Error(`the kind of hook is before-edit, after-edit or before-command, not ${kind || "nothing"}`);
  if (agent === undefined) throw new Error(`name the agent with ${either(Object.keys(PROTOCOLS).map((name) => `--agent ${name}`))}`);
  const protocol = Object.hasOwn(PROTOCOLS, agent) ? PROTOCOLS[agent] : undefined;
  if (!protocol) throw new Error(`the agent is ${either(Object.keys(PROTOCOLS))}, not ${agent || "nothing"}`);
  let read: { value: unknown } | undefined;
  const given = () => (read ??= { value: JSON.parse((typeof input === "string" ? input : input()) || "{}") }).value;
  const root = protocol.root(cwd, given);
  if (!root || !existsSync(join(root, "sheriff.config.json"))) return { ...NOTHING };
  if (kind === "after-edit") {
    const found = afterEdit(root, sheriff ?? sheriffAt(root));
    return protocol.write(kind, found === null ? null : { decision: "deny", reason: found }, given);
  }
  const event = protocol.read(given(), kind as HookKind);
  let outcome: Outcome | null;
  if (kind === "before-edit") {
    const reason = await guard(root, event);
    outcome = reason ? { decision: "deny", reason: `sheriff hook before-edit: ${reason}` } : null;
  } else {
    outcome = await decideCommand(event, protocol, root);
  }
  return protocol.write(kind as HookKind, outcome, given);
}
