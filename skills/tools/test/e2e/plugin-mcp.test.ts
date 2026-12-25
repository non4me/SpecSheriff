import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { SkillsClient } from "@modelcontextprotocol/client/ext/skills";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { BASE, file, node, OWN, repo, sid } from "../fixture.ts";
import { CODEX_PLUGIN, codexCache, codexHome, fakeNpm, pathWithNode, PLUGIN, pluginCopy, toolsOf } from "../plugin.ts";

const json = (path: string) => JSON.parse(readFileSync(path, "utf8"));

/** The MCP servers that the plugin at `plugin` declares, with the plugin's root filled in as each harness fills it in. */
const declared = (plugin = PLUGIN): Record<string, { command: string; args: string[] }> =>
  JSON.parse(readFileSync(`${plugin}/.mcp.json`, "utf8").replaceAll("${CLAUDE_PLUGIN_ROOT}", plugin)).mcpServers;

/** The environment of a harness that tells the MCP server neither where the project is nor where the plugin's root is. */
function environment(): Record<string, string> {
  const { CLAUDE_PROJECT_DIR, CLAUDE_PLUGIN_ROOT, SPECSHERIFF_PLUGIN_ROOT, ...rest } = process.env;
  return rest as Record<string, string>;
}

/** Runs the declared command to completion in the environment `env`. `sh` finds Node.js on the PATH, as a harness does. */
function start(plugin: string, env: Record<string, string>) {
  const { command, args } = declared(plugin).specsheriff!;
  return spawnSync("sh", ["-c", [command, ...args].map((word) => `"${word}"`).join(" ")], { cwd: plugin, env, encoding: "utf8", input: "", timeout: 30_000 });
}

/** A copy of the plugin in whose root the SpecSheriff tools are installed. */
const withTools = () => pluginCopy(PLUGIN, true);

/** Writes `version` into the package-lock.json of the plugin at `plugin` as the version of the SpecSheriff tools. */
function lockAt(plugin: string, version: string): void {
  const lock = json(`${plugin}/package-lock.json`);
  lock.packages["node_modules/specsheriff"].version = version;
  writeFileSync(`${plugin}/package-lock.json`, JSON.stringify(lock));
}

/** The root of a git repository that uses SpecSheriff and has one rule, "a rule". */
function project(): string {
  const root = repo({
    "specs/_guidelines/spec.json": BASE,
    "specs/_guidelines/project.json": OWN,
    "specs/contracts/c.json": file("contracts", "c", node("rules", { kind: "section", text: "Rules.", children: [node("a rule")] })),
  });
  spawnSync("git", ["init", "-q"], { cwd: root });
  return root;
}

/**
 * Runs the command that the plugin at `plugin` declares, and returns a client connected to the server and a function that calls `show`
 * for "a rule". The command runs in the plugin's folder and nothing names the project, as in Copilot CLI. The client is closed when the test ends.
 */
async function connected(t: TestContext, plugin: string) {
  const { command, args } = declared(plugin).specsheriff!;
  assert.equal(command, "node");
  const client = new Client({ name: "test", version: "0" }, { versionNegotiation: { mode: "auto" } });
  t.after(() => client.close());
  await client.connect(new StdioClientTransport({ command: process.execPath, args, cwd: plugin, env: environment() }));
  const show = async (passed: { project?: string }) =>
    (await client.callTool({ name: "show", arguments: { node: sid("a rule"), ...passed } })) as { content: Array<{ text: string }>; isError?: boolean };
  return { client, show };
}

test("@spec s-dpzk6pfa3mjt5xa the file .mcp.json at the root of the plugin for Claude Code declares one MCP server, specsheriff, and the plugin's manifest for Cursor names that file", () => {
  assert.deepEqual(Object.keys(json(`${PLUGIN}/.mcp.json`)), ["mcpServers"]);
  assert.deepEqual(Object.keys(declared()), ["specsheriff"]);
  assert.equal(json(`${PLUGIN}/.cursor-plugin/plugin.json`).mcpServers, "./.mcp.json");
  // Claude Code and Grok Build would add the servers that these manifests declare to those in the file.
  for (const manifest of [".claude-plugin", ".grok-plugin"]) assert.equal("mcpServers" in json(`${PLUGIN}/${manifest}/plugin.json`), false, manifest);
});

