import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { REPO } from "../repo.ts";

const CLI = fileURLToPath(new URL("../../src/cli.ts", import.meta.url));
const sheriff = (root: string, ...args: string[]) => spawnSync(process.execPath, [CLI, ...args], { cwd: root, encoding: "utf8" });
const git = (root: string, ...args: string[]) => spawnSync("git", args, { cwd: root, encoding: "utf8" });
const settingsOf = (root: string) => JSON.parse(readFileSync(join(root, ".claude", "settings.json"), "utf8"));
const configOf = (root: string) => JSON.parse(readFileSync(join(root, "sheriff.config.json"), "utf8"));
/** The entry that sheriff init writes to record the choice of the Views extension on behalf of the owner whose email address fresh() sets in git's configuration. */
const VIEWS = { name: "views", chosen: true, by: "owner@example.org" };

const MARKETPLACE = { source: { source: "github", repo: "non4me/SpecSheriff", ref: "release" }, autoUpdate: true };

function fresh(): string {
  const root = mkdtempSync(join(tmpdir(), "sheriff-init-"));
  git(root, "init", "-q");
  git(root, "config", "user.email", "owner@example.org");
  return root;
}

test("@spec s-7unxytshhc4md54 sheriff init writes the git hooks and turns them on, declares the marketplace and the plugin, and starts the settings and the project's guidelines", () => {
  const root = fresh();
  const run = sheriff(root, "init");
  assert.equal(run.status, 0, run.stderr);
  for (const path of [".githooks/pre-commit", ".githooks/commit-msg", ".githooks/pre-push", "sheriff.config.json", "specs/_guidelines/project.json"]) {
    assert.ok(existsSync(join(root, path)), path);
  }
  for (const path of [".githooks/staged.sh", ".claude/hooks", ".claude/skills", "specs/_guidelines/spec.json", "specs/_guidelines/tools.json", "specs/_schema"]) {
    assert.ok(!existsSync(join(root, path)), path);
  }
  assert.equal(git(root, "config", "core.hooksPath").stdout.trim(), ".githooks");
  assert.deepEqual(JSON.parse(readFileSync(join(root, "specs", "_guidelines", "project.json"), "utf8")).nodes[0].owners, ["owner@example.org"]);
  assert.deepEqual(settingsOf(root), {
    extraKnownMarketplaces: { "specsheriff-marketplace": MARKETPLACE },
    enabledPlugins: { "specsheriff@specsheriff-marketplace": true },
  });
  assert.deepEqual(configOf(root), { code: [], tests: [], extensions: [VIEWS] });
  const validate = sheriff(root, "validate");
  assert.equal(validate.status, 0, validate.stdout);
});

test("@spec s-7unxytshhc4md54 sheriff init, where it records the choice of the Views extension, says so and names sheriff view and the command that withdraws the choice", () => {
  const run = sheriff(fresh(), "init");
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /the Views extension has been chosen on behalf of owner@example\.org/);
  assert.match(run.stdout, /run sheriff view to see the specification in the viewer/);
  assert.match(run.stdout, /sheriff settings extension views off to withdraw the choice/);
});

test("@spec s-7unxytshhc4md54 sheriff init records the choice of the Views extension at the end of the list of extensions in a sheriff.config.json that the SpecSheriff tools accept and that does not name the Views extension, keeping every other key", () => {
  const root = fresh();
  const held = { code: ["src/**"], tests: [], testCommand: "npm test", extensions: [{ name: "domains", chosen: false, by: "owner@example.org" }] };
  writeFileSync(join(root, "sheriff.config.json"), JSON.stringify(held) + "\n");
  const run = sheriff(root, "init");
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(configOf(root), { ...held, extensions: [...held.extensions, VIEWS] });
  assert.match(run.stdout, /sheriff settings extension views off/);
});

test("@spec s-7unxytshhc4md54 sheriff init records no choice of the Views extension where sheriff.config.json already names that extension, including where its entry records a withdrawal", () => {
  const root = fresh();
  const held = JSON.stringify({ code: [], tests: [], extensions: [{ name: "views", chosen: false, by: "owner@example.org" }] }, null, 2) + "\n";
  writeFileSync(join(root, "sheriff.config.json"), held);
  const run = sheriff(root, "init");
  assert.equal(run.status, 0, run.stderr);
  assert.equal(readFileSync(join(root, "sheriff.config.json"), "utf8"), held);
  assert.doesNotMatch(run.stdout, /Views extension/);
});

test("@spec s-7unxytshhc4md54 sheriff init records no choice of the Views extension in a sheriff.config.json that the SpecSheriff tools reject", () => {
  for (const held of ['{ "code": [], "tests": [], "colour": 1 }\n', '{ "code": [],\n']) {
    const root = fresh();
    writeFileSync(join(root, "sheriff.config.json"), held);
    const run = sheriff(root, "init");
    assert.equal(run.status, 0, run.stderr);
    assert.equal(readFileSync(join(root, "sheriff.config.json"), "utf8"), held);
    // Of a file that is not valid JSON, nothing is said to be missing.
    assert.equal(/sheriff.config.json names no/.test(run.stdout), held.includes("}"), held);
    assert.doesNotMatch(run.stdout, /Views extension/);
  }
});

