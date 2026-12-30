// The SpecSheriff tools that a plugin installs in its root: where they take the wording of the guidelines from, how the plugin's skills run
// them, and the copy of them that the plugin for Codex CLI keeps for the git hooks.
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { Client } from "@modelcontextprotocol/client";
import { SkillsClient } from "@modelcontextprotocol/client/ext/skills";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { BASE, file, node, OWN, repo, sid, writing } from "../fixture.ts";
import { CODEX_PLUGIN, codexCache, codexHome, current, fakeNpm, filesIn, nodesIn, PLUGIN, pluginCopy, pluginHook, plugins, slashed, toolsOf } from "../plugin.ts";
import { REPO } from "../repo.ts";

type Node = Record<string, any> & { sid: string };

const read = (path: string) => readFileSync(path, "utf8");
const json = (path: string) => JSON.parse(read(path));
const write = (path: string, data: unknown) => writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
const nodes = (data: unknown) => nodesIn(data).map(({ node }) => node as Node);

const GUIDELINES = join(REPO, "specs", "_guidelines");
/** The files of the guidelines, of each extension of them and of the appendix of the tools, relative to the folder of the guidelines. */
const FILES = ["spec.json", "tools.json", ...readdirSync(join(GUIDELINES, "extensions")).map((name) => `extensions/${name}`)];

/** The properties of a node that are not part of its wording in `guidelines/`. They include the sid, which `guidelines/` gives beside the wording, and the kind, which `guidelines/` does not contain. */
const NOT_WORDING = new Set(["location", "sid", "status", "approval", "refs", "meta", "children", "owners", "archived", "kind"]);

/** The wording of a node without its kind. A cell of a table that holds a node is left out, since that node has a wording of its own. */
function wordingOf(of: Node): Record<string, unknown> {
  const own = Object.fromEntries(Object.entries(of).filter(([key]) => !NOT_WORDING.has(key)));
  if (own.groups) own.groups = (own.groups as any[]).map((g) => ({ ...g, rows: g.rows.map((r: any) => ({ ...r, cells: Object.fromEntries(Object.entries(r.cells).filter(([, cell]: any) => !cell.node)) })) }));
  return own;
}

/** The wording of each node in the files at the given paths, by the node's sid. */
function wordings(paths: string[]): Map<string, Record<string, unknown>> {
  const all = paths.flatMap((path) => nodes(json(path)));
  const found = new Map(all.map((each) => [each.sid, wordingOf(each)]));
  assert.equal(found.size, all.length, "each node is there once");
  return found;
}

/** The JSON files in `guidelines/` at the root of the plugin at `plugin`. */
const heldIn = (plugin: string) => filesIn(`${plugin}/guidelines`, /(?<!\.json)$/).map((path) => `${plugin}/guidelines/${path}`);

/** Changes the node `of` in the `guidelines/` of the plugin at `plugin`. */
function change(plugin: string, of: string, edit: (held: Node) => void): void {
  for (const path of heldIn(plugin)) {
    const data = json(path);
    const held = nodes(data).find((each) => each.sid === of);
    if (!held) continue;
    edit(held);
    return write(path, data);
  }
  assert.fail(`${of} is not in guidelines/`);
}

/** A project that uses SpecSheriff and takes the guidelines from the SpecSheriff tools. */
function project(): string {
  const root = repo({ "sheriff.config.json": { code: [], tests: [], extensions: [{ name: "domains", chosen: true, by: "owner@example.org" }] }, "specs/_guidelines/project.json": OWN }, { writes: false });
  writing(null);
  rmSync(join(root, "specs", "_schema"), { recursive: true });
  spawnSync("git", ["init", "-q"], { cwd: root });
  const reindexed = run(`${toolsOf(PLUGIN)}/dist/cli.js`, root, ["reindex"]);
  assert.equal(reindexed.status, 0, reindexed.stderr);
  return root;
}

/** Runs the program at `script` with Node.js in `cwd`. */
const run = (script: string, cwd: string, args: string[], env = process.env, input = "") =>
  spawnSync(process.execPath, [script, ...args], { cwd, encoding: "utf8", env: current(env), input, maxBuffer: 1 << 28 });