test("@spec s-zh2vcr3xjumppg5 the plugin for Claude Code contains the declaration of the MCP server and the script that starts it", () => {
  assert.deepEqual(json(`${PLUGIN}/.mcp.json`).mcpServers.specsheriff, { command: "node", args: ["${CLAUDE_PLUGIN_ROOT}/hooks/mcp.mjs"] });
  assert.match(readFileSync(`${PLUGIN}/hooks/mcp.mjs`, "utf8"), /s-xhu2jh3a22gv8xs/);
});

/** Gives the SpecSheriff tools installed in the root of the plugin at `plugin` a version that no other copy of them has. */
function markTools(plugin: string): void {
  writeFileSync(`${toolsOf(plugin)}/package.json`, JSON.stringify({ ...json(`${toolsOf(plugin)}/package.json`), version: "99.0.0" }));
  lockAt(plugin, "99.0.0");
}

test("@spec s-xhu2jh3a22gv8xs the command that the plugin for Claude Code declares uses Node.js to run a script of the plugin, which runs sheriff mcp from the SpecSheriff tools installed in the plugin's root", async (t: TestContext) => {
  const plugin = withTools();
  markTools(plugin);
  const { client, show } = await connected(t, plugin);
  assert.deepEqual([client.getServerVersion()?.name, client.getServerVersion()?.version], ["specsheriff", "99.0.0"]);
  assert.match((await show({ project: project() })).content[0]!.text, /a rule\n/);
});

test("@spec s-xhu2jh3a22gv8xs the command that the plugin for Codex CLI declares uses Node.js to run a script of the plugin, which runs sheriff mcp from the SpecSheriff tools installed in the plugin's root", async (t: TestContext) => {
  const { home, env } = codexHome(false);
  const plugin = `${codexCache(home)}/0.0.0`;
  cpSync(pluginCopy(CODEX_PLUGIN, true), plugin, { recursive: true });
  markTools(plugin);
  assert.equal(inCodex().command, "node");
  const client = new Client({ name: "test", version: "0" }, { versionNegotiation: { mode: "auto" } });
  t.after(() => client.close());
  await client.connect(new StdioClientTransport({ command: process.execPath, args: inCodex().args, cwd: project(), env: codexEnvironment(env) }));
  assert.deepEqual([client.getServerVersion()?.name, client.getServerVersion()?.version], ["specsheriff", "99.0.0"]);
});

