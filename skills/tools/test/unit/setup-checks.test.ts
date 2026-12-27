import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { AGENTS, type Agent } from "../../src/agents.ts";
import { init } from "../../src/init.ts";
import { readSnapshot, snapshotPath } from "../../src/instruction-snapshot.ts";
import { setupChecks, type SetupOptions } from "../../src/setup-checks.ts";
import { git, put } from "../code-project.ts";
import { gitConfig } from "../repo.ts";

const BEGIN = "<!-- specsheriff:begin, rewritten by sheriff init -->";
const END = "<!-- specsheriff:end -->";
const INIT_FIXES = /Running sheriff init(?: --agent (codex|antigravity|opencode|pi|gemini|qwen))? again/;

/** The SpecSheriff tools as a plugin keeps them in `dir`: of the release `version`, which needs Node.js `node` or later. */
function toolsAt(dir: string, version: string, node: string): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "release"), `${version} a test release\n`);
  writeFileSync(join(dir, "package.json"), JSON.stringify({ engines: { node: `>=${node}` } }));
}

/** The environment of an isolated machine: its git configuration, Claude Code's plugins, Claude Code's configuration and Codex's home, all empty. */
function machine(): { env: NodeJS.ProcessEnv; plugins: string; codex: string; config: string } {
  const dir = mkdtempSync(join(tmpdir(), "sheriff-machine-"));
  const plugins = join(dir, "plugins");
  const codex = join(dir, "codex");
  const config = gitConfig();
  return { plugins, codex, config, env: { ...process.env, GIT_CONFIG_GLOBAL: config, CLAUDE_CODE_PLUGIN_CACHE_DIR: plugins, CLAUDE_CONFIG_DIR: join(dir, "claude"), CODEX_HOME: codex } };
}

/** A machine on which the git hooks find the SpecSheriff tools in the default data directory of the plugin for Claude Code. */
function equipped(): NodeJS.ProcessEnv {
  const m = machine();
  toolsAt(join(m.plugins, "data", "specsheriff-specsheriff-marketplace"), "1.0.0", "18.0.0");
  return m.env;
}

/** A repository that sheriff init has set up for the agent, with everything committed. */
function setUp(agent: Agent = "claude"): string {
  const root = mkdtempSync(join(tmpdir(), "sheriff-setup-"));
  git(root, "init", "-q");
  git(root, "config", "user.email", "owner@example.org");
  git(root, "config", "user.name", "Owner");
  init(root, agent);
  git(root, "add", "-A");
  git(root, "commit", "-qm", "set up");
  return root;
}

/** The faults that the checks of the repository's setup find, on a machine on which the git hooks find the SpecSheriff tools, unless the options name another environment. */
function faults(root: string, agent: Agent = "claude", options: SetupOptions = {}): string[] {
  return setupChecks(root, agent, { env: equipped(), ...options }).flatMap((c) => c.faults);
}

/** An assets folder whose subfolder `earlier/` contains the given files. */
function assetsWith(files: Record<string, string>): URL {
  const dir = mkdtempSync(join(tmpdir(), "sheriff-assets-"));
  for (const [name, text] of Object.entries(files)) put(dir, `earlier/${name}`, text);
  return pathToFileURL(dir + "/");
}

const matching = (all: string[], pattern: RegExp) => all.filter((f) => pattern.test(f));

test("@spec s-y8rg2exffxayph4 in a repository that sheriff init has set up, every check of the repository's setup passes, for each agent that sheriff init supports, and each check has a name", () => {
  for (const agent of AGENTS) {
    const checks = setupChecks(setUp(agent), agent, { env: equipped() });
    // For Antigravity, sheriff init declares no plugin, so there is no check of such a declaration.
    assert.equal(checks.length, agent === "antigravity" ? 10 : 11, agent);
    assert.ok(checks.every((c) => c.name), agent);
    assert.deepEqual(checks.flatMap((c) => c.faults), [], agent);
  }
});

test("@spec s-y8rg2exffxayph4 a check fails where git's core.hooksPath is unset or names a directory other than .githooks, and says that running sheriff init again fixes the fault", () => {
  const root = setUp();
  git(root, "config", "--unset", "core.hooksPath");
  const unset = matching(faults(root), /core\.hooksPath/);
  assert.equal(unset.length, 1);
  assert.match(unset[0]!, /unset/);
  assert.match(unset[0]!, INIT_FIXES);
  git(root, "config", "core.hooksPath", "elsewhere");
  const other = matching(faults(root), /core\.hooksPath/);
  assert.equal(other.length, 1);
  assert.match(other[0]!, /elsewhere/);
  assert.match(other[0]!, INIT_FIXES);
});