test("@spec s-fx3fej4vcdsuyxu guidelines/ at the root of each SpecSheriff plugin contains the sid and the wording of every node of the SpecSheriff guidelines, of each extension of them and of the appendix of the tools, including a node in a cell of a TableRule. It contains nothing else about a node, not even its kind. The wording is the same as in the npm package that the plugin installs. Each JSON file there is smaller than 256 KiB", () => {
  const written = wordings(FILES.map((name) => join(GUIDELINES, name)));
  assert.ok(nodesIn(json(join(GUIDELINES, "spec.json"))).some(({ inCell }) => inCell));
  for (const plugin of [PLUGIN, CODEX_PLUGIN]) {
    const held = heldIn(plugin);
    assert.deepEqual(wordings(held), written, plugin);
    assert.deepEqual(wordings(held), wordings(FILES.map((name) => `${toolsOf(plugin)}/guidelines/${name}`)), plugin);
    for (const each of held.flatMap((path) => nodes(json(path)))) {
      for (const property of NOT_WORDING) if (!["sid", "children"].includes(property)) assert.ok(!(property in each), `${each.sid}: ${property}`);
    }
    for (const path of held) assert.ok(statSync(path).size < 256 * 1024, path);
  }
});

/** The rule whose wording the tests below change, and a node in a cell of a table. */
const RULE = "s-9acdarufnkp3wkk";
const IN_CELL = "s-d5cgda5bdsn7bzy";

test("@spec s-zefk589ykh37b8u where the SpecSheriff tools are installed in a plugin's root, they take from the plugin the wording of the nodes in each file common to every project: the SpecSheriff guidelines, their extensions and the appendix of the tools", () => {
  const root = project();
  for (const from of [PLUGIN, CODEX_PLUGIN]) {
    const plugin = pluginCopy(from, true);
    for (const name of FILES) {
      const rule = nodes(json(join(GUIDELINES, name))).find((each) => each.kind === "TextRule")!.sid;
      change(plugin, rule, (held) => (held.text = `The plugin's text of a node in ${name}.`));
      const shown = run(`${plugin}/hooks/sheriff.mjs`, root, ["show", rule]);
      assert.equal(shown.status, 0, shown.stderr);
      assert.ok(shown.stdout.includes(`The plugin's text of a node in ${name}.`), `${plugin}: ${name}`);
    }
  }
});

test("@spec s-fx3fej4vcdsuyxu the SpecSheriff tools installed in a plugin's root take the wording of each node of the guidelines from the plugin's guidelines/, and everything else about the node from their own files", () => {
  const root = project();
  for (const from of [PLUGIN, CODEX_PLUGIN]) {
    const plugin = pluginCopy(from, true);
    const sheriff = `${plugin}/hooks/sheriff.mjs`;
    const { nodes: [top] } = json(join(GUIDELINES, "spec.json"));
    const section = top.children[0].sid as string;
    const extension = nodes(json(join(GUIDELINES, "extensions", "domains.json"))).find((each) => each.kind === "TextRule")!.sid;
    change(plugin, RULE, (held) => Object.assign(held, { title: "A title of the plugin", text: "A text of the plugin.", reason: "A reason of the plugin.", examples: ["An example of the plugin."] }));
    change(plugin, IN_CELL, (held) => (held.text = "A cell of the plugin."));
    change(plugin, section, (held) => (held.text = "A section of the plugin."));
    change(plugin, extension, (held) => (held.text = "An extension of the plugin."));

    const shown = run(sheriff, root, ["show", RULE]);
    assert.equal(shown.status, 0, shown.stderr);
    for (const text of ["A title of the plugin", "A text of the plugin.", "A reason of the plugin.", "An example of the plugin."]) assert.ok(shown.stdout.includes(text), text);
    const own = nodes(json(join(GUIDELINES, "tools.json"))).find((each) => each.sid === RULE)!;
    assert.ok(!shown.stdout.includes(own.text.slice(0, 80)));
    // The links and the location stay as the SpecSheriff tools have them.
    assert.ok(shown.stdout.includes(own.location));
    assert.ok(own.refs.length > 0);
    for (const ref of own.refs) assert.ok(shown.stdout.includes(ref.to ?? ref.from), JSON.stringify(ref));
    assert.ok(run(sheriff, root, ["show", IN_CELL]).stdout.includes("A cell of the plugin."));

    const guide = run(sheriff, root, ["guide"]);
    assert.equal(guide.status, 0, guide.stderr);
    for (const text of ["A cell of the plugin.", "A section of the plugin.", "An extension of the plugin.", "A title of the plugin"]) assert.ok(guide.stdout.includes(text), text);
    // Each command takes the wording from the same place.
    const exported = nodes(JSON.parse(run(sheriff, root, ["json"]).stdout)).find((each) => each.sid === RULE)!;
    assert.equal(exported.text, "A text of the plugin.");
  }
});