test("@spec s-7unxytshhc4md54 sheriff init records no choice of the Views extension where project.json names another owner, or where git's configuration sets no email address", () => {
  const other = fresh();
  git(other, "config", "user.email", "someone@example.org");
  sheriff(other, "init");
  writeFileSync(join(other, "sheriff.config.json"), '{ "code": [], "tests": [] }\n');
  git(other, "config", "user.email", "owner@example.org");
  const again = sheriff(other, "init");
  assert.equal(again.status, 0, again.stderr);
  assert.deepEqual(configOf(other), { code: [], tests: [] });
  assert.doesNotMatch(again.stdout, /Views extension/);

  const home = mkdtempSync(join(tmpdir(), "sheriff-init-home-"));
  writeFileSync(join(home, "gitconfig"), "");
  const env = { ...process.env, GIT_CONFIG_GLOBAL: join(home, "gitconfig"), GIT_CONFIG_NOSYSTEM: "1" };
  const nameless = mkdtempSync(join(tmpdir(), "sheriff-init-"));
  spawnSync("git", ["init", "-q"], { cwd: nameless, env });
  const run = spawnSync(process.execPath, [CLI, "init"], { cwd: nameless, env, encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /git names no email/);
  assert.deepEqual(configOf(nameless), { code: [], tests: [] });
  assert.doesNotMatch(run.stdout, /Views extension/);
});

test("@spec s-7unxytshhc4md54 sheriff init does not write project.json when git's configuration contains no email address, and tells the user how to set that address", () => {
  const home = mkdtempSync(join(tmpdir(), "sheriff-init-home-"));
  writeFileSync(join(home, "gitconfig"), "");
  const env = { ...process.env, GIT_CONFIG_GLOBAL: join(home, "gitconfig"), GIT_CONFIG_NOSYSTEM: "1" };
  const nameless = mkdtempSync(join(tmpdir(), "sheriff-init-"));
  spawnSync("git", ["init", "-q"], { cwd: nameless, env });
  const run = spawnSync(process.execPath, [CLI, "init"], { cwd: nameless, env, encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  assert.ok(!existsSync(join(nameless, "specs", "_guidelines", "project.json")));
  assert.match(run.stdout, /project\.json was not written; set git config user\.email/);
});

const modes =(root: string) => git(root, "ls-files", "-s", "--", ".githooks").stdout.trim().split("\n").map((l) => `${l.split(/\s+/)[0]} ${l.split("\t")[1]}`);

test("@spec s-7unxytshhc4md54 sheriff init stages each hook it holds with the executable mode, naming each, where files keep no such bit, and stages nothing else", () => {
  const root = fresh();
  git(root, "config", "core.fileMode", "false");
  const run = sheriff(root, "init");
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(modes(root), ["100755 .githooks/commit-msg", "100755 .githooks/pre-commit", "100755 .githooks/pre-push"]);
  assert.deepEqual(git(root, "diff", "--cached", "--name-only").stdout.trim().split("\n"), [".githooks/commit-msg", ".githooks/pre-commit", ".githooks/pre-push"]);
  for (const hook of ["pre-commit", "commit-msg", "pre-push"]) assert.match(run.stdout, new RegExp(`staged executable: \\.githooks/${hook}`));
});

test("@spec s-7unxytshhc4md54 sheriff init stages again with the executable mode a hook git's index holds without it", () => {
  const root = fresh();
  git(root, "config", "core.fileMode", "false");
  sheriff(root, "init");
  git(root, "update-index", "--chmod=-x", ".githooks/pre-push");
  const run = sheriff(root, "init");
  assert.match(run.stdout, /staged executable: \.githooks\/pre-push/);
  assert.doesNotMatch(run.stdout, /staged executable: \.githooks\/pre-commit/);
  assert.ok(modes(root).includes("100755 .githooks/pre-push"), modes(root).join("\n"));
});

test("@spec s-7unxytshhc4md54 sheriff init, where it cannot stage a hook, names it and says how to stage it executable", () => {
  const root = mkdtempSync(join(tmpdir(), "sheriff-init-plain-"));
  const run = sheriff(root, "init");
  assert.equal(run.status, 0, run.stderr);
  for (const hook of ["pre-commit", "commit-msg", "pre-push"]) {
    assert.match(run.stdout, new RegExp(`\\.githooks/${hook} is not staged executable: git add --chmod=\\+x \\.githooks/${hook}`));
  }
});

test("@spec s-jsqxdx47wkkj7gp run again, sheriff init changes nothing", () => {
  const root = fresh();
  sheriff(root, "init");
  const again = sheriff(root, "init");
  assert.equal(again.status, 0);
  assert.doesNotMatch(again.stdout, /written|staged|replaced/);
  sheriff(root, "init", "--agent", "codex");
  const codex = sheriff(root, "init", "--agent", "codex");
  assert.equal(codex.status, 0);
  assert.doesNotMatch(codex.stdout, /written|staged|replaced/);
});

const codexHooksOf = (root: string) => JSON.parse(readFileSync(join(root, ".codex", "hooks.json"), "utf8"));
const commandsOf = (entries: Array<{ hooks: Array<{ command: string }> }>) => entries.flatMap((e) => e.hooks.map((h) => h.command));

test("@spec s-7unxytshhc4md54 sheriff init --agent codex writes the agent's hooks for Codex beside every other hook there, and declares nothing to Claude Code", () => {
  const root = fresh();
  mkdirSync(join(root, ".codex"));
  const theirs = { hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "echo theirs" }] }] } };
  writeFileSync(join(root, ".codex", "hooks.json"), JSON.stringify(theirs, null, 2) + "\n");
  const run = sheriff(root, "init", "--agent", "codex");
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /written: \.codex\/hooks\.json/);
  const { hooks } = codexHooksOf(root);
  assert.deepEqual(Object.keys(hooks).sort(), ["PostToolUse", "PreToolUse", "SessionStart"]);
  assert.ok(commandsOf(hooks.PreToolUse).includes("echo theirs"));
  assert.ok(commandsOf(hooks.SessionStart).some((c) => c.includes("hooks/session-start.sh")));
  assert.ok(commandsOf(hooks.PreToolUse).some((c) => c.includes("hooks/guard.sh")));
  assert.ok(commandsOf(hooks.PreToolUse).some((c) => c.includes("hooks/before-command.sh")));
  assert.ok(commandsOf(hooks.PostToolUse).some((c) => c.includes("hooks/after-edit.sh")));
  for (const path of [".githooks/pre-commit", ".githooks/commit-msg", ".githooks/pre-push", "sheriff.config.json", "specs/_guidelines/project.json"]) {
    assert.ok(existsSync(join(root, path)), path);
  }
  assert.ok(!existsSync(join(root, ".claude")));
  assert.deepEqual(configOf(root).extensions, [VIEWS]);
  assert.equal(git(root, "config", "core.hooksPath").stdout.trim(), ".githooks");
});

