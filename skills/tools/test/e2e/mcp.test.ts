import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { BASE, file, node, NONE, OWN, repo, sid } from "../fixture.ts";
import { INSTRUCTIONS, TOOLS } from "../../src/mcp-tools.ts";

const CLI = fileURLToPath(new URL("../../src/cli.ts", import.meta.url));
const sheriff = (root: string, ...args: string[]) => spawnSync(process.execPath, [CLI, ...args], { cwd: root, encoding: "utf8" });

/** A git repository with a project that has two linked rules. */
function project(): string {
  const root = repo({
    "specs/_guidelines/spec.json": BASE,
    "specs/_guidelines/project.json": OWN,
    "specs/contracts/c.json": file("contracts", "c", node("rules", { kind: "section", text: "Rules.", children: [
      node("cited rule"),
      node("citing rule", { text: `See §${sid("cited rule")}.`, refs: [{ type: "cites", to: sid("cited rule") }] }),
    ] })),
  });
  spawnSync("git", ["init", "-q"], { cwd: root });
  assert.equal(sheriff(root, "reindex").status, 0);
  return root;
}

/**
 * Starts `sheriff mcp` in `cwd` with the variables in `set`, and returns a client connected to it. `mode` says how the two agree on
 * the version of the protocol. The client is closed when the test ends.
 */
async function connected(t: TestContext, cwd: string, mode: "auto" | "legacy" = "auto", set: Record<string, string> = {}): Promise<Client> {
  const { CLAUDE_PROJECT_DIR, SPECSHERIFF_PLUGIN_ROOT, ...rest } = process.env;
  const env = { ...rest, ...set } as Record<string, string>;
  const client = new Client({ name: "test", version: "0" }, { versionNegotiation: { mode } });
  t.after(() => client.close());
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [CLI, "mcp"], cwd, env }));
  return client;
}
type Said = { content: Array<{ type: string; text: string }>; isError?: boolean };
const call = async (client: Client, name: string, args: Record<string, unknown> = {}) => {
  const { content, isError } = (await client.callTool({ name, arguments: args })) as Said;
  assert.deepEqual(content.map((c) => c.type), ["text"]);
  return { text: content[0]!.text, isError: isError === true };
};

test("@spec s-f5rz6b7dhxejjts sheriff mcp runs the MCP server, through which an agent prints a node, the nodes linked to it and the guidelines, and runs the checks", async (t) => {
  const root = project();
  for (const mode of ["auto", "legacy"] as const) {
    const client = await connected(t, root, mode);
    assert.deepEqual((await client.listTools()).tools.map((x) => x.name), ["show", "show_linked", "check", "guide"], mode);
    const asked: Array<[string, Record<string, unknown>, string[]]> = [
      ["show", { node: sid("citing rule") }, ["show", sid("citing rule")]],
      ["show_linked", { node: sid("citing rule"), direction: "outgoing" }, ["show", sid("citing rule"), "--outgoing"]],
      ["show_linked", { node: sid("cited rule"), direction: "incoming" }, ["show", sid("cited rule"), "--incoming"]],
      ["guide", {}, ["guide"]],
    ];
    for (const [tool, args, command] of asked) assert.deepEqual(await call(client, tool, args), { text: sheriff(root, ...command).stdout, isError: false }, `${mode}: ${tool}`);
    assert.match((await call(client, "check")).text, /found nothing to report/, mode);
  }
});

test("@spec s-5ck7pr66axygaue check reports the refusals of its commands without marking its answer as an error, and an unknown sid is an error", async (t) => {
  const root = project();
  const client = await connected(t, root);
  const path = join(root, "specs", "contracts", "c.json");
  writeFileSync(path, readFileSync(path, "utf8").replace("What cited rule requires.", `See §${sid("citing rule")}.`));
  const refused = sheriff(root, "validate");
  assert.equal(refused.status, 1);
  const checked = await call(client, "check");
  assert.ok(checked.text.startsWith(refused.stdout) && refused.stdout.includes(sid("cited rule")), checked.text);
  assert.equal(checked.isError, false);
  const unknown = await call(client, "show", { node: NONE });
  assert.ok(unknown.isError && unknown.text.includes(`${NONE}: no node`), unknown.text);
});

