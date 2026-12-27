// The project's plugin files for OpenCode and Pi, as `sheriff init` writes them. A process of its own loads each file as the harness does, on a machine with a new home folder.
// In most tests, stand-ins take the place of Node.js and npx on the PATH and of the plugin in the copy of the SpecSheriff tools.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { init } from "../../src/init.ts";
import { slashed } from "../plugin.ts";
import { REPO } from "../repo.ts";

const PACKAGE = slashed(join(REPO, "skills", "tools", "npm", "package"));
const { version: TOOLS } = JSON.parse(readFileSync(join(REPO, "skills", "tools", "package.json"), "utf8")) as { version: string };
const LOWEST = "22.11";
const DOWNLOAD = "https://nodejs.org/en/download";
const folder = (name: string) => slashed(mkdtempSync(join(tmpdir(), `sheriff-${name}-`)));
const put = (path: string, text: string) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};

/** The harnesses that load a plugin file: how each is named to the user, the agent name that `sheriff init` accepts for it, the file that `sheriff init` writes, and the tools that edit files or run shell commands. */
const HARNESSES = {
  "OpenCode 1": { agent: "opencode", name: "OpenCode", file: ".opencode/plugins/specsheriff.js", changing: ["write", "edit", "apply_patch", "bash"] },
  "OpenCode 2": { agent: "opencode", name: "OpenCode", file: ".opencode/plugins/specsheriff.js", changing: ["write", "edit", "patch", "shell"] },
  Pi: { agent: "pi", name: "Pi", file: ".pi/extensions/specsheriff.js", changing: ["write", "edit", "bash", "powershell"] },
} as const;
type Harness = keyof typeof HARNESSES;
const EACH = Object.keys(HARNESSES) as Harness[];

/** Loads a plugin file as the harness does, asks, for each tool, whether a call to it is refused, and prints the answers. With `later`, it then creates a copy of the SpecSheriff tools and, a second later, asks again. */
const DRIVER = `import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { pathToFileURL } from "node:url";
const [file, harness, tools, input, later] = process.argv.slice(2);
const { default: plugin } = await import(pathToFileURL(file).href);
let before = async () => {};
const hook = async (name, run) => { if (name === "execute.before") before = run; };
if (harness === "OpenCode 1") {
  await plugin.setup({});
  before = (await plugin.server({ directory: process.cwd(), serverUrl: "http://127.0.0.1:1", client: {} }))["tool.execute.before"] ?? before;
} else if (harness === "OpenCode 2") {
  await plugin.setup({ location: { directory: process.cwd() }, tool: { hook }, session: { hook }, skill: { transform: async () => {} }, event: { subscribe: async function* () {} } });
} else await plugin({ on(name, run) { if (name === "tool_call") before = run; } });
const args = JSON.parse(input);
async function ask() {
  const answers = {};
  for (const tool of tools.split(",")) {
    const call = harness === "Pi" ? before({ toolName: tool, input: args }, { cwd: process.cwd() }) : before({ tool, input: args }, { args });
    answers[tool] = await Promise.resolve(call).then((given) => given?.reason ?? null, (error) => error.message);
  }
  return answers;
}
const answers = await ask();
if (later) {
  mkdirSync(homedir() + "/.specsheriff/tools", { recursive: true });
  writeFileSync(homedir() + "/.specsheriff/tools/release", "99.0.0 built\\n");
  await new Promise((done) => setTimeout(done, 1000));
}
process.stdout.write(JSON.stringify({ loaded: plugin.loaded ?? null, answers, again: later ? await ask() : null }));
process.exit(0);
`;