test("@spec s-7unxytshhc4md54 sheriff init --agent antigravity declares no plugin in the project, says that each user has to install the plugin for Claude Code in Antigravity, and gives the command that installs it. It writes everything else that it writes for any agent, changes nothing when run again, and sheriff remove takes all of that out except specs/", () => {
  const root = fresh();
  const run = sheriff(root, "init", "--agent", "antigravity");
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /^each user has to install the plugin for Claude Code in Antigravity.*: agy plugin install https:\/\/github\.com\/non4me\/SpecSheriff\/tree\/release\/skills\/claude-code$/m);
  const files = [".githooks/commit-msg", ".githooks/pre-commit", ".githooks/pre-push", "AGENTS.md", "sheriff.config.json", "specs/_guidelines/project.json"];
  const held = () => git(root, "ls-files", "--cached", "--others").stdout.trim().split("\n").sort();
  assert.deepEqual(held(), files);
  assert.deepEqual(configOf(root), { code: [], tests: [], extensions: [VIEWS] });
  assert.equal(git(root, "config", "core.hooksPath").stdout.trim(), ".githooks");
  const texts = () => files.map((path) => readFileSync(join(root, path), "utf8"));
  const before = texts();
  const again = sheriff(root, "init", "--agent", "antigravity");
  assert.doesNotMatch(again.stdout, /^(written|replaced|left as it is)/m);
  assert.deepEqual([held(), texts()], [files, before]);
  assert.equal(sheriff(root, "remove").status, 0);
  for (const path of files.slice(0, -1)) assert.ok(!existsSync(join(root, path)), path);
  assert.ok(existsSync(join(root, "specs/_guidelines/project.json")));
});

test("@spec s-7unxytshhc4md54 sheriff init --agent opencode and sheriff init --agent pi each write the project's plugin file for their harness and everything that sheriff init writes for every agent, and change nothing when run again. sheriff remove takes all of that out except specs/", () => {
  for (const [agent, own] of [["opencode", [".opencode/plugins/specsheriff.js", ".opencode/plugins/specsheriff/tui.js"]], ["pi", [".pi/extensions/specsheriff.js"]]] as const) {
    const root = fresh();
    const run = sheriff(root, "init", "--agent", agent);
    assert.equal(run.status, 0, run.stderr);
    const files = [".githooks/commit-msg", ".githooks/pre-commit", ".githooks/pre-push", ...own, "AGENTS.md", "sheriff.config.json", "specs/_guidelines/project.json"];
    const held = () => git(root, "ls-files", "--cached", "--others").stdout.trim().split("\n").sort();
    assert.deepEqual(held(), files);
    for (const path of own) assert.match(run.stdout, new RegExp(`^written: ${path.replaceAll(".", "\\.")}$`, "m"));
    const texts = () => files.map((path) => readFileSync(join(root, path), "utf8"));
    const before = texts();
    assert.doesNotMatch(sheriff(root, "init", "--agent", agent).stdout, /^(written|replaced|left as it is)/m);
    assert.deepEqual([held(), texts()], [files, before]);
    const removed = sheriff(root, "remove").stdout;
    for (const path of own) assert.match(removed, new RegExp(`^removed: ${path.replaceAll(".", "\\.")}$`, "m"));
    for (const path of [".githooks", ".opencode", ".pi", "AGENTS.md", "sheriff.config.json"]) assert.ok(!existsSync(join(root, path)), path);
    assert.ok(existsSync(join(root, "specs/_guidelines/project.json")));
  }
});

test("@spec s-nabhskstujukpw5 sheriff init --agent pi tells the user that Pi loads the plugin only where the user has trusted the project in Pi and starts Pi in the project's root folder", () => {
  const told = /^Pi loads the SpecSheriff plugin only where both of these conditions hold: you have trusted the project in Pi, and you start Pi in the project's root folder$/m;
  assert.match(sheriff(fresh(), "init", "--agent", "pi").stdout, told);
  assert.doesNotMatch(sheriff(fresh(), "init", "--agent", "opencode").stdout, told);
});

