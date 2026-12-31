// The npm package `specsheriff`, as the build lays it out in skills/tools/npm/package/: what it holds, what npm does with it, and what it does
// on a machine that has no SpecSheriff plugin.
import { after, before, test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { SkillsClient } from "@modelcontextprotocol/client/ext/skills";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { codeProject, OPEN_WITH_NEW_TAG as OPEN, put } from "../code-project.ts";
import { BASE, file, node, NONE, OWN, OWNER, repo, sid } from "../fixture.ts";
import { ARCHIVE, CODEX_PLUGIN, filesIn, nodesIn, PLUGIN, pluginCopy, slashed, toolsOf, inTools } from "../plugin.ts";
import { writeRefusals } from "../refusals-log.ts";
import { REPO } from "../repo.ts";
import { markmapView, packagesInD3, RELEASES_IN_D3, RELEASES_IN_MARKMAP_VIEW } from "../embedded.ts";

/** The npm package, as this repository builds it. */
const PACKAGE = slashed(join(REPO, "skills", "tools", "npm", "package"));

const read = (path: string) => readFileSync(path, "utf8");
const json = (path: string) => JSON.parse(read(path));
const folder = (name: string) => slashed(mkdtempSync(join(tmpdir(), `sheriff-${name}-`)));
/** The version of the SpecSheriff tools in this repository. */
const VERSION: string = json(join(REPO, "skills", "tools", "package.json")).version;


/** A machine without a SpecSheriff plugin: a new home directory, and a user-level git configuration that names only the user. */
interface Machine {
  home: string;
  env: Record<string, string>;
  /** Where the npm package keeps its copy of the SpecSheriff tools. */
  tools: string;
  /** The value of `key` in the user's git configuration, or null. */
  setting(key: string): string | null;
}

function machine(): Machine {
  const home = folder("home");
  const config = `${home}/gitconfig`;
  writeFileSync(config, "[user]\n\tname = Owner\n\temail = owner@example.org\n");
  // Neither a variable of the harness that runs the tests nor one that npm sets for them is to reach the npm package.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(npm_|CLAUDE|CODEX|SPECSHERIFF_|GIT_)/i.test(key))) as Record<string, string>;
  Object.assign(env, { HOME: home, USERPROFILE: home, GIT_CONFIG_GLOBAL: config, npm_config_cache: `${home}/npm-cache`, npm_config_update_notifier: "false" });
  const setting = (key: string) => {
    const got = spawnSync("git", ["config", "--file", config, "--get", key], { encoding: "utf8" });
    return got.status === 0 ? got.stdout.replace(/\r?\n$/, "") : null;
  };
  return { home, env, tools: `${home}/.specsheriff/tools`, setting };
}

/** A machine on which the npm package finds a copy of a later release, so that it makes none. */
function machineWithCopy(): Machine {
  const m = machine();
  mkdirSync(m.tools, { recursive: true });
  writeFileSync(`${m.tools}/release`, "99.0.0 a later release\n");
  return m;
}

/** Runs npm with `args`. On Windows, npm is a .cmd script, which can be run only through a shell. */
const npm = (args: string, cwd: string, env: Record<string, string>) => spawnSync(`npm ${args}`, { cwd, env, shell: true, encoding: "utf8" });

const git = (root: string, m: Machine, ...args: string[]) => spawnSync("git", args, { cwd: root, env: m.env, encoding: "utf8" });

/** A repository that uses SpecSheriff and has one rule, "a rule". Its git hooks are off, as they are in a new clone. */
function clone(files: Record<string, unknown> = {}): string {
  const root = slashed(repo({
    "specs/_guidelines/spec.json": BASE,
    "specs/_guidelines/project.json": OWN,
    "specs/contracts/c.json": file("contracts", "c", node("rules", { kind: "section", text: "Rules.", children: [node("a rule")] })),
    ...files,
  }));
  spawnSync("git", ["init", "-q"], { cwd: root });
  return root;
}

/** The value of `core.hooksPath` in the local configuration of the repository at `root`, not in the user's, or null. */
function hooksPath(root: string): string | null {
  const got = spawnSync("git", ["config", "--file", `${root}/.git/config`, "--get", "core.hooksPath"], { encoding: "utf8" });
  return got.status === 0 ? got.stdout.replace(/\r?\n$/, "") : null;
}

/** Runs a command of the npm package at `pkg` to completion. */
const run = (m: Machine, cwd: string, args: string[], pkg = PACKAGE, env: Record<string, string> = {}) =>
  spawnSync(process.execPath, [`${pkg}/dist/npm.js`, ...args], { cwd, env: { ...m.env, ...env }, encoding: "utf8", input: "", maxBuffer: 1 << 26 });

const INITIALIZE = `${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } } })}\n`;

/** Starts `sheriff mcp` of the npm package in `cwd`, as a harness does, and sends it the harness's first message. */
function start(t: TestContext, m: Machine, cwd: string, env: Record<string, string> = {}) {
  const child = spawn(process.execPath, [`${PACKAGE}/dist/npm.js`, "mcp"], { cwd, env: { ...m.env, ...env }, stdio: ["pipe", "pipe", "pipe"] });
  t.after(() => child.kill("SIGKILL"));
  const said = { out: "", err: "" };
  child.stdout.setEncoding("utf8").on("data", (text: string) => (said.out += text));
  child.stderr.setEncoding("utf8").on("data", (text: string) => (said.err += text));
  const closed = new Promise<void>((done) => child.on("close", () => done()));
  child.stdin.write(INITIALIZE);
  const answered = () => said.out.includes('"serverInfo"');
  /** Ends the session as a harness does, and waits until the npm package has finished its work. */
  const end = async () => {
    child.stdin.end();
    await closed;
    assert.ok(answered(), said.err);
    return said;
  };
  return { child, said, closed, answered, end };
}

/** Waits until `holds` returns true. */
async function until(holds: () => boolean, what: string): Promise<void> {
  for (const started = Date.now(); !holds(); await wait(5)) assert.ok(Date.now() - started < 60_000, `waited a minute until ${what}`);
}

// A folder in which npm has installed the tarball of the npm package without a network.
let installed = "";
let installation: ReturnType<typeof npm>;
before(() => {
  const m = machine();
  const at = folder("installed");
  writeFileSync(`${at}/package.json`, '{ "private": true }\n');
  installation = npm(`install --offline --no-audit --no-fund "${ARCHIVE}"`, at, m.env);
  installed = `${at}/node_modules/specsheriff`;
});

test("@spec s-vbj3whcmhceq69y the npm package holds the SpecSheriff tools, with each file common to every project at its path in the folder of the SpecSheriff tools", () => {
  assert.equal(installation.status, 0, installation.stderr);
  const tools = join(REPO, "skills", "tools");
  const parts = ["dist", "languages", "assets", "hooks", "map", "guidelines"];
  assert.deepEqual(readdirSync(installed).filter((name) => name !== "removed").sort(), [...parts, "LICENSE", "README.md", "package.json", "plugin", "release", "skills", "vendor"].sort());
  for (const part of parts) {
    assert.deepEqual(filesIn(`${installed}/${part}`), filesIn(join(tools, part)), part);
    for (const path of filesIn(`${installed}/${part}`)) assert.ok(readFileSync(`${installed}/${part}/${path}`).equals(readFileSync(join(tools, part, path))), `${part}/${path}`);
  }
  const specs = join(REPO, "specs");
  const extensions = readdirSync(join(specs, "_guidelines", "extensions")).map((name) => `extensions/${name}`);
  assert.ok(extensions.includes("extensions/domains.json"));
  for (const name of ["spec.json", "tools.json", ...extensions]) assert.equal(read(`${installed}/guidelines/${name}`), inTools(read(join(specs, "_guidelines", name))), name);
  const schemas = ["node.schema.json", "section-file.schema.json", "archive-file.schema.json", "extension.schema.json", "config.schema.json", ...readdirSync(join(specs, "_schema", "extensions")).map((name) => `extensions/${name}`)];
  for (const name of schemas) assert.equal(read(`${installed}/guidelines/_schema/${name}`), read(join(specs, "_schema", name)), name);
  assert.equal(json(`${installed}/package.json`).engines.node, json(join(tools, "package.json")).engines.node);
});

test("@spec s-vbj3whcmhceq69y the npm package depends on no other npm package: its package.json names none, and npm installs it without network access and installs nothing else", () => {
  assert.equal(installation.status, 0, installation.stderr);
  const manifest = json(`${installed}/package.json`);
  for (const field of ["dependencies", "optionalDependencies", "peerDependencies", "bundleDependencies", "bundledDependencies"]) assert.ok(!(field in manifest), field);
  assert.deepEqual(Object.keys(json(`${installed}/../.package-lock.json`).packages), ["node_modules/specsheriff"]);
  assert.deepEqual(filesIn(installed).filter((path) => path.includes("node_modules/")), []);
});

/** The version of the package `name` in the folder node_modules/ at the root of this repository, as the package-lock.json at that root names it. */
const lockedAt = (name: string): string => json(join(REPO, "package-lock.json")).packages[`node_modules/${name}`].version;

/** The name of the package that contains the file at `path`. */
const packageOf = (path: string) => /^.*node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(path)![1]!;

/** The package files from which the build has made the bundles in vendor/. esbuild names each of these files in a comment before the file's code. */
function bundled(): string[] {
  const bundles = filesIn(`${installed}/vendor`).filter((path) => /^[^/]+\.js$/.test(path));
  assert.ok(bundles.length > 0);
  return bundles.flatMap((path) => [...read(`${installed}/vendor/${path}`).matchAll(/^\s*\/\/ (\S*node_modules\/\S+)$/gm)].map((match) => match[1]!.replace(/^(\.\.\/)+/, "")));
}

/** The files in vendor/ that the build has copied from a package, each with the name of the package and the path in the package. */
const copied = () =>
  filesIn(`${installed}/vendor`).filter((path) => path.includes("/")).map((path) => {
    const [, name, file] = /^((?:@[^/]+\/)?[^/]+)\/(.+)$/.exec(path) as unknown as [string, string, string];
    return { path, name, file };
  });

test("@spec s-vbj3whcmhceq69y each file in vendor/ is copied or built from packages at the versions named in the package-lock.json at the root of the repository where the SpecSheriff guidelines are written", async () => {
  const names = [...new Set([...bundled().map(packageOf), ...copied().map(({ name }) => name)])];
  for (const name of ["ajv", "minimatch", "@modelcontextprotocol/server", "web-tree-sitter", "d3", "markmap-view", "tree-sitter-typescript"]) assert.ok(names.includes(name), name);
  const root = join(REPO, "node_modules");
  for (const name of names) assert.equal(json(join(root, name, "package.json")).version, lockedAt(name), name);
  for (const { path, name, file } of copied()) assert.ok(readFileSync(`${installed}/vendor/${path}`).equals(readFileSync(join(root, name, file))), path);
  // The build stops where the package from which it would copy or build a file is installed at another version than package-lock.json names.
  const { vendor } = await import(pathToFileURL(join(REPO, "skills", "tools", "scripts", "vendor.mjs")).href);
  const { packages } = json(join(REPO, "package-lock.json"));
  for (const name of ["ajv", "zod", "d3"]) {
    const other = { ...packages, [`node_modules/${name}`]: { ...packages[`node_modules/${name}`], version: "0.0.1" } };
    assert.throws(() => vendor(folder("vendor"), other), new RegExp(`${name}.*0\\.0\\.1`), name);
  }
});

test("@spec s-vbj3whcmhceq69y vendor/LICENSES.txt holds the name, the version and the licence text of each package whose code is in vendor/, including each package whose code was already part of another package's file", () => {
  const installedLicence = (name: string) => {
    const dir = join(REPO, "node_modules", name);
    return read(join(dir, readdirSync(dir).find((file) => /^licen[cs]e(\.\w+)?$/i.test(file))!)).replaceAll("\r\n", "\n").trim();
  };
  const files = bundled();
  const whole = new Set([...files.map(packageOf), ...copied().map(({ name }) => name)]);
  const expected = new Map([...whole].map((name) => [`${name} ${lockedAt(name)}`, installedLicence(name)]));
  // Most of the releases whose code was already part of another package's file are not installed. For all of them, the test looks only for a word that the licence contains.
  const says = /Copyright|Permission|unencumbered/i;
  const embedded = new Set(RELEASES_IN_MARKMAP_VIEW.map(([release]) => release));
  for (const [release, code] of RELEASES_IN_MARKMAP_VIEW) assert.match(markmapView(), code, release);
  // The files of the MCP SDK name each package whose code they contain, with its version.
  const regions = files.filter((path) => path.includes("@modelcontextprotocol/")).flatMap((path) => [...read(join(REPO, path)).matchAll(/#region \S*\.pnpm\/((?:@[^/@]+[+])?[^/@]+)@([^/_]+)\S*\/node_modules\//g)]);
  assert.ok(regions.length > 0);
  for (const [, name, version] of regions) if (!expected.has(`${name} ${version}`)) embedded.add(`${name!.replace("+", "/")} ${version}`);

  const [, ...sections] = read(`${installed}/vendor/LICENSES.txt`).split(/^={80}\n/m);
  const held = new Map(sections.map((section) => {
    const [title, ...text] = section.split("\n");
    return [title!, text.join("\n").trim()];
  }));
  assert.equal(held.size, sections.length, "each package is named once");
  for (const release of [...expected.keys(), ...embedded, ...RELEASES_IN_D3]) assert.ok(held.has(release), release);
  const inD3 = [...held.keys()].filter((release) => !expected.has(release) && !embedded.has(release));
  assert.deepEqual(inD3.map((release) => release.split(" ")[0]).sort(), packagesInD3().sort());
  for (const [title, text] of expected) assert.equal(held.get(title), text, title);
  for (const title of [...embedded, ...inD3]) assert.match(held.get(title)!, says, title);
});

test("@spec s-vbj3whcmhceq69y the build stops where nobody has recorded which packages' code the installed release of d3 or of markmap-view contains", async () => {
  const { embeddedIn } = await import(pathToFileURL(join(REPO, "skills", "tools", "scripts", "vendor.mjs")).href);
  for (const name of ["d3", "markmap-view"]) {
    const { version } = json(join(REPO, "node_modules", name, "package.json"));
    assert.ok(Object.keys(embeddedIn(name, version)).length > 0, name);
    assert.throws(() => embeddedIn(name, "99.0.0"), new RegExp(`${name} 99\\.0\\.0`), name);
  }
});

test("@spec s-vbj3whcmhceq69y vendor/ holds the files that the SpecSheriff tools need from other packages: on a machine with no other package installed, these tools read code in every language that they support, check the specification, write the map's web page and serve MCP", async (t: TestContext) => {
  assert.deepEqual(readdirSync(`${installed}/..`).filter((name) => !name.startsWith(".")), ["specsheriff"]);
  const { parse } = await import(pathToFileURL(`${installed}/dist/code.js`).href);
  const samples: Record<string, string> = {
    typescript: "const a: number = 1;", tsx: "const a = <b />;", javascript: "const a = 1;", python: "a = 1", json: '{ "a": 1 }', yaml: "a: 1", css: "a { color: red }",
    bash: "echo a", powershell: "Write-Output a",
  };
  // Every grammar that vendor/ holds is tried here.
  assert.deepEqual(copied().map(({ file }) => file).filter((file) => /^tree-sitter-.*\.wasm$/.test(file)).sort(), Object.keys(samples).map((name) => `tree-sitter-${name}.wasm`).sort());
  for (const [name, text] of Object.entries(samples)) assert.equal((await parse(`tree-sitter-${name}.wasm`, text)).rootNode.hasError, false, name);

  const m = machineWithCopy();
  const root = folder("project");
  git(root, m, "init", "-q");
  writeFileSync(`${root}/sheriff.config.json`, JSON.stringify({ code: ["src/**"], tests: [], extensions: [{ name: "views", chosen: true, by: "owner@example.org" }] }, null, 2) + "\n");
  assert.equal(run(m, root, ["init"], installed).status, 0);
  for (const dir of ["src", "specs/contracts"]) mkdirSync(`${root}/${dir}`, { recursive: true });
  writeFileSync(`${root}/src/a.ts`, "export const a = 1;\n");
  writeFileSync(`${root}/specs/contracts/c.json`, JSON.stringify(file("contracts", "c", node("rules", { kind: "section", text: "Rules.", children: [node("a rule")] })), null, 2) + "\n");
  assert.equal(run(m, root, ["reindex"], installed).status, 0);
  // minimatch finds the files of the system's code, and ajv checks the structure of the specification.
  const checked = run(m, root, ["untagged"], installed);
  assert.match(checked.stdout + checked.stderr, /src\/a\.ts/);
  const nodes = json(`${root}/specs/contracts/c.json`);
  writeFileSync(`${root}/specs/contracts/broken.json`, JSON.stringify({ ...nodes, section: "broken", unknown: 1 }, null, 2) + "\n");
  assert.match(run(m, root, ["validate"], installed).stdout, /broken\.json.*unknown/);
  rmSync(`${root}/specs/contracts/broken.json`);
  const drawn = run(m, root, ["map"], installed);
  assert.equal(drawn.status, 0, drawn.stdout + drawn.stderr);
  const page = read(`${root}/specs/_map/index.html`);
  for (const file of ["d3/dist/d3.min.js", "markmap-view/dist/browser/index.js"]) assert.ok(page.includes(read(`${installed}/vendor/${file}`)), file);

  const client = new Client({ name: "test", version: "0" }, { versionNegotiation: { mode: "auto" } });
  t.after(() => client.close());
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [`${installed}/dist/npm.js`, "mcp"], cwd: root, env: m.env, stderr: "pipe" }));
  const { content } = (await client.callTool({ name: "show", arguments: { node: sid("a rule") } })) as { content: Array<{ text: string }> };
  assert.match(content[0]!.text, /a rule\n/);
});

/** The names of the skills of the plugin for Claude Code. */
const SKILLS = readdirSync(`${PLUGIN}/skills`).sort();

/** The file SKILL.md of the skill `name` in the installed npm package, with every run of whitespace written as one space. */
const skillFile = (name: string) => read(`${installed}/skills/${name}/SKILL.md`).replace(/\s+/g, " ");

/** A client connected to the installed npm package's `sheriff mcp`, which runs in `cwd`. The client is closed when the test ends. */
async function connected(t: TestContext, cwd: string, mode: "auto" | "legacy" = "auto"): Promise<Client> {
  const client = new Client({ name: "test", version: "0" }, { versionNegotiation: { mode } });
  t.after(() => client.close());
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [`${installed}/dist/npm.js`, "mcp"], cwd, env: machineWithCopy().env, stderr: "pipe" }));
  return client;
}