test("@spec s-y8rg2exffxayph4 a check fails where a git hook that sheriff init writes is missing from .githooks/ or contains what an earlier release of sheriff init wrote, and says that running sheriff init again fixes the fault", () => {
  const root = setUp();
  rmSync(join(root, ".githooks", "commit-msg"));
  const earlier = readFileSync(new URL("../../assets/earlier/githook-0.4.0", import.meta.url), "utf8");
  writeFileSync(join(root, ".githooks", "pre-push"), earlier.replaceAll("\n", "\r\n"));
  const found = faults(root);
  const missing = matching(found, /\.githooks\/commit-msg/);
  assert.equal(missing.length, 1);
  assert.match(missing[0]!, /missing/);
  assert.match(missing[0]!, INIT_FIXES);
  const replaced = matching(found, /\.githooks\/pre-push/);
  assert.equal(replaced.length, 1);
  assert.match(replaced[0]!, /earlier release of sheriff init/);
  assert.match(replaced[0]!, INIT_FIXES);
  assert.deepEqual(matching(found, /\.githooks\/pre-commit/), []);
});

test("@spec s-y8rg2exffxayph4 a git hook that the project has changed passes the check of the git hooks that sheriff init writes", () => {
  const root = setUp();
  writeFileSync(join(root, ".githooks", "pre-commit"), "#!/bin/sh\necho our own\n");
  assert.deepEqual(matching(faults(root), /\.githooks\/pre-commit/), []);
});

test("@spec s-y8rg2exffxayph4 a check fails where git's index contains a git hook in .githooks/ without the executable mode, and says how to make it executable on every system and then to commit the change", () => {
  const root = setUp();
  put(root, ".githooks/post-merge", "#!/bin/sh\nexit 0\n");
  git(root, "add", "--chmod=-x", "--", ".githooks/post-merge");
  git(root, "update-index", "--chmod=-x", "--", ".githooks/pre-commit");
  const found = faults(root);
  for (const hook of ["post-merge", "pre-commit"]) {
    const named = matching(found, new RegExp(`\\.githooks/${hook} `));
    assert.equal(named.length, 1, hook);
    assert.match(named[0]!, new RegExp(`chmod \\+x \\.githooks/${hook}`));
    assert.match(named[0]!, new RegExp(`git update-index --chmod=\\+x \\.githooks/${hook}`));
    assert.match(named[0]!, /commit/);
  }
});

test("@spec s-y8rg2exffxayph4 the check of executable git hooks reports only files directly in .githooks/ whose names are those of hooks that git runs", () => {
  const root = setUp();
  put(root, ".githooks/pre-commit.d/10-own.sh", "#!/bin/sh\nexit 0\n");
  put(root, ".githooks/README", "Our hooks.\n");
  git(root, "add", "--chmod=-x", "--", ".githooks/pre-commit.d/10-own.sh", ".githooks/README");
  assert.deepEqual(matching(faults(root), /not executable/), []);
});

test("@spec s-y8rg2exffxayph4 on a file system that keeps the executable bit, a check fails where the file of a git hook lacks that bit", { skip: process.platform === "win32" }, () => {
  const root = setUp();
  chmodSync(join(root, ".githooks", "commit-msg"), 0o644);
  const named = matching(faults(root), /\.githooks\/commit-msg /);
  assert.equal(named.length, 1);
  assert.match(named[0]!, /chmod \+x \.githooks\/commit-msg/);
});