test("@spec s-fx3fej4vcdsuyxu the copies of the SpecSheriff tools that the git hooks run take the wording of the guidelines from their own files", () => {
  const root = project();
  const own = nodes(json(join(GUIDELINES, "tools.json"))).find((each) => each.sid === RULE)!;
  const p = plugins();
  const claude = pluginCopy(PLUGIN, true);
  const codex = pluginCopy(CODEX_PLUGIN, true);
  for (const plugin of [claude, codex]) change(plugin, RULE, (held) => (held.text = "A text of the plugin."));
  assert.equal(pluginHook("session-start", p, root, "", claude).status, 0);
  for (const tools of [p.data, `${codex}/tools`]) {
    const shown = run(`${tools}/dist/cli.js`, root, ["show", RULE]);
    assert.equal(shown.status, 0, shown.stderr);
    assert.ok(shown.stdout.includes(own.text.split("\n")[0]), tools);
    assert.ok(!shown.stdout.includes("A text of the plugin."), tools);
  }
});

test("@spec s-fx3fej4vcdsuyxu in the repository where the SpecSheriff guidelines are written, the SpecSheriff tools installed in a plugin's root read each node from specs/, not from the plugin's guidelines/", () => {
  const plugin = pluginCopy(PLUGIN, true);
  change(plugin, RULE, (held) => (held.text = "A text of the plugin."));
  const root = repo({
    "specs/_guidelines/spec.json": BASE,
    "specs/_guidelines/project.json": OWN,
    "specs/_guidelines/tools.json": file("_guidelines", "tools", node("tools", { kind: "section", text: "Tools.", children: [{ ...node("a rule", { text: "A text under specs/." }), sid: RULE }] })),
  });
  const shown = run(`${plugin}/hooks/sheriff.mjs`, root, ["show", RULE]);
  assert.equal(shown.status, 0, shown.stderr);
  assert.ok(shown.stdout.includes("A text under specs/."));
  // The plugin holds no wording for the nodes that only this repository has, and no command asks for one.
  assert.equal(run(`${plugin}/hooks/sheriff.mjs`, root, ["show", sid("tools")]).status, 0);
  writing(null);
});

test("@spec s-fx3fej4vcdsuyxu where the plugin's guidelines/ lacks the wording of a node, each command that reads the specification stops with an error that names the node's sid", () => {
  const root = project();
  const edit = JSON.stringify({ session_id: "1", hook_event_name: "PreToolUse", tool_name: "Write", tool_input: { file_path: `${root}/specs/orders/spec.json`, content: "{}" }, cwd: root });
  for (const lacking of [RULE, IN_CELL]) {
    const plugin = pluginCopy(PLUGIN, true);
    change(plugin, lacking, (held) => (held.sid = sid("a node of no plugin")));
    const sheriff = `${plugin}/hooks/sheriff.mjs`;
    for (const args of [["validate"], ["binding"], ["citations"], ["reindex"], ["guide"], ["guide", "--for", "code"], ["guide", lacking], ["step"], ["json"], ["show", lacking], ["show", "s-zh2vcr3xjumppg5"]]) {
      const stopped = run(sheriff, root, args);
      assert.notEqual(stopped.status, 0, args.join(" "));
      assert.match(stopped.stderr, new RegExp(`${lacking}: .*guidelines/`), args.join(" "));
      assert.equal(stopped.stdout, "", args.join(" "));
    }
    const judged = run(sheriff, root, ["hook", "before-edit", "--agent", "claude"], process.env, edit);
    assert.match(judged.stdout, new RegExp(`"permissionDecision":"deny".*${lacking}: .*guidelines/`));
  }
});

