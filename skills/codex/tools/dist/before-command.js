// The script that the agent's hook runs before a shell command (s-bv6sfnm7q65pwk2). It reads the command from its standard input, as the
// agent's harness describes it, and the agent from its argument. For a command that approves a node, it writes the harness's
// permission decision to its standard output. Claude Code is told to ask the user to confirm the command. Codex CLI ignores a
// hook's `ask`, so it is told to deny the command. For any other command, nothing is written.
import { readFileSync } from "node:fs";
import { approvesNode } from "./approve-command.js";
let command = "";
try {
    const given = JSON.parse(readFileSync(0, "utf8"))?.tool_input?.command;
    command = Array.isArray(given) ? given.join(" ") : typeof given === "string" ? given : "";
}
catch { }
if (approvesNode(command)) {
    const decision = process.argv[2] === "codex"
        ? {
            permissionDecision: "deny",
            permissionDecisionReason: `This command records the approval of a node with sheriff approve, which the user must confirm, and Codex CLI cannot ask the user to confirm a command. Ask the user to run it themselves: ${command}`,
        }
        : {
            permissionDecision: "ask",
            permissionDecisionReason: "This command records the approval of a node with sheriff approve. Confirm it only where an owner of the node gave that approval, or where the SpecSheriff guidelines let the agent give it on an owner's behalf.",
        };
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", ...decision } }));
}