test("@spec s-y8rg2exffxayph4 for the agent `claude`, a check fails where .claude/settings.json lacks the marketplace or the plugin that sheriff init declares, and says that running sheriff init again fixes the fault", () => {
  const root = setUp("claude");
  const settings = JSON.parse(readFileSync(join(root, ".claude", "settings.json"), "utf8"));
  delete settings.enabledPlugins;
  delete settings.extraKnownMarketplaces["specsheriff-marketplace"];
  writeFileSync(join(root, ".claude", "settings.json"), JSON.stringify(settings, null, 2) + "\n");
  const found = matching(faults(root), /\.claude\/settings\.json/);
  assert.equal(found.length, 2);
  assert.ok(found.some((f) => f.includes('"specsheriff@specsheriff-marketplace"')));
  assert.ok(found.some((f) => f.includes('"specsheriff-marketplace"')));
  assert.ok(found.every((f) => /missing/.test(f) && INIT_FIXES.test(f)));
  assert.deepEqual(matching(faults(root, "codex"), /\.claude\/settings\.json/), [], "the declaration for Claude Code is not checked for codex");
});

test("@spec s-y8rg2exffxayph4 for the agent `codex`, a check fails where .codex/hooks.json lacks one of the agent's hooks that sheriff init writes, and says that running sheriff init again fixes the fault", () => {
  const root = setUp("codex");
  const settings = JSON.parse(readFileSync(join(root, ".codex", "hooks.json"), "utf8"));
  delete settings.hooks.SessionStart;
  writeFileSync(join(root, ".codex", "hooks.json"), JSON.stringify(settings, null, 2) + "\n");
  const found = matching(faults(root, "codex"), /\.codex\/hooks\.json/);
  assert.equal(found.length, 1);
  assert.match(found[0]!, /SessionStart/);
  assert.match(found[0]!, /missing/);
  assert.match(found[0]!, INIT_FIXES);
  assert.deepEqual(matching(faults(root, "claude"), /\.codex\/hooks\.json/), [], "the hooks for Codex are not checked for claude");
});

test("@spec s-y8rg2exffxayph4 for each of the agents `codex`, `gemini` and `qwen`, a check fails where one of the two hooks that run before an edit and before a shell command is missing, even if the project has changed the other", () => {
  for (const [agent, path, event] of [["codex", ".codex/hooks.json", "PreToolUse"], ["gemini", ".gemini/settings.json", "BeforeTool"], ["qwen", ".qwen/settings.json", "PreToolUse"]] as const) {
    for (const kept of [0, 1]) {
      const root = setUp(agent);
      const settings = JSON.parse(readFileSync(join(root, path), "utf8"));
      const both = settings.hooks[event];
      settings.hooks[event] = [{ ...both[kept], hooks: [{ ...both[kept].hooks[0], timeout: 1 }] }];
      writeFileSync(join(root, path), JSON.stringify(settings));
      const found = faults(root, agent).filter((f) => f.includes(path));
      assert.equal(found.length, 1, JSON.stringify(found));
      assert.ok(found[0]!.startsWith(`the ${event} hook for ${both[1 - kept].matcher} in ${path} is missing.`), found[0]);
      assert.match(found[0]!, INIT_FIXES);
    }
  }
});

test("@spec s-y8rg2exffxayph4 for each fault that running sheriff init again would fix, the text of the fault gives the command, including the option --agent where the fix needs it, and running all the commands given fixes all such faults", () => {
  const earlier = "Text that release 0.9.0 wrote.\n";
  const assets = assetsWith({ "instructions-block-0.9.0": earlier, "githook-0.9.0": "an earlier hook\n", "claude-enabledPlugins-0.1.0": "false", "codex-SessionStart-0.1.0": '{"old":true}', "plugin-file-pi-0.1.0": "an earlier plugin file\n", "plugin-file-tui-0.1.0": "an earlier plugin file\n" });
  for (const agent of AGENTS) {
    for (const block of ["", `${BEGIN}\n${earlier}${END}\n`]) {
      const root = setUp(agent);
      git(root, "config", "--unset", "core.hooksPath");
      rmSync(join(root, ".githooks", "commit-msg"));
      writeFileSync(join(root, ".githooks", "pre-push"), "an earlier hook\n");
      writeFileSync(join(root, agent === "claude" ? "CLAUDE.md" : agent === "gemini" ? "GEMINI.md" : "AGENTS.md"), `# Ours\n\n${block}`);
      // The settings of the other agents contain what an earlier release wrote, and those of this agent lack a declaration.
      put(root, ".claude/settings.json", JSON.stringify(agent === "claude" ? {} : { enabledPlugins: { "specsheriff@specsheriff-marketplace": false } }));
      put(root, ".codex/hooks.json", JSON.stringify(agent === "codex" ? {} : { hooks: { SessionStart: [{ old: true }] } }));
      const found = faults(root, agent, { assets }).filter((f) => !/the instruction files for agents have changed/.test(f));
      const [settings, rest] = [matching(found, /earlier release/).filter((f) => /settings\.json|hooks\.json/.test(f)), matching(found, /^(?!.*(settings\.json|hooks\.json).*earlier release)/)];
      const command = (fault: string) => INIT_FIXES.exec(fault) && (INIT_FIXES.exec(fault)![1] ?? "claude");
      assert.ok(rest.length >= 4, rest.join("\n"));
      for (const fault of rest) assert.equal(command(fault), agent, fault);
      assert.deepEqual(settings.map((f) => [/settings\.json|hooks\.json/.exec(f)![0], command(f)]), [
        ...(agent === "claude" ? [] : [["settings.json", "claude"]]), ...(agent === "codex" ? [] : [["hooks.json", "codex"]]),
      ]);
      for (const name of new Set(found.map((f) => command(f)!))) init(root, name, assets);
      assert.deepEqual(matching(faults(root, agent, { assets }), INIT_FIXES), [], agent);
    }
  }
});

