import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);
import "./chunk-DW76U43K.js";

// dist/before-command.js
import { readFileSync } from "node:fs";

// dist/approve-command.js
var TOOLS = /(?:sheriff(?:\.cmd|\.ps1)?|specsheriff-tools|cli\.js)["'\s]+approve(?![\w-])(?:["'\s]+([^\s"'()<>`;&|]+))?/g;
function approvesNode(command2) {
  return command2.split(/[;&|\r\n]/).some((part) => [...part.matchAll(TOOLS)].some(([, word]) => word !== "--withdraw"));
}

// dist/before-command.js
var command = "";
try {
  const given = JSON.parse(readFileSync(0, "utf8"))?.tool_input?.command;
  command = Array.isArray(given) ? given.join(" ") : typeof given === "string" ? given : "";
} catch {
}
if (approvesNode(command)) {
  const decision = process.argv[2] === "codex" ? {
    permissionDecision: "deny",
    permissionDecisionReason: `This command records the approval of a node with sheriff approve, which the user must confirm, and Codex CLI cannot ask the user to confirm a command. Ask the user to run it themselves: ${command}`
  } : {
    permissionDecision: "ask",
    permissionDecisionReason: "This command records the approval of a node with sheriff approve. Confirm it only where an owner of the node gave that approval, or where the SpecSheriff guidelines let the agent give it on an owner's behalf."
  };
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", ...decision } }));
}