test("@spec s-f5rz6b7dhxejjts where there is no SpecSheriff plugin, an agent also gets SpecSheriff's skills through sheriff mcp: from the tool skill, or from its harness, which reads them through the Skills extension of MCP", async (t: TestContext) => {
  const client = await connected(t, folder("no-project"));
  const title = "# spec-init\n";
  assert.ok((await loaded(client, { name: "spec-init" })).text.startsWith(title));
  const given = new SkillsClient(client);
  const entry = (await given.list()).skills.find(({ frontmatter }) => frontmatter.name === "spec-init")!;
  assert.ok((await given.read(entry)).text!.includes(title));
});

/** What the tool `skill` answers. */
async function loaded(client: Client, args: Record<string, unknown>): Promise<{ text: string; isError: boolean }> {
  const { content, isError } = (await client.callTool({ name: "skill", arguments: args })) as { content: Array<{ text: string }>; isError?: boolean };
  return { text: content[0]!.text, isError: isError === true };
}

test("@spec s-vbj3whcmhceq69y the npm package contains, in skills/, the skills that the MCP server gives an agent", async (t: TestContext) => {
  assert.deepEqual(filesIn(`${installed}/skills`), SKILLS.map((name) => `${name}/SKILL.md`).sort());
  const client = await connected(t, folder("no-project"));
  for (const name of SKILLS) assert.ok(read(`${installed}/skills/${name}/SKILL.md`).replaceAll("<tools>", slashed(installed)).endsWith((await loaded(client, { name })).text), name);
});

test("@spec s-vbj3whcmhceq69y the npm package contains, in plugin/, the plugin for OpenCode and Pi", () => {
  const scripts = ["harness.mjs", "hook.mjs", "session-start.mjs"].map((name) => `hooks/${name}`);
  assert.deepEqual(filesIn(`${installed}/plugin`).sort(), [...scripts, "opencode-terminal.js", "opencode.js", "pi.js", ...SKILLS.map((name) => `skills/${name}/SKILL.md`)].sort());
});