test("@spec s-y8rg2exffxayph4 for each of the agents `opencode` and `pi`, a check fails where the project's plugin file for the agent's harness is missing, and says that running sheriff init again fixes the fault. The check does not treat a plugin file that the project has changed as missing", () => {
  for (const [agent, name, paths] of [["opencode", "OpenCode", [".opencode/plugins/specsheriff.js", ".opencode/plugins/specsheriff/tui.js"]], ["pi", "Pi", [".pi/extensions/specsheriff.js"]]] as const) {
    const root = setUp(agent);
    for (const path of paths) {
      const text = readFileSync(join(root, path), "utf8");
      writeFileSync(join(root, path), "// ours\n");
      assert.deepEqual(faults(root, agent), []);
      rmSync(join(root, path));
      assert.deepEqual(faults(root, agent), [`${path}, through which ${name} loads the SpecSheriff plugin, is missing. Running sheriff init --agent ${agent} again writes it.`]);
      for (const other of ["claude", "codex", "antigravity"] as const) assert.deepEqual(matching(faults(root, other), /through which/), [], other);
      writeFileSync(join(root, path), text);
    }
  }
});

test("@spec s-y8rg2exffxayph4 for each of the agents `gemini` and `qwen`, a check fails where the project's hook file for the agent's harness is missing or the project's settings file for that harness lacks the declaration of one of the agent's hooks, and says that running sheriff init again fixes the fault. The check does not treat a hook file or a declaration that the project has changed as missing", () => {
  for (const [agent, name, before] of [["gemini", "Gemini CLI", "the BeforeTool hook for ^(run_shell_command)$"], ["qwen", "Qwen Code", "the PreToolUse hook for ^(run_shell_command|monitor)$"]] as const) {
    const root = setUp(agent);
    const [file, path] = [join(root, `.${agent}/specsheriff.mjs`), join(root, `.${agent}/settings.json`)];
    const others = () => AGENTS.filter((other) => other !== agent).flatMap((other) => matching(faults(root, other), new RegExp(`\\.${agent}/`)));
    const again = `Running sheriff init --agent ${agent} again writes it.`;
    writeFileSync(file, "// ours\n");
    assert.deepEqual(faults(root, agent), []);
    rmSync(file);
    assert.deepEqual(faults(root, agent), [`.${agent}/specsheriff.mjs, which ${name} runs as each of the agent's hooks, is missing. ${again}`]);
    assert.deepEqual(others(), []);
    init(root, agent);
    const settings = JSON.parse(readFileSync(path, "utf8"));
    const held = JSON.stringify(settings);
    const event = agent === "gemini" ? "BeforeTool" : "PreToolUse";
    settings.hooks[event].pop();
    delete settings.hooks.SessionStart;
    writeFileSync(path, JSON.stringify(settings));
    assert.deepEqual(faults(root, agent), ["the SessionStart hook", before].map((hook) => `${hook} in .${agent}/settings.json is missing. ${again}`));
    assert.deepEqual(others(), []);
    writeFileSync(path, held.replaceAll(`node .${agent}/specsheriff.mjs`, `node --no-warnings .${agent}/specsheriff.mjs`));
    assert.deepEqual(faults(root, agent), []);
  }
});