/** What the stand-in for npx does: it notes its arguments and the folder it runs in, and then does what the file `mode` beside it says. */
const NPX = `import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
const beside = (name) => new URL(name, import.meta.url);
const args = process.argv.slice(2);
appendFileSync(beside("runs.jsonl"), JSON.stringify({ args, cwd: process.cwd() }) + "\\n");
const mode = readFileSync(beside("mode"), "utf8");
if (mode === "fail") {
  process.stderr.write("npm error 404 Not Found");
  process.exit(1);
}
if (mode === "hang") setInterval(() => appendFileSync(beside("alive"), "."), 50);
else {
  const tools = homedir() + "/.specsheriff/tools";
  mkdirSync(tools + "/plugin", { recursive: true });
  writeFileSync(tools + "/release", args.find((arg) => arg.startsWith("specsheriff@")).slice("specsheriff@".length) + " built\\n");
  for (const name of ["opencode", "pi"]) writeFileSync(tools + "/plugin/" + name + ".js", readFileSync(beside("plugin-" + name + ".js")));
}
`;

/** The plugin that a stand-in for the copy contains. */
const PLUGINS = {
  opencode: 'export default { loaded: "opencode", server: async () => ({}), setup: async () => {} };\n',
  pi: 'export default Object.assign(() => {}, { loaded: "pi" });\n',
};

interface Setting {
  /** The version of Node.js on the PATH, or null where there is none. */
  node?: string | null;
  npx?: "install" | "fail" | "hang";
  /** The version of the copy in the home folder. If no version is given, there is no copy. */
  copy?: string;
}

/**
 * A machine with a new home folder. Its PATH contains only the stand-ins for Node.js and npx. Its NODE_OPTIONS is empty, since the
 * tests can have tsx in theirs. On Node.js 22.11, tsx takes the project's plugin file, a `.js` file without a package.json, for a
 * CommonJS module.
 */
function machine({ node = "99.0.0", npx = "install", copy }: Setting = {}) {
  const home = folder("home");
  const bin = folder("bin");
  const windows = process.platform === "win32";
  const program = (name: string, sh: string, cmd: string) => {
    put(`${bin}/${name}${windows ? ".cmd" : ""}`, windows ? `@echo off\r\n${cmd}\r\n` : `#!/bin/sh\n${sh}\n`);
    if (!windows) chmodSync(`${bin}/${name}`, 0o755);
  };
  if (node !== null) program("node", `echo v${node}`, `echo v${node}`);
  program("npx", `exec "${process.execPath}" "${bin}/npx.mjs" "$@"`, `"${process.execPath}" "${bin}/npx.mjs" %*`);
  put(`${bin}/npx.mjs`, NPX);
  put(`${bin}/mode`, npx);
  put(`${bin}/driver.mjs`, DRIVER);
  for (const [name, text] of Object.entries(PLUGINS)) put(`${bin}/plugin-${name}.js`, text);
  const tools = `${home}/.specsheriff/tools`;
  if (copy) {
    put(`${tools}/release`, `${copy} built\n`);
    for (const [name, text] of Object.entries(PLUGINS)) put(`${tools}/plugin/${name}.js`, text);
  }
  const env: NodeJS.ProcessEnv = { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toUpperCase() !== "PATH")), PATH: bin, NODE_OPTIONS: "", HOME: home, USERPROFILE: home };
  const runs = (): Array<{ args: string[]; cwd: string }> => (existsSync(`${bin}/runs.jsonl`) ? readFileSync(`${bin}/runs.jsonl`, "utf8").trim().split("\n").map((line) => JSON.parse(line)) : []);
  return { home, bin, tools, env, runs };
}

/** A repository for which `sheriff init` has written the plugin files of the agent. */
function project(agent: "opencode" | "pi"): string {
  const root = folder("project");
  spawnSync("git", ["init", "-q"], { cwd: root });
  init(root, agent);
  return root;
}

interface Answers {
  loaded: string | null;
  answers: Record<string, string | null>;
  again: Record<string, string | null> | null;
}

