// The core command of the agent's hooks, `sheriff hook <kind> --agent <name>` (s-gp5r2hrv4bdjpyu).
import { existsSync } from "node:fs";
import { join } from "node:path";
import { decideCommand } from "../before-command.js";
import { guard } from "../guard.js";
import { afterEdit, sheriffAt } from "./after-edit.js";
import { claude } from "./claude.js";
import { codex } from "./codex.js";
import { copilot } from "./copilot.js";
import { cursor } from "./cursor.js";
import { grok } from "./grok.js";
import { KINDS, NOTHING } from "./protocol.js";
/** The hook protocol of each agent's harness, keyed by the name that the plugins' hook scripts pass to `sheriff hook`. */
export const PROTOCOLS = { claude, codex, copilot, cursor, grok };
/**
 * The answer that the hook of the kind `kind` gives to the harness of the agent named `agent`. The harness runs the hook in `cwd`
 * and passes `input` to it. Throws where the kind or the name is not one that `sheriff hook` accepts, or where no name is given. The input is read only
 * after both are known and the project's root contains `sheriff.config.json`, and only before an edit or a shell command. After an
 * edit or a shell command, `sheriff` runs each command of the SpecSheriff tools, by default as a process of its own.
 */
export async function runHook(kind, agent, input, cwd, sheriff) {
    if (!KINDS.includes(kind))
        throw new Error(`the kind of hook is before-edit, after-edit or before-command, not ${kind || "nothing"}`);
    if (agent === undefined)
        throw new Error("name the agent with --agent claude, --agent codex, --agent copilot, --agent cursor or --agent grok");
    const protocol = Object.hasOwn(PROTOCOLS, agent) ? PROTOCOLS[agent] : undefined;
    if (!protocol)
        throw new Error(`the agent is claude, codex, copilot, cursor or grok, not ${agent || "nothing"}`);
    const root = protocol.root(cwd);
    if (!root || !existsSync(join(root, "sheriff.config.json")))
        return { ...NOTHING };
    if (kind === "after-edit") {
        const found = afterEdit(root, sheriff ?? sheriffAt(root));
        return protocol.write(kind, found === null ? null : { decision: "deny", reason: found });
    }
    const event = protocol.read(JSON.parse((typeof input === "string" ? input : input()) || "{}"));
    let outcome;
    if (kind === "before-edit") {
        const reason = await guard(root, event);
        outcome = reason ? { decision: "deny", reason: `sheriff hook before-edit: ${reason}` } : null;
    }
    else {
        outcome = await decideCommand(event, protocol, root);
    }
    return protocol.write(kind, outcome);
}