/** Checks that hooks/sheriff.mjs of the plugin `from` runs `sheriff` from the SpecSheriff tools installed in the plugin's root. */
function runsSheriff(from: string): void {
  const root = project();
  const plugin = pluginCopy(from, true);
  // A version that only the SpecSheriff tools in this plugin's root have.
  const manifest = `${toolsOf(plugin)}/package.json`;
  write(manifest, { ...json(manifest), version: "99.0.0" });
  const sheriff = `${plugin}/hooks/sheriff.mjs`;
  assert.equal(run(sheriff, root, ["--version"]).stdout.trim(), "99.0.0");
  assert.equal(run(sheriff, root, ["validate"]).status, 0);
  // Where the plugin's root lacks the SpecSheriff tools, those in a folder above it are not run in their place.
  const without = pluginCopy(from);
  cpSync(toolsOf(plugin), toolsOf(dirname(without)), { recursive: true });
  const nothing = run(`${without}/hooks/sheriff.mjs`, root, ["--version"]);
  assert.deepEqual([nothing.status, nothing.stdout], [1, ""]);
  const unknown = sid("a node of no plugin");
  const refused = run(sheriff, root, ["show", unknown]);
  assert.notEqual(refused.status, 0);
  assert.ok(refused.stderr.includes(unknown));
  const edit = { session_id: "1", hook_event_name: "PreToolUse", tool_name: "Write", tool_input: { file_path: `${root}/specs/_approvals.jsonl`, content: "" }, cwd: root };
  assert.match(run(sheriff, root, ["hook", "before-edit", "--agent", "claude"], process.env, JSON.stringify(edit)).stdout, /_approvals\.jsonl/);
}

test("@spec s-zh2vcr3xjumppg5 the script hooks/sheriff.mjs of the plugin for Claude Code runs sheriff from the SpecSheriff tools installed in the plugin's root, and not from any folder above it, with the arguments and the standard input that it is given, and exits as sheriff does", () => runsSheriff(PLUGIN));

test("@spec s-2pdy9gw2jrjvfb4 the script hooks/sheriff.mjs of the plugin for Codex CLI runs sheriff from the SpecSheriff tools installed in the plugin's root, and not from any folder above it, with the arguments and the standard input that it is given, and exits as sheriff does", () => runsSheriff(CODEX_PLUGIN));

test("@spec s-zh2vcr3xjumppg5 each of the agent's hooks runs the SpecSheriff tools installed in the plugin's root, even where the plugin's data directory holds a copy of a higher version", () => {
  const root = project();
  const p = plugins();
  const plugin = pluginCopy(PLUGIN, true);
  cpSync(toolsOf(plugin), p.data, { recursive: true });
  writeFileSync(`${p.data}/release`, "99.0.0 of a later release\n");
  // Each program prints its own path, so the output of a hook shows which SpecSheriff tools it has run.
  for (const dir of [toolsOf(plugin), p.data]) {
    for (const name of ["cli.js", "session-checks.js"]) writeFileSync(`${dir}/dist/${name}`, `import { fileURLToPath } from "node:url";\nprocess.stdout.write("ran " + fileURLToPath(import.meta.url) + " " + process.argv.slice(2).join(" "));\n`);
  }
  const ran = (kind: string) => slashed(pluginHook(kind, p, root, "{}", plugin).stdout);
  for (const kind of ["before-edit", "before-command", "after-edit"]) assert.equal(ran(kind), `ran ${toolsOf(plugin)}/dist/cli.js hook ${kind} --agent claude`);
  const started = ran("session-start");
  assert.ok(started.includes(`ran ${toolsOf(plugin)}/dist/session-checks.js `), started);
  assert.ok(!started.includes(`ran ${p.data}/`), started);
});