test("@spec s-7unxytshhc4md54 sheriff init --agent gemini and sheriff init --agent qwen each write the project's hook file and skill files for their harness, declare the agent's hooks, write everything that sheriff init writes for every agent, and change nothing when run again. sheriff remove takes all of that out except specs/", () => {
  const skills = readdirSync(join(REPO, "skills", "claude-code", "skills"));
  for (const [agent, block] of [["gemini", "GEMINI.md"], ["qwen", "AGENTS.md"]] as const) {
    const root = fresh();
    const run = sheriff(root, "init", "--agent", agent);
    assert.equal(run.status, 0, run.stderr);
    const own = [`.${agent}/settings.json`, ...skills.map((skill) => `.${agent}/skills/${skill}/SKILL.md`), `.${agent}/specsheriff.mjs`];
    const files = [".githooks/commit-msg", ".githooks/pre-commit", ".githooks/pre-push", ...own, block, "sheriff.config.json", "specs/_guidelines/project.json"].sort();
    const held = () => git(root, "ls-files", "--cached", "--others").stdout.trim().split("\n").sort();
    assert.deepEqual(held(), files);
    for (const path of own) assert.match(run.stdout, new RegExp(`^written: ${path.replaceAll(".", "\\.")}$`, "m"));
    const texts = () => files.map((path) => readFileSync(join(root, path), "utf8"));
    const before = texts();
    assert.doesNotMatch(sheriff(root, "init", "--agent", agent).stdout, /^(written|replaced|left as it is)/m);
    assert.deepEqual([held(), texts()], [files, before]);
    const removed = sheriff(root, "remove").stdout;
    for (const path of own) assert.match(removed, new RegExp(`^removed: ${path.replaceAll(".", "\\.")}$`, "m"));
    for (const path of [".githooks", `.${agent}`, block, "sheriff.config.json"]) assert.ok(!existsSync(join(root, path)), path);
    assert.ok(existsSync(join(root, "specs/_guidelines/project.json")));
  }
});

test("@spec s-587nhdwch2m86re sheriff init --agent gemini and sheriff init --agent qwen each tell the user the conditions under which the harness of the agent that the command names runs the hooks, and mention no other agent's harness", () => {
  const told = {
    gemini: /^Gemini CLI runs SpecSheriff's hooks only where both of these conditions hold: you have trusted the project's root folder in Gemini CLI, and you start Gemini CLI in that folder$/m,
    qwen: /^Qwen Code runs SpecSheriff's hooks only where both of these conditions hold: you have trusted the project's root folder in Qwen Code or approved the hooks there, and you start Qwen Code in that folder\. An approval of the hooks holds only until their declaration in \.qwen\/settings\.json changes$/m,
  };
  for (const [agent, other, name] of [["gemini", "qwen", "Qwen Code"], ["qwen", "gemini", "Gemini CLI"]] as const) {
    const { stdout } = sheriff(fresh(), "init", "--agent", agent);
    assert.match(stdout, told[agent]);
    assert.doesNotMatch(stdout, told[other]);
    assert.ok(!stdout.includes(name));
  }
});

test("@spec s-7unxytshhc4md54 sheriff init --agent claude and sheriff init --agent codex say nothing about a plugin that each user has to install in Antigravity", () => {
  for (const agent of ["claude", "codex"]) assert.doesNotMatch(sheriff(fresh(), "init", "--agent", agent).stdout, /Antigravity|agy /, agent);
});

test("@spec s-7unxytshhc4md54 sheriff init refuses an unknown agent, naming the agents it accepts", () => {
  const root = fresh();
  const run = sheriff(root, "init", "--agent", "cline");
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /the agent claude, codex, antigravity, opencode, pi, gemini or qwen, not cline/);
  assert.ok(!existsSync(join(root, ".githooks")));
});

/** The git hook the releases before Codex was taken up wrote, 0.1.0 to 0.2.2, as git holds it. */
const EARLIER_HOOK = git(REPO, "show", "v0.2.2:skills/tools/assets/githook").stdout;

test("@spec s-7unxytshhc4md54 sheriff init replaces a hook an earlier release of it wrote, line endings aside, naming each", () => {
  assert.match(EARLIER_HOOK, /^#!\/bin\/sh\n/);
  const root = fresh();
  mkdirSync(join(root, ".githooks"));
  writeFileSync(join(root, ".githooks", "pre-commit"), EARLIER_HOOK);
  writeFileSync(join(root, ".githooks", "pre-push"), EARLIER_HOOK.replaceAll("\n", "\r\n"));
  const run = sheriff(root, "init");
  assert.equal(run.status, 0, run.stderr);
  const now = readFileSync(join(root, ".githooks", "commit-msg"), "utf8");
  assert.notEqual(now, EARLIER_HOOK);
  for (const hook of ["pre-commit", "pre-push"]) {
    assert.equal(readFileSync(join(root, ".githooks", hook), "utf8"), now, hook);
    assert.match(run.stdout, new RegExp(`replaced: \\.githooks/${hook}`));
  }
  assert.doesNotMatch(run.stdout, /left as it is/);
});

/**
 * The command of each of the agent's hooks for Codex as sheriff init wrote it up to release 1.10.1: from release 0.3.0, and from
 * release 0.8.0 for the hook that runs before a shell command. That command looked for the plugin only under SpecSheriff's own
 * marketplace.
 */
const earlierCodexCommand = (script: string) =>
  "sh -c 'h=${CODEX_HOME:-$HOME/.codex}; case $h in *\\\\*) h=$(printf %s \"$h\" | tr \"\\\\\\\\\" /) ;; esac; " +
  "for p in \"$h\"/plugins/cache/specsheriff-marketplace/specsheriff/*/; do :; done; " +
  `if [ -f "\${p}hooks/${script}" ]; then exec sh "\${p}hooks/${script}"; fi'`;

/** A repository whose .codex/hooks.json contains the agent's hooks for Codex exactly as release 1.10.1 of sheriff init wrote them. */
function withEarlierCodexHooks(): string {
  const root = fresh();
  mkdirSync(join(root, ".codex"));
  const entry = (script: string, matcher?: string) => ({ ...(matcher ? { matcher } : {}), hooks: [{ type: "command", command: earlierCodexCommand(script) }] });
  const earlier = {
    hooks: {
      SessionStart: [entry("session-start.sh")],
      PreToolUse: [entry("guard.sh", "Edit|Write"), entry("before-command.sh", "Bash")],
      PostToolUse: [entry("after-edit.sh", "Edit|Write|Bash")],
    },
  };
  writeFileSync(join(root, ".codex", "hooks.json"), JSON.stringify(earlier, null, 2) + "\n");
  return root;
}

test("@spec s-7unxytshhc4md54 sheriff init --agent codex replaces each of the agent's hooks for Codex that an earlier release of sheriff init wrote, and names each hook that it replaces", () => {
  const root = withEarlierCodexHooks();
  const run = sheriff(root, "init", "--agent", "codex");
  assert.equal(run.status, 0, run.stderr);
  const entries = Object.values(codexHooksOf(root).hooks as Record<string, Array<{ matcher?: string; hooks: Array<{ command: string }> }>>).flat();
  assert.equal(entries.length, 4);
  for (const { hooks } of entries) assert.doesNotMatch(hooks[0]!.command, /specsheriff-marketplace/);
  for (const hook of ["SessionStart hook", "PreToolUse hook for Edit\\|Write", "PreToolUse hook for Bash", "PostToolUse hook for Edit\\|Write\\|Bash"]) {
    assert.match(run.stdout, new RegExp(`replaced: the ${hook} in \\.codex/hooks\\.json`), hook);
  }
  assert.doesNotMatch(run.stdout, /left as it is/);
  const again = sheriff(root, "init", "--agent", "codex");
  assert.doesNotMatch(again.stdout, /written|replaced/);
});

/** A repository set up by sheriff init for both agents, beside settings and hooks of its own, and committed. */
function setUpForBoth(): { root: string; claude: object; codex: object } {
  const root = fresh();
  git(root, "config", "user.name", "Owner");
  mkdirSync(join(root, ".claude"));
  mkdirSync(join(root, ".codex"));
  const claude = { permissions: { allow: ["Bash(ls)"] }, enabledPlugins: { "other@other": true } };
  const codex = { hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "echo theirs" }] }] } };
  writeFileSync(join(root, ".claude", "settings.json"), JSON.stringify(claude, null, 2) + "\n");
  writeFileSync(join(root, ".codex", "hooks.json"), JSON.stringify(codex, null, 2) + "\n");
  sheriff(root, "init");
  sheriff(root, "init", "--agent", "codex");
  git(root, "add", "-A");
  git(root, "-c", "core.hooksPath=/dev/null", "commit", "-qm", "Set up");
  return { root, claude, codex };
}

