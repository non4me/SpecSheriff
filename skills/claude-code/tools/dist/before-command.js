import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);
import {
  loadConfig,
  ownerSettings,
  strictDefault
} from "./chunk-3W2YS3JM.js";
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
var mode = "";
try {
  const input = JSON.parse(readFileSync(0, "utf8"));
  const given = input?.tool_input?.command;
  command = Array.isArray(given) ? given.join(" ") : typeof given === "string" ? given : "";
  mode = typeof input?.permission_mode === "string" ? input.permission_mode : "";
} catch {
}
function strictOff(root) {
  if (!root)
    return false;
  try {
    return !ownerSettings(loadConfig(root), strictDefault(root)).strict;
  } catch {
    return false;
  }
}
if (approvesNode(command)) {
  const codex = process.argv[2] === "codex";
  const decision = codex || mode === "bypassPermissions" ? {
    permissionDecision: "deny",
    permissionDecisionReason: codex ? `This command records the approval of a node with sheriff approve, which the user must confirm, and Codex CLI cannot ask the user to confirm a command. Ask the user to run it themselves: ${command}` : `This command records the approval of a node with sheriff approve, which the user must confirm, and in the permission mode bypassPermissions Claude Code runs a command without asking the user. Ask the user to run it themselves: ${command}` + (strictOff(process.argv[3]) ? " While the specification's strict flag is off, you can instead ask the independent reviewer to approve these nodes on an owner's behalf with sheriff request-approval." : "")
  } : {
    permissionDecision: "ask",
    permissionDecisionReason: "This command records the approval of a node with sheriff approve."
  };
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", ...decision } }));
}