/** The environment of a Codex session in the project at `root` on a machine whose npm is `npm`, where the Codex home is `home`. */
const inCodex = (home: ReturnType<typeof codexHome>, npm: ReturnType<typeof fakeNpm>, root: string) => {
  const env = current(home.env);
  return { ...env, PATH: [npm.dir, env.PATH].join(delimiter), CLAUDE_PROJECT_DIR: slashed(root) };
};

test("@spec s-4mej6ccn7xu3d3p whichever hook or skill installs the SpecSheriff tools into the root of the plugin for Codex CLI also makes a copy of them in tools/ there, with vendor/ and with the plugin's agent file beside the copy's dist/, before it moves node_modules/ into the root. The new copy replaces any copy that is already there", async () => {
  const root = project();
  const edit = JSON.stringify({ tool_name: "apply_patch", tool_input: { command: "*** Begin Patch\n*** Add File: a.txt\n+a\n*** End Patch" } });
  const installers: Record<string, (plugin: string) => string[]> = {
    "the hook that runs when a session starts": (plugin) => [`${plugin}/hooks/session-start.sh`],
    "the hook that runs before an edit": (plugin) => [`${plugin}/hooks/guard.sh`],
    "spec-init": (plugin) => ["-c", `node "${plugin}/hooks/packages.mjs" "${plugin}"`],
  };
  assert.match(read(`${CODEX_PLUGIN}/skills/spec-init/SKILL.md`), /```sh\nnode "<plugin>\/hooks\/packages\.mjs" "<plugin>"\n```/);
  for (const [name, command] of Object.entries(installers)) {
    for (const earlier of [false, true]) {
      const plugin = pluginCopy(CODEX_PLUGIN);
      if (earlier) {
        mkdirSync(`${plugin}/tools`);
        writeFileSync(`${plugin}/tools/release`, "99.0.0 another copy\n");
        writeFileSync(`${plugin}/tools/left`, "");
      }
      const child = spawn("sh", command(plugin), { cwd: root, env: inCodex(codexHome(false), fakeNpm(), root), stdio: ["pipe", "ignore", "ignore"] });
      child.stdin.end(edit);
      const own = `${toolsOf(plugin)}/release`;
      for (const started = Date.now(); !existsSync(own); await wait(1)) assert.ok(Date.now() - started < 60_000, `${name} installs the SpecSheriff tools`);
      // The copy is complete as soon as node_modules/ is there.
      assert.deepEqual(filesIn(`${plugin}/tools`), [...filesIn(toolsOf(CODEX_PLUGIN)), "agent"].sort(), name);
      assert.equal(read(`${plugin}/tools/release`), read(own), name);
      assert.equal(read(`${plugin}/tools/agent`), "codex\n", name);
      assert.ok(existsSync(`${plugin}/tools/vendor/ajv.js`), name);
    }
  }
  // The plugin for Claude Code keeps its copy in its data directory, and none in its root.
  const claude = pluginCopy();
  const installed = spawnSync(process.execPath, [`${claude}/hooks/packages.mjs`, claude], { encoding: "utf8", env: { ...process.env, PATH: [fakeNpm().dir, process.env.PATH].join(delimiter) } });
  assert.equal(installed.status, 0, installed.stdout + installed.stderr);
  assert.ok(existsSync(toolsOf(claude)) && !existsSync(`${claude}/tools`));
});