test("@spec s-sy7wbwzt98jp2zt the MCP server run from the npm package offers the tool skill, which answers with the text of whichever skill the agent names, even in a folder that belongs to no project", async (t: TestContext) => {
  const client = await connected(t, folder("no-project"));
  for (const name of SKILLS) {
    const { text, isError } = await loaded(client, { name });
    assert.equal(isError, false, text);
    assert.ok(text.startsWith(`# ${name}\n`), `${name}: ${text.slice(0, 80)}`);
    assert.doesNotMatch(text, /<tools>/, name);
    // The path in the skill leads to the SpecSheriff tools that run the server.
    const [, script] = /`node "([^"]+)"`/.exec(text)!;
    assert.equal(script, `${slashed(installed)}/dist/npm.js`, name);
    assert.equal(spawnSync(process.execPath, [script!, "--version"], { encoding: "utf8" }).stdout.trim(), VERSION, name);
  }
});

test("@spec s-sy7wbwzt98jp2zt skill answers with an error where the npm package contains no skill with the name that the agent passes, and refuses a call without a name", async (t: TestContext) => {
  const client = await connected(t, folder("no-project"));
  const unknown = await loaded(client, { name: "spec-paint" });
  assert.ok(unknown.isError && unknown.text.includes('no skill named "spec-paint"'), unknown.text);
  const tool = (await client.listTools()).tools.find(({ name }) => name === "skill")!;
  assert.deepEqual(tool.inputSchema.required, ["name"]);
  assert.equal((await loaded(client, {})).isError, true);
});

test("@spec s-sy7wbwzt98jp2zt the MCP server run from the npm package names each skill in the package, with the skill's own description, in its instructions and in the description of the tool skill", async (t: TestContext) => {
  const client = await connected(t, folder("no-project"));
  const { description } = (await client.listTools()).tools.find(({ name }) => name === "skill")!;
  for (const text of [client.getInstructions()!, description!]) {
    for (const name of SKILLS) {
      const [, own] = /^description: (.+)$/m.exec(read(`${installed}/skills/${name}/SKILL.md`))!;
      assert.ok(text.includes(`\n- ${name}: ${own}`), `${name}: ${text}`);
    }
  }
});

test("@spec s-kwen5ekfv9hwzev with the skills of the npm package, the server's instructions and the description of the tool skill are each at most 4,096 characters long", async (t: TestContext) => {
  const client = await connected(t, folder("no-project"));
  const { description } = (await client.listTools()).tools.find(({ name }) => name === "skill")!;
  for (const text of [client.getInstructions()!, description!]) assert.ok(text.length > 0 && text.length <= 4_096, String(text.length));
});

test("@spec s-5ck7pr66axygaue the MCP server run from the npm package offers the tools show, show_linked, check, guide and skill, and skill answers with an error when it is passed a name that no skill has", async (t: TestContext) => {
  const client = await connected(t, folder("no-project"));
  assert.deepEqual((await client.listTools()).tools.map(({ name }) => name), ["show", "show_linked", "check", "guide", "skill"]);
  const { text, isError } = await loaded(client, { name: "no-such-skill" });
  assert.ok(isError && text.includes("no-such-skill"), text);
  // The SDK's client throws an error of the protocol, and returns an error of the tool.
  const unnamed = await loaded(client, {}).catch((error: Error) => ({ text: error.message, isError: true }));
  assert.ok(unnamed.isError, unnamed.text);
});

test("@spec s-93esspm958ur235 the MCP server declares the title of skill and the hint that it only reads", async (t: TestContext) => {
  const client = await connected(t, folder("no-project"));
  const { title, annotations } = (await client.listTools()).tools.find(({ name }) => name === "skill")!;
  assert.deepEqual([title, annotations], ["Load a skill", { title: "Load a skill", readOnlyHint: true }]);
});

test("@spec s-kfppcmny6fppx6d skill reads no project: it takes no project argument, and answers the same way in a project and outside one, whereas show answers with an error outside a project", async (t: TestContext) => {
  const [inside, outside] = [await connected(t, clone()), await connected(t, folder("no-project"))];
  const { inputSchema } = (await outside.listTools()).tools.find(({ name }) => name === "skill")!;
  assert.deepEqual(Object.keys(inputSchema.properties!), ["name", "page"]);
  assert.deepEqual(await loaded(inside, { name: "spec-init" }), await loaded(outside, { name: "spec-init" }));
  assert.equal((await outside.callTool({ name: "show", arguments: { node: sid("a rule") } }) as { isError?: boolean }).isError, true);
});

test("@spec s-w5y62j9zkt6u9a9 the MCP server run from the npm package gives a harness the SKILL.md of each skill through the Skills extension of MCP: the skill's name and description, followed by the text with which the tool skill answers", async (t: TestContext) => {
  for (const mode of ["auto", "legacy"] as const) {
    const client = await connected(t, folder("no-project"), mode);
    assert.ok("io.modelcontextprotocol/skills" in (client.getServerCapabilities()!.extensions ?? {}), mode);
    const given = new SkillsClient(client);
    const { skills } = await given.list();
    assert.deepEqual(skills.map(({ frontmatter }) => frontmatter.name).sort(), SKILLS, mode);
    for (const entry of skills) {
      const name = entry.frontmatter.name as string;
      const [, description] = /^description: (.+)$/m.exec(read(`${installed}/skills/${name}/SKILL.md`))!;
      assert.deepEqual(entry.frontmatter, { name, description }, `${mode}: ${name}`);
      const file = await given.read(entry);
      assert.equal(file.text, `---\nname: ${name}\ndescription: ${description}\n---\n\n${(await loaded(client, { name })).text}`, `${mode}: ${name}`);
    }
  }
});