test("@spec s-y8rg2exffxayph4 whichever agent the checks are run for, a check fails where the project's hook file for Gemini CLI or Qwen Code contains, apart from the versions that it names, a text that an earlier release of sheriff init wrote and this release does not write, or where the project's settings file for either harness contains a declaration that an earlier release wrote. Each check says that running sheriff init again fixes the fault", () => {
  const old = '// An earlier hook file.\nconst TOOLS = "0.6.0";\nconst NODE = "18.0";\n';
  const entry = { hooks: [{ type: "command", command: "node an-earlier-hook.mjs" }] };
  for (const agent of ["gemini", "qwen"] as const) {
    const root = setUp(agent);
    const [file, path] = [join(root, `.${agent}/specsheriff.mjs`), join(root, `.${agent}/settings.json`)];
    const now = readFileSync(file, "utf8");
    const settings = JSON.parse(readFileSync(path, "utf8"));
    const assets = assetsWith({ [`plugin-file-${agent}-0.5.0`]: old.replace("0.6.0", "0.5.0"), [`plugin-file-${agent}-0.8.0`]: now, [`${agent}-SessionStart-0.5.0`]: JSON.stringify(entry) });
    const again = `Running sheriff init --agent ${agent} again replaces it.`;
    const found = (asked: Agent) => matching(faults(root, asked, { assets }), /earlier release/);
    for (const asked of AGENTS) {
      writeFileSync(file, old.replaceAll("\n", "\r\n"));
      assert.deepEqual(found(asked), [`.${agent}/specsheriff.mjs contains what an earlier release of sheriff init wrote. ${again}`], asked);
      // Only the version is lower: this release writes the same text.
      writeFileSync(file, now.replace(/TOOLS = ".*"/, 'TOOLS = "0.8.0"'));
      assert.deepEqual(found(asked), []);
      writeFileSync(path, JSON.stringify({ hooks: { ...settings.hooks, SessionStart: [entry] } }));
      const [fault, ...more] = found(asked);
      assert.deepEqual(more, []);
      assert.ok(fault?.includes(`the SessionStart hook in .${agent}/settings.json`) && fault.endsWith(again), fault);
      writeFileSync(path, JSON.stringify(settings));
    }
  }
});

test("@spec s-y8rg2exffxayph4 whichever agent the checks are run for, a check fails where the project's plugin file for OpenCode or Pi contains, apart from the versions that it names, a text that an earlier release of sheriff init wrote and this release does not write. The check says that running sheriff init again fixes the fault", () => {
  const old = (version: string) => `// An earlier plugin file.\nconst TOOLS = "${version}";\nconst NODE = "18.0";\n`;
  for (const [agent, path, name] of [["opencode", ".opencode/plugins/specsheriff.js", "opencode"], ["opencode", ".opencode/plugins/specsheriff/tui.js", "tui"], ["pi", ".pi/extensions/specsheriff.js", "pi"]] as const) {
    const root = setUp(agent);
    const now = readFileSync(join(root, path), "utf8");
    const assets = assetsWith({ [`plugin-file-${name}-0.5.0`]: old("0.5.0"), [`plugin-file-${name}-0.8.0`]: now });
    const found = (held: string, asked: Agent) => {
      writeFileSync(join(root, path), held);
      return matching(faults(root, asked, { assets }), /earlier release/);
    };
    for (const asked of AGENTS) {
      assert.deepEqual(found(old("0.6.0").replaceAll("\n", "\r\n"), asked), [`${path} contains what an earlier release of sheriff init wrote. Running sheriff init --agent ${agent} again replaces it.`], asked);
      // Only the version is lower: this release writes the same text.
      assert.deepEqual(found(now.replace(/TOOLS = ".*"/, 'TOOLS = "0.8.0"'), asked), []);
      assert.deepEqual(found(`${old("0.5.0")}// ours\n`, asked), []);
    }
  }
});

test("@spec s-y8rg2exffxayph4 for the agent `antigravity`, no check looks for a declaration of the plugin, since sheriff init writes none", () => {
  const root = setUp("antigravity");
  assert.ok(!existsSync(join(root, ".claude")) && !existsSync(join(root, ".codex")));
  assert.deepEqual(matching(setupChecks(root, "antigravity", { env: equipped() }).map((c) => c.name), /declarations of the plugin/), []);
  assert.deepEqual(faults(root, "antigravity"), []);
});