test("@spec s-7unxytshhc4md54 sheriff remove removes what sheriff init writes for each agent, keeps specs/ and sheriff.bindings.json and names each, stages nothing, and changes nothing when run again", () => {
  const root = fresh();
  sheriff(root, "init");
  sheriff(root, "init", "--agent", "codex");
  // sheriff.config.json also contains the settings that only an owner changes. sheriff remove takes them out with the file.
  const settings = { code: ["src/**/*.ts"], tests: [], testCommand: "npm test", extensions: [VIEWS], strict: [{ on: true, by: "owner@example.org" }] };
  writeFileSync(join(root, "sheriff.config.json"), JSON.stringify(settings) + "\n");
  writeFileSync(join(root, "sheriff.bindings.json"), "{}\n");
  git(root, "config", "user.name", "Owner");
  git(root, "add", "-A");
  git(root, "-c", "core.hooksPath=/dev/null", "commit", "-qm", "Set up");
  const run = sheriff(root, "remove");
  assert.equal(run.status, 0, run.stderr);
  for (const path of [".githooks", ".claude", ".codex", ".gitattributes", "sheriff.config.json"]) assert.ok(!existsSync(join(root, path)), path);
  assert.ok(existsSync(join(root, "specs", "_guidelines", "project.json")));
  assert.match(run.stdout, /left as it is: specs\//);
  assert.ok(existsSync(join(root, "sheriff.bindings.json")));
  assert.match(run.stdout, /left as it is: sheriff\.bindings\.json/);
  for (const path of [".githooks/pre-commit", ".githooks/commit-msg", ".githooks/pre-push", ".claude/settings.json", ".codex/hooks.json", "sheriff.config.json"]) {
    assert.match(run.stdout, new RegExp(`removed: ${path.replaceAll(".", "\\.")}`), path);
  }
  assert.equal(git(root, "config", "core.hooksPath").stdout.trim(), "");
  assert.equal(git(root, "diff", "--cached", "--name-only").stdout, "");
  assert.equal(git(root, "status", "--porcelain", "--", "specs", "sheriff.bindings.json").stdout, "");
  const again = sheriff(root, "remove");
  assert.equal(again.status, 0, again.stderr);
  assert.doesNotMatch(again.stdout, /removed|unset/);
});

test("@spec s-7unxytshhc4md54 sheriff remove keeps every other key and hook, and each hook and declaration that differs, naming it", () => {
  const { root, claude, codex } = setUpForBoth();
  writeFileSync(join(root, ".githooks", "pre-push"), "ours\n");
  const settings = JSON.parse(readFileSync(join(root, ".claude", "settings.json"), "utf8"));
  settings.enabledPlugins["specsheriff@specsheriff-marketplace"] = false;
  writeFileSync(join(root, ".claude", "settings.json"), JSON.stringify(settings, null, 2) + "\n");
  git(root, "config", "core.hooksPath", "elsewhere");
  const run = sheriff(root, "remove");
  assert.equal(run.status, 0, run.stderr);
  assert.equal(readFileSync(join(root, ".githooks", "pre-push"), "utf8"), "ours\n");
  assert.ok(!existsSync(join(root, ".githooks", "pre-commit")));
  assert.match(run.stdout, /left as it is: \.githooks\/pre-push/);
  assert.match(run.stdout, /left as it is: the declaration "specsheriff@specsheriff-marketplace" under enabledPlugins in \.claude\/settings\.json, which differs from what sheriff init writes/);
  assert.deepEqual(JSON.parse(readFileSync(join(root, ".claude", "settings.json"), "utf8")), {
    ...claude,
    enabledPlugins: { "other@other": true, "specsheriff@specsheriff-marketplace": false },
  });
  assert.deepEqual(codexHooksOf(root), codex);
  assert.equal(git(root, "config", "core.hooksPath").stdout.trim(), "elsewhere");
});

test("@spec s-7unxytshhc4md54 sheriff remove names each entry in .codex/hooks.json that calls the plugin and differs from what sheriff init writes, and leaves that entry unchanged", () => {
  const { root } = setUpForBoth();
  const file = codexHooksOf(root);
  file.hooks.SessionStart[0].hooks[0].command += " --theirs";
  writeFileSync(join(root, ".codex", "hooks.json"), JSON.stringify(file, null, 2) + "\n");
  const run = sheriff(root, "remove");
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(codexHooksOf(root).hooks.SessionStart, file.hooks.SessionStart);
  assert.match(run.stdout, /left as it is: the SessionStart hook in \.codex\/hooks\.json, which differs from what sheriff init writes/);
});

test("@spec s-7unxytshhc4md54 sheriff remove takes out a hook an earlier release of sheriff init wrote", () => {
  const root = fresh();
  mkdirSync(join(root, ".githooks"));
  writeFileSync(join(root, ".githooks", "pre-commit"), EARLIER_HOOK.replaceAll("\n", "\r\n"));
  writeFileSync(join(root, "sheriff.config.json"), '{ "code": [], "tests": [] }\n');
  const run = sheriff(root, "remove");
  assert.equal(run.status, 0, run.stderr);
  assert.ok(!existsSync(join(root, ".githooks")));
  assert.match(run.stdout, /removed: \.githooks\/pre-commit/);
});

test("@spec s-7unxytshhc4md54 sheriff remove removes each of the agent's hooks for Codex that an earlier release of sheriff init wrote", () => {
  const root = withEarlierCodexHooks();
  writeFileSync(join(root, "sheriff.config.json"), '{ "code": [], "tests": [] }\n');
  const run = sheriff(root, "remove");
  assert.equal(run.status, 0, run.stderr);
  assert.ok(!existsSync(join(root, ".codex", "hooks.json")), run.stdout);
  assert.doesNotMatch(run.stdout, /differs from what sheriff init writes/);
});

test("@spec s-7unxytshhc4md54 sheriff init leaves a .claude/settings.json or a .codex/hooks.json that is not valid JSON unchanged, and names the file", () => {
  for (const [agent, path] of [["claude", ".claude/settings.json"], ["codex", ".codex/hooks.json"]] as const) {
    const root = fresh();
    mkdirSync(join(root, path.split("/")[0]!));
    writeFileSync(join(root, path), "{ not JSON\n");
    const run = sheriff(root, "init", "--agent", agent);
    assert.equal(run.status, 0, run.stderr);
    assert.equal(readFileSync(join(root, path), "utf8"), "{ not JSON\n", agent);
    assert.match(run.stdout, new RegExp(`${path.replaceAll(".", "\\.")} is not JSON: left as it is`), agent);
  }
});

test("@spec s-7unxytshhc4md54 sheriff init, when it cannot set core.hooksPath, says how to set core.hooksPath", () => {
  const root = mkdtempSync(join(tmpdir(), "sheriff-init-plain-"));
  const run = sheriff(root, "init");
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /turn the hooks on with git config core\.hooksPath \.githooks/);
});

