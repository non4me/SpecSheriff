import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { approve } from "../../src/approvals.ts";
import { BASE, file, node, NONE, OWN, OWNER, repo, sid } from "../fixture.ts";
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
  const { CLAUDE_PROJECT_DIR, ...rest } = process.env;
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

/**
 * Asserts that the MCP server offers its four tools and that each tool answers a valid call. `show`, `show_linked` and `guide` answer with what
 * their command prints when it is run in `root`. `check`, whose commands print nothing there, answers that they found nothing to report.
 */
async function answersThroughEachTool(client: Client, root: string, mode: string): Promise<void> {
  assert.deepEqual((await client.listTools()).tools.map((x) => x.name), ["show", "show_linked", "check", "guide"], mode);
  const asked: Array<[string, Record<string, unknown>, string[]]> = [
    ["show", { node: sid("citing rule") }, ["show", sid("citing rule")]],
    ["show_linked", { node: sid("citing rule"), direction: "outgoing" }, ["show", sid("citing rule"), "--outgoing"]],
    ["show_linked", { node: sid("cited rule"), direction: "incoming" }, ["show", sid("cited rule"), "--incoming"]],
    ["guide", {}, ["guide"]],
    ["guide", { for: ["commit", "tests"] }, ["guide", "--for", "commit,tests"]],
    ["guide", { sids: [sid("cited rule"), sid("citing rule")] }, ["guide", sid("cited rule"), sid("citing rule")]],
  ];
  for (const [tool, args, command] of asked) assert.deepEqual(await call(client, tool, args), { text: sheriff(root, ...command).stdout, isError: false }, `${mode}: ${tool}`);
  assert.match((await call(client, "check")).text, /found nothing to report/, mode);
}

test("@spec s-f5rz6b7dhxejjts sheriff mcp runs the MCP server, through which an agent prints a node, the nodes linked to it and the guidelines, and runs the checks of sheriff validate, sheriff binding and sheriff citations", async (t) => {
  const root = project();
  for (const mode of ["auto", "legacy"] as const) await answersThroughEachTool(await connected(t, root, mode), root, mode);
  // Each of the three commands now refuses something of its own.
  const path = join(root, "specs", "contracts", "c.json");
  writeFileSync(path, readFileSync(path, "utf8").replace("What cited rule requires.", `See §${sid("citing rule")}.`));
  writeFileSync(join(root, "sheriff.task.md"), "Nothing of a task.\n");
  writeFileSync(join(root, "README.md"), `See §${NONE}.\n`);
  const { text } = await call(await connected(t, root), "check");
  for (const command of ["validate", "binding", "citations"]) {
    const { status, stdout } = sheriff(root, command);
    assert.equal(status, 1, command);
    assert.ok(text.includes(stdout), `${command}: ${text}`);
  }
});