test("@spec s-p83tx24zu8tydw6 the npm package contains the same skills as the SpecSheriff plugins, and none of these skills relies on a plugin's folder or its scripts", () => {
  for (const plugin of [PLUGIN, CODEX_PLUGIN]) assert.deepEqual(readdirSync(`${installed}/skills`).sort(), readdirSync(`${plugin}/skills`).sort(), plugin);
  for (const name of SKILLS) {
    const text = skillFile(name);
    assert.doesNotMatch(text, /PLUGIN|<plugin>|this plugin|plugin's|hooks\/|begins with `\$`/, name);
    assert.ok(text.startsWith(`--- name: ${name} description: `), name);
  }
});

/** The file SKILL.md of the skill `name` in the plugin for OpenCode and Pi, with every run of whitespace written as one space. */
const pluginSkill = (name: string) => read(`${installed}/plugin/skills/${name}/SKILL.md`).replace(/\s+/g, " ");

test("@spec s-zfg8vs9gpper3bv the plugin for OpenCode and Pi contains the same skills as the SpecSheriff plugins, and wherever a skill has the agent run sheriff, the agent runs the command sheriff from the copy of the npm package that contains the skill, and derives the path to the command from the path to the SKILL.md from which it read the skill's text", () => {
  assert.deepEqual(readdirSync(`${installed}/plugin/skills`).sort(), SKILLS);
  for (const name of SKILLS) {
    const text = pluginSkill(name);
    assert.match(text, /`sheriff` here is the command .*the SpecSheriff tools in the npm package `specsheriff`: `node "<tools>\/dist\/npm\.js"`\. Derive `<tools>` from the path of the file from which you read this text, `<tools>\/plugin\/skills\/<skill>\/SKILL\.md`\./, name);
    assert.deepEqual(new Set([...text.matchAll(/node "[^"]*"/g)].map(([command]) => command)), new Set(['node "<tools>/dist/npm.js"']), name);
    assert.doesNotMatch(text, /PLUGIN|this plugin|begins with `\$`|Antigravity\. There|MCP server/, name);
  }
  // The path that the agent derives leads to the command sheriff.
  const tools = `${installed}/plugin/skills/spec/SKILL.md`.replace(/\/plugin\/skills\/spec\/SKILL\.md$/, "");
  assert.equal(spawnSync(process.execPath, [`${tools}/dist/npm.js`, "--version"], { encoding: "utf8" }).stdout.trim(), VERSION);
});

test("@spec s-zfg8vs9gpper3bv spec-init in the plugin for OpenCode and Pi begins by asking the user whether to run sheriff init, and does none of the work that spec-init does before that question in a SpecSheriff plugin", () => {
  const text = pluginSkill("spec-init");
  const before = text.slice(0, text.indexOf("1. Ask the user whether to run `sheriff init`"));
  assert.ok(before.length < text.length);
  assert.doesNotMatch(before, /Run |run the/);
  assert.doesNotMatch(text, /check-node|packages\.mjs|session-start|\/config/);
});

test("@spec s-zfg8vs9gpper3bv spec-init and spec-doctor in the plugin for OpenCode and Pi have the agent add the option --agent with the name of its harness whenever it runs sheriff init or sheriff doctor, and tell the agent which environment variable identifies each harness", () => {
  for (const name of ["spec-init", "spec-doctor"]) {
    const text = pluginSkill(name);
    assert.match(text, /Whenever you run `sheriff init` or `sheriff doctor`, add the option `--agent` with the name of your harness\. Your harness sets one of these environment variables for each shell command that you run:/, name);
    for (const [variable, agent] of [["OPENCODE", "opencode"], ["PI_CODING_AGENT", "pi"], ["GEMINI_CLI", "gemini"], ["QWEN_CODE", "qwen"]]) assert.ok(text.includes(`- \`${variable}\`: add \`--agent ${agent}\``), `${name} ${agent}`);
  }
});

test("@spec s-zfg8vs9gpper3bv spec-review in the plugin for OpenCode and Pi has the agent give the owner the command that records the owner's approval, and never run that command itself", () => {
  const text = pluginSkill("spec-review");
  assert.match(text, /give the owner the command that records the owner's approval, `node "<tools>\/dist\/npm\.js" approve <sid>\.\.\.`\. The owner runs it in a terminal/);
  assert.match(text, /Never run this command yourself/);
  assert.doesNotMatch(text, /record the owner's approval with|`sheriff approve/);
});

test("@spec s-zfg8vs9gpper3bv spec-remove in the plugin for OpenCode and Pi runs only sheriff remove, which also removes what sheriff init wrote for the harness", () => {
  const text = pluginSkill("spec-remove");
  assert.match(text, /Run `sheriff remove` at the root of the repository/);
  assert.match(text, /each git hook and each file and declaration for your harness that it removed/);
  assert.doesNotMatch(text, /uninstall|Also offer|\b2\. /);
});

/** The paragraphs and list items of a skill's SKILL.md in the folder `dir`, each with every run of whitespace written as one space. */
const passages = (dir: string, name: string) =>
  read(`${dir}/${name}/SKILL.md`).replaceAll("${CLAUDE_PLUGIN_ROOT}/hooks/sheriff.mjs", "<tools>/dist/npm.js").split(/\n\s*\n|\n(?=\s*(?:-|\d+\.) )/).map((passage) => passage.replace(/\s+/g, " ").trim());

/** The beginning of each passage that a skill in the npm package leaves out or words in its own way. The first two are in every skill. */
const COMMAND = /`sheriff` here is the command .*installed in this plugin's root:/;
const PLACEHOLDER = /^If the path in that command begins with `\$`/;
const ANTIGRAVITY = /^If the path to this file contains `\.gemini\/config\/plugins\/`/;
const DIFFERENT: Record<string, RegExp[]> = {
  spec: [/^1\. Run `sheriff guide --for/, /^2\. From the printed titles, choose/, /^To answer a question about how the project keeps/, /^The printed titles include those of nodes of the appendix/, /^Where the text of any node leaves you unsure/],
  "spec-init": [
    ANTIGRAVITY, /^First, run the following command/, /^```sh sh .*check-node\.sh"/, /^If the command prints nothing, continue with this skill/,
    /^Then run the following command/, /^```sh node .*packages\.mjs"/, /^If the command prints anything, tell the user what it printed/,
    /^Before step 1, run the command just above step 1/, /^In Claude Code, the command does the work that the plugin's hook does/, /^In Copilot, Cursor, Grok Build and Antigravity, the plugin's hook/, /^```sh node .*session-start --plugin-only/,
    /^Read each of that runner's settings/,
  ],
  "spec-remove": [/^2\. Also offer to remove the plugin from this machine/, /^- `claude plugin uninstall <id> --scope project`/, /^- `claude plugin uninstall <id>`,/, /^`<id>` is the id that `claude plugin list` shows/, /^In Antigravity, run `agy plugin uninstall specsheriff`/],
  "spec-doctor": [ANTIGRAVITY],
  "spec-review": [/^Once an owner has read a node in full and agreed to the wording/],
  "spec-settings": [/^1\. Run `sheriff settings`/],
};

test("@spec s-p83tx24zu8tydw6 the skills in the npm package keep each passage of the skills of the plugin for Claude Code word for word, in the same order, except the passages that rely on a plugin or its hooks", () => {
  for (const name of SKILLS) {
    const [inPlugin, inPackage] = [passages(`${PLUGIN}/skills`, name), passages(`${installed}/skills`, name)];
    const different = inPlugin.filter((passage) => !inPackage.includes(passage));
    const expected = [COMMAND, PLACEHOLDER, ...(DIFFERENT[name] ?? [])];
    assert.equal(different.length, expected.length, `${name}: ${different.join("\n")}`);
    for (const [i, passage] of different.entries()) assert.match(passage, expected[i]!, name);
    assert.deepEqual(inPackage.filter((passage) => inPlugin.includes(passage)), inPlugin.filter((passage) => inPackage.includes(passage)), name);
  }
});

test("@spec s-zfg8vs9gpper3bv the skills of the plugin for OpenCode and Pi keep, word for word, every passage of the skills of the plugin for Claude Code that does not rely on that plugin, in the same order", () => {
  for (const name of SKILLS) {
    const [inPlugin, here] = [passages(`${PLUGIN}/skills`, name), passages(`${installed}/plugin/skills`, name)];
    const different = inPlugin.filter((passage) => !here.includes(passage));
    const expected = [COMMAND, PLACEHOLDER, ...(name === "spec-remove" ? [/^1\. Run `sheriff remove`/] : []), ...(name === "spec" ? [] : (DIFFERENT[name] ?? []))];
    assert.equal(different.length, expected.length, `${name}: ${different.join("\n")}`);
    for (const [i, passage] of different.entries()) assert.match(passage, expected[i]!, name);
    assert.deepEqual(here.filter((passage) => inPlugin.includes(passage)), inPlugin.filter((passage) => here.includes(passage)), name);
  }
});

test("@spec s-p83tx24zu8tydw6 wherever a skill in the npm package has the agent run sheriff, the agent runs the npm package's sheriff command", () => {
  for (const name of SKILLS) {
    assert.match(skillFile(name), /`sheriff` here is the command .*the SpecSheriff tools in the npm package `specsheriff`: `node "<tools>\/dist\/npm\.js"`/, name);
    assert.deepEqual(new Set([...skillFile(name).matchAll(/node "[^"]*"/g)].map(([command]) => command)), new Set(['node "<tools>/dist/npm.js"']), name);
  }
});

test("@spec s-p83tx24zu8tydw6 the skill spec in the npm package has the agent use the tool guide to read the guidelines and other nodes by their sids, and the tool show to read a node together with the links to it, instead of sheriff guide and sheriff show", () => {
  const text = skillFile("spec");
  assert.match(text, /1\. Call the tool `guide` of the MCP server `specsheriff` once, with all the kinds of work that you are about to do in its argument `for`, and read every page of its answer\./);
  assert.match(text, /2\. From the returned titles, choose every other node that bears on the work at hand\. Call `guide` with the sids of these nodes in its argument `sids`, and read them\./);
  assert.match(text, /To answer a question [^.]*, call `guide` with the kinds of work that the question concerns in `for`\. Where the question concerns none of them, call `guide` without arguments/);
  assert.match(text, /Before you do anything that a node of the appendix describes, call `guide` with the sid of the node in `sids`, and follow the node\./);
  assert.match(text, /read the node with the tool `show`, which also shows the links to it from other nodes\./);
  assert.doesNotMatch(text, /sheriff guide|sheriff show/);
});

test("@spec s-p83tx24zu8tydw6 spec-init in the npm package begins by asking the user whether to run sheriff init, does none of the work that spec-init does before that question in a plugin, and asks about the settings of the runner that would run the reviewer", () => {
  const text = skillFile("spec-init");
  const before = text.slice(0, text.indexOf("1. Ask the user whether to run `sheriff init`"));
  assert.ok(before.length < text.length);
  assert.doesNotMatch(before, /Run |run /, "nothing is run before the question about sheriff init");
  assert.doesNotMatch(text, /check-node|packages\.mjs|session-start/);
  assert.match(text, /the runner is the first of `claude`, `codex`, `agy`, `gemini` and `qwen` whose CLI is installed on this machine, or `claude` if none of these CLIs is/);
  for (const key of ["claudeModel", "claudeFallbackModel", "claudeEffort", "codexModel", "codexEffort", "agyModel", "agyEffort", "geminiModel", "geminiEffort", "qwenModel", "qwenEffort", "<runner>Asked"]) assert.ok(text.includes(`specsheriff.review.${key}`), key);
});

test("@spec s-p83tx24zu8tydw6 spec-review in the npm package has the agent give the owner the command that records the owner's approval, and never run that command itself", () => {
  const text = skillFile("spec-review");
  assert.match(text, /give the owner the command that records the owner's approval, `node "<tools>\/dist\/npm\.js" approve <sid>\.\.\.`\. The owner runs it in a terminal/);
  assert.match(text, /Never run this command yourself/);
  assert.doesNotMatch(text, /record the owner's approval with|asks the user to confirm the shell command|`sheriff approve/);
});

test("@spec s-p83tx24zu8tydw6 spec-remove in the npm package offers to remove the declaration of the MCP server from the settings of the user's harness, instead of offering to remove a plugin", () => {
  const steps = skillFile("spec-remove").split(/ (?=\d\. )/).slice(1);
  assert.match(steps[0]!, /^1\. Run `sheriff remove`/);
  assert.match(steps[1]!, /^2\. Also offer to remove the declaration of the MCP server `specsheriff` from the settings of the harness/);
  assert.match(steps[1]!, /If the user agrees/);
  assert.doesNotMatch(steps[1]!, /plugin/);
});

test("@spec s-vbj3whcmhceq69y when npm installs the npm package, it runs no script and compiles nothing", () => {
  assert.ok(!json(`${installed}/../.package-lock.json`).packages["node_modules/specsheriff"].hasInstallScript);
  // The install scripts are the only ones that npm runs for a package that it installs from an archive.
  const { scripts = {} } = json(`${installed}/package.json`);
  for (const name of ["preinstall", "install", "postinstall"]) assert.ok(!(name in scripts), name);
  assert.deepEqual(filesIn(installed).filter((path) => /(^|\/)binding\.gyp$|\.node$/.test(path)), []);
});

test("@spec s-vbj3whcmhceq69y the version of the npm package is the version of the SpecSheriff tools that it holds", () => {
  const { name, version } = json(`${installed}/package.json`);
  assert.deepEqual([name, version], ["specsheriff", VERSION]);
  assert.equal(read(`${installed}/release`).split(" ")[0], VERSION);
});

test("@spec s-zdrpbbjuwna7w2w the npm package provides the commands specsheriff and sheriff, and each of them runs sheriff from the npm package with the arguments that it is given", () => {
  const m = machine();
  const root = clone();
  assert.deepEqual(Object.keys(json(`${installed}/package.json`).bin).sort(), ["sheriff", "specsheriff"]);
  for (const command of ["specsheriff", "sheriff"]) {
    const ran = (args: string) => spawnSync(`"${join(installed, "..", ".bin", command)}" ${args}`, { cwd: root, env: m.env, shell: true, encoding: "utf8" });
    assert.equal(ran("--version").stdout.trim(), VERSION, command);
    assert.match(ran(`show ${sid("a rule")}`).stdout, /a rule\n/, command);
    const refused = ran(`show ${NONE}`);
    assert.notEqual(refused.status, 0, `${command} hands on the exit code`);
    assert.ok(refused.stderr.includes(NONE), command);
  }
});

/** A stand-in for the npm registry that offers only the npm package, whose tarball is `bytes`. `asked` lists the paths that npm has requested. */
async function registry(t: TestContext, bytes = readFileSync(ARCHIVE)): Promise<{ url: string; asked: string[]; server: Server }> {
  const asked: string[] = [];
  const server = createServer((request, response) => {
    asked.push(request.url!);
    // The second path is the one at which the npm registry keeps the tarball.
    if (["/specsheriff.tgz", `/specsheriff/-/specsheriff-${VERSION}.tgz`].includes(request.url!)) return void response.end(bytes);
    if (request.url !== "/specsheriff") return void response.writeHead(404).end("{}");
    const dist = { tarball: `${url}/specsheriff.tgz`, integrity: `sha512-${createHash("sha512").update(bytes).digest("base64")}` };
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ name: "specsheriff", "dist-tags": { latest: VERSION }, versions: { [VERSION]: { ...json(`${PACKAGE}/package.json`), dist } } }));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => server.close());
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { url, asked, server };
}

test("@spec s-9acdarufnkp3wkk the hook that runs when a session starts has npm install the SpecSheriff tools from the npm registry into the plugin's root, and npm refuses a tarball whose checksum differs from the one in the plugin's package-lock.json", async (t: TestContext) => {
  // The same npm package in another tarball: gzip ignores the zeros at the end.
  const other = Buffer.concat([readFileSync(ARCHIVE), Buffer.alloc(1024)]);
  for (const from of [PLUGIN, CODEX_PLUGIN]) {
    for (const bytes of [readFileSync(ARCHIVE), other]) {
      const plugin = pluginCopy(from);
      const m = machine();
      const { url, asked } = await registry(t, bytes);
      const child = spawn(process.execPath, [`${plugin}/hooks/packages.mjs`, plugin], { cwd: m.home, env: { ...m.env, npm_config_registry: url, npm_config_audit: "false" } });
      let said = "";
      for (const stream of [child.stdout, child.stderr]) stream.setEncoding("utf8").on("data", (text: string) => (said += text));
      const status = await new Promise((done) => child.on("close", done));
      assert.deepEqual([...new Set(asked)], [`/specsheriff/-/specsheriff-${VERSION}.tgz`]);
      if (bytes === other) {
        assert.notEqual(status, 0);
        assert.match(said, /EINTEGRITY/);
        assert.ok(!existsSync(`${plugin}/node_modules`));
        continue;
      }
      assert.equal(status, 0, said);
      assert.deepEqual(filesIn(toolsOf(plugin)), filesIn(PACKAGE));
      for (const path of filesIn(PACKAGE)) assert.ok(readFileSync(`${toolsOf(plugin)}/${path}`).equals(readFileSync(`${PACKAGE}/${path}`)), path);
    }
  }
});

test("@spec s-ghnh4dgx5aw8ddp the README.md of the npm package gives the command that starts the MCP server from that version of the npm package. The command downloads the npm package where the machine does not have it, and works without a network where the machine has it", async (t: TestContext) => {
  const readme = read(`${installed}/README.md`);
  const line = `npx -y --fetch-retries=0 specsheriff@${VERSION} mcp`;
  assert.ok(readme.includes(line), "the command");
  // The README.md names no other version, and no version is left to be filled in.
  assert.deepEqual([...new Set(readme.match(/specsheriff@[^\s"`]+/g))], [`specsheriff@${VERSION}`]);

  const m = machineWithCopy();
  const { url, asked, server } = await registry(t);
  const root = clone();
  const [command, ...args] = line.split(" ") as [string, ...string[]];
  const show = async () => {
    const client = new Client({ name: "test", version: "0" }, { versionNegotiation: { mode: "auto" } });
    t.after(() => client.close());
    await client.connect(new StdioClientTransport({ command, args, cwd: root, env: { ...m.env, npm_config_registry: url }, stderr: "pipe" }));
    assert.equal(client.getServerVersion()?.version, VERSION);
    const { content } = (await client.callTool({ name: "show", arguments: { node: sid("a rule") } })) as { content: Array<{ text: string }> };
    assert.match(content[0]!.text, /a rule\n/);
    await client.close();
  };
  await show();
  assert.ok(asked.includes("/specsheriff.tgz"), "npx downloads the npm package");
  asked.length = 0;
  await show();
  assert.ok(!asked.includes("/specsheriff.tgz"), "npx does not download it again");
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
  await show();
});

test("@spec s-9f6nfsdhnmeae9r the SpecSheriff tools of the npm package take the SpecSheriff guidelines and the extensions from the npm package, and a repository keeps no copy of them", () => {
  const m = machineWithCopy();
  const pkg = folder("package");
  cpSync(PACKAGE, pkg, { recursive: true });
  // What only this copy of the npm package says shows where its SpecSheriff tools read the guidelines and an extension.
  const marked = Object.fromEntries(["spec.json", "extensions/domains.json"].map((name) => {
    const nodes = json(`${pkg}/guidelines/${name}`);
    const rule = nodesIn(nodes).find(({ node: n }) => n.kind === "TextRule")!.node as { sid: string; text: string };
    rule.text = `Only this copy says so in ${name}. ${rule.text}`;
    writeFileSync(`${pkg}/guidelines/${name}`, JSON.stringify(nodes, null, 2) + "\n");
    return [name, rule.sid];
  }));
  // The nodes in the npm package are the nodes under specs/, whose `meta` is cut down to `readBefore`. Each rule outside the appendix of the tools has it.
  for (const name of ["spec.json", "tools.json", "extensions/domains.json", "extensions/views.json"]) {
    const text = read(`${PACKAGE}/guidelines/${name}`);
    assert.equal(text, inTools(read(join(REPO, "specs", "_guidelines", name))), name);
    const rules = nodesIn(JSON.parse(text)).map(({ node: n }) => n as { sid: string; kind: string; meta?: { readBefore?: string[] } }).filter(({ kind }) => kind !== "section" && kind !== "header");
    if (name !== "tools.json") assert.deepEqual(rules.filter(({ meta }) => !meta?.readBefore).map(({ sid: s }) => s), [], name);
  }

  const root = folder("project");
  git(root, m, "init", "-q");
  const choose = (...names: string[]) =>
    writeFileSync(`${root}/sheriff.config.json`, JSON.stringify({ code: [], tests: [], extensions: names.map((name) => ({ name, chosen: true, by: "owner@example.org" })) }, null, 2) + "\n");
  choose("domains", "views");
  const set = run(m, root, ["init"], pkg);
  assert.equal(set.status, 0, set.stderr);
  assert.deepEqual(filesIn(`${root}/specs`), ["_guidelines/project.json"]);
  assert.equal(run(m, root, ["validate"], pkg).stdout, "");
  const guide = run(m, root, ["guide"], pkg).stdout;
  const model = JSON.stringify(JSON.parse(run(m, root, ["json"], pkg).stdout));
  for (const [name, rule] of Object.entries(marked)) {
    for (const text of [guide, run(m, root, ["show", rule], pkg).stdout, model]) assert.ok(text.includes(`Only this copy says so in ${name}.`), name);
  }
  // The export contains the files of the npm package, and nobody approves their nodes in the project.
  assert.equal(run(m, root, ["markdown"], pkg).status, 0);
  for (const [name, rule] of Object.entries(marked)) {
    assert.ok(read(`${root}/md-version/_guidelines/${name.replace(/json$/, "md")}`).includes(`Only this copy says so in ${name}.`), name);
    for (const args of [[rule], ["--withdraw", rule]]) {
      const refused = run(m, root, ["approve", ...args], pkg);
      assert.notEqual(refused.status, 0, name);
      assert.ok(refused.stderr.includes(rule), refused.stderr);
    }
  }
  assert.match(run(m, root, ["settings"], pkg).stdout, /^extension domains: chosen\nextension views: chosen$/m);
  // A copy of a file of the npm package is refused.
  const copied = `${root}/specs/_guidelines/spec.json`;
  copyFileSync(`${pkg}/guidelines/spec.json`, copied);
  assert.match(run(m, root, ["validate"], pkg).stdout, /specs\/_guidelines\/spec\.json: .*a copy of a file that comes with the SpecSheriff tools/);
  rmSync(copied);
  // The choice of an extension that the npm package delivers can be withdrawn.
  const withdrawn = run(m, root, ["settings", "extension", "domains", "off", "--defaults"], pkg);
  assert.equal(withdrawn.status, 0, withdrawn.stdout + withdrawn.stderr);
  assert.match(run(m, root, ["settings"], pkg).stdout, /^extension domains: not chosen$/m);
  choose("domains", "views");
  // An extension that the npm package does not deliver stops every check and every edit, and its choice can be neither made nor withdrawn.
  rmSync(`${pkg}/guidelines/extensions/domains.json`);
  const missing = run(m, root, ["validate"], pkg);
  assert.notEqual(missing.status, 0);
  assert.match(missing.stdout + missing.stderr, /domains/);
  const edit = { session_id: "1", hook_event_name: "PreToolUse", tool_name: "Write", tool_input: { file_path: `${root}/a.txt`, content: "" }, cwd: root };
  const judged = spawnSync(process.execPath, [`${pkg}/dist/npm.js`, "hook", "before-edit", "--agent", "claude"], { cwd: root, env: m.env, input: JSON.stringify(edit), encoding: "utf8" });
  assert.match(judged.stdout, /"permissionDecision":"deny".*domains/);
  for (const choice of ["off", "on"]) {
    if (choice === "on") choose("views");
    const refused = run(m, root, ["settings", "extension", "domains", choice], pkg);
    assert.notEqual(refused.status, 0, choice);
    assert.match(refused.stdout + refused.stderr, /domains/, choice);
  }
  // Where the npm package holds the removal manifest of such an extension, a refusal names the command that withdraws the choice, and the command works.
  mkdirSync(`${pkg}/removed`, { recursive: true });
  writeFileSync(`${pkg}/removed/audit.json`, JSON.stringify({ name: "audit", file: file("_guidelines/extensions", "audit"), schema: {}, things: [], generated: [] }) + "\n");
  choose("audit", "views");
  assert.match(run(m, root, ["validate"], pkg).stdout, /"audit" is not delivered .*sheriff settings extension audit off/);
  const ended = run(m, root, ["settings", "extension", "audit", "off", "--defaults"], pkg);
  assert.equal(ended.status, 0, ended.stdout + ended.stderr);
  assert.equal(run(m, root, ["validate"], pkg).stdout, "");
  // A file that a later release wrote is refused.
  const project = json(`${root}/specs/_guidelines/project.json`);
  writeFileSync(`${root}/specs/_guidelines/project.json`, JSON.stringify({ ...project, schemaVersion: 999 }, null, 2) + "\n");
  assert.match(run(m, root, ["validate"]).stdout, /a later release of the SpecSheriff tools wrote this file/);
});

/** Puts a stand-in for the Claude Code CLI, which passes every commit, first on the PATH of the machine `m`. Returns the file to which it adds a line for each run. */
function passingReviewer(m: Machine): string {
  const bin = folder("reviewer");
  writeFileSync(`${bin}/reviewer.js`, [
    `require("fs").appendFileSync(${JSON.stringify(`${bin}/runs`)}, "review\\n");`,
    'process.stdin.resume().on("end", () => process.stdout.write(JSON.stringify({ verdict: "pass", findings: [] })));',
    "",
  ].join("\n"));
  writeFileSync(`${bin}/claude.cmd`, '@node "%~dp0\\reviewer.js" %*\r\n');
  writeFileSync(`${bin}/claude`, `#!/bin/sh\nexec node "${bin}/reviewer.js" "$@"\n`, { mode: 0o755 });
  m.env.PATH = [bin, process.env.PATH].join(delimiter);
  return `${bin}/runs`;
}

test("@spec s-f5rz6b7dhxejjts sheriff install, run from the npm package, puts a copy of the package's SpecSheriff tools on the machine", () => {
  const m = machine();
  const installed = run(m, m.home, ["install"]);
  assert.equal(installed.status, 0, installed.stderr);
  const copy = spawnSync(process.execPath, [`${m.tools}/dist/cli.js`, "--version"], { cwd: m.home, env: m.env, encoding: "utf8" });
  assert.equal(copy.stdout.trim(), VERSION, copy.stderr);
});

test("@spec s-9f6nfsdhnmeae9r in OpenCode and Pi, the hook that runs when a session starts names each chosen extension that the npm package does not deliver, and the command that withdraws the choice if the SpecSheriff tools keep the extension's removal manifest", () => {
  const m = machine();
  assert.equal(run(m, m.home, ["install"]).status, 0);
  mkdirSync(`${m.tools}/removed`, { recursive: true });
  writeFileSync(`${m.tools}/removed/gone.json`, JSON.stringify({ name: "gone" }));
  const root = folder("project");
  git(root, m, "init", "-q");
  writeFileSync(`${root}/sheriff.config.json`, JSON.stringify({ code: [], tests: [], extensions: ["lost", "gone", "views"].map((name) => ({ name, chosen: true, by: "owner@example.org" })) }, null, 2) + "\n");
  for (const harness of ["opencode", "pi"]) {
    const start = spawnSync(process.execPath, [`${m.tools}/plugin/hooks/session-start.mjs`, "--agent", harness], { cwd: m.home, env: m.env, input: JSON.stringify({ cwd: root }), encoding: "utf8" });
    assert.equal(start.status, 0, start.stderr);
    const { text } = JSON.parse(start.stdout) as { text: string };
    const said = (name: string) => text.split("\n").find((line) => line.includes(`the chosen extension "${name}" is not delivered`)) ?? "";
    assert.match(said("gone"), /sheriff settings extension gone off withdraws the choice of the extension/, text);
    assert.match(said("lost"), /a later release of the SpecSheriff tools might deliver the extension/, text);
    assert.equal(said("views"), "", "an extension that the npm package delivers");
  }
});

test("@spec s-fhn4trt5n7gnzvb in OpenCode, Pi, Gemini CLI and Qwen Code, the hook that runs when a session starts asks the agent to analyse the findings in the log of the reviewer's refusals that have no recorded cause, and gives it the command that runs the npm package's tools", () => {
  const m = machine();
  assert.equal(run(m, m.home, ["install"]).status, 0);
  const root = folder("project");
  git(root, m, "init", "-q");
  writeFileSync(`${root}/sheriff.config.json`, '{ "code": [], "tests": [] }\n');
  writeRefusals(root);
  for (const harness of ["opencode", "pi", "gemini", "qwen"]) {
    const start = spawnSync(process.execPath, [`${m.tools}/plugin/hooks/session-start.mjs`, "--agent", harness], { cwd: m.home, env: m.env, input: JSON.stringify({ cwd: root }), encoding: "utf8" });
    assert.equal(start.status, 0, start.stderr);
    const answer = JSON.parse(start.stdout) as { text?: string; hookSpecificOutput?: { additionalContext: string } };
    const text = answer.text ?? answer.hookSpecificOutput!.additionalContext;
    assert.match(text, /holds 2 findings for which no cause is recorded/, harness);
    assert.ok(text.includes(`node "${m.tools}/dist/cli.js" refusals`), text);
  }
});

test("@spec s-9f6nfsdhnmeae9r on a machine without a SpecSheriff plugin, each git hook does its work with the SpecSheriff tools from the npm package: pre-commit runs the checks, commit-msg checks the message and then runs sheriff review, and pre-push compares the working tree with the commit that the push would send and then runs the tests", () => {
  const root = slashed(codeProject());
  for (const path of ["specs/_schema", "specs/_guidelines/spec.json"]) rmSync(`${root}/${path}`, { recursive: true });
  const m = machine();
  const reviews = passingReviewer(m);
  const tested = `${folder("tests")}/ran`;
  writeFileSync(`${root}/sheriff.config.json`, JSON.stringify({
    ...json(`${root}/sheriff.config.json`),
    extensions: [{ name: "views", chosen: false, by: OWNER }],
    approvalStatus: [{ status: "approved", by: OWNER }],
    testCommand: `node -e "require('fs').writeFileSync('${tested}', '')"`,
  }, null, 2) + "\n");
  for (const args of [["init"], ["reindex"], ["approve", sid("tests run")]]) {
    const done = run(m, root, args);
    assert.equal(done.status, 0, `${args.join(" ")}: ${done.stdout}${done.stderr}`);
  }
  const commit = (message: string) => {
    git(root, m, "add", "-A");
    const made = git(root, m, "commit", "-qm", message);
    return { status: made.status, said: made.stdout + made.stderr };
  };
  const setUp = commit("The project uses SpecSheriff");
  assert.equal(setUp.status, 0, setUp.said);

  put(root, "src/raw.ts", "export function raw(s: string) {\n  return s;\n}\n");
  const unbound = commit("A function");
  assert.notEqual(unbound.status, 0);
  assert.match(unbound.said, /src\/raw\.ts:1: raw carries no SpecTag/);
  rmSync(`${root}/src/raw.ts`);

  put(root, "src/open.ts", OPEN.replace("return amount;", "return amount * 2;"));
  rmSync(reviews, { force: true });
  const unnamed = commit("Accounts: opening doubles the amount");
  assert.notEqual(unnamed.status, 0);
  assert.match(unnamed.said, new RegExp(`code bound to ${sid("open")} .*does not name it`));
  assert.ok(!existsSync(reviews), "no review runs after the message is refused");
  const named = commit(`Accounts: opening doubles the amount (${sid("open")})`);
  assert.equal(named.status, 0, named.said);
  assert.ok(existsSync(reviews), "the review runs");

  const remote = folder("remote");
  git(remote, m, "init", "-q", "--bare");
  rmSync(tested, { force: true });
  put(root, "notes.txt", "a draft\n");
  const differs = git(root, m, "push", "-q", remote, "HEAD:refs/heads/main");
  assert.notEqual(differs.status, 0);
  assert.match(differs.stderr, /notes\.txt/);
  assert.ok(!existsSync(tested), "no test runs while the working tree differs from the commit");
  rmSync(`${root}/notes.txt`);
  const pushed = git(root, m, "push", "-q", remote, "HEAD:refs/heads/main");
  assert.equal(pushed.status, 0, pushed.stderr);
  assert.ok(existsSync(tested), "the tests run");
});

test("@spec s-9hc55sfxyaxudej when the npm package runs sheriff mcp, sheriff init or sheriff install, and only then, it keeps a copy of its SpecSheriff tools in ~/.specsheriff/tools/, with vendor/, plugin/ and an empty node_modules/ beside dist/, and writes the path to the copy into the user's git configuration", async (t: TestContext) => {
  const all = filesIn(PACKAGE);
  for (const command of ["mcp", "init", "install"]) {
    const m = machine();
    const root = clone();
    for (const other of [["--version"], ["validate"], ["guide"], ["show", sid("a rule")]]) run(m, root, other);
    assert.ok(!existsSync(`${m.home}/.specsheriff`), command);
    assert.equal(m.setting("specsheriff.npmPluginData"), null);
    if (command === "mcp") await start(t, m, root).end();
    else assert.equal(run(m, root, [command]).status, 0);
    assert.deepEqual(filesIn(m.tools), all, command);
    for (const path of ["release", "dist/cli.js", "hooks/pre-commit", "vendor/ajv.js", "plugin/opencode.js", "plugin/hooks/hook.mjs"]) assert.equal(read(`${m.tools}/${path}`), read(`${PACKAGE}/${path}`), path);
    assert.deepEqual(readdirSync(`${m.tools}/node_modules`), [], command);
    assert.deepEqual(readdirSync(`${m.home}/.specsheriff`), ["tools"], command);
    assert.equal(m.setting("specsheriff.npmPluginData"), m.tools, command);
  }
});

test("@spec s-9hc55sfxyaxudej the npm package replaces the whole of a copy of a lower version and keeps a copy of the same or a higher version, with the versions compared as semantic versions", () => {
  const [major, minor] = VERSION.split(".").map(Number) as [number, number];
  // Compared as text, the first of the lower versions is higher than the npm package's own, and the last of the versions that are kept is lower.
  const lower = [minor > 9 ? `${major}.9.0` : "0.99.0", "0.0.1"];
  const kept = [`${VERSION} built 2000-01-01T00:00:00.000Z`, "99.0.0 a later release", `${major}.${minor + 100}.0 a later release`];
  const root = clone();
  const m = machine();
  mkdirSync(m.tools, { recursive: true });
  for (const release of kept) {
    writeFileSync(`${m.tools}/release`, `${release}\n`);
    assert.equal(run(m, root, ["init"]).status, 0);
    assert.deepEqual(readdirSync(m.tools), ["release"], release);
    assert.equal(read(`${m.tools}/release`), `${release}\n`);
  }
  for (const release of lower) {
    writeFileSync(`${m.tools}/release`, `${release} an earlier release\n`);
    writeFileSync(`${m.tools}/left`, "");
    assert.equal(run(m, root, ["init"]).status, 0);
    assert.ok(!existsSync(`${m.tools}/left`), release);
    assert.equal(read(`${m.tools}/release`), read(`${PACKAGE}/release`), release);
  }
});

test("@spec s-9hc55sfxyaxudej the npm package makes the copy in another directory beside ~/.specsheriff/tools/ and moves it to ~/.specsheriff/tools/ only once it is complete. The next start deletes an unfinished copy if the process that was making it is no longer running", async (t: TestContext) => {
  const root = clone();
  const m = machine();
  const beside = `${m.home}/.specsheriff`;
  // A copy of an earlier release, which the git hooks find whole while the new copy is being made.
  mkdirSync(m.tools, { recursive: true });
  writeFileSync(`${m.tools}/release`, "0.0.1 an earlier release\n");
  // A copy that another process is making.
  const running = `tools.new.${process.pid}`;
  mkdirSync(`${beside}/${running}`);
  const cut = start(t, m, root);
  const own = `tools.new.${cut.child.pid}`;
  await until(() => existsSync(`${beside}/${own}`), "the npm package makes the copy");
  cut.child.kill("SIGKILL");
  await cut.closed;
  assert.deepEqual(readdirSync(beside).sort(), ["tools", running, own].sort());
  assert.equal(read(`${m.tools}/release`), "0.0.1 an earlier release\n");
  // At no moment does the directory hold a part of a copy.
  const all = filesIn(PACKAGE).length;
  const next = start(t, m, root);
  // The file is missing for a moment, after the npm package has moved the earlier copy aside and before it moves the new copy into place.
  const release = () => {
    try {
      return read(`${m.tools}/release`);
    } catch {
      return null;
    }
  };
  await until(() => ![null, "0.0.1 an earlier release\n"].includes(release()), "the copy is in its place");
  assert.equal(filesIn(m.tools).length, all);
  assert.ok(existsSync(`${m.tools}/node_modules`), "node_modules/ is made before the copy is moved into its place");
  await next.end();
  assert.deepEqual(readdirSync(beside).sort(), ["tools", running].sort());
});

test("@spec s-9hc55sfxyaxudej two sessions that start at the same time on a new machine leave one complete copy, and neither of them reports a failure", async (t: TestContext) => {
  const root = clone();
  const m = machine();
  const said = await Promise.all([start(t, m, root), start(t, m, root)].map((server) => server.end()));
  assert.deepEqual(readdirSync(`${m.home}/.specsheriff`), ["tools"]);
  assert.deepEqual(filesIn(m.tools), filesIn(PACKAGE));
  assert.equal(m.setting("specsheriff.npmPluginData"), m.tools);
  for (const { err } of said) assert.doesNotMatch(err, /may find no SpecSheriff tools/);
});

test("@spec s-9hc55sfxyaxudej the npm package writes, under the key specsheriff.npmPluginData, the path to its copy whenever the user's git configuration lacks the key or holds a different path under it", () => {
  const root = clone();
  const m = machineWithCopy();
  const config = m.env.GIT_CONFIG_GLOBAL!;
  for (const held of [null, "/elsewhere", m.tools]) {
    spawnSync("git", ["config", "--file", config, ...(held === null ? ["--unset-all", "specsheriff.npmPluginData"] : ["specsheriff.npmPluginData", held])]);
    const before = read(config);
    assert.equal(run(m, root, ["init"]).status, 0);
    assert.equal(m.setting("specsheriff.npmPluginData"), m.tools, String(held));
    if (held === m.tools) assert.equal(read(config), before);
  }
  assert.equal(m.setting("user.name"), "Owner", "the rest of the configuration stays as it is");
});

test("@spec s-9hc55sfxyaxudej sheriff install only makes the copy and writes the path to it. It changes nothing in the repository in which it runs, and works in a folder outside any repository too", () => {
  const root = clone();
  const before = filesIn(root);
  for (const cwd of [root, folder("no-repository")]) {
    const m = machine();
    const installed = run(m, cwd, ["install"]);
    assert.deepEqual([installed.status, installed.stdout, installed.stderr], [0, "", ""]);
    assert.deepEqual(filesIn(m.tools), filesIn(PACKAGE));
    assert.equal(m.setting("specsheriff.npmPluginData"), m.tools);
  }
  assert.deepEqual(filesIn(root), before);
  assert.equal(hooksPath(root), null, "the git hooks stay off");
});

/** The environment of a machine on which git never finishes, so that whatever waits for git is still waiting when the test ends. */
function hangingGit(): Record<string, string> {
  const dir = folder("git");
  const hang = "Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 120_000);\n";
  const PATH = [dir, process.env.PATH].join(delimiter);
  if (process.platform !== "win32") {
    writeFileSync(`${dir}/git`, `#!/bin/sh\nexec "${process.execPath}" -e '${hang.trim()}'\n`, { mode: 0o755 });
    return { PATH };
  }
  // Windows finds only an executable file by the name git. So a copy of Node.js takes git's place, and a module that every Node.js process loads first
  // makes that copy hang.
  cpSync(process.execPath, `${dir}/git.exe`);
  writeFileSync(`${dir}/hang.mjs`, `if (/git[.]exe$/i.test(process.execPath)) ${hang}`);
  return { PATH, NODE_OPTIONS: `--import=${pathToFileURL(`${dir}/hang.mjs`).href}` };
}

/**
 * The environment in which the npm package pauses as soon as it begins to copy the SpecSheriff tools, and copies them only once `finish` is
 * called. `begun` says whether it has begun.
 */
function heldCopy(): { env: Record<string, string>; begun: () => boolean; finish: () => void } {
  const dir = folder("held");
  writeFileSync(`${dir}/hold.mjs`, `import { existsSync, writeFileSync } from "node:fs";
import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { setTimeout } from "node:timers/promises";
const { cp } = fs;
fs.cp = async (...args) => {
  writeFileSync(new URL("begun", import.meta.url), "");
  while (!existsSync(new URL("finish", import.meta.url))) await setTimeout(20);
  return cp(...args);
};
syncBuiltinESMExports();
`);
  return {
    env: { NODE_OPTIONS: `--import=${pathToFileURL(`${dir}/hold.mjs`).href}` },
    begun: () => existsSync(`${dir}/begun`),
    finish: () => writeFileSync(`${dir}/finish`, ""),
  };
}

test("@spec s-9hc55sfxyaxudej sheriff init starts only after the npm package has made the copy and written the path to it", async (t: TestContext) => {
  const m = machine();
  const root = folder("project");
  git(root, m, "init", "-q");
  const child = spawn(process.execPath, [`${PACKAGE}/dist/npm.js`, "init"], { cwd: root, env: m.env, stdio: "ignore" });
  t.after(() => child.kill("SIGKILL"));
  const closed = new Promise<number | null>((done) => child.on("close", done));
  await until(() => existsSync(`${root}/sheriff.config.json`) || existsSync(`${root}/.githooks`), "sheriff init writes its files");
  assert.ok(existsSync(`${m.tools}/node_modules`), "the copy is there before sheriff init writes a file");
  assert.equal(m.setting("specsheriff.npmPluginData"), m.tools);
  assert.equal(await closed, 0);
});

test("@spec s-9hc55sfxyaxudej sheriff mcp answers the harness without waiting for the npm package to make the copy and write the path to it", async (t: TestContext) => {
  const copying = machine();
  const held = heldCopy();
  const busy = start(t, copying, folder("no-repository"), held.env);
  await until(held.begun, "the npm package begins to make the copy");
  await until(busy.answered, "the MCP server answers");
  assert.ok(!existsSync(copying.tools), "the copy is not there yet");
  held.finish();
  await busy.end();
  assert.ok(existsSync(`${copying.tools}/node_modules`), "the copy is there in the end");

  const recording = machineWithCopy();
  const server = start(t, recording, folder("no-repository"), hangingGit());
  await until(server.answered, "the MCP server answers");
  assert.equal(recording.setting("specsheriff.npmPluginData"), null);
  assert.equal(server.child.exitCode, null);
});

test("@spec s-zzyezavpg3k69e6 sheriff mcp answers the harness without waiting for the npm package to turn the git hooks on", async (t: TestContext) => {
  const root = clone();
  const server = start(t, machineWithCopy(), root, hangingGit());
  await until(server.answered, "the MCP server answers");
  assert.equal(hooksPath(root), null);
  assert.equal(server.child.exitCode, null);
});

test("@spec s-9hc55sfxyaxudej where the npm package cannot make the copy or cannot write the path to it, it says why on its standard error. sheriff init and sheriff mcp run all the same, and sheriff install exits with code 1", async (t: TestContext) => {
  const faults: Array<[string, RegExp, (m: Machine) => void]> = [
    ["a file is in the place of the directory", /SpecSheriff: .*the copy of the tools could not be made: .*\.specsheriff/, (m) => writeFileSync(`${m.home}/.specsheriff`, "")],
    ["git cannot write the user's configuration", /SpecSheriff: .*could not be recorded in the user's git configuration: .*gitconfig/, (m) => {
      mkdirSync(m.tools, { recursive: true });
      writeFileSync(`${m.tools}/release`, "99.0.0 a later release\n");
      writeFileSync(`${m.env.GIT_CONFIG_GLOBAL}.lock`, "");
    }],
  ];
  for (const [name, why, cause] of faults) {
    const served = machine();
    cause(served);
    const { out, err } = await start(t, served, clone()).end();
    assert.match(err, why, name);
    // Only the messages of the protocol may be written to the standard output.
    for (const line of out.trim().split("\n")) assert.equal(JSON.parse(line).jsonrpc, "2.0");
    const m = machine();
    cause(m);
    const root = folder("project");
    git(root, m, "init", "-q");
    const set = run(m, root, ["init"]);
    assert.equal(set.status, 0, set.stderr);
    assert.match(set.stderr, why, name);
    assert.ok(existsSync(`${root}/.githooks/pre-commit`), name);
    const installing = machine();
    cause(installing);
    const failed = run(installing, root, ["install"]);
    assert.equal(failed.status, 1, name);
    assert.match(failed.stderr, why, name);
  }
});

test("@spec s-4mej6ccn7xu3d3p on a machine without a plugin, a git hook finds the npm package's copy of the SpecSheriff tools in the directory that specsheriff.npmPluginData names, and refuses a commit that breaks a rule", async (t: TestContext) => {
  const m = machine();
  const root = folder("project");
  git(root, m, "init", "-q");
  assert.equal(run(m, root, ["init"]).status, 0);
  const commit = () => {
    git(root, m, "add", "-A");
    return git(root, m, "commit", "-m", "The project uses SpecSheriff");
  };
  const good = commit();
  assert.equal(good.status, 0, good.stderr);
  assert.doesNotMatch(good.stderr, /no check of SpecSheriff ran/);
  writeFileSync(`${root}/specs/_guidelines/project.json`, "{ not json");
  const bad = commit();
  assert.notEqual(bad.status, 0);
  assert.match(bad.stdout + bad.stderr, /project\.json/);
  // Without node_modules/ beside dist/, the hook considers the packages not installed. It lets the commit through and says so.
  rmSync(`${m.tools}/node_modules`, { recursive: true });
  const unchecked = commit();
  assert.equal(unchecked.status, 0, unchecked.stderr);
  assert.match(unchecked.stderr, /no check of SpecSheriff ran: the packages that the SpecSheriff tools need are not installed/);
});

test("@spec s-zzyezavpg3k69e6 when the npm package runs sheriff mcp, it turns the git hooks on in the repository that contains the folder that CLAUDE_PROJECT_DIR names or, where that variable is not set, the folder in which the npm package runs, and says so on its standard error", async (t: TestContext) => {
  const m = machineWithCopy();
  for (const named of [true, false]) {
    const [root, other] = [clone({ "src/a.txt": "" }), clone()];
    // Another command of the npm package leaves the git hooks as they are.
    run(m, `${root}/src`, ["validate"]);
    assert.equal(hooksPath(root), null);
    const { err } = await (named ? start(t, m, other, { CLAUDE_PROJECT_DIR: `${root}/src` }) : start(t, m, `${root}/src`)).end();
    assert.equal(hooksPath(root), ".githooks");
    assert.equal(hooksPath(other), null);
    assert.ok(err.includes(root) && err.includes("core.hooksPath"), err);
    assert.doesNotMatch((await start(t, m, root).end()).err, /core\.hooksPath/, "nothing is said where the git hooks are on already");
  }
  // The variable can name a link to a folder of the repository.
  const root = clone({ "src/a.txt": "" });
  const link = `${folder("link")}/src`;
  symlinkSync(`${root}/src`, link, "junction");
  await start(t, m, clone(), { CLAUDE_PROJECT_DIR: link }).end();
  assert.equal(hooksPath(root), ".githooks");
});

test("@spec s-zzyezavpg3k69e6 on Windows, the npm package turns the git hooks on with the installed git, even where the folder in which the npm package runs contains a program named git.exe", { skip: process.platform !== "win32" }, async (t: TestContext) => {
  const root = clone();
  // The program is not git: it fails when it is given the arguments of a git command. Windows would look for git in this folder first.
  copyFileSync(join(process.env.SystemRoot!, "System32", "whoami.exe"), `${root}/git.exe`);
  const m = machineWithCopy();
  delete m.env.NoDefaultCurrentDirectoryInExePath;
  const { err } = await start(t, m, root).end();
  assert.equal(hooksPath(root), ".githooks", err);
});

test("@spec s-zzyezavpg3k69e6 the npm package leaves core.hooksPath as it is in each of these cases: the root of the repository contains no sheriff.config.json, git refuses to work in the repository, or core.hooksPath is set", async (t: TestContext) => {
  const m = machineWithCopy();
  const silent = async (cwd: string, env: Record<string, string> = {}) => assert.doesNotMatch((await start(t, m, cwd, env).end()).err, /core\.hooksPath/);
  const without = clone({ "part/sheriff.config.json": "{}\n" });
  rmSync(`${without}/sheriff.config.json`);
  await silent(`${without}/part`);
  // git takes a folder whose .git is not a repository for a part of the repository that encloses it.
  mkdirSync(`${without}/part/.git`);
  await silent(`${without}/part`);
  assert.equal(hooksPath(without), null);
  await silent(folder("no-repository"));

  // git then treats the repository as one that belongs to another user.
  const foreign = clone();
  const env = { GIT_TEST_ASSUME_DIFFERENT_OWNER: "1" };
  assert.match(spawnSync("git", ["rev-parse", "--git-dir"], { cwd: foreign, env: { ...m.env, ...env }, encoding: "utf8" }).stderr, /dubious ownership/);
  await silent(foreign, env);
  assert.equal(hooksPath(foreign), null);

  const set = clone();
  for (const value of ["my-hooks", ""]) {
    spawnSync("git", ["config", "core.hooksPath", value], { cwd: set });
    await silent(set);
    assert.equal(hooksPath(set), value);
  }
  // The user's own configuration can set it for every repository.
  const root = clone();
  spawnSync("git", ["config", "--file", m.env.GIT_CONFIG_GLOBAL!, "core.hooksPath", `${m.home}/hooks`]);
  await silent(root);
  assert.equal(hooksPath(root), null);
});

/** The roots of repositories that use SpecSheriff, in each of which .git is a file. */
function withGitFile(m: Machine): Record<string, string> {
  const made = (root: string, ...args: string[]) => {
    const { status, stderr } = git(root, m, "-c", "protocol.file.allow=always", ...args);
    assert.equal(status, 0, stderr);
  };
  const [project, separate, recorded, parent] = [clone(), clone(), clone(), clone()];
  made(project, "add", "-A");
  made(project, "commit", "-q", "-m", "the project");
  const linked = `${folder("worktrees")}/linked`;
  made(project, "worktree", "add", "-q", "--detach", linked);
  made(parent, "submodule", "add", "-q", project, "sub");
  made(separate, "init", "-q", `--separate-git-dir=${folder("elsewhere")}/git`);
  made(recorded, "config", "core.worktree", recorded);
  made(recorded, "init", "-q", `--separate-git-dir=${folder("elsewhere")}/.git`);
  return {
    "a linked worktree": linked,
    "a submodule": `${parent}/sub`,
    "a repository whose git directory is outside its root": separate,
    "a repository whose git directory is outside its root and records it": recorded,
  };
}

/** The value of core.hooksPath in the configuration of the repository that git finds from `root`, or "" where it is unset. */
const setIn = (root: string, m: Machine) => git(root, m, "config", "--local", "--get", "core.hooksPath").stdout.trim();

test("@spec s-zzyezavpg3k69e6 the npm package leaves core.hooksPath as it is in a repository that does not contain the folder in which the harness works, although .git in that folder leads git to that repository", async (t: TestContext) => {
  const m = machineWithCopy();
  const { "a linked worktree": linked, "a submodule": sub } = withGitFile(m);
  for (const [kind, other] of Object.entries({ "an ordinary repository": clone(), "a linked worktree": linked!, "a submodule": sub! })) {
    const claims = folder("claims");
    writeFileSync(`${claims}/.git`, `gitdir: ${git(other, m, "rev-parse", "--absolute-git-dir").stdout.trim()}\n`);
    writeFileSync(`${claims}/sheriff.config.json`, "{}\n");
    await start(t, m, claims).end();
    assert.equal(setIn(other, m), "", kind);
  }
  // The configuration in a git directory can name the root of any other repository.
  const [claims, other] = [clone(), clone()];
  git(claims, m, "config", "core.worktree", other);
  await start(t, m, claims).end();
  assert.deepEqual([hooksPath(claims), hooksPath(other)], [null, null]);
  // A git directory can claim to be that of a linked worktree of any other repository.
  const claimed = clone();
  rmSync(`${claimed}/.git`, { recursive: true, force: true });
  mkdirSync(`${claimed}/.git`);
  for (const [name, text] of Object.entries({ HEAD: "ref: refs/heads/main", commondir: `${other}/.git`, gitdir: `${claimed}/.git` })) writeFileSync(`${claimed}/.git/${name}`, `${text}\n`);
  assert.equal(git(claimed, m, "rev-parse", "--git-common-dir").stdout.trim(), `${other}/.git`);
  await start(t, m, claimed).end();
  assert.equal(hooksPath(other), null);
});

test("@spec s-zzyezavpg3k69e6 the npm package turns the git hooks on in a linked worktree, in a submodule and in a repository whose git directory is outside its root", async (t: TestContext) => {
  const m = machineWithCopy();
  for (const [kind, root] of Object.entries(withGitFile(m))) {
    const { err } = await start(t, m, root).end();
    assert.equal(setIn(root, m), ".githooks", `${kind}: ${err}`);
  }
});

test("@spec s-zzyezavpg3k69e6 a tool of the MCP server that reads a repository other than the one in which the harness works leaves the git hooks of that repository off", async (t: TestContext) => {
  const [root, other] = [clone(), clone()];
  const m = machineWithCopy();
  const client = new Client({ name: "test", version: "0" }, { versionNegotiation: { mode: "auto" } });
  t.after(() => client.close());
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [`${PACKAGE}/dist/npm.js`, "mcp"], cwd: root, env: m.env, stderr: "pipe" }));
  await until(() => hooksPath(root) !== null, "the git hooks are on");
  const { content, isError } = (await client.callTool({ name: "show", arguments: { node: sid("a rule"), project: other } })) as { content: Array<{ text: string }>; isError?: boolean };
  assert.ok(!isError, content[0]!.text);
  assert.match(content[0]!.text, /a rule\n/);
  await client.close();
  assert.equal(hooksPath(other), null);
});

test("@spec s-zzyezavpg3k69e6 where git cannot set core.hooksPath, the npm package says why on its standard error, and the MCP server runs all the same", async (t: TestContext) => {
  const root = clone();
  writeFileSync(`${root}/.git/config.lock`, "");
  const { err } = await start(t, machineWithCopy(), root).end();
  assert.match(err, /SpecSheriff: the git hooks could not be turned on: .*config/);
  assert.equal(hooksPath(root), null);
});

after(() => {
  for (const dir of [installed && join(installed, "..", "..")]) if (dir) rmSync(dir, { recursive: true, force: true });
});
