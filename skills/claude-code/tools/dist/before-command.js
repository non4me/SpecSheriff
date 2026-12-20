import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);
import {
  parse
} from "./chunk-V5EVL5CV.js";
import {
  loadConfig,
  ownerSettings,
  strictDefault
} from "./chunk-GUQWNYGV.js";
import "./chunk-UTF2GJGU.js";
import "./chunk-DW76U43K.js";

// dist/before-command.js
import { readFileSync } from "node:fs";

// dist/approve-command.js
var TOOLS = /(?:sheriff(?:\.cmd|\.ps1)?|specsheriff-tools|cli\.js)["'\s\\`]+approve(?![\w-])(?:["'\s\\`]+([^\s"'()<>`;&|\\]+))?/g;
function approvesNode(command2) {
  return command2.replace(/[\\`]\r?\n/g, " ").split(/[;&|\r\n]/).some((part) => [...part.matchAll(TOOLS)].some(([, word]) => word !== "--withdraw"));
}

// dist/bypass-command.js
var VALUED = /* @__PURE__ */ new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--config-env", "--attr-source"]);
var VALUE_LETTERS = ["m", "F", "C", "c", "t", "u", "S"];
var HOOKS_PATH = "core.hookspath";
function bypassesHooks(commands) {
  return commands.some((words) => words.some((w, i) => namesGit(w) && bypassingArguments(words.slice(i + 1))));
}
function namesGit(word) {
  const last = word.split(/[/\\]/).pop().toLowerCase();
  return last === "git" || last === "git.exe";
}
function bypassingArguments(args) {
  if (args.some((a) => a.length >= "--no-v".length && "--no-verify".startsWith(a)))
    return true;
  let i = 0;
  const options = [];
  while (i < args.length && args[i].startsWith("-")) {
    const option = args[i];
    options.push([option, VALUED.has(option) ? args[++i] : void 0]);
    i++;
  }
  const subcommand = args[i];
  const rest = args.slice(i + 1);
  const hooksPath = (w) => w !== void 0 && w.toLowerCase().startsWith(HOOKS_PATH);
  for (const [option, value] of options) {
    if (option === "-c" && hooksPath(value) && value.slice(HOOKS_PATH.length) !== "=.githooks")
      return true;
    if (option === "--config-env" && hooksPath(value))
      return true;
    if (option.startsWith("--config-env=") && hooksPath(option.slice("--config-env=".length)))
      return true;
  }
  if (subcommand === "commit")
    return rest.some(skipsHooks);
  if (subcommand === "config") {
    const key = rest.findIndex((w) => w.toLowerCase() === HOOKS_PATH);
    if (key >= 0 && (key + 1 < rest.length && rest[key + 1] !== ".githooks" || rest.some((w) => ["--unset", "--unset-all", "unset"].includes(w))))
      return true;
    const section = rest.findIndex((w) => ["--remove-section", "remove-section", "--rename-section", "rename-section"].includes(w));
    if (section >= 0 && rest[section + 1]?.toLowerCase() === "core")
      return true;
  }
  return false;
}
function skipsHooks(word) {
  if (!/^-[A-Za-z]/.test(word))
    return false;
  const n = word.indexOf("n");
  return n > 0 && VALUE_LETTERS.every((l) => !word.includes(l) || n < word.indexOf(l));
}