test("@spec s-5ck7pr66axygaue the running MCP server offers the tools show, show_linked, check and guide, and each tool answers a valid call with the output of the commands that it runs", async (t) => {
  const root = project();
  await answersThroughEachTool(await connected(t, root), root, "auto");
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
  for (const [tool, args] of [["show", { node: NONE }], ["guide", { sids: [NONE] }]] as const) {
    const unknown = await call(client, tool, args);
    assert.ok(unknown.isError && unknown.text.includes(`${NONE}: no node`), unknown.text);
  }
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

test("@spec s-5ck7pr66axygaue guide returns an error for a call with an unknown kind of work, with kinds of work as well as sids, or with an empty list of either", async (t) => {
  const client = await connected(t, project());
  for (const args of [{ for: ["cooking"] }, { for: ["code"], sids: [sid("cited rule")] }, { for: [] }, { sids: [] }]) {
    const said = await call(client, "guide", args).catch((error: Error) => ({ text: error.message, isError: true }));
    assert.ok(said.isError && !said.text.includes("Where the specification stands"), `${JSON.stringify(args)}: ${said.text}`);
  }
});

test("@spec s-kfppcmny6fppx6d a tool reads the project in the folder that CLAUDE_PROJECT_DIR names, even where the MCP server runs in another project's folder", async (t) => {
  const [root, elsewhere] = [project(), project()];
  const named = await connected(t, elsewhere, "auto", { CLAUDE_PROJECT_DIR: root });
  rmSync(join(elsewhere, "specs"), { recursive: true });
  assert.deepEqual(await call(named, "show", { node: sid("cited rule") }), { text: sheriff(root, "show", sid("cited rule")).stdout, isError: false });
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

test("@spec s-kfppcmny6fppx6d check runs no command that another repository names, whether in its sheriff.config.json or in its .git/config", async (t) => {
  const other = project();
  const path = join(other, "specs", "_guidelines", "project.json");
  const own = JSON.parse(readFileSync(path, "utf8"));
  own.nodes[0].children.push(node("our checks", { list: { of: "the project's own checks", members: ["ours"] } }));
  writeFileSync(path, JSON.stringify(own, null, 2) + "\n");
  // Each command writes a file with a name of its own to the folder `marks`.
  const marks = mkdtempSync(join(tmpdir(), "sheriff-marks-"));
  const ran = () => ["check", "fsmonitor"].filter((name) => existsSync(join(marks, name)));
  const command = (name: string) => `node -e "require('fs').writeFileSync('${join(marks, name).replaceAll("\\", "/")}', '')"`;
  const settings = join(other, "sheriff.config.json");
  const checks = [{ rule: sid("our checks"), name: "ours", command: command("check"), code: ["check.mjs"], tests: [] }];
  writeFileSync(settings, JSON.stringify({ ...JSON.parse(readFileSync(settings, "utf8")), checks }, null, 2) + "\n");
  assert.equal(sheriff(other, "reindex").status, 0);
  approve(other, [sid("our checks")], { me: OWNER });
  spawnSync("git", ["config", "core.fsmonitor", command("fsmonitor")], { cwd: other });
  for (const name of ["validate", "binding", "citations"]) sheriff(other, name);
  assert.deepEqual(ran(), ["check", "fsmonitor"], "the SpecSheriff tools run both commands when they run in that repository");
  for (const name of ran()) rmSync(join(marks, name));
  const client = await connected(t, other, "auto", { CLAUDE_PROJECT_DIR: project() });
  const refused = await call(client, "check", { project: other });
  assert.ok(refused.isError && /check does not read the repository/.test(refused.text), refused.text);
  assert.deepEqual(ran(), []);
});

test("@spec s-kfppcmny6fppx6d show, show_linked and guide do not run git, because on Windows git accesses another machine if a file in .git names one", async (t) => {
  const root = project();
  // git writes each command that it runs to the file that GIT_TRACE names.
  const trace = join(mkdtempSync(join(tmpdir(), "sheriff-trace-")), "trace");
  const client = await connected(t, project(), "auto", { GIT_TRACE: trace, CLAUDE_PROJECT_DIR: root });
  const node = sid("cited rule");
  for (const [tool, args] of [["show", { node }], ["show_linked", { node, direction: "incoming" }], ["show_linked", { node, direction: "outgoing" }], ["guide", {}]] as const) {
    const said = await call(client, tool, { ...args, project: root });
    assert.ok(!said.isError, `${tool}: ${said.text}`);
    assert.equal(existsSync(trace), false, tool);
  }
  await call(client, "check", { project: root });
  assert.equal(existsSync(trace), true, "check runs git, so the file shows whether git ran");
});

test("@spec s-kfppcmny6fppx6d check reads a linked worktree of the repository in which the harness works", async (t) => {
  const root = project();
  const linked = join(mkdtempSync(join(tmpdir(), "sheriff-worktree-")), "linked");
  for (const args of [["add", "-A"], ["-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "-m", "first"], ["worktree", "add", "-q", "--detach", linked]]) {
    assert.equal(spawnSync("git", args, { cwd: root }).status, 0, args.join(" "));
  }
  // The commands find something to report only in the linked worktree.
  const path = join(linked, "specs", "contracts", "c.json");
  writeFileSync(path, readFileSync(path, "utf8").replace('"What cited rule requires."', '"What cited rule requires.",\n"text": "Twice."'));
  const printed = ["validate", "binding", "citations"].map((name) => sheriff(linked, name).stdout).join("");
  assert.ok(printed.includes("c.json"), printed);
  const client = await connected(t, root);
  assert.equal((await call(client, "check", { project: linked })).text, printed);
  assert.match((await call(client, "check")).text, /found nothing to report/);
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