test("@spec s-kfppcmny6fppx6d a tool of the MCP server that the plugin's script starts in the plugin's folder does not read that folder, and tells the agent to pass the argument project", async (t: TestContext) => {
  const { show } = await connected(t, withTools());
  const lost = await show({});
  assert.ok(lost.isError, lost.content[0]!.text);
  assert.match(lost.content[0]!.text, /does not know which project .* pass the absolute path of the project's folder in the argument project/);
});

test("@spec s-xhu2jh3a22gv8xs where Node.js is older than the SpecSheriff tools need, the script writes the reason to its standard error and exits with code 1", () => {
  const run = start(withTools(), { ...environment(), PATH: pathWithNode("18.0.0") });
  assert.deepEqual([run.status, run.stdout], [1, ""], run.stderr);
  const lowest = json(`${PLUGIN}/package.json`).engines.node.replace(">=", "");
  assert.ok(run.stderr.includes(`the SpecSheriff tools need Node.js ${lowest} or later, and this is Node.js 18.0.0`), run.stderr);
});

test("@spec s-xhu2jh3a22gv8xs where the plugin's root lacks the SpecSheriff tools or has them at a version other than the one that package-lock.json names, the script installs nothing. It writes to its standard error why the MCP server does not start, what installs the SpecSheriff tools and when the MCP server will start, and exits with code 1", () => {
  const without = pluginCopy();
  const another = withTools();
  for (const plugin of [without, another]) {
    lockAt(plugin, "99.0.0");
    const npm = fakeNpm();
    const run = start(plugin, { ...environment(), PATH: [npm.dir, process.env.PATH].join(delimiter) });
    assert.deepEqual([run.status, run.stdout], [1, ""], run.stderr);
    for (const said of [/lacks the SpecSheriff tools of version 99\.0\.0\./, /The hook that runs when a session starts or the skill spec-init installs them\./, /The MCP server will start in the first session that begins once they are installed\./]) assert.match(run.stderr, said);
    assert.deepEqual(npm.calls(), []);
  }
});

/** What the plugin for Codex CLI declares for the MCP server. */
const inCodex = (): { command: string; args: string[]; env_vars: string[]; cwd?: string } => json(`${CODEX_PLUGIN}/.mcp.json`).mcpServers.specsheriff;

/** The environment in which Codex runs a declared command: a few variables that every program needs, and those that the declaration passes on. */
function codexEnvironment(env: NodeJS.ProcessEnv): Record<string, string> {
  const passed = ["PATH", "HOME", "USERPROFILE", "SYSTEMROOT", "TEMP", "TMP", ...inCodex().env_vars];
  return Object.fromEntries(Object.entries(env).filter(([key, value]) => value !== undefined && passed.includes(key.toUpperCase()))) as Record<string, string>;
}

/** Puts a copy of the plugin for Codex CLI into the cache of the Codex home `home`. Its script prints `says` and the folder in which it runs. */
function cached(home: string, folder: string, version: string | null, says: string, script = true) {
  const dir = `${home}/plugins/cache/${folder}`;
  mkdirSync(`${dir}/.codex-plugin`, { recursive: true });
  mkdirSync(`${dir}/hooks`);
  if (version !== null) writeFileSync(`${dir}/.codex-plugin/plugin.json`, JSON.stringify({ name: "specsheriff", version }));
  if (script) writeFileSync(`${dir}/hooks/mcp.mjs`, `console.log(${JSON.stringify(says)}); console.log(process.cwd());\n`);
}

/** Runs the command that the plugin for Codex CLI declares, in the folder `cwd`, as Codex runs it. */
function startInCodex(env: NodeJS.ProcessEnv, cwd: string) {
  const { command, args } = inCodex();
  assert.equal(command, "node");
  return spawnSync(process.execPath, args, { cwd, env: codexEnvironment(env), encoding: "utf8", input: "", timeout: 30_000 });
}

test("@spec s-bhmr2v2hhc2tfhr the file .mcp.json at the root of the plugin for Codex CLI declares one MCP server named specsheriff, passes CODEX_HOME on to it and names no folder in which to run the server, and the plugin's manifest names that file", () => {
  assert.equal(json(`${CODEX_PLUGIN}/.codex-plugin/plugin.json`).mcpServers, "./.mcp.json");
  assert.deepEqual(Object.keys(json(`${CODEX_PLUGIN}/.mcp.json`)), ["mcpServers"]);
  assert.deepEqual(Object.keys(json(`${CODEX_PLUGIN}/.mcp.json`).mcpServers), ["specsheriff"]);
  assert.deepEqual(inCodex().env_vars, ["CODEX_HOME"]);
  assert.equal("cwd" in inCodex(), false);
});

test("@spec s-bhmr2v2hhc2tfhr among the copies of the plugin in Codex's cache that contain the script which starts the MCP server, the declared program picks the one whose manifest gives the highest version, whatever its marketplace or folder name, and runs its script in the session's working directory", () => {
  const home = mkdtempSync(join(tmpdir(), "sheriff-codex-"));
  const session = realpathSync.native(mkdtempSync(join(tmpdir(), "sheriff-session-")));
  const answers = () => startInCodex({ ...process.env, CODEX_HOME: home }, session).stdout.split(/\r?\n/).slice(0, 2);
  cached(home, "specsheriff-marketplace/specsheriff/1.9.0", "1.9.0", "1.9.0");
  assert.deepEqual(answers(), ["1.9.0", session]);
  // Each copy below is the one to run once it is in the cache.
  for (const [i, version] of ["1.10.0", "1.13.0-7", "1.13.0-10", "1.13.0-Beta", "1.13.0-alpha", "1.13.0-beta", "1.13.0-beta.2", "1.13.0-beta.10", "1.13.0-beta.x", "1.13.0-beta10", "1.13.0-beta2"].entries()) {
    cached(home, `specsheriff-marketplace/specsheriff/${i}`, version, version);
    assert.deepEqual(answers(), [version, session]);
  }
  cached(home, "openai-curated-remote/specsheriff/1.0.0", "1.13.0", "1.13.0 in the folder 1.0.0");
  assert.deepEqual(answers(), ["1.13.0 in the folder 1.0.0", session]);
  // The program passes over each of these: an earlier release of the plugin, which has no such script, a copy without a manifest, another
  // plugin, and a file.
  cached(home, "specsheriff-marketplace/specsheriff/2.0.0", "2.0.0", "", false);
  cached(home, "specsheriff-marketplace/specsheriff/3.0.0", null, "no manifest");
  cached(home, "specsheriff-marketplace/another/4.0.0", "4.0.0", "another plugin");
  writeFileSync(`${home}/plugins/cache/notes.txt`, "");
  assert.deepEqual(answers(), ["1.13.0 in the folder 1.0.0", session]);
});

test("@spec s-bhmr2v2hhc2tfhr where CODEX_HOME is not set, the declared program looks in .codex in the user's home directory", () => {
  const user = mkdtempSync(join(tmpdir(), "sheriff-home-"));
  cached(`${user}/.codex`, "specsheriff-marketplace/specsheriff/1.13.0", "1.13.0", "found");
  const { CODEX_HOME, ...env } = process.env;
  const run = startInCodex({ ...env, HOME: user, USERPROFILE: user }, tmpdir());
  assert.match(run.stdout, /^found\r?\n/, run.stderr);
});

test("@spec s-bhmr2v2hhc2tfhr in Codex, the MCP server finds the project in the session's working directory, so the agent gets a node without naming the project", async (t: TestContext) => {
  const client = new Client({ name: "test", version: "0" }, { versionNegotiation: { mode: "auto" } });
  t.after(() => client.close());
  await client.connect(new StdioClientTransport({ command: process.execPath, args: inCodex().args, cwd: project(), env: codexEnvironment(codexHome().env) }));
  const shown = (await client.callTool({ name: "show", arguments: { node: sid("a rule") } })) as { content: Array<{ text: string }>; isError?: boolean };
  assert.ok(!shown.isError, shown.content[0]!.text);
  assert.match(shown.content[0]!.text, /a rule\n/);
});

/** The MCP server of the plugin for Claude Code and that of the plugin for Codex CLI, each with a client connected to it. */
async function ofBothPlugins(t: TestContext): Promise<Array<[string, Client]>> {
  const codex = new Client({ name: "test", version: "0" }, { versionNegotiation: { mode: "auto" } });
  t.after(() => codex.close());
  await codex.connect(new StdioClientTransport({ command: process.execPath, args: inCodex().args, cwd: project(), env: codexEnvironment(codexHome().env) }));
  return [["Claude Code", (await connected(t, withTools())).client], ["Codex CLI", codex]];
}

/** Asserts that neither plugin's MCP server offers the tool `skill`, although the npm package in the plugin's root contains the skills. */
async function offersNoSkill(t: TestContext): Promise<void> {
  for (const plugin of [PLUGIN, CODEX_PLUGIN]) assert.ok(readFileSync(`${toolsOf(plugin)}/skills/spec/SKILL.md`, "utf8").length > 0, plugin);
  for (const [harness, client] of await ofBothPlugins(t)) {
    assert.deepEqual((await client.listTools()).tools.map(({ name }) => name), ["show", "show_linked", "check", "guide"], harness);
  }
}

test("@spec s-sy7wbwzt98jp2zt the MCP server that a SpecSheriff plugin starts does not offer the tool skill, although the npm package in the plugin's root contains the skills", offersNoSkill);

test("@spec s-5ck7pr66axygaue the MCP server that a SpecSheriff plugin starts offers the tools show, show_linked, check and guide, and not the tool skill", offersNoSkill);

test("@spec s-kwen5ekfv9hwzev the MCP server that a SpecSheriff plugin starts names neither the tool skill nor the case in which an agent calls it", async (t: TestContext) => {
  for (const [harness, client] of await ofBothPlugins(t)) {
    for (const text of [client.getInstructions()!, ...(await client.listTools()).tools.map(({ description }) => description!)]) assert.doesNotMatch(text, /call skill|there is a skill/i, harness);
  }
});

test("@spec s-w5y62j9zkt6u9a9 the MCP server that a SpecSheriff plugin starts gives the harness no skills through the Skills extension of MCP", async (t: TestContext) => {
  for (const [harness, client] of await ofBothPlugins(t)) assert.equal(new SkillsClient(client).supported, false, harness);
});
