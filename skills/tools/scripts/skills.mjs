// Writes the skills of the plugin for Codex CLI (s-2pdy9gw2jrjvfb4), of the npm package `specsheriff` (s-p83tx24zu8tydw6) and of the plugin for OpenCode and
// Pi (s-zfg8vs9gpper3bv). The plugin for Claude Code is the source of the skills. Each copy of a skill holds the source's text, except where an overlay replaces a part of it.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const source = fileURLToPath(new URL("../../claude-code/skills/", import.meta.url));

const ALL = ["spec", "spec-review", "spec-adopt", "spec-init", "spec-remove", "spec-settings", "spec-doctor"];

/** The command that runs `sheriff`, as the skills of the plugin for Claude Code name it. */
const SHERIFF = '`node "${CLAUDE_PLUGIN_ROOT}/hooks/sheriff.mjs"`';

/** Removes the paragraph that tells the agent what to do where its harness has not filled in the path to the plugin's root. */
const NO_PLACEHOLDERS = {
  skills: ALL,
  from: /\nIf the path in that command begins with `\$`[\s\S]*?is the plugin's root\.\n/,
  to: "",
};

/** Removes what `spec-init` and `spec-doctor` say about Antigravity. Of SpecSheriff's two plugins, Antigravity runs only the plugin for Claude Code. */
const NO_ANTIGRAVITY = {
  skills: ["spec-init", "spec-doctor"],
  from: /\nIf the path to this file contains `\.gemini\/config\/plugins\/`[\s\S]*?\.\n(?=\n)/,
  to: "",
};

/** Removes what `spec-init` says about the options of the plugin for Claude Code. */
const NO_OPTIONS = {
  skills: ["spec-init"],
  from: " A setting\n   that the user set as an option of this plugin must be changed in `/config`, since at the start of each\n   session the plugin overwrites that setting in the git configuration with the option's value.",
  to: "",
};

/** Removes what `spec-init` says to do before `sheriff init`: there is no plugin for Claude Code to prepare, and npm.js prepares the machine for the git hooks when it runs `sheriff init` (s-9hc55sfxyaxudej). */
const NO_PREPARATION = {
  skills: ["spec-init"],
  from: /\nFirst, run the following command with the Bash tool[\s\S]*?--plugin-only[^\n]*\n```\n/,
  to: "",
};

/** Has the owner, not the agent, run the command that records an approval, in a harness in which nothing asks the owner to confirm it. */
const APPROVED_BY_OWNER = {
  skills: ["spec-review"],
  from: "record the owner's\napproval with `sheriff approve <sid>...`. Write the call to `sheriff approve` in the text of the shell command\nitself, not in a script that the command runs. Name in that text every sid that the shell command passes to\n`sheriff approve`. Claude Code asks the user to confirm the shell command before it runs. The user knows\nwhat is being approved only from the text of the shell command (s-bv6sfnm7q65pwk2).",
  to: "give the\nowner the command that records the owner's approval, `node \"<tools>/dist/npm.js\" approve <sid>...`. The owner runs it\nin a terminal, at the root of the repository. Name in the command every sid that the owner agreed to. The owner\nknows what is being approved only from the text of the command (s-bv6sfnm7q65pwk2). Never run this command yourself,\nbecause nothing in this harness would have the owner confirm it.",
};

/** Has `spec-settings` name the npm package, not a plugin, as what delivers the extensions. */
const DELIVERED_BY_PACKAGE = [
  { skills: ["spec-settings"], from: /that the\s+plugin delivers\./, to: "that the\n   npm package delivers." },
  { skills: ["spec-settings"], from: "that the plugin no longer delivers", to: "that the npm package no longer delivers" },
];