test("@spec s-4mej6ccn7xu3d3p a git hook runs the copy of the SpecSheriff tools in tools/ of the plugin for Codex CLI once a session has installed the SpecSheriff tools. Where the installation fails, the plugin makes no copy, and an earlier copy stays", () => {
  const root = project();
  const set = run(`${toolsOf(CODEX_PLUGIN)}/dist/cli.js`, root, ["init", "--agent", "codex"]);
  assert.equal(set.status, 0, set.stderr);
  const codex = codexHome(false);
  const release = `${codexCache(codex.home)}/1.0.0`;
  cpSync(pluginCopy(CODEX_PLUGIN), release, { recursive: true });
  const start = (npm: ReturnType<typeof fakeNpm>) => spawnSync("sh", [`${release}/hooks/session-start.sh`], { cwd: root, encoding: "utf8", env: inCodex(codex, npm, root) });
  const commit = () => spawnSync("sh", [join(root, ".githooks", "pre-commit")], { cwd: root, encoding: "utf8", env: current(codex.env) });
  start(fakeNpm("npm error network"));
  assert.ok(!existsSync(`${release}/tools`));
  assert.match(commit().stderr, /no check of SpecSheriff ran/);

  start(fakeNpm());
  writeFileSync(join(root, "specs", "_guidelines", "broken.json"), "{ not json\n");
  spawnSync("git", ["add", "-A"], { cwd: root });
  const checked = commit();
  assert.notEqual(checked.status, 0);
  assert.match(checked.stdout + checked.stderr, /broken\.json/);

  // Codex replaces the folder of the release, or a part of it, while a session runs.
  const kept = read(`${release}/tools/release`);
  write(`${release}/package-lock.json`, { packages: { "node_modules/specsheriff": { version: "99.0.0" } } });
  start(fakeNpm("npm error network"));
  assert.equal(read(`${release}/tools/release`), kept);
});

/** For each plugin, runs the MCP server from the SpecSheriff tools installed in the plugin's root and connects a client to that server. Returns each plugin with its client. The clients are closed when the test ends. */
async function serversOfPlugins(t: TestContext): Promise<Array<[string, Client]>> {
  const cwd = project();
  return Promise.all([PLUGIN, CODEX_PLUGIN].map(async (plugin): Promise<[string, Client]> => {
    const client = new Client({ name: "test", version: "0" }, { versionNegotiation: { mode: "auto" } });
    t.after(() => client.close());
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [`${plugin}/hooks/sheriff.mjs`, "mcp"], cwd, env: current(process.env) as Record<string, string> }));
    return [plugin, client];
  }));
}

/** Asserts that the MCP server run from a plugin's SpecSheriff tools does not offer the MCP tool `skill`. The npm package installed in the plugin's root does contain SpecSheriff's skills. */
async function offersNoSkill(t: TestContext): Promise<void> {
  for (const [plugin, client] of await serversOfPlugins(t)) {
    assert.ok(existsSync(`${toolsOf(plugin)}/skills/spec/SKILL.md`), plugin);
    assert.deepEqual((await client.listTools()).tools.map(({ name }) => name), ["show", "show_linked", "check", "guide"], plugin);
  }
}

test("@spec s-sy7wbwzt98jp2zt the MCP server run from the SpecSheriff tools installed in a plugin's root does not offer the MCP tool named skill, although the npm package installed there contains SpecSheriff's skills", offersNoSkill);

test("@spec s-5ck7pr66axygaue the MCP server run from the SpecSheriff tools installed in a plugin's root offers only the MCP tools show, show_linked, check and guide, and not the one named skill", offersNoSkill);

test("@spec s-kwen5ekfv9hwzev the MCP server run from the SpecSheriff tools installed in a plugin's root mentions neither the MCP tool named skill nor the case in which an agent calls it", async (t: TestContext) => {
  for (const [plugin, client] of await serversOfPlugins(t)) {
    for (const text of [client.getInstructions()!, ...(await client.listTools()).tools.map(({ description }) => description!)]) assert.doesNotMatch(text, /call skill|there is a skill/i, plugin);
  }
});

test("@spec s-w5y62j9zkt6u9a9 the MCP server run from the SpecSheriff tools installed in a plugin's root gives a harness no skills through the Skills extension of MCP", async (t: TestContext) => {
  for (const [plugin, client] of await serversOfPlugins(t)) assert.equal(new SkillsClient(client).supported, false, plugin);
});