test("@spec s-5ck7pr66axygaue the answer from check is an error where one of its commands refuses to run", async (t) => {
  const root = project();
  const client = await connected(t, root);
  writeFileSync(join(root, "sheriff.config.json"), "not JSON\n");
  const { text, isError } = await call(client, "check");
  assert.ok(isError && text.includes("sheriff binding: "), text);
});

test("@spec s-5ck7pr66axygaue show and show_linked refuse a call without a node, and show_linked refuses one without a direction or with an unknown direction", async (t) => {
  const client = await connected(t, project());
  const node = sid("cited rule");
  for (const [tool, args] of [["show", {}], ["show_linked", { direction: "incoming" }], ["show_linked", { node }], ["show_linked", { node, direction: "both" }]] as const) {
    // The SDK's client throws an error of the protocol, and returns an error of the tool.
    const said = await call(client, tool, args).catch((error: Error) => ({ text: error.message, isError: true }));
    assert.ok(said.isError && !said.text.includes("cited rule"), `${tool} ${JSON.stringify(args)}: ${said.text}`);
  }
});

test("@spec s-kfppcmny6fppx6d a tool reads the project in the folder that CLAUDE_PROJECT_DIR names, and does not read the folder in which the MCP server runs where that is the plugin's folder", async (t) => {
  const [root, elsewhere] = [project(), project()];
  const named = await connected(t, elsewhere, "auto", { CLAUDE_PROJECT_DIR: root });
  rmSync(join(elsewhere, "specs"), { recursive: true });
  assert.deepEqual(await call(named, "show", { node: sid("cited rule") }), { text: sheriff(root, "show", sid("cited rule")).stdout, isError: false });
  const plugin = await connected(t, root, "auto", { SPECSHERIFF_PLUGIN_ROOT: root });
  const lost = await call(plugin, "show", { node: sid("cited rule") });
  assert.ok(lost.isError && /does not know which project/.test(lost.text), lost.text);
});

test("@spec s-kfppcmny6fppx6d a tool reads the project that the agent passes, wherever the MCP server runs", async (t) => {
  const [root, elsewhere] = [project(), repo({})];
  const client = await connected(t, elsewhere);
  const lost = await call(client, "show", { node: sid("cited rule") });
  assert.ok(lost.isError && /argument project/.test(lost.text), lost.text);
  const at = { project: join(root, "specs") };
  assert.deepEqual(await call(client, "show", { ...at, node: sid("cited rule") }), { text: sheriff(root, "show", sid("cited rule")).stdout, isError: false });
  for (const [tool, args] of [["show_linked", { node: sid("cited rule"), direction: "incoming" }], ["check", {}], ["guide", {}]] as const) {
    const said = await call(client, tool, { ...at, ...args });
    assert.ok(!said.isError, `${tool}: ${said.text}`);
  }
});

test("@spec s-93esspm958ur235 the MCP server declares the title and the hints of each of its tools", async (t) => {
  const client = await connected(t, project());
  const declared = (await client.listTools()).tools.map(({ name, title, annotations }) => [name, title, annotations]);
  const reads = (title: string) => ({ title, readOnlyHint: true });
  assert.deepEqual(declared, [
    ["show", "Show a node", reads("Show a node")],
    ["show_linked", "Show a node with its linked nodes", reads("Show a node with its linked nodes")],
    ["check", "Check the specification", { title: "Check the specification", readOnlyHint: false, destructiveHint: true }],
    ["guide", "Print the guidelines", reads("Print the guidelines")],
  ]);
});

test("@spec s-kwen5ekfv9hwzev the MCP server gives a harness its instructions and the description of each tool and argument", async (t) => {
  const client = await connected(t, project());
  assert.equal(client.getInstructions(), INSTRUCTIONS);
  for (const { name, description, inputSchema } of (await client.listTools()).tools) {
    const tool = TOOLS[name as keyof typeof TOOLS];
    assert.equal(description, tool.description, name);
    assert.deepEqual([inputSchema.properties, inputSchema.required ?? []], [tool.properties, tool.required], name);
  }
});
