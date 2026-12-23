import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { BASE, file, node, OWN, repo, sid } from "../fixture.ts";
import { fakeNpm, pathWithNode, PLUGIN, pluginCopy } from "../plugin.ts";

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

/** A copy of the plugin with the packages that this repository's build installed. */
function withPackages(): string {
  const plugin = pluginCopy();
  symlinkSync(`${PLUGIN}/node_modules`, `${plugin}/node_modules`, "junction");
  return plugin;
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

test("@spec s-xhu2jh3a22gv8xs the declared command uses Node.js to run a script of the plugin, which runs sheriff mcp from the SpecSheriff tools in the plugin", async (t: TestContext) => {
  // A version that only this plugin's tools have.
  const plugin = withPackages();
  writeFileSync(`${plugin}/tools/package.json`, JSON.stringify({ ...json(`${plugin}/tools/package.json`), version: "99.0.0" }));
  const { client, show } = await connected(t, plugin);
  assert.deepEqual([client.getServerVersion()?.name, client.getServerVersion()?.version], ["specsheriff", "99.0.0"]);
  assert.match((await show({ project: project() })).content[0]!.text, /a rule\n/);
});

test("@spec s-kfppcmny6fppx6d a tool of the MCP server that the plugin's script starts in the plugin's folder does not read that folder, and tells the agent to pass the argument project", async (t: TestContext) => {
  const { show } = await connected(t, withPackages());
  const lost = await show({});
  assert.ok(lost.isError, lost.content[0]!.text);
  assert.match(lost.content[0]!.text, /does not know which project .* pass the absolute path of the project's folder in the argument project/);
});

test("@spec s-xhu2jh3a22gv8xs where Node.js is older than the SpecSheriff tools need, the script writes the reason to its standard error and exits with code 1", () => {
  const run = start(withPackages(), { ...environment(), PATH: pathWithNode("18.0.0") });
  assert.deepEqual([run.status, run.stdout], [1, ""], run.stderr);
  const lowest = json(`${PLUGIN}/tools/package.json`).engines.node.replace(">=", "");
  assert.ok(run.stderr.includes(`the SpecSheriff tools need Node.js ${lowest} or later, and this is Node.js 18.0.0`), run.stderr);
});

test("@spec s-xhu2jh3a22gv8xs where the plugin's root lacks a package or has it at another version, the script installs nothing. It writes to its standard error the reason, what installs the packages and when the server will start, and exits with code 1", () => {
  const without = pluginCopy();
  const another = withPackages();
  const lock = json(`${another}/package-lock.json`);
  lock.packages["node_modules/ajv"].version = "99.0.0";
  writeFileSync(`${another}/package-lock.json`, JSON.stringify(lock));
  for (const [plugin, names, installed] of [[without, /lacks packages that the SpecSheriff tools need: .*ajv \d/, /@modelcontextprotocol\/server \d/], [another, /lacks packages that the SpecSheriff tools need: ajv 99\.0\.0\./, /ajv 99/]] as const) {
    const npm = fakeNpm();
    const run = start(plugin, { ...environment(), PATH: [npm.dir, process.env.PATH].join(delimiter) });
    assert.deepEqual([run.status, run.stdout], [1, ""], run.stderr);
    for (const said of [names, installed, /The hook that runs when a session starts installs them\./, /The MCP server will start in the first session that begins once they are installed\./]) assert.match(run.stderr, said);
    assert.deepEqual(npm.calls(), []);
  }
});