/** Loads the plugin file of the project at `root` as the harness does, and returns what the driver prints. */
function load(harness: Harness, root: string, m: ReturnType<typeof machine>, { input = {}, later = false, tools = [...HARNESSES[harness].changing, "read"] as string[] } = {}): Answers {
  const run = spawnSync(process.execPath, [`${m.bin}/driver.mjs`, `${root}/${HARNESSES[harness].file}`, harness, tools.join(","), JSON.stringify(input), ...(later ? ["later"] : [])], { cwd: root, env: m.env, encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  return JSON.parse(run.stdout);
}

/** Checks that each edit and each shell command is refused with the text that `why` matches, and that no other call is. */
function assertRefused(harness: Harness, { loaded, answers }: Answers, why: RegExp): void {
  const { changing, name } = HARNESSES[harness];
  assert.equal(loaded, null, harness);
  for (const tool of changing) {
    assert.match(answers[tool] ?? "", /^SpecSheriff refuses every edit and every shell command, because its plugin could not be loaded: /, `${harness} ${tool}`);
    assert.match(answers[tool]!, why, `${harness} ${tool}`);
    assert.ok(answers[tool]!.endsWith(`\nTell the user why, and ask the user to start ${name} again once the problem is fixed.`), answers[tool]!);
  }
  assert.equal(answers.read, null, harness);
}
const noneRefused = ({ answers }: Answers) => assert.deepEqual(Object.values(answers).filter((answer) => answer !== null), []);

test("@spec s-nabhskstujukpw5 where the copy of the SpecSheriff tools is missing or its version is lower than the one that the plugin file names, the plugin file runs npx in the user's home directory to install the version that it names, and then loads the plugin from the copy", () => {
  for (const harness of EACH) {
    // The parts of a version are compared as numbers, so 1.9.0 is lower than 1.10.0.
    for (const [named, copy] of [[TOOLS, undefined], [TOOLS, "0.99.0"], ["1.10.0", "1.9.0"]] as const) {
      const { agent, file } = HARNESSES[harness];
      const root = project(agent);
      writeFileSync(`${root}/${file}`, readFileSync(`${root}/${file}`, "utf8").replace(/^const TOOLS = ".*"/m, `const TOOLS = "${named}"`));
      const m = machine({ copy });
      const given = load(harness, root, m);
      assert.equal(given.loaded, agent, harness);
      noneRefused(given);
      assert.deepEqual(m.runs().map(({ args, cwd }) => ({ args, cwd: realpathSync(cwd) })), [{ args: ["-y", "--fetch-retries=0", `specsheriff@${named}`, "install"], cwd: realpathSync(m.home) }]);
    }
  }
});

test("@spec s-nabhskstujukpw5 where the version of the copy of the SpecSheriff tools is at least the one that the plugin file names, the plugin file installs nothing and loads the plugin from the copy", () => {
  for (const harness of EACH) {
    for (const copy of [TOOLS, `${TOOLS.split(".")[0]}.100.0`]) {
      const { agent } = HARNESSES[harness];
      const m = machine({ copy, npx: "fail" });
      const given = load(harness, project(agent), m);
      assert.equal(given.loaded, agent, `${harness} ${copy}`);
      noneRefused(given);
      assert.deepEqual(m.runs(), []);
    }
  }
});

test("@spec s-nabhskstujukpw5 where Node.js is missing from the PATH or its version is too low, the plugin file installs nothing and refuses every edit and every shell command, and each refusal names the lowest version of Node.js on which the SpecSheriff tools run and gives the URL of the Node.js download page", () => {
  for (const harness of EACH) {
    for (const [node, found] of [[null, "there is no Node.js on the PATH"], ["22.9.0", "the version of the Node.js on the PATH is 22.9.0"]] as const) {
      const m = machine({ node, copy: TOOLS });
      const given = load(harness, project(HARNESSES[harness].agent), m);
      assertRefused(harness, given, new RegExp(`the SpecSheriff tools need Node\\.js ${LOWEST.replace(".", "\\.")} or later, and ${found.replaceAll(".", "\\.")}\\. Node\\.js can be downloaded from ${DOWNLOAD}`));
      assert.deepEqual(m.runs(), []);
    }
    const lowest = load(harness, project(HARNESSES[harness].agent), machine({ node: `${LOWEST}.0`, copy: TOOLS }));
    assert.equal(lowest.loaded, HARNESSES[harness].agent, "the lowest version is enough");
  }
});

test("@spec s-3pn9jcjwsuhs649 in OpenCode and Pi, the project's plugin file finds that Node.js is missing or too old and has the agent tell the user so", () => {
  for (const harness of EACH) {
    for (const node of [null, "18.0.0"]) assertRefused(harness, load(harness, project(HARNESSES[harness].agent), machine({ node, copy: TOOLS })), /need Node\.js [\d.]+ or later.*\nTell the user why/);
  }
});

test("@spec s-nabhskstujukpw5 where the installation fails, the plugin file refuses every edit and every shell command, quoting the error, until OpenCode or Pi starts again, even if the machine has a copy of the SpecSheriff tools", () => {
  for (const harness of EACH) {
    for (const copy of [undefined, "0.99.0"]) {
      const root = project(HARNESSES[harness].agent);
      const m = machine({ npx: "fail", copy });
      const given = load(harness, root, m, { later: true });
      assertRefused(harness, given, /could not be loaded: "npx -y --fetch-retries=0 specsheriff@[\d.]+ install" failed: npm error 404 Not Found\n/);
      assert.deepEqual(given.again, given.answers);
      put(`${m.bin}/mode`, "install");
      rmSync(`${m.home}/.specsheriff`, { recursive: true, force: true });
      assert.equal(load(harness, root, m).loaded, HARNESSES[harness].agent, "the next start tries the installation again");
    }
  }
});

test("@spec s-nabhskstujukpw5 where the plugin cannot be loaded from the copy of the SpecSheriff tools, the plugin file refuses every edit and every shell command, quoting the error", () => {
  for (const harness of EACH) {
    const { agent } = HARNESSES[harness];
    const m = machine({ copy: TOOLS });
    put(`${m.tools}/plugin/${agent}.js`, 'throw new Error("the copy is damaged");\n');
    assertRefused(harness, load(harness, project(agent), m), /could not be loaded: the copy is damaged\n/);
  }
});

test("@spec s-nabhskstujukpw5 the plugin file gives the installation two minutes. If the installation has not finished by then, the plugin file stops it and refuses every edit and every shell command", async () => {
  for (const harness of EACH) {
    const root = project(HARNESSES[harness].agent);
    const path = `${root}/${HARNESSES[harness].file}`;
    const text = readFileSync(path, "utf8");
    // The test waits for two seconds in place of two minutes.
    assert.equal(text.split("install`, 120)").length, 2, harness);
    writeFileSync(path, text.replace("install`, 120)", "install`, 2)"));
    const m = machine({ npx: "hang" });
    assertRefused(harness, load(harness, root, m, { later: true }), /install" did not finish within 2 seconds\n/);
    const size = () => (existsSync(`${m.bin}/alive`) ? readFileSync(`${m.bin}/alive`).length : 0);
    let before = -1;
    for (let i = 0; i < 20 && before !== size(); i++) {
      before = size();
      await new Promise((done) => setTimeout(done, 500));
    }
    assert.ok(size() > 0, "the installation had started");
    assert.equal(size(), before, "the installation no longer runs");
  }
});

test("@spec s-nabhskstujukpw5 in a repository whose root contains no sheriff.config.json, the plugin files do nothing", async () => {
  for (const harness of EACH) {
    const root = project(HARNESSES[harness].agent);
    rmSync(`${root}/sheriff.config.json`);
    const m = machine({ node: null });
    const given = load(harness, root, m);
    assert.equal(given.loaded, null);
    noneRefused(given);
    assert.deepEqual(m.runs(), []);
  }
  const root = project("opencode");
  rmSync(`${root}/sheriff.config.json`);
  assert.equal(await terminal(root, machine({ copy: TOOLS })).loadedWithin(3000), false);
});

/** Loads the part of the plugin that runs in the terminal interface of OpenCode 2. The stand-in for `opencode-terminal.js` says that it has been loaded. */
function terminal(root: string, m: ReturnType<typeof machine>) {
  put(`${m.tools}/plugin/opencode-terminal.js`, "export default { setup: (context) => context.say() };\n");
  put(`${m.bin}/terminal.mjs`, `import { pathToFileURL } from "node:url";
const { default: plugin } = await import(pathToFileURL(process.argv[2]).href);
plugin.setup({ say: () => process.stdout.write("loaded\\n") });
process.stdout.write("started\\n");
setTimeout(() => {}, 30000);
`);
  const child = spawn(process.execPath, [`${m.bin}/terminal.mjs`, `${root}/.opencode/plugins/specsheriff/tui.js`], { cwd: root, env: m.env });
  let out = "";
  child.stdout.on("data", (data) => (out += data));
  const within = async (text: string, ms: number) => {
    for (const end = Date.now() + ms; Date.now() < end; ) {
      if (out.includes(text)) return true;
      await new Promise((done) => setTimeout(done, 50));
    }
    return false;
  };
  return {
    started: () => within("started", 10_000),
    async loadedWithin(ms: number, last = true) {
      const loaded = await within("loaded", ms);
      if (last) child.kill();
      return loaded;
    },
  };
}

test("@spec s-nabhskstujukpw5 the file .opencode/plugins/specsheriff/tui.js loads opencode-terminal.js as soon as the version of the copy of the SpecSheriff tools is at least the one that tui.js names, without keeping the terminal interface waiting", async () => {
  const root = project("opencode");
  const named = (path: string) => /^const TOOLS = "(.*)";$/m.exec(readFileSync(`${root}/${path}`, "utf8"))![1];
  assert.equal(named(".opencode/plugins/specsheriff/tui.js"), named(".opencode/plugins/specsheriff.js"));
  assert.equal(await terminal(root, machine({ copy: TOOLS })).loadedWithin(10_000), true);
  const m = machine({ copy: "0.99.0" });
  const waiting = terminal(root, m);
  assert.equal(await waiting.started(), true);
  assert.equal(await waiting.loadedWithin(2500, false), false, "the copy has too low a version");
  put(`${m.tools}/release`, `${TOOLS} built\n`);
  assert.equal(await waiting.loadedWithin(5000), true);
});

test("@spec s-nabhskstujukpw5 the command npx -y specsheriff@latest init --agent opencode or --agent pi adds the plugin file to a project. On a machine without a copy of the SpecSheriff tools, the plugin file then installs the npm package and loads the plugin, which refuses an edit that forges an approval", () => {
  for (const harness of EACH) {
    const m = machine();
    const root = folder("project");
    // This machine has the real Node.js and git. Only npx is a stand-in, which runs the npm package as this repository builds it.
    const env = { ...m.env, PATH: [m.bin, dirname(process.execPath), process.env.PATH].join(delimiter), GIT_CONFIG_GLOBAL: `${m.home}/gitconfig` };
    for (const name of ["node", "node.cmd"]) rmSync(`${m.bin}/${name}`, { force: true });
    put(`${m.home}/gitconfig`, "[user]\n\tname = Owner\n\temail = owner@example.org\n");
    put(`${m.bin}/npx.mjs`, `import { spawnSync } from "node:child_process";\nprocess.exitCode = spawnSync(process.execPath, [${JSON.stringify(`${PACKAGE}/dist/npm.js`)}, "install"], { stdio: "inherit" }).status;\n`);
    spawnSync("git", ["init", "-q"], { cwd: root, env });
    const added = spawnSync(process.execPath, [`${PACKAGE}/dist/npm.js`, "init", "--agent", HARNESSES[harness].agent], { cwd: root, env, encoding: "utf8" });
    assert.equal(added.status, 0, added.stderr);
    assert.ok(existsSync(`${root}/${HARNESSES[harness].file}`));
    rmSync(m.tools, { recursive: true });
    const input = { [harness === "OpenCode 1" ? "filePath" : "path"]: "specs/_approvals.jsonl", content: "forged\n" };
    const { answers } = load(harness, root, { ...m, env }, { input, tools: ["write"] });
    assert.match(answers.write ?? "", /^sheriff hook before-edit: .*specs\/_approvals\.jsonl/, harness);
    assert.ok(existsSync(`${m.tools}/release`));
  }
});