// dist/shell-commands.js
var GRAMMARS = { bash: "tree-sitter-bash.wasm", powershell: "tree-sitter-powershell.wasm" };
async function simpleCommands(text, shell) {
  const tree = await parse(GRAMMARS[shell], text);
  const found = [];
  const visit = (n) => {
    if (n.type === "command")
      found.push(shell === "bash" ? bashWords(n) : powershellWords(n));
    for (const c of n.children)
      if (c)
        visit(c);
  };
  visit(tree.rootNode);
  return found;
}
function bashWords(command2) {
  const name = command2.childForFieldName("name");
  return [...name ? [bashWord(name)] : [], ...command2.childrenForFieldName("argument").filter((a) => a !== null).map(bashWord)];
}
function bashWord(n) {
  const t = n.text;
  switch (n.type) {
    case "command_name":
      return n.namedChildren.map((c) => bashWord(c)).join("");
    case "concatenation":
      return n.children.map((c) => bashWord(c)).join("");
    case "word":
      return t.replace(/\\\r?\n/g, "").replace(/\\(.)/gs, "$1");
    case "raw_string":
      return t.slice(1, -1);
    case "string":
      return t.slice(1, -1).replace(/\\\r?\n/g, "").replace(/\\([$`"\\])/g, "$1");
    case "translated_string":
      return t.slice(2, -1).replace(/\\\r?\n/g, "").replace(/\\([$`"\\])/g, "$1");
    case "ansi_c_string":
      return t.slice(2, -1).replace(/\\(.)/gs, (_, c) => ANSI_C[c] ?? c);
    default:
      return t;
  }
}
var ANSI_C = { n: "\n", t: "	", r: "\r", a: "\x07", b: "\b", e: "\x1B", E: "\x1B", f: "\f", v: "\v" };
function powershellWords(command2) {
  const words = [];
  for (const c of command2.namedChildren) {
    if (!c)
      continue;
    if (c.type === "command_name")
      words.push(backticks(c.text));
    else if (c.type === "command_name_expr")
      words.push(powershellWord(c));
    else if (c.type === "command_elements") {
      for (const e of c.namedChildren) {
        if (!e || e.type === "command_argument_sep" || e.type === "redirection")
          continue;
        if (e.type === "stop_parsing")
          words.push(...e.text.slice(3).trim().split(/\s+/).filter(Boolean));
        else
          words.push(powershellWord(e));
      }
    }
  }
  return words;
}
function powershellWord(n) {
  const t = n.text;
  switch (n.type) {
    case "generic_token":
    case "command_parameter":
      return backticks(t);
    case "expandable_string_literal":
      return backticks(t.slice(1, -1).replace(/""/g, '"'), true);
    case "verbatim_string_characters":
      return t.slice(1, -1).replace(/''/g, "'");
    case "expandable_here_string_literal":
      return backticks(t.replace(/^@"\r?\n/, "").replace(/\r?\n"@$/, ""), true);
    case "verbatim_here_string_characters":
      return t.replace(/^@'\r?\n/, "").replace(/\r?\n'@$/, "");
    default:
      return n.namedChildCount === 1 && n.text === n.namedChildren[0].text ? powershellWord(n.namedChildren[0]) : t;
  }
}
function backticks(text, inString = false) {
  return text.replace(/`(.)/gs, (_, c) => inString ? BACKTICK[c] ?? c : c);
}
var BACKTICK = { n: "\n", t: "	", r: "\r", "0": "\0", a: "\x07", b: "\b", e: "\x1B", f: "\f", v: "\v" };

// dist/before-command.js
var command = "";
var mode = "";
var tool = "";
try {
  const input = JSON.parse(readFileSync(0, "utf8"));
  const given = input?.tool_input?.command;
  command = Array.isArray(given) ? given.join(" ") : typeof given === "string" ? given : "";
  mode = typeof input?.permission_mode === "string" ? input.permission_mode : "";
  tool = typeof input?.tool_name === "string" ? input.tool_name : "";
} catch {
}
var codex = process.argv[2] === "codex";
function strictOff(root) {
  if (!root)
    return false;
  try {
    return !ownerSettings(loadConfig(root), strictDefault(root)).strict;
  } catch {
    return false;
  }
}
async function bypassing() {
  const shell = tool === "PowerShell" || codex && process.platform === "win32" ? "powershell" : "bash";
  try {
    return bypassesHooks(await simpleCommands(command, shell));
  } catch {
    return false;
  }
}
var decide = (decision) => process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", ...decision } }));
if (command && await bypassing()) {
  decide({
    permissionDecision: "deny",
    permissionDecisionReason: `This command tells git to bypass the git hooks, which run the checks on a commit and on a push. Ask the user to run it themselves: ${command}`
  });
} else if (approvesNode(command)) {
  decide(codex || mode === "bypassPermissions" ? {
    permissionDecision: "deny",
    permissionDecisionReason: codex ? `This command records the approval of a node with sheriff approve, which the user must confirm, and Codex CLI cannot ask the user to confirm a command. Ask the user to run it themselves: ${command}` : `This command records the approval of a node with sheriff approve, which the user must confirm, and in the permission mode bypassPermissions Claude Code runs a command without asking the user. Ask the user to run it themselves: ${command}` + (strictOff(process.argv[3]) ? " While the specification's strict flag is off, you can instead ask the independent reviewer to approve these nodes on an owner's behalf with sheriff request-approval." : "")
  } : {
    permissionDecision: "ask",
    permissionDecisionReason: "This command records the approval of a node with sheriff approve."
  });
}