test("@spec s-7unxytshhc4md54 sheriff init names each of the following that sheriff.config.json lacks: the globs for the code, the globs for the tests and the testCommand. It says which key to set for each of them, and to what value. It does so both where it has just written that file and where the file already existed", () => {
  const root = fresh();
  const [CODE, TESTS, COMMAND] = ['"code" to a list of glob patterns, such as ["src/**"]', '"tests" to a list of glob patterns, such as ["test/**"]', '"testCommand" to the command that runs the tests, such as "npm test"'];
  const note = () => /^sheriff\.config\.json names no .*$/m.exec(sheriff(root, "init").stdout)?.[0];
  assert.equal(note(), `sheriff.config.json names no glob pattern for the system's code or the tests, and no command that runs the tests. In that file, set ${CODE}, ${TESTS}, and ${COMMAND}.`);
  writeFileSync(join(root, "sheriff.config.json"), '{ "code": ["src/**"], "tests": [] }\n');
  assert.equal(note(), `sheriff.config.json names no glob pattern for the tests, and no command that runs the tests. In that file, set ${TESTS}, and ${COMMAND}.`);
  writeFileSync(join(root, "sheriff.config.json"), '{ "code": [], "tests": ["test/**"], "testCommand": "npm test" }\n');
  assert.equal(note(), `sheriff.config.json names no glob pattern for the system's code. In that file, set ${CODE}.`);
  writeFileSync(join(root, "sheriff.config.json"), '{ "code": ["src/**"], "tests": ["test/**"] }\n');
  assert.equal(note(), `sheriff.config.json names no command that runs the tests. In that file, set ${COMMAND}.`);
  writeFileSync(join(root, "sheriff.config.json"), '{ "code": ["src/**"], "tests": ["test/**"], "testCommand": "npm test" }\n');
  assert.equal(note(), undefined);
});

