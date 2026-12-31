import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { gitConfig, REPO } from "../repo.ts";
import { fakeRunners } from "../fake-runners.ts";
import { writeRefusals } from "../refusals-log.ts";
import { assertHeldIn, CODEX_PLUGIN, CODEX_TOOLS, codexCache, codexHome, codexHook, nodesIn, pathWithRunners, PLUGIN, withoutNode, TOOLS } from "../plugin.ts";
import { SCHEMA_VERSION } from "../fixture.ts";

const read = (path: string) => readFileSync(path, "utf8");
const json = (path: string) => JSON.parse(read(path));
const git = (root: string, ...args: string[]) => spawnSync("git", args, { cwd: root, encoding: "utf8" });

/** A repository set up for Codex by the command `sheriff init` of the SpecSheriff tools installed in the plugin for Codex CLI. It contains `sheriff.config.json` if `taking` is true. */
function setUpForCodex(taking = true): string {
  const root = mkdtempSync(join(tmpdir(), "sheriff-codex-project-"));
  git(root, "init", "-q");
  git(root, "config", "user.email", "owner@example.org");
  git(root, "config", "user.name", "Owner");
  const run = spawnSync(process.execPath, [`${CODEX_TOOLS}/dist/cli.js`, "init", "--agent", "codex"], { cwd: root, encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  git(root, "config", "--unset", "core.hooksPath");
  if (!taking) rmSync(join(root, "sheriff.config.json"));
  return root;
}

const patch = (...lines: string[]) => JSON.stringify({ tool_name: "apply_patch", tool_input: { command: ["*** Begin Patch", ...lines, "*** End Patch"].join("\n") } });
/** What Codex hands a hook that runs before a shell command. */
const shellCommand = (command: string) => JSON.stringify({ tool_name: "Bash", tool_input: { command } });

test("@spec s-2pdy9gw2jrjvfb4 the plugin for Codex CLI holds the skills, the wording of the guidelines, the scripts of the agent's hooks, a file named agent, a package.json and a package-lock.json, and declares no hooks", () => {
  const manifest = json(`${CODEX_PLUGIN}/.codex-plugin/plugin.json`);
  assert.equal(manifest.name, "specsheriff");
  assert.equal(manifest.version, json(`${PLUGIN}/.claude-plugin/plugin.json`).version);
  assert.equal(manifest.skills, "./skills/");
  // The skills of the SpecSheriff plugins: each skill of the plugin for Claude Code, adapted for Codex CLI, and no other.
  const skills = readdirSync(`${PLUGIN}/skills`).sort();
  assert.ok(skills.length > 0, "the plugin for Claude Code holds skills");
  assert.deepEqual(readdirSync(`${CODEX_PLUGIN}/skills`).sort(), skills);
  for (const skill of skills) assert.ok(existsSync(`${CODEX_PLUGIN}/skills/${skill}/SKILL.md`), skill);
  // The manifest names no hooks, and Codex finds none where it looks when a manifest names none: OpenAI's plugin
  // directory refuses a plugin that contains lifecycle hooks.
  assert.equal("hooks" in manifest, false);
  assert.equal("mcpServers" in manifest, false);
  assert.ok(!existsSync(`${CODEX_PLUGIN}/hooks/hooks.json`));
  // The four .sh scripts that the agent's hooks for Codex call exist only in this plugin. The other scripts are the same as in the plugin for Claude Code.
  const shared = ["check-node.sh", "harness.mjs", "hook.mjs", "packages.mjs", "session-start.mjs", "sheriff.mjs", "without-node.sh"];
  assert.deepEqual(readdirSync(`${CODEX_PLUGIN}/hooks`).sort(), [...shared, "after-edit.sh", "before-command.sh", "guard.sh", "session-start.sh"].sort());
  for (const script of shared) assert.equal(read(`${CODEX_PLUGIN}/hooks/${script}`), read(`${PLUGIN}/hooks/${script}`), script);
  // Installing the SpecSheriff tools writes node_modules/ and tools/ into the plugin's root, and neither of them is a part of the plugin.
  assert.deepEqual(readdirSync(CODEX_PLUGIN).filter((name) => !["node_modules", "tools"].includes(name)).sort(), [
    ".codex-plugin", "LICENSE", "README.md", "agent", "assets", "guidelines", "hooks", "package-lock.json", "package.json", "skills",
  ]);
});

test("@spec s-2pdy9gw2jrjvfb4 in the plugin for Codex CLI, guidelines/ contains the wording of every node of the SpecSheriff guidelines, of each extension of them and of the appendix of the tools, the file named agent contains the runner's name, codex, and hooks/check-node.sh prints a command that installs Node.js", () => assertHeldIn(CODEX_PLUGIN, "codex"));

test("@spec s-2pdy9gw2jrjvfb4 each of the agent's hooks that a project holds for Codex calls a script that the plugin for Codex CLI holds", () => {
  const root = setUpForCodex();
  const codex = codexHome(false);
  const plugin = `${codexCache(codex.home)}/0.0.0`;
  mkdirSync(`${plugin}/.codex-plugin`, { recursive: true });
  mkdirSync(`${plugin}/hooks`);
  writeFileSync(`${plugin}/.codex-plugin/plugin.json`, JSON.stringify({ name: "specsheriff", version: "0.0.0" }));
  // In place of each script that the plugin holds, a script that prints its own name.
  for (const script of readdirSync(`${CODEX_PLUGIN}/hooks`)) writeFileSync(`${plugin}/hooks/${script}`, `echo "called ${script}"\n`);
  const added = patch("*** Add File: a.txt", "+a");
  const calls = [["SessionStart", "{}", "session-start.sh"], ["PreToolUse", added, "guard.sh"], ["PreToolUse", shellCommand("ls"), "before-command.sh"], ["PostToolUse", added, "after-edit.sh"], ["PostToolUse", shellCommand("ls"), "after-edit.sh"]] as const;
  assert.deepEqual([...new Set(calls.map(([event]) => event))].sort(), Object.keys(json(join(root, ".codex", "hooks.json")).hooks).sort());
  for (const [event, input, script] of calls) assert.equal(codexHook(event, codex, root, input).stdout.trim(), `called ${script}`, event);
});

test("@spec s-2pdy9gw2jrjvfb4 the marketplace lists the plugin for Codex CLI by the relative path of its directory, beside the file listing the plugin for Claude Code", () => {
  const marketplace = json(join(REPO, ".agents", "plugins", "marketplace.json"));
  assert.equal(marketplace.name, "specsheriff-marketplace");
  assert.deepEqual(marketplace.plugins.map((p: any) => [p.name, p.source]), [["specsheriff", { source: "local", path: "./skills/codex" }]]);
  assert.ok(existsSync(join(REPO, ".claude-plugin", "marketplace.json")));
});

test("@spec s-2pdy9gw2jrjvfb4 the guide to the plugin for Codex CLI gives the commands that install it on a machine", () => {
  const guide = read(`${CODEX_PLUGIN}/README.md`);
  assert.ok(guide.includes("codex plugin marketplace add non4me/SpecSheriff@release"));
  assert.ok(guide.includes("codex plugin add specsheriff@specsheriff-marketplace"));
});

test("@spec s-2pdy9gw2jrjvfb4 the skills run sheriff through the plugin's script hooks/sheriff.mjs, which they locate from the path of their SKILL.md", () => {
  for (const skill of readdirSync(`${CODEX_PLUGIN}/skills`)) {
    const text = read(`${CODEX_PLUGIN}/skills/${skill}/SKILL.md`);
    assert.match(text, /node "<plugin>\/hooks\/sheriff\.mjs"/, skill);
    assert.doesNotMatch(text, /cli\.js|node_modules|\/tools\//, skill);
    assert.match(text, /<plugin>\/skills\/<skill>\/SKILL\.md/, skill);
    assert.doesNotMatch(text, /CLAUDE_PLUGIN_ROOT|begins with `\$`/, skill);
  }
});

test("@spec s-kq6wmdud9c7j2k9 each SpecSheriff plugin contains the skills spec, spec-review, spec-adopt, spec-init, spec-remove, spec-settings and spec-doctor, none of which sets a model or a reasoning effort", () => {
  for (const plugin of [PLUGIN, CODEX_PLUGIN]) {
    const skills = readdirSync(`${plugin}/skills`);
    for (const skill of ["spec", "spec-review", "spec-adopt", "spec-init", "spec-remove", "spec-settings", "spec-doctor"]) {
      assert.ok(skills.includes(skill) && existsSync(`${plugin}/skills/${skill}/SKILL.md`), `${plugin}: ${skill}`);
    }
    for (const skill of skills) {
      const text = read(`${plugin}/skills/${skill}/SKILL.md`);
      assert.doesNotMatch(text.split("---")[1] ?? "", /^(model|effort):/m, skill);
      assert.doesNotMatch(text, /--model|--effort/, skill);
    }
  }
});

test("@spec s-ttsc8tpnu46q53s immediately before spec-init runs sheriff init, it asks the user whether to run it. The question names the git hooks that sheriff init writes and turns on, each git hook of the repository that would then stop running, the other files that sheriff init writes or changes, including the instruction file for agents into which it writes SpecSheriff's block of instructions, and what the agent's harness then installs, updates or runs. Where spec-init runs sheriff init without the option --agent, the question also says that sheriff init declares the marketplace and the plugin for Claude Code, and that Claude Code updates the plugin automatically on each machine where a user has installed it", () => {
  for (const plugin of [PLUGIN, CODEX_PLUGIN]) {
    const step = initStep(plugin);
    for (const phrase of [
      /^1\. Ask the user whether to run `sheriff init`\. The question names the following:/,
      /- the git hooks that `sheriff init` writes into `\.githooks` and turns on;/,
      /- each git hook of the repository that would then stop running/,
      /the folder whose path `git rev-parse --git-path hooks` prints/,
      /- the other files that `sheriff init` writes or changes: `sheriff\.config\.json` and `specs\/_guidelines\/project\.json` where they are missing, and the instruction file for agents, such as `CLAUDE\.md` or `AGENTS\.md`, into which it writes SpecSheriff's block of instructions;/,
      /- what your harness then installs, updates or runs/,
      /Where you run `sheriff init` without the option `--agent`, it sets the project up for Claude Code\. The question then also says the following: - `sheriff init` declares the marketplace `specsheriff-marketplace` and the plugin for Claude Code in `\.claude\/settings\.json`; - Claude Code updates the plugin automatically on each machine where a user has installed it\./,
    ]) assert.match(step, phrase, `${plugin}: ${phrase}`);
    assert.ok(step.indexOf("The question names") < step.indexOf("Run `sheriff init"), `${plugin}: the question comes before sheriff init`);
  }
});

test("@spec s-ttsc8tpnu46q53s spec-init runs sheriff init only after the user has agreed in reply to its question, even where the agent's harness also shows a permission prompt for the command. The user's request to set the repository up is not that agreement. Where the user does not agree, spec-init stops without carrying out its other steps", () => {
  for (const plugin of [PLUGIN, CODEX_PLUGIN]) {
    const step = initStep(plugin);
    assert.match(step, /Run `sheriff init(?: --agent codex)?` at the root of the repository only after the user has agreed in reply to this question, even if your harness also shows a permission prompt for the command\./, plugin);
    assert.match(step, /The user's request to set the repository up is not that agreement\./, plugin);
    assert.match(step, /If the user does not agree, stop there, without carrying out the other steps of this skill\./, plugin);
  }
});

test("@spec s-ttsc8tpnu46q53s spec-init runs sheriff init, and in the plugin for Codex CLI it adds --agent codex. Then it asks the user for each item that sheriff.config.json lacks. The items are the glob patterns that match the code, the glob patterns that match the tests and the command that runs the tests. It writes each answer under its key in sheriff.config.json and warns that a pattern naming only a folder matches no file in it", () => {
  assert.match(read(`${PLUGIN}/skills/spec-init/SKILL.md`), /Run `sheriff init`/);
  assert.match(read(`${CODEX_PLUGIN}/skills/spec-init/SKILL.md`), /Run `sheriff init --agent codex`/);
  for (const plugin of [PLUGIN, CODEX_PLUGIN]) {
    const init = read(`${plugin}/skills/spec-init/SKILL.md`);
    const step = /^2\. Ask the owner for each of the following that `sheriff\.config\.json` lacks, and write each answer\s+there:([\s\S]*?)^3\. /m.exec(init);
    assert.ok(step, plugin);
    assert.ok(init.indexOf("Run `sheriff init") < step.index, `${plugin}: the questions come after sheriff init`);
    for (const key of ["code", "tests", "testCommand"]) assert.match(step[1]!, new RegExp(`under the key\\s+\`${key}\``), `${plugin}: ${key}`);
    assert.match(step[1]!, /the glob patterns that match the files holding the system's code/);
    assert.match(step[1]!, /the command that runs the tests/);
    assert.match(step[1]!, /`src\/\*\*\/\*\.ts`/);
    assert.match(step[1]!, /A pattern that is only a folder's\s+name matches none of the files inside that folder/);
  }
});

/** Step 1 of spec-init in `plugin`, in which the agent asks about `sheriff init` and runs it. Every run of whitespace in the step is replaced with one space. */
function initStep(plugin: string): string {
  const step = /^1\. [\s\S]*?(?=^2\. )/m.exec(read(`${plugin}/skills/spec-init/SKILL.md`));
  assert.ok(step, plugin);
  return step[0].replace(/\s+/g, " ").trim();
}

/** The sentence in a skill of the plugin for Claude Code that says how to tell whether the skill is running in Antigravity. Every run of whitespace in the sentence is replaced with one space. */
const IN_ANTIGRAVITY = "If the path to this file contains `.gemini/config/plugins/`, or `.gemini\\config\\plugins\\` on Windows, you are running in Antigravity.";

test("@spec s-ttsc8tpnu46q53s spec-init in the plugin for Claude Code adds --agent antigravity to sheriff init where its SKILL.md is inside the directory in which Antigravity keeps installed plugins. spec-init in the plugin for Codex CLI, which Antigravity does not run, names neither that option nor that directory", () => {
  const text = read(`${PLUGIN}/skills/spec-init/SKILL.md`).replace(/\s+/g, " ");
  const at = text.indexOf(`${IN_ANTIGRAVITY} There, add the option \`--agent antigravity\` whenever you run \`sheriff init\`.`);
  assert.ok(at > 0 && at < text.indexOf("1. Ask the user whether to run `sheriff init`"), "the agent reads this before it asks about sheriff init");
  assert.match(text, /In Copilot, Cursor, Grok Build and Antigravity, the plugin's hook makes the plugin's copy of the SpecSheriff tools when a session starts/);
  assert.doesNotMatch(read(`${CODEX_PLUGIN}/skills/spec-init/SKILL.md`), /--agent antigravity|\.gemini\//i);
});

test("@spec s-4xhnj5v8nd5vgb5 spec-doctor in the plugin for Claude Code recognises Antigravity in the same way as spec-init does, and there adds --agent antigravity whenever it runs sheriff doctor or sheriff init. spec-doctor in the plugin for Codex CLI says nothing about Antigravity", () => {
  const text = read(`${PLUGIN}/skills/spec-doctor/SKILL.md`).replace(/\s+/g, " ");
  const at = text.indexOf(`${IN_ANTIGRAVITY} There, add the option \`--agent antigravity\` whenever you run \`sheriff doctor\` or \`sheriff init\`.`);
  assert.ok(at > 0 && at < text.indexOf("1. Run `sheriff doctor --read`"), "the agent reads this before it runs sheriff doctor");
  assert.doesNotMatch(read(`${CODEX_PLUGIN}/skills/spec-doctor/SKILL.md`), /antigravity|\.gemini/i);
});

test("@spec s-jn3rauw6a8zeefn in Antigravity, spec-remove offers to remove the plugin with Antigravity's own command", () => {
  const steps = read(`${PLUGIN}/skills/spec-remove/SKILL.md`).replace(/\s+/g, " ").split(/ (?=\d\. )/).slice(1);
  assert.match(steps[1]!, /In Antigravity, run `agy plugin uninstall specsheriff` instead of these commands\./);
  assert.ok(steps[1]!.includes("`.gemini/config/plugins/`"), "how the skill recognises Antigravity");
  assert.doesNotMatch(read(`${CODEX_PLUGIN}/skills/spec-remove/SKILL.md`), /antigravity|agy /i);
});

test("@spec s-jn3rauw6a8zeefn spec-remove runs sheriff remove and then offers to remove its own plugin from the machine", () => {
  const claude = read(`${PLUGIN}/skills/spec-remove/SKILL.md`);
  assert.match(claude, /Run `sheriff remove`/);
  // The plugin for Claude Code may come from a marketplace other than its own, such as Anthropic's plugin directory.
  // So the skill takes the plugin's id from the list of plugins that Claude Code shows.
  assert.match(claude, /claude plugin uninstall <id>/);
  assert.match(claude, /the id that `claude plugin list` shows for the plugin\s+`specsheriff`/);
  const codex = read(`${CODEX_PLUGIN}/skills/spec-remove/SKILL.md`);
  assert.match(codex, /Run `sheriff remove`/);
  // The plugin for Codex CLI may also come from a marketplace other than its own, such as OpenAI's plugin directory.
  // So the skill takes the marketplace from the folder in Codex's cache that holds the plugin.
  assert.match(codex, /codex plugin remove specsheriff@<marketplace>/);
  assert.match(codex, /the name of the folder that holds `specsheriff\/` in `plugins\/cache\/` of Codex's\s+home/);
  // Each skill runs sheriff remove first, then only offers to remove the plugin, which it removes only if the user
  // agrees: the user may still need the plugin in other repositories on the same machine.
  for (const [skill, offer, consent, command] of [
    [claude, /^2\. Also offer to remove the plugin from this machine\./, /If the user agrees, run these commands/, /claude plugin uninstall/],
    [codex, /^2\. Offer to remove the plugin from this machine as well/, /run that command only if the\s+user agrees/, /codex plugin remove/],
  ] as const) {
    const steps = skill.split(/\n(?=\d+\. )/).slice(1);
    assert.match(steps[0]!, /^1\. Run `sheriff remove`/);
    assert.match(steps[1]!, offer);
    assert.match(steps[1]!, consent);
    // The command that removes the plugin appears only in the step that offers the removal.
    assert.deepEqual(steps.flatMap((step, i) => (command.test(step) ? [i] : [])), [1]);
  }
});

test("@spec s-h343yq2mua648eg spec-settings shows the settings as sheriff settings prints them, offers a terminal window only where it finds a graphical desktop, and otherwise changes them through questions in the chat", () => {
  for (const plugin of [PLUGIN, CODEX_PLUGIN]) {
    const text = read(`${plugin}/skills/spec-settings/SKILL.md`);
    assert.match(text, /sheriff settings/, plugin);
    assert.match(text, /graphical desktop/, plugin);
    assert.match(text, /questions in the chat/, plugin);
    assert.match(text, /once the window closes/, plugin);
  }
});

test("@spec s-h343yq2mua648eg to withdraw the choice of an extension through questions in the chat, spec-settings runs the command with no answer, shows each question with the uses that it covers and its default answer, asks the user each question in turn, and runs the command again with an --answer for each question", () => {
  for (const plugin of [PLUGIN, CODEX_PLUGIN]) {
    const text = read(`${plugin}/skills/spec-settings/SKILL.md`).replace(/\s+/g, " ");
    assert.match(text, /`sheriff settings extension <name> off` with no `--answer` or `--defaults`/, plugin);
    assert.match(text, /each question together with the uses of the extension that the question covers and the question's default answer/, plugin);
    assert.match(text, /Ask the user each question in turn/, plugin);
    assert.match(text, /again, with an `--answer <question>=<answer>` argument for each question/, plugin);
  }
});

/** The front matter and the body of a skill's SKILL.md in a plugin. */
const skill = (plugin: string, name: string) => {
  const [, description = "", ...body] = read(`${plugin}/skills/${name}/SKILL.md`).split("---");
  return { description, body: body.join("---") };
};

/** Asserts that `body`, in which every run of whitespace is one space, contains each of `phrases` after the one before it. */
function inOrder(body: string, phrases: string[], plugin: string): void {
  let from = 0;
  for (const phrase of phrases) {
    const at = body.indexOf(phrase, from);
    assert.ok(at >= 0, `${plugin}: missing, or out of order: ${phrase}`);
    from = at + phrase.length;
  }
}

test("@spec s-napfbkb4dv28vg7 before an agent first does a kind of work in a session, the skill spec has it run sheriff guide --for once with all the kinds of work that it is about to do, then read the nodes that it chooses from the printed titles, and do both again after its context has been compacted", () => {
  for (const plugin of [PLUGIN, CODEX_PLUGIN]) {
    const body = skill(plugin, "spec").body.replace(/\s+/g, " ");
    inOrder(body, [
      "Before you first do a kind of work in a session, do the following, in this order:",
      "1. Run `sheriff guide --for <kind>[,<kind>...]` once, with all the kinds of work that you are about to do, and read everything it prints",
      "2. From the printed titles, choose every other node that bears on the work at hand. Print these nodes with `sheriff guide <sid>...`, and read them",
      "Do both again after your context has been compacted",
    ], plugin);
    assert.doesNotMatch(body, /before you do anything else/, plugin);
  }
});

test("@spec s-napfbkb4dv28vg7 the skill spec names each kind of work that the schema of a node lists, and says, as the rule on the kinds of work does, what each kind covers", () => {
  const { enum: kinds } = json(join(REPO, "specs", "_schema", "node.schema.json")).$defs.meta.properties.readBefore.items;
  const rule = nodesIn(json(join(REPO, "specs", "_guidelines", "spec.json"))).find(({ node }) => node.sid === "s-zxdnncgwhhvp5ys")!.node.text as string;
  const covered = (text: string) => [...text.matchAll(/^- `([a-z]+)`: ([\s\S]*?)[;.]$/gm)].map(([, kind, covers]) => [kind, covers!.replace(/ \(§s-[a-z0-9]+\)/g, "").replace(/\s+/g, " ")]);
  assert.deepEqual(covered(rule).map(([kind]) => kind), kinds);
  for (const plugin of [PLUGIN, CODEX_PLUGIN]) assert.deepEqual(covered(skill(plugin, "spec").body), covered(rule), plugin);
});

test("@spec s-napfbkb4dv28vg7 for a question about how the project keeps and implements its specification, the skill spec has the agent run sheriff guide --for with the kinds of work that the question concerns, or sheriff guide without arguments where it concerns none of them", () => {
  for (const plugin of [PLUGIN, CODEX_PLUGIN]) {
    inOrder(skill(plugin, "spec").body.replace(/\s+/g, " "), [
      "To answer a question about how the project keeps and implements its specification, run `sheriff guide --for` with the kinds of work that the question concerns",
      "Where the question concerns none of them, run `sheriff guide` without arguments",
      "read what bears on the question",
    ], plugin);
  }
});

test("@spec s-napfbkb4dv28vg7 the description of the skill spec lists each occasion on which an agent loads the skill", () => {
  for (const plugin of [PLUGIN, CODEX_PLUGIN]) {
    const { description } = skill(plugin, "spec");
    assert.match(description, /before writing or changing a node of the specification,/, plugin);
    assert.match(description, /before writing or changing code or a test that a SpecTag binds, or is to bind, to a node,/, plugin);
    assert.match(description, /before changing how the project uses SpecSheriff, such as which extensions of the guidelines it has chosen,/, plugin);
    assert.match(description, /before answering a question about how the project keeps and implements its specification\./, plugin);
  }
});

test("@spec s-napfbkb4dv28vg7 the skill spec has the agent print a node of the appendix of the tools with sheriff guide before doing what the node describes, has it use sheriff show to print a node whose text leaves it unsure what the node requires, and names the skills spec-review and spec-adopt", () => {
  for (const plugin of [PLUGIN, CODEX_PLUGIN]) {
    const body = skill(plugin, "spec").body.replace(/\s+/g, " ");
    assert.match(body, /Before you do anything that a node of the appendix describes, print the node with `sheriff guide <sid>` and follow it\./, plugin);
    assert.match(body, /Where the text of any node leaves you unsure what the node requires, print the node with `sheriff show <sid>`, which also shows the links to it from other nodes\./, plugin);
    assert.match(body, /To work on a node with its owners, use the skill `spec-review`\./, plugin);
    assert.match(body, /To bring a project's existing documents into the specification, use the skill `spec-adopt`\./, plugin);
  }
});

test("@spec s-86t7hk7gzyxm5vz whenever an agent is about to write or change the tests of a rule, spec has it do the following in this order: list the rule's requirements, each with a way in which the code could break that requirement, write the tests, go through the list again, and find in the rule the words that state everything that the tests check; and has it give these steps to any other agent that writes or changes the tests", () => {
  for (const plugin of [PLUGIN, CODEX_PLUGIN]) {
    const body = skill(plugin, "spec").body.replace(/\s+/g, " ");
    let from = 0;
    for (const phrase of [
      "Whenever you are about to write or change the tests of a rule, do the following, in this order:",
      "1. Write out, in the session, a list of every requirement that the rule states",
      "each condition", "each exception", "each case", "each value", "each limit",
      "a word that narrows a requirement, such as \"latest\" or \"only\", an entry of its own on the list",
      "2. Add to each requirement on the list a way in which the code could break that requirement and no other",
      "3. Write the tests so that at least one of them fails for each listed way in which the code could break a requirement",
      "4. Go through the list again",
      "For each requirement, name the test that fails if the code breaks it",
      "write a test for each requirement that has none",
      "The only exceptions are a part of the rule that a later step of the same task is to implement and a part that the task file names as left out.",
      "5. Go through everything that is checked by the tests whose SpecTag names the rule, and find the words of the rule that state it",
      "Where there are no such words, move the check to a test of the rule that states it",
      "Where no rule states it, remove the check, or have a rule changed first",
      "Where you have another agent write or change the tests, give these steps to that agent",
    ]) {
      const at = body.indexOf(phrase, from);
      assert.ok(at >= 0, `${plugin}: missing, or out of order: ${phrase}`);
      from = at + phrase.length;
    }
  }
});

test("@spec s-yaxfcg6weq6kp24 whenever an agent is about to change the system's code in a way that requires a task file, the skill spec has it do the following in this order: look for a task file, write one or bring one back, compare the steps with the requirements of the task's rules, check each boundary between two steps, decide for each step which nodes it takes into account, carry out the steps one at a time, and delete the task file", () => {
  for (const plugin of [PLUGIN, CODEX_PLUGIN]) {
    const body = skill(plugin, "spec").body.replace(/\s+/g, " ");
    let from = 0;
    for (const phrase of [
      "Whenever you are about to change the system's code in a way that requires a task file under the guidelines, do the following, in this order:",
      "1. Look for a task file, `sheriff.task.md`, at the root of the repository",
      "If it belongs to the task at hand, go on to item 6 and start with the first step that is not marked as done",
      "If it belongs to another task, ask the user whether to finish that task first or to abandon it and delete its task file in a commit of its own",
      "2. If there is no task file, write one, before you write any test or code",
      "Where the change is one more step of a task whose task file has been deleted, bring that file back from the repository's history instead, and add the step to it",
      "3. Compare the steps with each requirement of each rule that the task implements, and add to a step each requirement that no step implements",
      "Where the task is not to implement a requirement, do one of the following:",
      "propose to an owner of the rule that the rule be divided, so that the task implements in full the rule that contains what the task needs",
      "where the rule's contents belong together in one node, and the requirement depends on something that the system does not have yet and that the rule itself does not ask for, add a todo to the rule, and name in the task file the part that the task leaves out",
      "4. Check each boundary between two steps",
      "Each step is one thing that the system does or knows, which can be understood, tested and reviewed on its own",
      "All of its tests and all of its code can be written without anything that a later step adds, and no later step completes or rewrites it",
      "Move each boundary that breaks any of these conditions",
      "The size of a step, the number of its rules and the files that its code is in never decide where a boundary lies",
      "A change that only prepares the code for a later step is a step of its own",
      "5. For each step, run `sheriff step <number>`, decide which nodes the step takes into account, and name them on the step's line `Takes into account:`",
      "Write `Takes into account: none` only once you have made this decision, even though `sheriff binding` refuses the task file until then",
      "6. Carry out the steps one at a time",
      "For each step, first run `sheriff step` and read everything it prints",
      "Where another node in the list of linked nodes bears on the step, read that node too and name it in the task file",
      "Run the command again if your context is compacted before the step is done",
      "Then write the tests and then the code, mark the step as done in the task file, and make the commit",
      "While the specification is approved, that commit also contains the approval of each rule that this step is the first to implement",
      "7. Once every step is marked as done, delete the task file in a commit of its own",
    ]) {
      const at = body.indexOf(phrase, from);
      assert.ok(at >= 0, `${plugin}: missing, or out of order: ${phrase}`);
      from = at + phrase.length;
    }
  }
});

test("@spec s-66um223fcxhhyrf spec-review's description names drafting or changing a node, showing a node to an owner and working with an owner who reviews a part of the specification, and the skill loads spec first", () => {
  for (const plugin of [PLUGIN, CODEX_PLUGIN]) {
    const { description, body } = skill(plugin, "spec-review");
    assert.match(description, /whenever a node is drafted or changed/, plugin);
    assert.match(description, /whenever a node is shown to an owner/, plugin);
    assert.match(description, /an owner who reviews a part of the specification/, plugin);
    assert.match(body, /Load the skill\s+`spec` first/, plugin);
  }
});

test("@spec s-5sv8d7uh259gkz2 spec-review drafts a node according to the guidelines, checks for signs that a sentence, paragraph or node states more than one thought or requirement, has another agent check the draft, raises each doubt of that agent as a separate question, and writes the node as a draft", () => {
  for (const plugin of [PLUGIN, CODEX_PLUGIN]) {
    const { body } = skill(plugin, "spec-review");
    for (const phrase of [
      /how a rule is written/,
      /every rule on the same matter/,
      /a sentence of more than 25 words/,
      /a semicolon/,
      /a remark in parentheses that adds a second thought/,
      /a paragraph of more than three sentences/,
      /a node with more than three requirements/,
      /checked by another agent, which did not write the node/,
      /none of your reasoning/,
      /as a separate\s+question/,
      /the narrowest section/,
      /Write the node to its file as a draft/,
    ]) assert.match(body, phrase, `${plugin}: ${phrase}`);
  }
});

test("@spec s-27htacsbfafr6sy spec-review has the agent count, in the specification and the documentation, the occurrences of the ordinary word in another sense before it proposes a name, and propose to reword those places, rather than propose a name, only where they are few and loosely worded", () => {
  for (const plugin of [PLUGIN, CODEX_PLUGIN]) {
    const body = skill(plugin, "spec-review").body.replace(/\s+/g, " ");
    for (const phrase of [
      /Before you propose a name for an entity, read every occurrence of the ordinary word for that entity in the specification and the documentation, and count the occurrences in which the word means something other than that entity\./,
      /Propose the name to the owners together with that count/,
      /Where the other sense appears in only a few places, and those places are themselves loosely worded, propose instead to reword those places so that the ordinary word can be kept/,
      /s-9w3u3wn37wksyxd/,
    ]) assert.match(body, phrase, `${plugin}: ${phrase}`);
  }
});

test("@spec s-27htacsbfafr6sy spec-review leaves the name of a term in a project's specification to its section on proposing a term", () => {
  for (const plugin of [PLUGIN, CODEX_PLUGIN]) {
    const body = skill(plugin, "spec-review").body.replace(/\s+/g, " ");
    const part = body.slice(body.indexOf("## A proposed name"), body.indexOf("## A proposed term"));
    assert.match(part, /This part does not apply to the name of a term in a project's specification\. For such a name, follow the next part/, plugin);
  }
});

test("@spec s-9pj7y7pbz3x5cx8 spec-review has the agent read every occurrence of the words used for an entity before it proposes a term for it, propose a term only for an entity that is specific to the project and that the rules need to refer to, show the owners the name, the definition and the rules that need the term, and do the same before it renames a term", () => {
  for (const plugin of [PLUGIN, CODEX_PLUGIN]) {
    const body = skill(plugin, "spec-review").body.replace(/\s+/g, " ");
    const at = body.indexOf("## A proposed term (s-9pj7y7pbz3x5cx8)");
    assert.ok(at > body.indexOf("## A proposed name"), plugin);
    const part = body.slice(at, body.indexOf("## How a node is shown"));
    for (const phrase of [
      /Before you propose to define a term in a project's specification, read every occurrence, in the specification and in the documentation, of each word or phrase used for the entity that the term would name/,
      /Where the project's rules need to refer to the entity, and the entity is specific to the project \(s-3eeu92qk9ka94db\), propose a term/,
      /Give it a name that shows which entity is meant \(s-jgyd9v56kkhd66e\) and that has one or two words \(s-ru4x9b95ct2nx95\)/,
      /In every other case, propose no term/,
      /Show the owners the name of the proposed term, its definition \(s-m6vd3ghvmh4qymx\) and the rules that need the term/,
      /Do the same where you intend to rename a term\. If the term is not needed, propose to remove it instead/,
    ]) assert.match(part, phrase, `${plugin}: ${phrase}`);
  }
});

test("@spec s-x23exz5n43avevw spec-review shows one node at a time in full with its changed passages in bold, asks one question per message, and reads a part of the specification again once all of it is approved", () => {
  for (const plugin of [PLUGIN, CODEX_PLUGIN]) {
    const { body } = skill(plugin, "spec-review");
    assert.match(body, /Show one node at a time, in full/, plugin);
    assert.match(body, /each changed passage in bold/, plugin);
    assert.match(body, /name the other nodes that the change\s+affects/, plugin);
    assert.match(body, /a node that nobody asked for, present it as your proposal/, plugin);
    assert.match(body, /Ask one question per message/, plugin);
    assert.match(body, /only together\s+with a node under it/, plugin);
    assert.match(body, /read the whole\s+part once more/, plugin);
  }
});

test("@spec s-4e6arzc3gk582z9 spec-review records an owner's own approval with a call to sheriff approve that names every sid, and asks the independent reviewer for every approval on an owner's behalf", () => {
  for (const plugin of [PLUGIN, CODEX_PLUGIN]) {
    const body = skill(plugin, "spec-review").body.replace(/\s+/g, " ");
    assert.match(body, /record the owner's approval with `sheriff approve <sid>\.\.\.`/, plugin);
    assert.match(body, /Name in that text every sid that the shell command passes to `sheriff approve`/, plugin);
    assert.match(body, /Never approve a node on an owner's behalf yourself/, plugin);
    assert.match(body, /`sheriff request-approval` \(s-tq39ewyqr8u2wnt\)/, plugin);
    assert.match(body, /Name in one request all the nodes that fall under the same case on the same basis/, plugin);
    assert.match(body, /a table of the nodes that the reviewer approved, with the case that each node falls under and what its approval is based on/, plugin);
    assert.match(body, /correct the request and request the approval again/, plugin);
    assert.match(body, /remove the statement and request the approval again/, plugin);
    assert.match(body, /show the node to the owner with the reasons for the refusal/, plugin);
  }
});

test("@spec s-qd9fprmeg8pe6n6 spec-adopt lists every file in the documentation directory, turns the files that the owner chose into draft nodes word for word, changes a node only as far as a refusal requires, deletes the originals in the commit that adds the nodes, and binds the code, guided by what sheriff binding reports as missing", () => {
  for (const plugin of [PLUGIN, CODEX_PLUGIN]) {
    const { description, body } = skill(plugin, "spec-adopt");
    assert.match(description, /a project that already has documents or code adopts SpecSheriff/, plugin);
    for (const phrase of [
      /Where the repository has no `sheriff\.config\.json`, use the skill\s+`spec-init`/,
      /List every file in that directory, at any depth/,
      /Point out each file that is not\s+readable as text/,
      /s-zefk589ykh37b8u/,
      /Run `sheriff reindex`/,
      /delete those files in the commit that adds the nodes/,
      /using the skill `spec-review`/,
      /guided by what `sheriff binding` reports as missing/,
      /A heading that has neither a requirement nor another heading under it becomes a rule/,
      /becomes a term in the contracts section/,
      /Every new node is a draft/,
      /change\s+that node only as far as the refusal requires/,
      /can be approved with the skill `spec-settings`/,
    ]) assert.match(body, phrase, `${plugin}: ${phrase}`);
  }
});

test("@spec s-qd9fprmeg8pe6n6 spec-adopt adds a pattern under instructionFiles for each other file that agents read as instructions, marks each instruction file for agents instead of proposing a part for it, brings none of them into the nodes, keeps them, and uses spec-doctor before the review with the owner", () => {
  for (const plugin of [PLUGIN, CODEX_PLUGIN]) {
    const body = skill(plugin, "spec-adopt").body.replace(/\s+/g, " ");
    for (const phrase of [
      /Ask the owner whether agents read any other file as instructions, besides the instruction files for agents/,
      /Add a glob pattern for each such file under the key `instructionFiles` in `sheriff\.config\.json`/,
      /Instead of proposing a part for an instruction file for agents, mark the file as an instruction file for agents/,
      /Ask the owner which of the listed files to bring in, other than the instruction files for agents, and into which parts/,
      /Use the skill `spec-doctor`. With this skill, the owner decides what to do with each rule about the system in the instruction files for agents, and with each instruction in those files that contradicts the guidelines/,
      /Agents follow the instruction files for agents in every session, so those files are kept/,
    ]) assert.match(body, phrase, `${plugin}: ${phrase}`);
    // The steps keep the node's order: the instruction files are settled before the nodes are reviewed with the owner.
    assert.ok(body.indexOf("`spec-doctor`") < body.indexOf("using the skill `spec-review`"), plugin);
  }
});

test("@spec s-qd9fprmeg8pe6n6 spec-adopt has the agent load the skill spec before its steps, use spec-init before that where the repository has no sheriff.config.json, and carry out every step of its rule in order", () => {
  for (const plugin of [PLUGIN, CODEX_PLUGIN]) {
    const body = skill(plugin, "spec-adopt").body.replace(/\s+/g, " ");
    const parts = [
      /Before the steps below, load the skill `spec`\. Where the repository has no `sheriff\.config\.json`, use the skill `spec-init` before you load `spec`\./,
      /1\. Ask the owner which directory of the repository holds the project's current documentation/,
      /2\. Ask the owner whether agents read any other file as instructions/,
      /3\. List every file in that directory, at any depth, with its first heading and the part of the specification where you propose to place it/,
      /4\. Ask the owner which of the listed files to bring in/,
      /5\. Turn each file that the owner has chosen into nodes, in the part that the owner has chosen for it/,
      /6\. Run `sheriff reindex`, which gives each new node its sid and its location/,
      /7\. Wherever a node, the code, the tests or the rest of the documentation refers, by number, identifier or heading, to a place in a file that has been turned into nodes, replace the reference with a citation `§<sid>` of the node that now holds that place's content/,
      /Give each citing node a link to the cited node/,
      /8\. Once every file that the owner has chosen has been turned into nodes and `sheriff validate` passes, delete those files in the commit that adds the nodes/,
      /9\. Use the skill `spec-doctor`/,
      /10\. Go over the nodes with the owner, using the skill `spec-review`/,
      /11\. Once the rules of a part are approved, bind to those rules the code that implements them and the tests written from them, guided by what `sheriff binding` reports as missing/,
    ];
    let from = 0;
    for (const part of parts) {
      const at = body.slice(from).search(part);
      assert.ok(at >= 0, `${plugin}: ${part} in its place`);
      from += at;
    }
  }
});

test("@spec s-qd9fprmeg8pe6n6 spec-adopt turns a file into nodes according to every rule of its step 5, lists, for the review in step 10, each change that a refusal made necessary, shows the owner the system's code that implements no rule, unless that code is technical code, and says that the specification can be approved only once SpecTags bind all of the system's code", () => {
  for (const plugin of [PLUGIN, CODEX_PLUGIN]) {
    const body = skill(plugin, "spec-adopt").body.replace(/\s+/g, " ");
    for (const phrase of [
      /A heading that has a requirement or another heading under it becomes a section\. The section's text is whatever the file holds under the heading before the first requirement or heading under it/,
      /A heading that has neither a requirement nor another heading under it becomes a rule, with that heading as its title and everything that the file holds under it as its text/,
      /Each requirement, numbered or otherwise identified, becomes a rule\. The paragraphs, tables and code blocks that continue it become part of the rule's text/,
      /A reason that the file gives for a requirement, such as a paragraph headed "Rationale", becomes the rule's reason/,
      /Each definition of a word, such as an entry in a glossary, becomes a term in the contracts section/,
      /Every word stays as it is in the file, and nothing is dropped, merged or reordered, except that each definition of a word goes to the contracts section/,
      /Every new node is a draft/,
      /Where the schema of the specification or `sheriff validate` refuses a node brought in from a file, change that node only as far as the refusal requires, in one or more of these ways: - add a title or a link; - change the title of a section; - shorten the name of a term \(s-ru4x9b95ct2nx95\); - replace a citation that closes a circle of definitions \(s-nr9zss5n8eggdwz\) with the name of the cited term, and remove the matching `cites` link; - move the node\. List each change so that it can be reviewed with the owner in step 10/,
      /Where some of the system's code, other than technical code \(s-2jcmb9xe9d64t2t\), implements no rule, show that code to the owner, who decides whether a rule is missing or the code should be removed/,
      /Use the specification file that the appendix of the tools names for that part \(s-zefk589ykh37b8u\)\. Where the appendix names a directory for that part, create a new file in that directory, named after the file that is brought in/,
      /Once SpecTags bind all of the system's code, its tests included, tell the owner that the specification can be approved with the skill `spec-settings`/,
    ]) assert.match(body, phrase, `${plugin}: ${phrase}`);
  }
});

test("@spec s-qd9fprmeg8pe6n6 spec-adopt has the agent propose, in the review with the owner, to remove needless terms, to rename terms named by an ordinary word and to cite in each definition the other terms that it mentions", () => {
  for (const plugin of [PLUGIN, CODEX_PLUGIN]) {
    const body = skill(plugin, "spec-adopt").body.replace(/\s+/g, " ");
    const step = body.slice(body.indexOf("10. Go over the nodes with the owner"), body.indexOf("11. Once the rules of a part are approved"));
    for (const phrase of [
      /^10\. Go over the nodes with the owner, using the skill `spec-review`, and propose to do the following:/,
      /- remove each term that no rule needs or that only repeats the ordinary meaning of a word \(s-3eeu92qk9ka94db\);/,
      /- rename every remaining term whose name is an ordinary word \(s-jgyd9v56kkhd66e\);/,
      /- cite, in each definition of a term, the other terms that the definition mentions \(s-m6vd3ghvmh4qymx\), and reword the definitions whose citations would then form a circle \(s-nr9zss5n8eggdwz\)\./,
    ]) assert.match(step, phrase, `${plugin}: ${phrase}`);
  }
});

test("@spec s-4xhnj5v8nd5vgb5 spec-doctor's description names the case where the user suspects that the SpecSheriff tools no longer check the repository and the case where the user asks the agent to deal with a check that the hook that runs when a session starts reports as failing, and the skill uses spec-init where the repository has no sheriff.config.json", () => {
  for (const plugin of [PLUGIN, CODEX_PLUGIN]) {
    const { description, body } = skill(plugin, "spec-doctor");
    assert.match(description, /the user suspects that the SpecSheriff tools no longer check the repository/, plugin);
    assert.match(description, /a check of the repository's setup that the hook that runs when a session starts reports as failing/, plugin);
    assert.match(body, /Where the repository has no `sheriff\.config\.json`, use the skill `spec-init`/, plugin);
  }
});

test("@spec s-4xhnj5v8nd5vgb5 spec-doctor runs sheriff doctor --read, asks the user whether to run sheriff init where running it would make a failing check pass, runs it once if the user agrees (with --agent codex for Codex) and then runs the checks again, reports each check that still fails, goes over the items in the answer of the reader of instruction files for agents one at a time, and finally runs sheriff doctor --snapshot", () => {
  assert.match(read(`${PLUGIN}/skills/spec-doctor/SKILL.md`), /run `sheriff init` once\./);
  assert.match(read(`${CODEX_PLUGIN}/skills/spec-doctor/SKILL.md`), /run `sheriff init --agent codex` once\./);
  for (const plugin of [PLUGIN, CODEX_PLUGIN]) {
    const body = skill(plugin, "spec-doctor").body.replace(/\s+/g, " ");
    const steps = [
      /1\. Run `sheriff doctor --read`/,
      /2\. Where `sheriff doctor` says that running `sheriff init` again would make a failing check pass, ask the user whether to run `sheriff init`/,
      /Then run the checks of the repository's setup again with `sheriff doctor`/,
      /3\. Tell the user about each check that still fails, and about any failure of the reader of instruction files for agents, as `sheriff doctor` reports them/,
      /4\. Go over the items in the reader's answer one at a time, with the user/,
      /5\. Once `sheriff doctor --read` has printed the reader's answer and every item in it has been resolved, run `sheriff doctor --snapshot`/,
    ];
    let from = 0;
    for (const step of steps) {
      const at = body.slice(from).search(step);
      assert.ok(at >= 0, `${plugin}: ${step} in its place`);
      from += at;
    }
  }
});

test("@spec s-4xhnj5v8nd5vgb5 spec-doctor asks the user, in the same way as spec-init does, whether to run sheriff init. It runs sheriff init only after the user has agreed, and goes on to its next step where the user does not agree", () => {
  for (const plugin of [PLUGIN, CODEX_PLUGIN]) {
    const body = skill(plugin, "spec-doctor").body.replace(/\s+/g, " ");
    assert.match(body, /ask the user whether to run `sheriff init`, in the way that step 1 of the skill `spec-init` describes\./, plugin);
    assert.match(body, /Once the user has agreed, run `sheriff init(?: --agent codex)?` once\./, plugin);
    assert.match(body, /If the user does not agree, go on to step 3\./, plugin);
  }
});

test("@spec s-4xhnj5v8nd5vgb5 spec-doctor moves a rule about the system into the specification only if the user wants it there, word for word as a draft rule in the place the user chooses, and cites it from the instruction file; for an instruction that contradicts the guidelines it tells the user what following the instruction would break and lets the user decide; and it leaves an instruction to an agent unchanged", () => {
  for (const plugin of [PLUGIN, CODEX_PLUGIN]) {
    const body = skill(plugin, "spec-doctor").body.replace(/\s+/g, " ");
    for (const phrase of [
      /the user decides whether you move the item into the specification or leave it unchanged/,
      /offer the place that the reader of instruction files for agents proposed/,
      /The user chooses a section, a domain's header or a new section/,
      /Write the item there word for word as the text of a draft rule, under a title that you give it/,
      /Run `sheriff reindex`, which gives the rule its sid/,
      /replace the item in the instruction file with a line that states the rule's title and cites the rule by its sid/,
      /tell the user what following the instruction would break, as the reader of instruction files for agents reports it/,
      /The user decides whether you delete the instruction, reword it or leave it unchanged/,
      /leave it unchanged, and do not ask the user about it/,
    ]) assert.match(body, phrase, `${plugin}: ${phrase}`);
  }
});

/** A project whose commit message, in message.txt, requires a review, with a stand-in for the CLI of each runner. */
function toReview() {
  const root = setUpForCodex();
  git(root, "add", "-A");
  git(root, "commit", "-qm", "SpecSheriff set up");
  // A commit message stating that a rule's implementation needs no change requires a review.
  const rule = JSON.parse(read(join(root, "specs", "_guidelines", "project.json"))).nodes[0].children.find((n: { kind: string }) => n.kind === "TextRule");
  writeFileSync(join(root, "message.txt"), `A commit for the reviewer\n\nImplementation-Needs-No-Change: ${rule.sid}\n`);
  const { env, ran } = fakeRunners();
  const settings = JSON.parse(read(join(root, "sheriff.config.json")));
  return {
    rule, env, ran,
    review: (tools: string) => spawnSync(process.execPath, [`${tools}/dist/cli.js`, "review", "message.txt"], { cwd: root, encoding: "utf8", env }).stdout,
    set: (review: object) => {
      writeFileSync(join(root, "sheriff.config.json"), JSON.stringify({ ...settings, review }, null, 2) + "\n");
      git(root, "add", "-A");
    },
  };
}

test("@spec s-xr5xxa9cxf2mq5u the build writes the name of each plugin's runner into the file named agent of that plugin's SpecSheriff tools, and sheriff review starts that runner, unless sheriff.config.json names another, and gives the runner the reviewer's input", () => {
  assert.equal(read(`${PLUGIN}/agent`), "claude\n");
  assert.equal(read(`${CODEX_PLUGIN}/agent`), "codex\n");
  const { rule, ran, review, set } = toReview();
  const runs = (tools: string, runner: string) => {
    review(tools);
    const run = ran();
    assert.equal(run.runner, runner);
    for (const given of ["A commit for the reviewer", rule.sid, rule.title, rule.text]) assert.ok(run.input.includes(given), `${runner}: ${given}`);
  };
  runs(TOOLS, "claude");
  runs(CODEX_TOOLS, "codex");
  set({ runner: "codex" });
  runs(TOOLS, "codex");
  set({ runner: "claude" });
  runs(CODEX_TOOLS, "claude");
  for (const runner of ["agy", "gemini", "qwen"]) {
    set({ runner });
    runs(TOOLS, runner);
  }
});

test("@spec s-xr5xxa9cxf2mq5u sheriff review from the plugin for Claude Code starts agy, gemini or qwen where only its CLI is installed, so that a commit made on a machine without Claude Code is still reviewed", () => {
  for (const installed of ["agy", "gemini", "qwen"]) {
    const { env, ran, review } = toReview();
    const bin = env.PATH!.split(delimiter)[0]!;
    env.PATH = [bin, pathWithRunners()].join(delimiter);
    for (const name of ["claude", "codex", "agy", "gemini", "qwen"].filter((name) => name !== installed)) for (const file of [name, `${name}.cmd`]) rmSync(join(bin, file));
    assert.doesNotMatch(review(TOOLS), /no reviewer to run/, installed);
    assert.equal(ran().runner, installed);
  }
});

test("@spec s-xr5xxa9cxf2mq5u sheriff review run from the npm package, whose copy of the SpecSheriff tools has no file named `agent`, starts the first of claude, codex, agy, gemini and qwen whose CLI is installed", () => {
  const npmPackage = `${REPO}/skills/tools/npm/package`;
  assert.ok(!existsSync(`${npmPackage}/agent`));
  const { env, ran, review } = toReview();
  const bin = env.PATH!.split(delimiter)[0]!;
  env.PATH = [bin, pathWithRunners()].join(delimiter);
  for (const runner of ["claude", "codex", "agy", "gemini", "qwen"]) {
    review(npmPackage);
    assert.equal(ran().runner, runner);
    for (const file of [runner, `${runner}.cmd`]) rmSync(join(bin, file));
  }
});

test("@spec s-xr5xxa9cxf2mq5u sheriff review ends a run of the reviewer that takes longer than the number of minutes that review.minutes in sheriff.config.json gives", () => {
  const { env, review, set } = toReview();
  writeFileSync(join(env.PATH!.split(delimiter)[0]!, "fake-runner.mjs"), "setInterval(() => {}, 1000);\n");
  set({ minutes: 0.02 });
  assert.match(review(TOOLS), /the review did not end within 0\.02 minutes/);
});

test("@spec s-n76wt2bkqdmh78x each of the agent's hooks for Codex holds only the lookup of the plugin in Codex's cache and a call to its script, and does nothing where it finds no plugin", () => {
  const root = setUpForCodex();
  const { hooks } = json(join(root, ".codex", "hooks.json"));
  // The commands of SpecSheriff's hooks that Codex runs for the event and, where one is given, for the tool.
  const commands = (event: string, tool?: string) =>
    hooks[event]
      .filter((e: any) => !tool || new RegExp(`^(${e.matcher})$`).test(tool))
      .flatMap((e: any) => e.hooks.map((h: any) => h.command))
      .filter((c: string) => c.includes("specsheriff"));
  const expected = [
    ["SessionStart", undefined, "session-start.sh"],
    ["PreToolUse", "Edit", "guard.sh"],
    ["PreToolUse", "Write", "guard.sh"],
    ["PreToolUse", "Bash", "before-command.sh"],
    ["PostToolUse", "Edit", "after-edit.sh"],
    ["PostToolUse", "Write", "after-edit.sh"],
    ["PostToolUse", "Bash", "after-edit.sh"],
  ] as const;
  for (const [event, tool, script] of expected) {
    const found = commands(event, tool);
    assert.equal(found.length, 1, `${event} ${tool}`);
    const [command] = found;
    assert.match(command, /\$\{CODEX_HOME:-\$HOME\/\.codex\}/, event);
    assert.match(command, /\/plugins\/cache\/\*\/specsheriff\/\*\/\.codex-plugin\/plugin\.json/, event);
    assert.ok(command.includes(`hooks/${script}`), `${event} ${tool}`);
    assert.doesNotMatch(command, /sheriff (approve|guard|reindex|validate)/, event);
  }
  const none = codexHome(false);
  const refused = patch("*** Add File: specs/_approvals.jsonl", "+forged");
  const approving = shellCommand("npx sheriff approve s-1");
  for (const [event, input] of [["SessionStart", "{}"], ["PreToolUse", refused], ["PreToolUse", approving], ["PostToolUse", refused]] as const) {
    const run = codexHook(event, none, root, input);
    assert.equal(run.status, 0, `${event}: ${run.stderr}`);
    assert.equal(run.stdout + run.stderr, "", event);
  }
  assert.equal(git(root, "config", "core.hooksPath").stdout.trim(), "");
});

test("@spec s-n76wt2bkqdmh78x where the hook finds more than one copy of the plugin, under any marketplace in Codex's cache, it calls the script of the copy whose manifest gives the highest version, with the versions compared as semantic versions, and of any one of the copies that share that version", () => {
  const root = setUpForCodex();
  const home = mkdtempSync(join(tmpdir(), "sheriff-codex-")).replaceAll("\\", "/");
  const codex = { home, env: { ...process.env, CODEX_HOME: home } };
  /** A copy of the plugin in the directory `dir` under the marketplace. Its manifest states `version`, and is written on one line if `oneLine` is set. */
  const copy = (marketplace: string, dir: string, version: string, oneLine = false) => {
    const at = `${home}/plugins/cache/${marketplace}/specsheriff/${dir}`;
    mkdirSync(`${at}/.codex-plugin`, { recursive: true });
    mkdirSync(`${at}/hooks`, { recursive: true });
    const manifest = { name: "specsheriff", version, interface: { displayName: "SpecSheriff" } };
    writeFileSync(`${at}/.codex-plugin/plugin.json`, oneLine ? JSON.stringify(manifest) : JSON.stringify(manifest, null, 2) + "\n");
    for (const script of ["session-start", "guard", "before-command", "after-edit"]) writeFileSync(`${at}/hooks/${script}.sh`, `echo "${script}: ${marketplace} ${version}"\n`);
  };
  /** The copy of the plugin whose scripts all four of the agent's hooks call. */
  const ran = () => {
    const edited = patch("*** Add File: notes.txt", "+one");
    const inputs = [["SessionStart", "{}", "session-start"], ["PreToolUse", edited, "guard"], ["PreToolUse", shellCommand("ls"), "before-command"], ["PostToolUse", edited, "after-edit"]] as const;
    const copies = inputs.map(([event, input, script]) => {
      const run = codexHook(event, codex, root, input);
      assert.equal(run.status, 0, run.stderr);
      assert.ok(run.stdout.startsWith(`${script}: `), `${event}: ${run.stdout}`);
      return run.stdout.trim().slice(script.length + 2);
    });
    assert.equal(new Set(copies).size, 1, copies.join(", "));
    return copies[0]!;
  };
  copy("openai-curated-remote", "1.10.1", "1.10.1");
  assert.equal(ran(), "openai-curated-remote 1.10.1", "a marketplace other than SpecSheriff's own");
  copy("specsheriff-marketplace", "1.9.0", "1.9.0");
  assert.equal(ran(), "openai-curated-remote 1.10.1", "compared as semantic versions, not as text");
  copy("my-marketplace", "local", "1.10.2");
  assert.equal(ran(), "my-marketplace 1.10.2", "the version that the manifest gives, whatever its directory is named");
  copy("one-line", "1.0.0", "1.11.0", true);
  assert.equal(ran(), "one-line 1.11.0", "a manifest written on one line");
  copy("specsheriff-marketplace", "1.11.0", "1.11.0");
  assert.ok(["one-line 1.11.0", "specsheriff-marketplace 1.11.0"].includes(ran()), "two copies with the highest version");
  copy("my-marketplace", "next", "2.0.0");
  assert.equal(ran(), "my-marketplace 2.0.0", "the major version is compared first");
  copy("openai-curated-remote", "10.0.0", "10.0.0");
  assert.equal(ran(), "openai-curated-remote 10.0.0", "the major versions are compared as numbers");
});

test("@spec s-n76wt2bkqdmh78x in a repository whose root holds sheriff.config.json, the script that the hook calls when a session starts turns the git hooks on, reports a check of the repository's setup that fails, and names the settings of the runner codex that are not confirmed", () => {
  const root = setUpForCodex();
  rmSync(join(root, ".githooks", "pre-push"));
  const run = codexHook("SessionStart", codexHome(), root, "{}");
  assert.equal(run.status, 0, run.stderr);
  assert.equal(git(root, "config", "core.hooksPath").stdout.trim(), ".githooks");
  assert.match(run.stdout, /the git hooks are turned on/);
  assert.match(run.stdout, /\.githooks\/pre-push/);
  assert.match(run.stdout, /These settings of its runner codex are not confirmed on this machine/);
});

test("@spec s-n76wt2bkqdmh78x the scripts the agent's hooks for Codex call do nothing in a repository holding no sheriff.config.json", () => {
  const root = setUpForCodex(false);
  const codex = codexHome();
  const refused = patch("*** Add File: specs/_approvals.jsonl", "+forged");
  const approving = shellCommand("npx sheriff approve s-1");
  for (const [event, input] of [["SessionStart", "{}"], ["PreToolUse", refused], ["PreToolUse", approving], ["PostToolUse", refused]] as const) {
    const run = codexHook(event, codex, root, input);
    assert.equal(run.status, 0, `${event}: ${run.stderr}`);
    assert.equal(run.stdout, "", event);
  }
  assert.equal(git(root, "config", "core.hooksPath").stdout.trim(), "");
});

test("@spec s-n76wt2bkqdmh78x before an edit made with apply_patch, the hook refuses the whole patch where sheriff hook before-edit refuses one of its files", () => {
  const root = setUpForCodex();
  const codex = codexHome();
  const allowed = patch("*** Add File: notes.txt", "+one");
  assert.equal(codexHook("PreToolUse", codex, root, allowed).status, 0);
  assert.equal(codexHook("PreToolUse", codex, root, allowed).stdout, "");
  // A file of the specification whose rule contains an approval that no run of `sheriff approve` recorded. Its sids are made when the test
  // runs, so that no file of the tests cites a node that does not exist.
  const forged = {
    schemaVersion: SCHEMA_VERSION,
    scope: "contracts",
    section: "forged",
    nodes: [{ location: "contracts/1", sid: "s-" + "z".repeat(15), kind: "section", title: "Forged", status: "approved", text: "Forged.", refs: [], children: [
      { location: "contracts/1.1", sid: "s-" + "y".repeat(15), kind: "TextRule", title: "Forged rule", status: "approved", approval: { fingerprint: "0".repeat(64), by: "owner@example.org" }, text: "What it requires.", refs: [] },
    ] }],
  };
  const lines = JSON.stringify(forged, null, 2).split("\n").map((l) => `+${l}`);
  const refused = codexHook("PreToolUse", codex, root, patch("*** Add File: notes.txt", "+one", "*** Add File: specs/contracts/forged.json", ...lines));
  // Codex blocks a tool call on the denial a hook writes as JSON; exit code 2 it reports as a failed hook and lets the call go on.
  assert.equal(refused.status, 0, refused.stderr);
  const { hookSpecificOutput } = JSON.parse(refused.stdout);
  assert.equal(hookSpecificOutput.hookEventName, "PreToolUse");
  assert.equal(hookSpecificOutput.permissionDecision, "deny");
  assert.match(hookSpecificOutput.permissionDecisionReason, /^sheriff hook before-edit: specs\/contracts\/forged\.json: .*sheriff approve/s);
});

test("@spec s-n76wt2bkqdmh78x before a shell command that approves a node, the hook answers with the JSON of a denial whose reason asks the user to run the command themselves", () => {
  const root = setUpForCodex();
  const run = codexHook("PreToolUse", codexHome(), root, shellCommand("npx sheriff approve s-1"));
  assert.equal(run.status, 0, run.stderr);
  const { hookSpecificOutput } = JSON.parse(run.stdout);
  assert.equal(hookSpecificOutput.hookEventName, "PreToolUse");
  assert.equal(hookSpecificOutput.permissionDecision, "deny");
  assert.match(hookSpecificOutput.permissionDecisionReason, /the user to run it themselves/);
});

test("@spec s-gp5r2hrv4bdjpyu where COPILOT_PLUGIN_ROOT, GROK_PLUGIN_ROOT or CURSOR_PLUGIN_ROOT is set, the scripts of the plugin for Codex CLI still pass the name codex to sheriff hook", () => {
  const root = setUpForCodex();
  const codex = codexHome();
  // Codex CLI asks the user nothing, so sheriff hook denies this command under the name codex. Under the names copilot and grok, it has
  // the command confirmed, and under the name cursor its answer has another form.
  for (const variable of ["COPILOT_PLUGIN_ROOT", "GROK_PLUGIN_ROOT", "CURSOR_PLUGIN_ROOT"]) {
    const run = codexHook("PreToolUse", { ...codex, env: { ...codex.env, [variable]: CODEX_PLUGIN } }, root, shellCommand("npx sheriff approve s-1"));
    assert.equal(run.status, 0, run.stderr);
    assert.equal(JSON.parse(run.stdout).hookSpecificOutput.permissionDecision, "deny", variable);
  }
});

test("@spec s-n76wt2bkqdmh78x the hook refuses a shell command whose text contains a call to git with arguments that tell it to bypass the git hooks, with a reason that tells the agent to ask the user to run the command themselves", () => {
  const root = setUpForCodex();
  const run = codexHook("PreToolUse", codexHome(), root, shellCommand("git push --no-verify"));
  assert.equal(run.status, 0, run.stderr);
  const { hookSpecificOutput } = JSON.parse(run.stdout);
  assert.equal(hookSpecificOutput.hookEventName, "PreToolUse");
  assert.equal(hookSpecificOutput.permissionDecision, "deny");
  assert.match(hookSpecificOutput.permissionDecisionReason, /the user to run it themselves/);
});

test("@spec s-jgn5784wyv78tg7 in Codex CLI, the hook that runs before a shell command denies a command whose text contains a call to git with arguments that tell it to bypass the git hooks, with a reason that names the command and tells the agent to ask the user to run it themselves", () => {
  const root = setUpForCodex();
  const codex = codexHome();
  for (const command of ["git commit -n -m x", "git -c core.hooksPath=/dev/null commit -m x", "git config --unset core.hooksPath"]) {
    const run = codexHook("PreToolUse", codex, root, shellCommand(command));
    assert.equal(run.status, 0, run.stderr);
    const { hookSpecificOutput } = JSON.parse(run.stdout);
    assert.equal(hookSpecificOutput.permissionDecision, "deny", command);
    assert.ok(hookSpecificOutput.permissionDecisionReason.endsWith(`Ask the user to run it themselves: ${command}`), command);
  }
});

test("@spec s-wmzzwuqkjwdjx7m in Codex CLI, the hook that runs before a shell command parses the command with the grammar of PowerShell on Windows, and with the grammar of Bash elsewhere", () => {
  const root = setUpForCodex();
  const codex = codexHome();
  const denied = (command: string) => codexHook("PreToolUse", codex, root, shellCommand(command)).stdout.includes('"deny"');
  // A backtick escapes the next character in PowerShell, and a backslash escapes it only in Bash.
  assert.equal(denied("git commit --no-`verify"), process.platform === "win32");
  assert.equal(denied("git commit --no-\\verify"), process.platform !== "win32");
});

test("@spec s-bv6sfnm7q65pwk2 in Codex CLI, the hook that runs before a shell command denies a command that approves a node, with a reason that asks the user to run the command themselves, and gives no permission decision for a command that neither approves a node nor contains a call to git with arguments that tell it to bypass the git hooks", () => {
  const root = setUpForCodex();
  const codex = codexHome();
  const denied = JSON.parse(codexHook("PreToolUse", codex, root, shellCommand("npx sheriff approve s-1")).stdout).hookSpecificOutput;
  assert.equal(denied.permissionDecision, "deny");
  assert.match(denied.permissionDecisionReason, /run it themselves: npx sheriff approve s-1/);
  for (const other of ["npx sheriff approve --withdraw s-1", "npx sheriff validate"]) {
    const run = codexHook("PreToolUse", codex, root, shellCommand(other));
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stdout + run.stderr, "", other);
  }
});

test("@spec s-n76wt2bkqdmh78x after an edit or a shell command, the hook runs the checks over the working tree and reports to the agent what they refuse", () => {
  const root = setUpForCodex();
  const codex = codexHome();
  writeFileSync(join(root, "specs", "_guidelines", "project.json"), "{ not json\n");
  const run = codexHook("PostToolUse", codex, root, patch("*** Update File: specs/_guidelines/project.json", "@@", "-{", "+{ not json"));
  assert.equal(run.status, 0, run.stderr);
  const answer = JSON.parse(run.stdout);
  assert.equal(answer.decision, "block");
  assert.match(answer.reason, /project\.json/);
  // A shell command that leaves something the checks refuse is answered in the same form.
  writeFileSync(join(root, "specs", "_guidelines", "project.json"), "{ still not json\n");
  const commanded = codexHook("PostToolUse", codex, root, shellCommand("npm run build"));
  assert.equal(commanded.status, 0, commanded.stderr);
  assert.equal(JSON.parse(commanded.stdout).decision, "block");
  assert.match(JSON.parse(commanded.stdout).reason, /project\.json/);
});

test("@spec s-n76wt2bkqdmh78x after an edit, the hook reports nothing to the agent when the checks refuse nothing", () => {
  const root = setUpForCodex();
  writeFileSync(join(root, "notes.txt"), "two\n");
  const run = codexHook("PostToolUse", codexHome(), root, patch("*** Add File: notes.txt", "+two"));
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout, "");
});

test("@spec s-jgcveum8dwdnyzr the session start of the agent's hooks for Codex turns the git hooks on where core.hooksPath is unset, saying so", () => {
  const root = setUpForCodex();
  const run = codexHook("SessionStart", codexHome(), root, "{}");
  assert.equal(run.status, 0, run.stderr);
  assert.equal(git(root, "config", "core.hooksPath").stdout.trim(), ".githooks");
  assert.match(run.stdout, /core\.hooksPath/);
});

test("@spec s-jgcveum8dwdnyzr the agent's hook for Codex that runs when a session starts leaves core.hooksPath unchanged where it names a directory other than .githooks", () => {
  const root = setUpForCodex();
  git(root, "config", "core.hooksPath", "elsewhere");
  const run = codexHook("SessionStart", codexHome(), root, "{}");
  assert.equal(run.status, 0, run.stderr);
  assert.equal(git(root, "config", "core.hooksPath").stdout.trim(), "elsewhere");
  assert.doesNotMatch(run.stdout, /the git hooks are turned on/);
});

test("@spec s-3pn9jcjwsuhs649 on a machine without Node.js, the agent's hook for Codex that runs when a session starts has the agent tell the user that the SpecSheriff tools cannot run until Node.js is installed, and give the user the command that installs Node.js", () => {
  const root = setUpForCodex();
  const codex = codexHome();
  const run = codexHook("SessionStart", { ...codex, env: withoutNode(codex.env) }, root, "{}");
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /Node\.js is missing, so the SpecSheriff tools cannot run on this machine until Node\.js is installed/);
  assert.match(run.stdout, /give the user this command, which installs the latest LTS release of Node\.js, to run in their own terminal:\n[^\n]*nvm install --lts\n/);
});

test("@spec s-y8rg2exffxayph4 the agent's hook for Codex that runs when a session starts runs the checks of the repository's setup, and these checks report each git hook that an earlier release of sheriff init wrote", () => {
  const root = setUpForCodex();
  writeFileSync(join(root, ".githooks", "pre-push"), git(REPO, "show", "v0.2.2:skills/tools/assets/githook").stdout);
  const run = codexHook("SessionStart", codexHome(), root, "{}");
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /\.githooks\/pre-push contains what an earlier release of sheriff init wrote\. Running sheriff init --agent codex again replaces it/);
});

test("@spec s-477gtdrkw34dzxw before an edit made with apply_patch, the agent's hook for Codex runs sheriff hook before-edit, which refuses a patch that would add a node approved while no approval in force covers its wording", () => {
  const root = setUpForCodex();
  const codex = codexHome();
  const draft = (status: string) => ({
    schemaVersion: SCHEMA_VERSION,
    scope: "contracts",
    section: "added",
    nodes: [{ location: "contracts/1", sid: "s-" + "w".repeat(15), kind: "section", title: "Added", status: "draft", text: "Added.", refs: [], children: [
      { location: "contracts/1.1", sid: "s-" + "x".repeat(15), kind: "TextRule", title: "Added rule", status, text: "What it requires.", refs: [] },
    ] }],
  });
  const adding = (status: string) => patch("*** Add File: specs/contracts/added.json", ...JSON.stringify(draft(status), null, 2).split("\n").map((l) => `+${l}`));
  const allowed = codexHook("PreToolUse", codex, root, adding("draft"));
  assert.equal(allowed.status, 0, allowed.stderr);
  assert.equal(allowed.stdout, "");
  const refused = codexHook("PreToolUse", codex, root, adding("approved"));
  assert.equal(refused.status, 0, refused.stderr);
  const { hookSpecificOutput } = JSON.parse(refused.stdout);
  assert.equal(hookSpecificOutput.permissionDecision, "deny");
  assert.match(hookSpecificOutput.permissionDecisionReason, /^sheriff hook before-edit: specs\/contracts\/added\.json: s-x{15} \([^)]+\) would stand approved/);
});

test("@spec s-477gtdrkw34dzxw when a session starts, the agent's hook for Codex has the agent tell the user which settings of the codex runner differ from their defaults", () => {
  const root = setUpForCodex();
  const codex = codexHome();
  const file = gitConfig();
  codex.env.GIT_CONFIG_GLOBAL = file;
  for (const [key, value] of [["codexModel", "some-model"], ["codexEffort", "low"], ["codexAsked", "true"]] as const) spawnSync("git", ["config", "--file", file, `specsheriff.review.${key}`, value]);
  const start = codexHook("SessionStart", codex, root, "{}");
  assert.equal(start.status, 0, start.stderr);
  assert.match(start.stdout, /specsheriff\.review\.codexEffort is low, and its default is high/);
});

test("@spec s-n76wt2bkqdmh78x before an edit made with apply_patch, sheriff hook before-edit judges each file that the patch deletes, and treats a moved file as deleted at its old path and added at its new one", () => {
  const root = setUpForCodex();
  const codex = codexHome();
  mkdirSync(join(root, "specs"), { recursive: true });
  writeFileSync(join(root, "specs", "_approvals.jsonl"), "forged\n");
  writeFileSync(join(root, "notes.txt"), "one\n");
  const reason = (input: string) => {
    const run = codexHook("PreToolUse", codex, root, input);
    assert.equal(run.status, 0, run.stderr);
    return run.stdout ? (JSON.parse(run.stdout).hookSpecificOutput.permissionDecisionReason as string) : "";
  };
  assert.match(reason(patch("*** Delete File: specs/_approvals.jsonl")), /specs\/_approvals\.jsonl: /);
  assert.match(reason(patch("*** Update File: specs/_approvals.jsonl", "*** Move to: old-approvals.txt", "@@", "-forged", "+kept")), /specs\/_approvals\.jsonl: /);
  assert.match(reason(patch("*** Update File: notes.txt", "*** Move to: specs/_confirmations.jsonl", "@@", "-one", "+two")), /specs\/_confirmations\.jsonl: /);
  assert.equal(reason(patch("*** Update File: notes.txt", "*** Move to: notes-moved.txt", "@@", "-one", "+two")), "");
});

test("@spec s-477gtdrkw34dzxw the agent's hook for Codex that runs when a session starts asks the agent to analyse the findings in the log of the reviewer's refusals for which no cause is recorded", () => {
  const root = setUpForCodex();
  writeRefusals(root);
  const run = codexHook("SessionStart", codexHome(), root, "{}");
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /holds 2 findings for which no cause is recorded/);
});

test("@spec s-477gtdrkw34dzxw the agent's hook for Codex that runs when a session starts names each extension of the guidelines that the project has chosen and that the plugin does not deliver", () => {
  const root = setUpForCodex();
  const config = json(join(root, "sheriff.config.json"));
  config.extensions = [...(config.extensions ?? []), { name: "lost", chosen: true, by: "owner@example.org" }];
  writeFileSync(join(root, "sheriff.config.json"), JSON.stringify(config, null, 2) + "\n");
  const run = codexHook("SessionStart", codexHome(), root, "{}");
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /the chosen extension "lost" is not delivered by the installed SpecSheriff tools/);
});

test("@spec s-p29yawkkkgk7kxb the session-start hook for Codex names each setting of the codex runner that the user's configuration lacks, with its default, and has the agent ask the user about them once on each machine", () => {
  const root = setUpForCodex();
  const codex = codexHome();
  const file = gitConfig();
  codex.env.GIT_CONFIG_GLOBAL = file;
  const setting = (key: string) => {
    const read = spawnSync("git", ["config", "--file", file, "--get", `specsheriff.review.${key}`], { encoding: "utf8" });
    return read.status === 0 ? read.stdout.replace(/\n$/, "") : null;
  };
  const first = codexHook("SessionStart", codex, root, "{}");
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /specsheriff\.review\.codexModel.*the model Codex chooses/);
  assert.match(first.stdout, /specsheriff\.review\.codexEffort.*high/);
  assert.match(first.stdout, /Offer the user each default to confirm or replace, and write each value they answer, the default included, with git config --global/);
  assert.doesNotMatch(first.stdout, /specsheriff\.review\.claude/);
  assert.equal(setting("codexAsked"), "true");
  const second = codexHook("SessionStart", codex, root, "{}");
  assert.doesNotMatch(second.stdout, /specsheriff\.review/);
});

test("@spec s-nz83vj6screqddp the session-start hook for Codex names each setting of the codex runner that differs from its default, with its default and the git command that writes it, once on each machine", () => {
  const root = setUpForCodex();
  const codex = codexHome();
  const file = gitConfig();
  codex.env.GIT_CONFIG_GLOBAL = file;
  for (const [key, value] of [["codexModel", "some-model"], ["codexEffort", "low"], ["codexAsked", "true"]] as const) spawnSync("git", ["config", "--file", file, `specsheriff.review.${key}`, value]);
  const setting = (key: string) => spawnSync("git", ["config", "--file", file, "--get", `specsheriff.review.${key}`], { encoding: "utf8" }).stdout.trim();
  const first = codexHook("SessionStart", codex, root, "{}");
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /specsheriff\.review\.codexModel is some-model, and its default is empty, the model Codex chooses for the signed-in account: git config --global specsheriff\.review\.codexModel ""/);
  assert.match(first.stdout, /specsheriff\.review\.codexEffort is low, and its default is high: git config --global specsheriff\.review\.codexEffort high/);
  assert.doesNotMatch(first.stdout, /\/plugin configure/);
  assert.equal(setting("codexComparedWithDefaults"), "true");
  assert.equal(setting("codexEffort"), "low", "the hook resets no setting itself");
  const second = codexHook("SessionStart", codex, root, "{}");
  assert.doesNotMatch(second.stdout, /specsheriff\.review/);
});

test("@spec s-tnz9zgqx8c629a7 the session-start hook and spec-init in the plugin for Codex CLI ask only for a setting that the user's git configuration lacks, and do not count an empty setting as missing. They have the agent write only the values that the user gives, a confirmed default included, and the hook writes none itself", () => {
  const codex = codexHome();
  const file = gitConfig();
  codex.env.GIT_CONFIG_GLOBAL = file;
  spawnSync("git", ["config", "--file", file, "specsheriff.review.codexModel", ""]);
  const start = codexHook("SessionStart", codex, setUpForCodex(), "{}");
  assert.equal(start.status, 0, start.stderr);
  const asked = start.stdout.split("\n").filter((line) => line.includes(": default ")).map((line) => line.trim().split(":")[0]);
  assert.deepEqual(asked, ["specsheriff.review.codexEffort"]);
  assert.match(start.stdout, /write each value they answer, the default included, with git config --global/);
  assert.equal(spawnSync("git", ["config", "--file", file, "--get", "specsheriff.review.codexEffort"]).status, 1, "the hook writes no setting itself");
  const init = read(`${CODEX_PLUGIN}/skills/spec-init/SKILL.md`).replace(/\s+/g, " ");
  assert.match(init, /If a setting is missing .*?, show the user the default of each missing setting and ask them to confirm it or name another\. Write each value they give, including a default that they confirm, with `git config --global specsheriff\.review\.<setting> <value>`, and write nothing they have not given\./);
});

test("@spec s-ttsc8tpnu46q53s spec-init in the plugin for Codex CLI asks about the settings of the runner codex where the Codex CLI is installed and sheriff.config.json names no other runner, and otherwise about the settings of the runner that sheriff review would run", () => {
  const init = read(`${CODEX_PLUGIN}/skills/spec-init/SKILL.md`).replace(/\s+/g, " ");
  assert.match(init, /runner is the first of `codex`, `claude`, `agy`, `gemini` and `qwen` whose CLI is installed on this machine, or `codex` if none of these CLIs is/);
  for (const key of ["claudeModel", "claudeFallbackModel", "claudeEffort", "codexModel", "codexEffort", "agyModel", "agyEffort", "geminiModel", "geminiEffort", "qwenModel", "qwenEffort", "<runner>Asked"]) assert.ok(init.includes(`\`specsheriff.review.${key}\``), key);
  assert.match(init, /Read each of that runner's settings and its flag with `git config --get`\. If a setting is missing and the flag is not `true`, show the user the default of each missing setting and ask them to confirm it or name another/);
  assert.match(init, /Write each value they give, including a default that they confirm, with `git config --global specsheriff\.review\.<setting> <value>`/);
  assert.match(init, /Then set the flag to `true` with `git config --global`/);
});

test("@spec s-ttsc8tpnu46q53s spec-init in the plugin for Codex CLI copies no SpecSheriff tools and writes no plugin options before it runs sheriff init", () => {
  const init = read(`${CODEX_PLUGIN}/skills/spec-init/SKILL.md`);
  assert.doesNotMatch(init, /session-start\.sh|--plugin-only|user_config|CLAUDE_PLUGIN_DATA/);
  assert.match(init, /^1\. Ask the user whether to run `sheriff init`\. [\s\S]*Run `sheriff init --agent codex`/m);
});

test("@spec s-ttsc8tpnu46q53s before anything else, spec-init in the plugin for Codex CLI runs the script that the plugin contains to compare the version of Node.js on the PATH with the version that the SpecSheriff tools need. Where the script prints anything, spec-init does what the output says and stops before its other steps", () => {
  const init = read(`${CODEX_PLUGIN}/skills/spec-init/SKILL.md`);
  assert.match(init, /```sh\nsh "<plugin>\/hooks\/check-node\.sh"\n```/);
  assert.doesNotMatch(init, /CLAUDE_PLUGIN_ROOT/);
  assert.ok(init.indexOf("check-node.sh") < init.indexOf("Run `sheriff init --agent codex`"), "the check comes before sheriff init");
  assert.match(init, /run `spec-init` again from a new terminal once the version of Node\.js/);
  assert.match(init, /If it prints anything, do what its output says/);
  assert.match(init, /Stop there, without carrying out the other\s+steps of this skill/);
});