/** What a skill of the plugin for Codex CLI holds in place of what the same skill of the plugin for Claude Code holds. */
export const CODEX = [
  {
    skills: ALL,
    from: SHERIFF,
    to: '`node "<plugin>/hooks/sheriff.mjs"`, `<plugin>` being the directory\nof this plugin, which holds this skill as `<plugin>/skills/<skill>/SKILL.md`',
  },
  // Codex fills in no path, so the text above already tells the agent where the plugin's root is.
  NO_PLACEHOLDERS,
  NO_ANTIGRAVITY,
  { skills: ["spec-init"], from: "its git hooks, the plugin declared for every clone,", to: "its git hooks, the agent's hooks for Codex," },
  { skills: ["spec-init"], from: 'sh "${CLAUDE_PLUGIN_ROOT}/hooks/check-node.sh"', to: 'sh "<plugin>/hooks/check-node.sh"' },
  { skills: ["spec-init"], from: 'node "${CLAUDE_PLUGIN_ROOT}/hooks/packages.mjs" "${CLAUDE_PLUGIN_ROOT}"', to: 'node "<plugin>/hooks/packages.mjs" "<plugin>"' },
  {
    // In the plugin for Codex CLI, packages.mjs makes the copy for the git hooks, and the plugin has no options.
    skills: ["spec-init"],
    from: /\nBefore step 1, run the command just above step 1[\s\S]*?--plugin-only[^\n]*\n```\n/,
    to: "",
  },
  { skills: ["spec-init"], from: "Run `sheriff init` at the root", to: "Run `sheriff init --agent codex` at the root" },
  { skills: ["spec-doctor"], from: "run `sheriff init` once.", to: "run `sheriff init --agent codex` once." },
  {
    skills: ["spec-init"],
    from: "runner is the first of `claude`, `codex`, `agy`, `gemini` and `qwen` whose CLI is installed on this\n   machine, or `claude` if",
    to: "runner is the first of `codex`, `claude`, `agy`, `gemini` and `qwen` whose CLI is installed on this\n   machine, or `codex` if",
  },
  NO_OPTIONS,
  {
    // `sheriff request-approval` finds only the messages typed into Claude Code, Antigravity CLI, OpenCode, Pi, Gemini CLI or Qwen Code (s-kjb577kk334zqaa).
    skills: ["spec-review"],
    from: "`sheriff request-approval` finds such a message only among those that the\n  owner typed into Claude Code, Antigravity CLI, OpenCode, Pi, Gemini CLI or Qwen Code. Use this option only\n  for a decision that the owner made in a session of one of these programs.",
    to: "`sheriff request-approval` cannot find a message that the owner typed in\n  Codex CLI. Never use this option for a decision that the owner made in a Codex CLI session.",
  },
  {
    skills: ["spec-review"],
    from: "Claude Code asks the user to confirm the shell command before it runs.",
    to: "The hook that runs before a shell command refuses such a command, and you ask the user to run it.",
  },
  { skills: ["spec-remove"], from: "its git hooks, the plugin declared for every clone", to: "its git hooks, the agent's hooks for Codex" },
  {
    skills: ["spec-remove"],
    from: "2. Also offer to remove the plugin from this machine. If the user agrees, run these commands at the root of\n   the repository:\n   - `claude plugin uninstall <id> --scope project`, which removes the plugin from this project's scope. Claude\n     Code installs it there when a session starts in this project if the plugin is installed in the user scope;\n   - `claude plugin uninstall <id>`, which removes the plugin from the user scope.\n\n   `<id>` is the id that `claude plugin list` shows for the plugin `specsheriff`. That id is\n   `specsheriff@specsheriff-marketplace`, unless the plugin was installed from another marketplace, such as\n   Anthropic's plugin directory. Any other project whose Claude Code settings declare the plugin keeps the plugin\n   installed in its own scope, and the git hooks of such a project keep running the SpecSheriff tools.\n\n   In Antigravity, run `agy plugin uninstall specsheriff` instead of these commands. It removes the plugin for\n   every project on this machine. You are running in Antigravity if the path to this file contains\n   `.gemini/config/plugins/`, or `.gemini\\config\\plugins\\` on Windows.",
    to: "2. Offer to remove the plugin from this machine as well, with `codex plugin remove specsheriff@<marketplace>`,\n   and run that command only if the user agrees. `<marketplace>` is the name of the marketplace from which the\n   plugin was installed. That name is the name of the folder that holds `specsheriff/` in `plugins/cache/` of Codex's\n   home, `$CODEX_HOME` or `~/.codex`. It is `specsheriff-marketplace`, unless the plugin was installed from another\n   marketplace, such as OpenAI's plugin directory. The plugin is installed for the user, not only for this project,\n   so uninstalling it also takes it away from every other project that uses SpecSheriff on this machine.",
  },
];

/**
 * What a skill in the npm package holds in place of what the same skill of the plugin for Claude Code holds. The MCP server replaces `<tools>` with the path
 * to the SpecSheriff tools that run the server (s-sy7wbwzt98jp2zt).
 */
export const NPM_PACKAGE = [
  { skills: ALL, from: SHERIFF, to: '`node "<tools>/dist/npm.js"`' },
  { skills: ALL, from: /installed in this\s+plugin's\s+root:/, to: "in the npm package `specsheriff`:" },
  NO_PLACEHOLDERS,
  NO_ANTIGRAVITY,
  {
    skills: ["spec"],
    from: "Run `sheriff guide --for <kind>[,<kind>...]` once, with all the kinds of work that you are about to do, and\n   read everything it prints. It prints in full the rules of the guidelines that this work needs, and the titles\n   of the other rules.",
    to: "Call the tool `guide` of the MCP server `specsheriff` once, with all the kinds of work that you are about to do\n   in its argument `for`, and read every page of its answer. It returns in full the rules of the guidelines that\n   this work needs, and the titles of the other rules.",
  },
  {
    skills: ["spec"],
    from: "From the printed titles, choose every other node that bears on the work at hand. Print these nodes with\n   `sheriff guide <sid>...`, and read them.",
    to: "From the returned titles, choose every other node that bears on the work at hand. Call `guide` with the sids of\n   these nodes in its argument `sids`, and read them.",
  },
  {
    skills: ["spec"],
    from: "run `sheriff guide --for` with\nthe kinds of work that the question concerns. Where the question concerns none of them, run `sheriff guide` without\narguments, which prints all",
    to: "call `guide` with the kinds\nof work that the question concerns in `for`. Where the question concerns none of them, call `guide` without arguments,\nwhich returns all",
  },
  { skills: ["spec"], from: "The printed titles include", to: "The returned titles include" },
  { skills: ["spec"], from: "print the node with `sheriff guide <sid>`\nand follow it.", to: "call `guide` with the sid of the node in\n`sids`, and follow the node." },
  { skills: ["spec"], from: "print the node with\n`sheriff show <sid>`, which", to: "read the node with\nthe tool `show`, which" },
  NO_PREPARATION,
  NO_OPTIONS,
  APPROVED_BY_OWNER,
  {
    skills: ["spec-remove"],
    from: /2\. Also offer to remove the plugin from this machine\.[\s\S]*?such a project keep running the SpecSheriff tools\.\n[\s\S]*?on Windows\.\n/,
    to: "2. Also offer to remove the declaration of the MCP server `specsheriff` from the settings of the harness in which\n   you are working. Find the file of those settings that declares the server, and tell the user which file it is\n   and whether it also applies to the user's other projects. If the user agrees, remove from that file the\n   declaration of this server and nothing else.\n",
  },
  ...DELIVERED_BY_PACKAGE,
];

/**
 * What a skill of the plugin for OpenCode and Pi holds in place of what the same skill of the plugin for Claude Code holds. An agent in Gemini CLI or Qwen Code
 * follows these skills too: the project's skill files tell it to read them (s-cd2c5abbsyvcq6h).
 */
export const OPENCODE_PI = [
  { skills: ALL, from: SHERIFF, to: '`node "<tools>/dist/npm.js"`. Derive `<tools>` from the path\nof the file from which you read this text, `<tools>/plugin/skills/<skill>/SKILL.md`' },
  { skills: ALL, from: /installed in this\s+plugin's\s+root:/, to: "in the npm package `specsheriff`:" },
  NO_PLACEHOLDERS,
  {
    ...NO_ANTIGRAVITY,
    to: "\nWhenever you run `sheriff init` or `sheriff doctor`, add the option `--agent` with the name of your harness. Your harness\nsets one of these environment variables for each shell command that you run:\n- `OPENCODE`: add `--agent opencode`;\n- `PI_CODING_AGENT`: add `--agent pi`;\n- `GEMINI_CLI`: add `--agent gemini`;\n- `QWEN_CODE`: add `--agent qwen`.\n",
  },
  NO_PREPARATION,
  NO_OPTIONS,
  APPROVED_BY_OWNER,
  {
    skills: ["spec-remove"],
    from: /1\. Run `sheriff remove`[\s\S]*on Windows\.\n/,
    to: "Run `sheriff remove` at the root of the repository and report what it prints: each git hook and each file and\ndeclaration for your harness that it removed, each one that it left as it was because it differs from what\n`sheriff init` writes, and `specs/` and `sheriff.bindings.json`, which stay because they belong to the project.\nRunning it again changes nothing.\n",
  },
  ...DELIVERED_BY_PACKAGE,
];

/**
 * Writes each skill, changed by `overlays`, to the folder `into`. `target` says in an error message what the skills are written for.
 *
 * The text or pattern that each overlay replaces must occur exactly once in each skill that the overlay names. So a change to a skill that leaves an
 * overlay out of date stops the build rather than slipping through unnoticed.
 */
export function writeSkills(into, overlays, target) {
  rmSync(into, { recursive: true, force: true });
  for (const skill of readdirSync(source)) {
    let text = readFileSync(join(source, skill, "SKILL.md"), "utf8");
    for (const overlay of overlays.filter((o) => o.skills.includes(skill))) {
      const found = text.split(overlay.from).length - 1;
      if (found !== 1) throw new Error(`skills/${skill}/SKILL.md holds ${found} times what ${target} replaces: ${overlay.from}`);
      text = text.replace(overlay.from, () => overlay.to);
    }
    mkdirSync(join(into, skill), { recursive: true });
    writeFileSync(join(into, skill, "SKILL.md"), text);
  }
}