test("@spec s-7unxytshhc4md54 sheriff init leaves unchanged each file that differs from what it would write, names the file, and does not stage a git hook that differs", () => {
  const root = fresh();
  mkdirSync(join(root, ".githooks"));
  writeFileSync(join(root, ".githooks", "pre-commit"), "ours\n");
  mkdirSync(join(root, "specs", "_guidelines"), { recursive: true });
  writeFileSync(join(root, "specs", "_guidelines", "project.json"), "theirs\n");
  const run = sheriff(root, "init");
  assert.equal(readFileSync(join(root, ".githooks", "pre-commit"), "utf8"), "ours\n");
  assert.match(run.stdout, /left as it is: \.githooks\/pre-commit/);
  assert.doesNotMatch(run.stdout, /staged.*pre-commit/);
  assert.deepEqual(modes(root), ["100755 .githooks/commit-msg", "100755 .githooks/pre-push"]);
  assert.equal(readFileSync(join(root, "specs", "_guidelines", "project.json"), "utf8"), "theirs\n");
});

test("@spec s-7unxytshhc4md54 sheriff init names each declaration in .claude/settings.json that differs from what sheriff init writes, and leaves that declaration unchanged", () => {
  const root = fresh();
  mkdirSync(join(root, ".claude"));
  const theirs = {
    extraKnownMarketplaces: { "specsheriff-marketplace": { source: { source: "directory", path: "../SpecSheriff" } } },
    enabledPlugins: { "specsheriff@specsheriff-marketplace": false },
  };
  writeFileSync(join(root, ".claude", "settings.json"), JSON.stringify(theirs, null, 2) + "\n");
  const run = sheriff(root, "init");
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(settingsOf(root), theirs);
  assert.match(run.stdout, /left as it is: the declaration "specsheriff-marketplace" under extraKnownMarketplaces in \.claude\/settings\.json differs/);
  assert.match(run.stdout, /left as it is: the declaration "specsheriff@specsheriff-marketplace" under enabledPlugins in \.claude\/settings\.json differs/);
});

test("@spec s-7unxytshhc4md54 sheriff init --agent codex names each entry in .codex/hooks.json that calls the plugin and differs from what sheriff init writes, and leaves that entry unchanged", () => {
  const root = fresh();
  sheriff(root, "init", "--agent", "codex");
  const file = codexHooksOf(root);
  for (const event of ["SessionStart", "PostToolUse"]) for (const entry of file.hooks[event]) entry.hooks[0].command += " --theirs";
  writeFileSync(join(root, ".codex", "hooks.json"), JSON.stringify(file, null, 2) + "\n");
  const run = sheriff(root, "init", "--agent", "codex");
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(codexHooksOf(root), file);
  assert.match(run.stdout, /left as it is: the SessionStart hook in \.codex\/hooks\.json differs/);
  assert.match(run.stdout, /left as it is: the PostToolUse hook for Edit\|Write\|Bash in \.codex\/hooks\.json differs/);
  assert.doesNotMatch(run.stdout, /PreToolUse/);
});

test("@spec s-7unxytshhc4md54 sheriff init declares the marketplace and the plugin beside every other key of the agent's settings", () => {
  const root = fresh();
  mkdirSync(join(root, ".claude"));
  const theirs = {
    permissions: { allow: ["Bash(ls)"] },
    hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "echo theirs" }] }] },
    extraKnownMarketplaces: { other: { source: { source: "github", repo: "someone/else" } } },
    enabledPlugins: { "other@other": true },
  };
  writeFileSync(join(root, ".claude", "settings.json"), JSON.stringify(theirs, null, 2) + "\n");
  sheriff(root, "init");
  sheriff(root, "init");
  assert.deepEqual(settingsOf(root), {
    ...theirs,
    extraKnownMarketplaces: { ...theirs.extraKnownMarketplaces, "specsheriff-marketplace": MARKETPLACE },
    enabledPlugins: { ...theirs.enabledPlugins, "specsheriff@specsheriff-marketplace": true },
  });
});

test("@spec s-7unxytshhc4md54 this repository holds what sheriff init writes, so that running it here writes nothing", () => {
  const run = sheriff(REPO, "init");
  assert.equal(run.status, 0, run.stderr);
  assert.doesNotMatch(run.stdout, /written|replaced|left as it is/, run.stdout);
});

/** The first line of SpecSheriff's block of instructions, its start marker. */
const BLOCK_BEGIN = "<!-- specsheriff:begin, rewritten by sheriff init -->";

test("@spec s-b9ed8rbg3zt5vxa sheriff init writes SpecSheriff's block of instructions into CLAUDE.md for Claude Code and into AGENTS.md for Codex CLI, naming each file, and sheriff remove deletes each of the two files where it contains nothing but the block", () => {
  const root = fresh();
  const claude = sheriff(root, "init");
  assert.equal(claude.status, 0, claude.stderr);
  assert.match(claude.stdout, /^written: CLAUDE\.md$/m);
  const codex = sheriff(root, "init", "--agent", "codex");
  assert.match(codex.stdout, /^written: AGENTS\.md$/m);
  for (const path of ["CLAUDE.md", "AGENTS.md"]) assert.ok(readFileSync(join(root, path), "utf8").startsWith(`${BLOCK_BEGIN}\n`), path);
  const run = sheriff(root, "remove");
  assert.equal(run.status, 0, run.stderr);
  for (const path of ["CLAUDE.md", "AGENTS.md"]) {
    assert.ok(!existsSync(join(root, path)), path);
    assert.match(run.stdout, new RegExp(`^removed: ${path.replace(".", "\\.")}$`, "m"), path);
  }
});