test("@spec s-y8rg2exffxayph4 whichever agent the checks are run for, a check fails where .claude/settings.json or .codex/hooks.json contains what an earlier release of sheriff init wrote, and says that running sheriff init again fixes the fault", () => {
  const root = setUp("claude");
  init(root, "codex");
  const oldPlugin = false;
  const oldEntry = { hooks: [{ type: "command", command: "sh an-earlier-session-start.sh" }] };
  const settings = JSON.parse(readFileSync(join(root, ".claude", "settings.json"), "utf8"));
  settings.enabledPlugins["specsheriff@specsheriff-marketplace"] = oldPlugin;
  writeFileSync(join(root, ".claude", "settings.json"), JSON.stringify(settings, null, 2) + "\n");
  const hooks = JSON.parse(readFileSync(join(root, ".codex", "hooks.json"), "utf8"));
  hooks.hooks.SessionStart = [oldEntry];
  writeFileSync(join(root, ".codex", "hooks.json"), JSON.stringify(hooks, null, 2) + "\n");
  const assets = assetsWith({ "claude-enabledPlugins-0.1.0": JSON.stringify(oldPlugin), "codex-SessionStart-0.1.0": JSON.stringify(oldEntry) });
  for (const agent of AGENTS) {
    const found = matching(faults(root, agent, { assets }), /earlier release/);
    assert.equal(found.length, 2, agent);
    assert.ok(found.some((f) => f.includes(".claude/settings.json")), agent);
    assert.ok(found.some((f) => f.includes("SessionStart") && f.includes(".codex/hooks.json")), agent);
    assert.ok(found.every((f) => INIT_FIXES.test(f)), agent);
  }
});

