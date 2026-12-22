// The core command of the agent's hooks, `sheriff hook <kind> --agent <name>` (s-gp5r2hrv4bdjpyu).
import { existsSync } from "node:fs";
import { join } from "node:path";
import { decideCommand } from "../before-command.ts";
import { guard } from "../guard.ts";
import { afterEdit, sheriffAt, type Sheriff } from "./after-edit.ts";
import { claude } from "./claude.ts";
import { codex } from "./codex.ts";
import { copilot } from "./copilot.ts";
import { cursor } from "./cursor.ts";
import { grok } from "./grok.ts";
import { KINDS, NOTHING, type Answer, type HookKind, type HookProtocol, type Outcome } from "./protocol.ts";

/** The hook protocol of each agent's harness, keyed by the name that the plugins' hook scripts pass to `sheriff hook`. */
export const PROTOCOLS: Readonly<Record<string, HookProtocol>> = { claude, codex, copilot, cursor, grok };

/**
 * The answer that the hook of the kind `kind` gives to the harness of the agent named `agent`. The harness runs the hook in `cwd`
 * and passes `input` to it. Throws where the kind or the name is not one that `sheriff hook` accepts, or where no name is given. The input is read only
 * after both are known and the project's root contains `sheriff.config.json`, and only before an edit or a shell command. After an
 * edit or a shell command, `sheriff` runs each command of the SpecSheriff tools, by default as a process of its own.
 */
export async function runHook(kind: string, agent: string | undefined, input: string | (() => string), cwd: string, sheriff?: Sheriff): Promise<Answer> {
  if (!(KINDS as readonly string[]).includes(kind)) throw new Error(`the kind of hook is before-edit, after-edit or before-command, not ${kind || "nothing"}`);
  if (agent === undefined) throw new Error("name the agent with --agent claude, --agent codex, --agent copilot, --agent cursor or --agent grok");
  const protocol = Object.hasOwn(PROTOCOLS, agent) ? PROTOCOLS[agent] : undefined;
  if (!protocol) throw new Error(`the agent is claude, codex, copilot, cursor or grok, not ${agent || "nothing"}`);
  const root = protocol.root(cwd);
  if (!root || !existsSync(join(root, "sheriff.config.json"))) return { ...NOTHING };
  if (kind === "after-edit") {
    const found = afterEdit(root, sheriff ?? sheriffAt(root));
    return protocol.write(kind, found === null ? null : { decision: "deny", reason: found });
  }
  const event = protocol.read(JSON.parse((typeof input === "string" ? input : input()) || "{}"));
  let outcome: Outcome | null;
  if (kind === "before-edit") {
    const reason = await guard(root, event);
    outcome = reason ? { decision: "deny", reason: `sheriff hook before-edit: ${reason}` } : null;
  } else {
    outcome = await decideCommand(event, protocol, root);
  }
  return protocol.write(kind as HookKind, outcome);
}