test("@spec s-b9ed8rbg3zt5vxa where a repository has AGENTS.md and no CLAUDE.md, sheriff init writes the block into AGENTS.md for both agents, and sheriff remove leaves in AGENTS.md only the text that it contained before", () => {
  const root = fresh();
  writeFileSync(join(root, "AGENTS.md"), "# Agents\n\nRun the tests before a commit.\n");
  const claude = sheriff(root, "init");
  assert.match(claude.stdout, /^written: SpecSheriff's block of instructions in AGENTS\.md$/m);
  assert.ok(!existsSync(join(root, "CLAUDE.md")));
  const held = readFileSync(join(root, "AGENTS.md"), "utf8");
  assert.ok(held.startsWith(`# Agents\n\nRun the tests before a commit.\n\n${BLOCK_BEGIN}\n`), held);
  const codex = sheriff(root, "init", "--agent", "codex");
  assert.doesNotMatch(codex.stdout, /AGENTS\.md/);
  assert.equal(readFileSync(join(root, "AGENTS.md"), "utf8"), held);
  const run = sheriff(root, "remove");
  assert.match(run.stdout, /^removed: from AGENTS\.md, SpecSheriff's block of instructions$/m);
  assert.equal(readFileSync(join(root, "AGENTS.md"), "utf8"), "# Agents\n\nRun the tests before a commit.\n");
});

test("@spec s-7unxytshhc4md54 sheriff init writes, as a draft and under the section that names the owner, the rule on when the tests run, whatever code the repository keeps", () => {
  const rules = (root: string) => JSON.parse(readFileSync(join(root, "specs", "_guidelines", "project.json"), "utf8")).nodes[0].children ?? [];
  const empty = fresh();
  sheriff(empty, "init");
  const coded = fresh();
  writeFileSync(join(coded, "app.ts"), "export const a = 1;\n");
  sheriff(coded, "init");
  for (const root of [empty, coded]) {
    const [rule, ...more] = rules(root);
    assert.deepEqual(more, []);
    assert.deepEqual([rule.title, rule.text, rule.status, rule.reason], [
      "When the tests run", "The tests run before every push.", "draft",
      "Running the tests before every push keeps a change whose tests fail from reaching the project's shared branch.",
    ]);
    assert.deepEqual(rule.refs, [{ type: "refines", to: "s-x8uzc8z44pwtd3h" }]);
    assert.deepEqual(rule.list, { of: "the moments at which the tests run", members: ["push"] });
  }
});

/** The line that releases of sheriff init before 0.8.0 appended to .gitattributes, to tell git to merge the approvals file with the union merge driver. */
const UNION = "specs/_approvals.jsonl merge=union";
const attributesOf = (root: string) => readFileSync(join(root, ".gitattributes"), "utf8");

test("@spec s-7unxytshhc4md54 sheriff remove takes out each line of .gitattributes that releases of sheriff init before 0.8.0 appended, keeping every other line, and the file left holding nothing but blank lines", () => {
  const kept = fresh();
  writeFileSync(join(kept, ".gitattributes"), `*.png binary\r\n specs/_approvals.jsonl  merge=union \r\n`);
  const run = sheriff(kept, "remove");
  assert.equal(run.status, 0, run.stderr);
  assert.equal(attributesOf(kept), "*.png binary\r\n");
  assert.match(run.stdout, /removed: from \.gitattributes/);
  const emptied = fresh();
  writeFileSync(join(emptied, ".gitattributes"), `\n${UNION}\n\n`);
  assert.match(sheriff(emptied, "remove").stdout, /removed: \.gitattributes/);
  assert.ok(!existsSync(join(emptied, ".gitattributes")));
});

test("@spec s-7unxytshhc4md54 sheriff init names each hook the repository ran from elsewhere before, and sheriff remove each folder of the project's own tools it leaves", () => {
  const root = fresh();
  mkdirSync(join(root, ".git", "hooks"), { recursive: true });
  writeFileSync(join(root, ".git", "hooks", "pre-push"), "#!/bin/sh\nexit 0\n");
  writeFileSync(join(root, ".git", "hooks", "pre-commit.sample"), "#!/bin/sh\nexit 0\n");
  const init = sheriff(root, "init");
  assert.match(init.stdout, /\.git\/hooks\/pre-push no longer runs.*\.githooks\/pre-push\.d\//);
  assert.doesNotMatch(init.stdout, /pre-commit\.sample/);
  mkdirSync(join(root, ".githooks", "pre-push.d"));
  writeFileSync(join(root, ".githooks", "pre-push.d", "scan.sh"), "#!/bin/sh\nexit 0\n");
  const removed = sheriff(root, "remove");
  assert.match(removed.stdout, /\.githooks\/pre-push\.d.*no longer run/);
});

test("@spec s-7unxytshhc4md54 sheriff init names each hook of a hooks folder core.hooksPath names by an absolute path, and of a linked worktree's repository", () => {
  const root = fresh();
  const elsewhere = mkdtempSync(join(tmpdir(), "sheriff-hooks-"));
  writeFileSync(join(elsewhere, "pre-commit"), "#!/bin/sh\nexit 0\n");
  spawnSync("git", ["config", "core.hooksPath", elsewhere], { cwd: root });
  const absolute = sheriff(root, "init");
  assert.ok(absolute.stdout.includes(`${elsewhere.replaceAll("\\", "/")}/pre-commit no longer runs`) || absolute.stdout.includes(`${elsewhere}/pre-commit no longer runs`), absolute.stdout);

  const main = fresh();
  mkdirSync(join(main, ".git", "hooks"), { recursive: true });
  writeFileSync(join(main, ".git", "hooks", "pre-push"), "#!/bin/sh\nexit 0\n");
  writeFileSync(join(main, "README.md"), "A project.\n");
  spawnSync("git", ["add", "-A"], { cwd: main });
  spawnSync("git", ["-c", "user.email=o@example.org", "-c", "user.name=O", "commit", "-qm", "first"], { cwd: main });
  const tree = join(mkdtempSync(join(tmpdir(), "sheriff-worktree-")), "w");
  spawnSync("git", ["worktree", "add", "-q", tree], { cwd: main });
  const linked = sheriff(tree, "init");
  assert.match(linked.stdout, /hooks\/pre-push no longer runs/);
});