test("@spec s-y8rg2exffxayph4 a check fails where the git hooks would find, in the directories where they look, no SpecSheriff tools that can run: where they find none, or where the packages that a set of release 1.11.0 or later needs are not installed. The check passes where they find the tools of either of the two plugins, and those tools can run", () => {
  const root = setUp();
  const bare = machine();
  const none = matching(faults(root, "claude", { env: bare.env }), /SpecSheriff tools/);
  assert.equal(none.length, 1);
  assert.match(none[0]!, /no SpecSheriff tools/);
  const codex = machine();
  toolsAt(join(codex.codex, "plugins", "cache", "specsheriff-marketplace", "specsheriff", "1.0.0", "tools"), "1.0.0", "18.0.0");
  assert.deepEqual(matching(faults(root, "claude", { env: codex.env }), /SpecSheriff tools/), []);
  // The git hooks look for the plugin for Codex CLI under every marketplace in Codex's cache, such as that of OpenAI's plugin directory.
  const directory = machine();
  toolsAt(join(directory.codex, "plugins", "cache", "openai-curated-remote", "specsheriff", "1.0.0", "tools"), "1.0.0", "18.0.0");
  assert.deepEqual(matching(faults(root, "claude", { env: directory.env }), /SpecSheriff tools/), []);
  const recorded = machine();
  const dir = mkdtempSync(join(tmpdir(), "sheriff-recorded-"));
  toolsAt(dir, "1.0.0", "18.0.0");
  for (const key of ["specsheriff.claudePluginData", "specsheriff.copilotPluginData"]) {
    git(root, "config", "--file", recorded.config, key, dir.replaceAll("\\", "/"));
    assert.deepEqual(matching(faults(root, "claude", { env: recorded.env }), /SpecSheriff tools/), [], key);
    git(root, "config", "--file", recorded.config, "--unset", key);
  }
  // A set of release 1.11.0 or later can run only where its packages are installed, in node_modules/ beside dist/ in a data
  // directory of the plugin for Claude Code, or at the root of the plugin's release in Codex's cache.
  const lacking = machine();
  const data = join(lacking.plugins, "data", "specsheriff-specsheriff-marketplace");
  toolsAt(data, "1.11.0", "18.0.0");
  const release = join(lacking.codex, "plugins", "cache", "specsheriff-marketplace", "specsheriff", "1.12.0");
  toolsAt(join(release, "tools"), "1.12.0", "18.0.0");
  const uninstalled = matching(faults(root, "claude", { env: lacking.env }), /SpecSheriff tools/);
  assert.equal(uninstalled.length, 1);
  assert.match(uninstalled[0]!, /the packages that the SpecSheriff tools in \S+1\.12\.0\/tools need are not installed/);
  assert.match(uninstalled[0]!, /The agent's next session installs them/);
  mkdirSync(join(data, "node_modules"));
  assert.deepEqual(matching(faults(root, "claude", { env: lacking.env }), /SpecSheriff tools/), []);
  rmSync(data, { recursive: true });
  mkdirSync(join(release, "node_modules"));
  assert.deepEqual(matching(faults(root, "claude", { env: lacking.env }), /SpecSheriff tools/), []);
});

test("@spec s-y8rg2exffxayph4 a check fails where no set of SpecSheriff tools that the git hooks find can run on the machine's version of Node.js, and names the version that the set of the highest release needs. The check passes where a set of a lower release can run", () => {
  const root = setUp();
  const m = machine();
  toolsAt(join(m.plugins, "data", "specsheriff-specsheriff-marketplace"), "2.0.0", "99.0.0");
  toolsAt(join(m.codex, "plugins", "cache", "specsheriff-marketplace", "specsheriff", "1.0.0", "tools"), "1.0.0", "18.0.0");
  const old = matching(faults(root, "claude", { env: m.env, node: "17.0.0" }), /Node\.js/);
  assert.equal(old.length, 1);
  assert.match(old[0]!, /99\.0\.0/);
  assert.match(old[0]!, /17\.0\.0/);
  assert.deepEqual(matching(faults(root, "claude", { env: m.env, node: "20.0.0" }), /SpecSheriff tools/), [], "the set of the lower release can run");
  assert.deepEqual(matching(faults(root, "claude", { env: m.env, node: "99.1.0" }), /Node\.js/), []);
});

test("@spec s-y8rg2exffxayph4 a check fails where sheriff validate refuses the specification", () => {
  const root = setUp();
  put(root, "specs/broken.json", "{ not JSON\n");
  const found = matching(faults(root), /sheriff validate/);
  assert.equal(found.length, 1);
  assert.match(found[0]!, /refuses the specification/);
});

test("@spec s-y8rg2exffxayph4 a check fails where the file into which sheriff init writes SpecSheriff's block of instructions for the agent lacks the block, and says that running sheriff init again writes it", () => {
  const root = setUp("claude");
  writeFileSync(join(root, "CLAUDE.md"), "# Ours\n");
  const found = matching(faults(root), /SpecSheriff's block of instructions/);
  assert.equal(found.length, 1);
  assert.match(found[0]!, /CLAUDE\.md/);
  assert.match(found[0]!, INIT_FIXES);
  const codex = setUp("codex");
  rmSync(join(codex, "AGENTS.md"));
  const lacking = matching(faults(codex, "codex"), /SpecSheriff's block of instructions/);
  assert.equal(lacking.length, 1);
  assert.match(lacking[0]!, /AGENTS\.md/);
  const antigravity = setUp("antigravity");
  writeFileSync(join(antigravity, "AGENTS.md"), "# Ours\n");
  put(antigravity, "CLAUDE.md", readFileSync(join(root, "CLAUDE.md"), "utf8"));
  assert.deepEqual(matching(faults(antigravity, "antigravity"), /SpecSheriff's block of instructions/).map((f) => f.slice(0, 10)), ["AGENTS.md "]);
});

test("@spec s-y8rg2exffxayph4 a check fails where the markers of SpecSheriff's block of instructions do not form one pair in the file into which sheriff init writes the block, and in that case does not say that sheriff init fixes the fault", () => {
  const root = setUp("claude");
  writeFileSync(join(root, "CLAUDE.md"), `# Ours\n\n${BEGIN}\nText.\n${END}\n${END}\n`);
  const found = matching(faults(root), /SpecSheriff's block of instructions/);
  assert.equal(found.length, 1);
  assert.match(found[0]!, /CLAUDE\.md/);
  assert.doesNotMatch(found[0]!, INIT_FIXES);
});

test("@spec s-y8rg2exffxayph4 a check fails where the file into which sheriff init writes SpecSheriff's block of instructions contains a block that an earlier release of sheriff init wrote, and passes where the block differs from every version that sheriff init has written", () => {
  const root = setUp("claude");
  const earlier = "Text that release 0.9.0 wrote.\n";
  writeFileSync(join(root, "CLAUDE.md"), `# Ours\n\n${BEGIN}\n${earlier}${END}\n`);
  const assets = assetsWith({ "instructions-block-0.9.0": earlier });
  const found = matching(faults(root, "claude", { assets }), /SpecSheriff's block of instructions/);
  assert.equal(found.length, 1);
  assert.match(found[0]!, /earlier release/);
  assert.match(found[0]!, INIT_FIXES);
  writeFileSync(join(root, "CLAUDE.md"), `# Ours\n\n${BEGIN}\nOur own words.\n${END}\n`);
  assert.deepEqual(matching(faults(root, "claude", { assets }), /SpecSheriff's block of instructions/), []);
});

test("@spec s-y8rg2exffxayph4 the check of SpecSheriff's block of instructions passes where git ignores the file into which sheriff init writes the block", () => {
  const root = setUp("claude");
  git(root, "rm", "-q", "--cached", "CLAUDE.md");
  put(root, ".gitignore", "CLAUDE.md\n");
  writeFileSync(join(root, "CLAUDE.md"), "# Ours, ignored\n");
  assert.deepEqual(matching(faults(root), /SpecSheriff's block of instructions/), []);
});

test("@spec s-y8rg2exffxayph4 where the snapshot of the instruction files is missing, the checks write it and report no change to the instruction files", () => {
  const root = setUp("codex");
  put(root, "AGENTS.md", `# Agents\n\nBuild with make.\n\n${readFileSync(join(root, "AGENTS.md"), "utf8")}`);
  assert.equal(readSnapshot(root), null);
  assert.deepEqual(matching(faults(root, "codex"), /instruction files/), []);
  const written = readSnapshot(root);
  assert.equal(written?.byDoctor, false);
  assert.deepEqual(Object.keys(written!.files), ["AGENTS.md"]);
});

test("@spec s-y8rg2exffxayph4 a check fails where the paths or the texts that the snapshot would contain differ from those that it contains, and says that sheriff doctor --read has the reader of instruction files for agents read the change, and that sheriff doctor --snapshot then writes the snapshot anew", () => {
  const root = setUp("claude");
  put(root, "docs/AGENTS.md", "# Docs\n");
  faults(root);
  const kept = readFileSync(snapshotPath(root), "utf8");
  const block = readFileSync(join(root, "CLAUDE.md"), "utf8");
  writeFileSync(join(root, "CLAUDE.md"), block.replace(/(rewritten by sheriff init -->\r?\n)[^]*?(<!-- specsheriff:end)/, "$1Other lines.\n$2"));
  assert.deepEqual(matching(faults(root), /instruction files/), [], "lines rewritten inside the block are no change");
  writeFileSync(join(root, "CLAUDE.md"), `# Added\n\n${block}`);
  put(root, "GEMINI.md", "# New\n");
  rmSync(join(root, "docs", "AGENTS.md"));
  const found = matching(faults(root), /instruction files/);
  assert.equal(found.length, 1);
  for (const path of ["CLAUDE.md", "GEMINI.md", "docs/AGENTS.md"]) assert.ok(found[0]!.includes(path), path);
  assert.match(found[0]!, /sheriff doctor --read/);
  assert.match(found[0]!, /sheriff doctor --snapshot/);
  assert.equal(readFileSync(snapshotPath(root), "utf8"), kept, "the checks leave a snapshot that exists as it is");
});

test("@spec s-y8rg2exffxayph4 the checks of a repository's setup leave the repository's files, its git configuration and git's index as they are, and write only the snapshot of the instruction files", () => {
  const root = setUp("claude");
  git(root, "config", "--unset", "core.hooksPath");
  rmSync(join(root, ".githooks", "commit-msg"));
  writeFileSync(join(root, "CLAUDE.md"), "# Ours\n");
  git(root, "update-index", "--chmod=-x", "--", ".githooks/pre-commit");
  const state = () => [git(root, "status", "--porcelain").stdout, git(root, "config", "--local", "--list").stdout, git(root, "ls-files", "-s").stdout,
    readFileSync(join(root, "CLAUDE.md"), "utf8")];
  const before = state();
  assert.ok(faults(root).length >= 4);
  assert.deepEqual(state(), before);
  assert.ok(existsSync(snapshotPath(root)));
});
