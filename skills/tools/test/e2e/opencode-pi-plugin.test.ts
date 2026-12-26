// The code of the plugin for OpenCode and Pi, as the build puts it into the npm package. The tests load it as each harness does and stand in for the harness: they
// call the functions that the plugin registers. In most tests, a stand-in takes the place of the script of the agent's hooks.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { pathToFileURL } from "node:url";
import type { Context2, Hooks1, Input1, plugin as opencodePlugin } from "../../src/opencode-pi/opencode.ts";
import type { terminalPlugin, TerminalContext } from "../../src/opencode-pi/opencode-terminal.ts";
import type { Context, Events, extension, Pi } from "../../src/opencode-pi/pi.ts";
import type * as Shared from "../../src/opencode-pi/shared.ts";
import { BASE, OWN, repo } from "../fixture.ts";
import { PLUGIN, slashed } from "../plugin.ts";
import { REPO } from "../repo.ts";

const PACKAGE = slashed(join(REPO, "skills", "tools", "npm", "package"));
const folder = (name: string) => slashed(mkdtempSync(join(tmpdir(), `sheriff-${name}-`)));
const lines = (path: string) => (existsSync(path) ? readFileSync(path, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : []);

/** What the stand-in for the script of a hook does: it writes `out` and `err` and ends with the exit code `code`, after `wait` milliseconds. */
interface Answer {
  out?: string;
  err?: string;
  code?: number;
  wait?: number;
}

const HOOK = `import { appendFileSync, readFileSync } from "node:fs";
const [kind, ...options] = process.argv.slice(2);
const beside = (name) => new URL(name, import.meta.url);
appendFileSync(beside("runs.jsonl"), JSON.stringify({ kind, harness: options[1], options, input: JSON.parse(readFileSync(0, "utf8")), node: process.execPath }) + "\\n");
const { out = "", err = "", code = 0, wait = 0 } = JSON.parse(readFileSync(beside("answers.json"), "utf8"))[kind] ?? {};
await new Promise((done) => setTimeout(done, wait));
process.stdout.write(out);
process.stderr.write(err);
process.exitCode = code;
`;

/** The answer of a script that tells the agent `text`. */
const says = (text: string): Answer => ({ out: JSON.stringify({ text }) });

/** A copy of the plugin and of its code in a new home folder. The stand-in for the script of the hooks answers as `answers` says. */
async function copy(answers: Record<string, Answer> = {}) {
  const home = folder("home");
  const tools = `${home}/.specsheriff/tools`;
  for (const part of ["package.json", "plugin", "dist/opencode-pi"]) cpSync(`${PACKAGE}/${part}`, `${tools}/${part}`, { recursive: true });
  const hooks = `${tools}/plugin/hooks`;
  writeFileSync(`${hooks}/hook.mjs`, HOOK);
  writeFileSync(`${hooks}/answers.json`, JSON.stringify(answers));
  const load = (path: string, query = "") => import(pathToFileURL(`${tools}/${path}`).href + query);
  return {
    home,
    tools,
    load,
    /** The runs of the scripts so far. */
    runs: () => lines(`${hooks}/runs.jsonl`),
    /** The lines of the record of the session `id`. */
    record: (harness: string, id: string) => lines(`${home}/.specsheriff/sessions/${harness}/${id}.jsonl`),
    opencode: (await load("dist/opencode-pi/opencode.js")).plugin as typeof opencodePlugin,
    terminal: (await load("dist/opencode-pi/opencode-terminal.js")).terminalPlugin as typeof terminalPlugin,
    pi: (await load("dist/opencode-pi/pi.js")).extension as typeof extension,
    shared: (await load("dist/opencode-pi/shared.js")) as typeof Shared,
  };
}

/** The program that loads the plugin: by default, the terminal program of OpenCode 1, which a person runs in a terminal without arguments. The fields of `over` replace the default ones. */
const program = (home: string, over: Partial<Shared.Program> = {}): Shared.Program => ({ argv: ["bun", "/$bunfs/root/src/cli/tui/worker.js"], terminal: true, home, commandLine: async () => ["opencode"], ...over });

/** An address at which no server answers. */
const UNUSED = await new Promise<string>((done) => {
  const server = createServer().listen(0, "127.0.0.1", () => {
    const { port } = server.address() as AddressInfo;
    server.close(() => done(`http://127.0.0.1:${port}/`));
  });
});

/** What OpenCode 1 passes to the plugin. The session `child` is a subagent's. */
const input1 = (over: Partial<Input1> = {}): Input1 => ({
  directory: "/project",
  serverUrl: new URL(UNUSED),
  client: { session: { get: async ({ path: { id } }) => ({ data: id === "child" ? { parentID: "main" } : {} }) } },
  ...over,
});

/** Stands in for OpenCode 2: keeps what the plugin registers. `events` are the texts that the agent finishes writing. */
function opencode2(events: Array<{ created: number; location: { directory: string }; data: { sessionID: string; text: string } }> = []) {
  const hooks: Record<string, (event: any) => Promise<void>> = {};
  const skills: Array<Shared.Skill & { id: string }> = [];
  const hook = async (name: string, run: (event: any) => Promise<void>) => void (hooks[name] = run);
  const context = {
    location: { directory: "/project" },
    tool: { hook },
    session: { hook },
    skill: { transform: async (change: (editor: { add(skill: Shared.Skill & { id: string }): void }) => void) => change({ add: (skill) => skills.push(skill) }) },
    event: { subscribe: async function* () { yield* events; } },
  } as unknown as Context2;
  return { context, hooks, skills };
}

/** Stands in for Pi: keeps the handlers that the plugin registers, and calls one as Pi does. */
function piHost(over: Partial<Context> = {}) {
  const handlers: Record<string, (event: any, context: Context) => unknown> = {};
  const context: Context = { cwd: "/project", mode: "tui", sessionManager: { getSessionId: () => "main" }, ...over };
  const pi = { on: (name: string, handle: (event: any, context: Context) => unknown) => void (handlers[name] = handle) } as Pi;
  return { pi, call: async <Name extends keyof Events>(name: Name, event: Events[Name][0], other: Partial<Context> = {}) => (await handlers[name]!(event, { ...context, ...other })) as Events[Name][1] };
}

/** Waits until `check` is true, for at most five seconds. */
async function until(check: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !check(); i++) await new Promise((done) => setTimeout(done, 50));
}

/** For each harness, the calls that the plugin makes to run the hooks: `before` gives the reason for a refusal or null, `after` gives what the agent sees of the tool's result `result`, and `first` gives what the agent gets before its first step. */
type Host = { before(tool: string, input: object): Promise<string | null>; after(tool: string, input: object): Promise<string>; first(): Promise<string[]> };
const reason = (call: Promise<unknown>) => call.then(() => null, (error: Error) => error.message);
const HOSTS: Record<string, { harness: "opencode" | "pi"; tools: Record<string, string>; host(plugin: Awaited<ReturnType<typeof copy>>): Promise<Host> }> = {
  "OpenCode 1": {
    harness: "opencode",
    tools: { write: "before-edit", edit: "before-edit", apply_patch: "before-edit", bash: "before-command" },
    async host({ opencode, home }) {
      const hooks: Hooks1 = await opencode(program(home)).server(input1());
      return {
        before: (tool, args) => reason(hooks["tool.execute.before"]({ tool }, { args })),
        after: async (tool, args) => {
          const output = { output: "result" };
          await hooks["tool.execute.after"]({ tool, args }, output);
          return output.output;
        },
        first: async () => {
          const output = { system: ["own"] };
          await hooks["experimental.chat.system.transform"]({}, output);
          return output.system;
        },
      };
    },
  },
  "OpenCode 2": {
    harness: "opencode",
    tools: { write: "before-edit", edit: "before-edit", patch: "before-edit", shell: "before-command" },
    async host({ opencode, home }) {
      const { context, hooks } = opencode2();
      await opencode(program(home)).setup(context);
      return {
        before: (tool, input) => reason(hooks["execute.before"]!({ tool, input })),
        after: async (tool, input) => {
          const event = { tool, input, status: "completed", result: { content: [{ type: "text", text: "result" }] } };
          await hooks["execute.after"]!(event);
          return event.result.content.map(({ text }) => text).join("\n\n");
        },
        first: async () => {
          const event = { system: [{ type: "text", text: "own" }] };
          await hooks.context!(event);
          return event.system.map(({ text }) => text);
        },
      };
    },
  },
  Pi: {
    harness: "pi",
    tools: { write: "before-edit", edit: "before-edit", bash: "before-command", powershell: "before-command" },
    async host({ pi: load, home }) {
      const { pi, call } = piHost();
      load(program(home))(pi);
      await call("session_start", { reason: "startup" });
      return {
        before: async (toolName, input) => {
          const answer = await call("tool_call", { toolName, input });
          if (answer) assert.equal(answer.block, true);
          return answer?.reason ?? null;
        },
        after: async (toolName, input) => {
          const content = [{ type: "text", text: "result" }];
          return ((await call("tool_result", { toolName, input, content }))?.content ?? content).map(({ text }) => text).join("\n\n");
        },
        first: async () => ["own", ...[await call("before_agent_start", {})].flatMap((answer) => (answer ? [answer.message.content] : []))],
      };
    },
  },
};

test("@spec s-gp5r2hrv4bdjpyu the code of the plugin for OpenCode and Pi uses the option --agent to pass the harness's name to the script of each hook", async () => {
  for (const [name, { harness, host }] of Object.entries(HOSTS)) {
    const plugin = await copy();
    const { before, after, first } = await host(plugin);
    await first();
    await before("write", {});
    await after("write", {});
    const command = Object.entries(HOSTS[name]!.tools).find(([, kind]) => kind === "before-command")![0];
    await before(command, {});
    const runs = plugin.runs().map(({ kind, options }) => [kind, options]);
    assert.deepEqual(runs, ["session-start", "before-edit", "after-edit", "before-command"].map((kind) => [kind, ["--agent", harness]]), name);
  }
});

test("@spec s-54zv8kp3kapmcwy the folder hooks/ of the plugin contains scripts of the agent's hooks that are the same as in the plugin for Claude Code", () => {
  const scripts = readdirSync(`${PACKAGE}/plugin/hooks`);
  for (const name of ["hook.mjs", "session-start.mjs"]) assert.ok(scripts.includes(name), name);
  for (const name of scripts) assert.equal(readFileSync(`${PACKAGE}/plugin/hooks/${name}`, "utf8"), readFileSync(`${PLUGIN}/hooks/${name}`, "utf8"), name);
});

test("@spec s-54zv8kp3kapmcwy the files opencode.js, pi.js and opencode-terminal.js of the plugin give each harness what it loads: an object with the functions server and setup, a function, and an object with the function setup, respectively", async () => {
  const { load } = await copy();
  const [opencode, pi, terminal] = [await load("plugin/opencode.js"), await load("plugin/pi.js"), await load("plugin/opencode-terminal.js")];
  for (const module of [opencode, pi, terminal]) assert.deepEqual(Object.keys(module), ["default"]);
  assert.deepEqual([typeof opencode.default.id, typeof opencode.default.server, typeof opencode.default.setup], ["string", "function", "function"]);
  assert.equal(typeof pi.default, "function");
  assert.deepEqual([typeof terminal.default.id, typeof terminal.default.setup], ["string", "function"]);
});

test("@spec s-54zv8kp3kapmcwy before each call to a tool that the hook protocol lists, the plugin's code runs the script of the hook that runs before an edit or a shell command, and after the call, the script of the hook that runs after an edit or a shell command. For any other tool, it runs no script", async () => {
  for (const [name, { harness, tools, host }] of Object.entries(HOSTS)) {
    const plugin = await copy();
    const { before, after: afterwards, first } = await host(plugin);
    assert.deepEqual(await first(), ["own"], name);
    for (const tool of [...Object.keys(tools), "read", "toString"]) {
      assert.equal(await before(tool, { n: 1 }), null, `${name} ${tool}`);
      assert.equal(await afterwards(tool, { n: 1 }), "result", `${name} ${tool}`);
    }
    const [started, ...others] = plugin.runs().map(({ node, options, ...run }) => run);
    assert.deepEqual(started, { kind: "session-start", harness, input: { cwd: "/project" } }, name);
    assert.deepEqual(others, Object.entries(tools).flatMap(([tool, kind]) => [kind, "after-edit"].map((each) => ({ kind: each, harness, input: { cwd: "/project", tool, input: { n: 1 } } }))), name);
  }
});

test("@spec s-54zv8kp3kapmcwy where the hook that runs before an edit or a shell command refuses the call, the plugin's code refuses it with the hook's reason, and it adds to a tool's result what the hook that runs after the call hands the agent", async () => {
  for (const [name, { tools, host }] of Object.entries(HOSTS)) {
    const { before, after: afterwards } = await host(await copy({ "before-edit": says("no such edit"), "before-command": says("no such command"), "after-edit": says("one finding") }));
    for (const [tool, kind] of Object.entries(tools)) {
      assert.equal(await before(tool, {}), kind === "before-edit" ? "no such edit" : "no such command", `${name} ${tool}`);
      assert.equal(await afterwards(tool, {}), "result\n\none finding", `${name} ${tool}`);
    }
  }
});

test("@spec s-54zv8kp3kapmcwy in OpenCode 2, what the hook that runs after an edit or a shell command hands the agent is also added to the error of a call that failed", async () => {
  const { opencode, home } = await copy({ "after-edit": says("one finding") });
  const { context, hooks } = opencode2();
  await opencode(program(home)).setup(context);
  const event = { tool: "shell", input: {}, status: "error", error: { message: "exit code 1" } };
  await hooks["execute.after"]!(event);
  assert.equal(event.error.message, "exit code 1\n\none finding");
});

test("@spec s-54zv8kp3kapmcwy a script fails where it ends with an error or gives an answer that the hook protocol does not specify: the plugin's code then refuses the call with the error, or gives the agent the error after the call or before the agent's first step", async () => {
  const failing: Array<[Answer, RegExp]> = [
    [{ err: "the script is broken", code: 1 }, /: the script is broken$/],
    [{ ...says("not to be believed"), code: 3 }, /: its script ended with exit code 3$/],
    [{ out: "not JSON" }, /: its script gave an answer that the hook protocol does not specify: not JSON$/],
    [{ out: "{\"txt\":1}" }, /: its script gave an answer that the hook protocol does not specify: \{"txt":1\}$/],
  ];
  for (const [name, { tools, host }] of Object.entries(HOSTS)) {
    for (const [answer, error] of failing) {
      const { before, after: afterwards, first } = await host(await copy({ "session-start": answer, "before-edit": answer, "before-command": answer, "after-edit": answer }));
      const [own, start] = await first();
      assert.deepEqual([own, error.test(start!)], ["own", true], `${name}: ${start}`);
      for (const tool of [Object.keys(tools)[0]!, Object.keys(tools).at(-1)!]) {
        assert.match((await before(tool, {}))!, error, `${name} ${tool}`);
        assert.match(await afterwards(tool, {}), new RegExp(`^result\\n\\n.*${error.source}`), `${name} ${tool}`);
      }
    }
  }
});

test("@spec s-54zv8kp3kapmcwy the plugin's code waits for at most 60 seconds for the script of the hook that runs before an edit or a shell command and for at most 600 seconds for the script of every other hook, and it stops a script that takes longer, which counts as failed", async () => {
  const { shared, tools } = await copy();
  assert.deepEqual(shared.LIMITS, { "session-start": 600_000, "before-edit": 60_000, "before-command": 60_000, "after-edit": 600_000 });
  // The script starts a process of its own. Both would write to the file `late` if they were not stopped.
  const late = `${tools}/late`;
  const write = `setTimeout(() => require("node:fs").appendFileSync(${JSON.stringify(late)}, "x"), 4000)`;
  writeFileSync(`${tools}/plugin/hooks/hook.mjs`, `import { spawn } from "node:child_process";\nimport { appendFileSync } from "node:fs";\nspawn(process.execPath, ["-e", ${JSON.stringify(write)}], { stdio: "ignore" });\nsetTimeout(() => appendFileSync(${JSON.stringify(late)}, "x"), 4000);\n`);
  const at = Date.now();
  assert.match((await shared.runHook("pi", "before-edit", { cwd: "/project", tool: "write", input: {} }, 1500))!, /which is therefore refused: its script did not finish within 1\.5 seconds$/);
  assert.ok(Date.now() - at < 3500);
  await new Promise((done) => setTimeout(done, 4500));
  assert.equal(existsSync(late), false, "the script and the process that it started were stopped");
});

test("@spec s-54zv8kp3kapmcwy the plugin's code runs the scripts with the Node.js that is on the PATH, not with one in the project", async () => {
  const { shared, runs } = await copy();
  const [onPath, inProject] = [folder("path"), folder("project")];
  const name = process.platform === "win32" ? "node.exe" : "node";
  for (const dir of [onPath, inProject]) copyFileSync(process.execPath, `${dir}/${name}`);
  const [path, cwd] = [process.env.PATH, process.cwd()];
  try {
    // Where this variable is set, as Claude Code sets it for its shell commands, Windows does not look in the current directory.
    delete process.env.NoDefaultCurrentDirectoryInExePath;
    process.env.PATH = `${onPath}${delimiter}${path}`;
    process.chdir(inProject);
    assert.equal(await shared.runHook("opencode", "before-edit", { cwd: inProject, tool: "write", input: {} }), null);
  } finally {
    process.env.PATH = path;
    process.chdir(cwd);
  }
  assert.equal(slashed(runs()[0].node).toLowerCase(), `${onPath}/${name}`.toLowerCase());
});

test("@spec s-54zv8kp3kapmcwy the agent's first step waits for the hook that runs when a session starts, and before that step the agent gets what the hook tells it: in OpenCode as part of the system prompt, and in Pi as a message", async () => {
  for (const [name, { host }] of Object.entries(HOSTS)) {
    const at = Date.now();
    const { first } = await host(await copy({ "session-start": { ...says("the report"), wait: 1000 } }));
    assert.deepEqual(await first(), ["own", "the report"], name);
    assert.ok(Date.now() - at >= 1000, name);
  }
});

test("@spec s-54zv8kp3kapmcwy the hook that runs when a session starts runs once in OpenCode, when OpenCode loads the plugin, and in Pi each time that Pi starts a session or switches to another one", async () => {
  for (const name of ["OpenCode 1", "OpenCode 2"]) {
    const plugin = await copy({ "session-start": says("the report") });
    const { first } = await HOSTS[name]!.host(plugin);
    await until(() => plugin.runs().length > 0);
    assert.equal(plugin.runs().length, 1, `${name}: the hook runs before the agent's first step`);
    for (let i = 0; i < 3; i++) assert.deepEqual(await first(), ["own", "the report"], "the system prompt is written anew for each step");
    assert.equal(plugin.runs().length, 1, name);
  }
  const plugin = await copy({ "session-start": says("the report") });
  const { pi, call } = piHost();
  plugin.pi(program(plugin.home))(pi);
  for (const reason of ["startup", "new", "resume", "fork"]) {
    await call("session_start", { reason }, { cwd: `/${reason}` });
    assert.equal((await call("before_agent_start", {}))?.message.content, "the report", reason);
    assert.equal(await call("before_agent_start", {}), undefined, "a message stays in the session, so it is given once");
  }
  await call("session_start", { reason: "reload" });
  assert.equal(await call("before_agent_start", {}), undefined);
  assert.deepEqual(plugin.runs().map(({ input }) => input.cwd), ["/startup", "/new", "/resume", "/fork"], "a reload keeps the session");

  // Pi loads the plugin anew when the user reloads it. The agent's first step still gets what the hook told the agent before that.
  await call("session_start", { reason: "new" });
  const reloaded = piHost();
  (await plugin.load("dist/opencode-pi/pi.js", "?reloaded")).extension(program(plugin.home))(reloaded.pi);
  await reloaded.call("session_start", { reason: "reload" });
  assert.equal((await reloaded.call("before_agent_start", {}))?.message.content, "the report");
  assert.equal(await reloaded.call("before_agent_start", {}), undefined);
});

test("@spec s-54zv8kp3kapmcwy the plugin's code adds the plugin's skills to the skills that the harness offers the agent", async () => {
  const { opencode, pi: load, home, tools } = await copy();
  const names = readdirSync(`${PLUGIN}/skills`).sort();
  const config = { skills: { paths: ["/own"] } };
  const hooks = await opencode(program(home)).server(input1());
  await hooks.config(config);
  assert.deepEqual(config.skills.paths.map(slashed), ["/own", `${tools}/plugin/skills`]);
  const empty: { skills?: { paths?: string[] } } = {};
  await hooks.config(empty);
  assert.deepEqual(empty.skills!.paths!.map(slashed), [`${tools}/plugin/skills`]);
  const { context, skills } = opencode2();
  await opencode(program(home)).setup(context);
  assert.deepEqual(skills.map(({ id }) => id).sort(), names);
  for (const { id, name, description, path, content } of skills) {
    assert.equal(name, id);
    assert.equal(slashed(path), `${tools}/plugin/skills/${name}/SKILL.md`);
    assert.equal(`---\nname: ${name}\ndescription: ${description}\n---\n${content}`, readFileSync(path, "utf8"));
  }
  const { pi, call } = piHost();
  load(program(home))(pi);
  assert.deepEqual((await call("resources_discover", {})).skillPaths.map(slashed), [`${tools}/plugin/skills`]);
});

test("@spec s-54zv8kp3kapmcwy in OpenCode 1, the plugin's code sets OPENCODE_SESSION_ID to the session's ID for each shell command that the agent runs", async () => {
  const { opencode, home } = await copy();
  const hooks = await opencode(program(home)).server(input1());
  const [inSession, outside] = [{ env: { A: "1" } }, { env: {} }];
  await hooks["shell.env"]({ sessionID: "main" }, inSession);
  await hooks["shell.env"]({}, outside);
  assert.deepEqual([inSession.env, outside.env], [{ A: "1", OPENCODE_SESSION_ID: "main" }, {}]);
});

test("@spec s-54zv8kp3kapmcwy in OpenCode 1, which calls both of the plugin's functions, server and setup, the hook that runs when a session starts runs once", async () => {
  const { opencode, home, runs } = await copy();
  const loaded = opencode(program(home));
  const hooks = await loaded.server(input1());
  assert.equal(await loaded.setup({}), undefined);
  await hooks["experimental.chat.system.transform"]({}, { system: [] });
  assert.equal(runs().length, 1);
});

test("@spec s-477gtdrkw34dzxw the plugin for OpenCode and Pi runs the agent's hooks: sheriff hook refuses a forbidden edit and a shell command that would bypass the git hooks, the checks run after an edit, and the hook that runs when a session starts tells the agent what the checks of the repository's setup found", async () => {
  const home = folder("home");
  const tools = `${home}/.specsheriff/tools`;
  cpSync(PACKAGE, tools, { recursive: true });
  const load = (name: string) => import(pathToFileURL(`${tools}/dist/opencode-pi/${name}.js`).href);
  const { plugin } = (await load("opencode")) as { plugin: typeof opencodePlugin };
  const { extension: load2 } = (await load("pi")) as { extension: typeof extension };
  const root = slashed(repo({ "specs/_guidelines/spec.json": BASE, "specs/_guidelines/project.json": OWN }));
  spawnSync("git", ["init", "-q"], { cwd: root });

  const hooks = await plugin(program(home)).server(input1({ directory: root }));
  const before = (tool: string, args: object) => reason(hooks["tool.execute.before"]({ tool }, { args }));
  const forged = /^sheriff hook before-edit: .*specs\/_approvals\.jsonl/;
  assert.match((await before("write", { filePath: "specs/_approvals.jsonl", content: "x\n" }))!, forged);
  assert.equal(await before("write", { filePath: "notes.md", content: "x\n" }), null);
  assert.match((await before("bash", { command: "git commit --no-verify -m x" }))!, /bypass the git hooks/);
  const system: string[] = [];
  await hooks["experimental.chat.system.transform"]({}, { system });
  assert.match(system[0]!, /the checks of this repository's setup found the faults below/);

  const { pi, call } = piHost({ cwd: root });
  load2(program(home))(pi);
  assert.match((await call("tool_call", { toolName: "write", input: { path: "specs/_approvals.jsonl", content: "x\n" } }))!.reason, forged);
  writeFileSync(`${root}/specs/broken.json`, "{ not json\n");
  assert.match((await call("tool_result", { toolName: "bash", input: { command: "ls" }, content: [] }))!.content[0]!.text!, /broken\.json/);
});

// The record of a session.

const TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;
const written = (record: Array<{ author: string; text: string }>) => record.map(({ author, text }) => [author, text]);

test("@spec s-kx8mj6w8zznr3xh in Pi, the record contains each message that a person typed into the terminal interface and each message from the agent, with one JSON object per line, which has the fields author, time, cwd and text", async () => {
  const { pi: load, home, record } = await copy();
  const { pi, call } = piHost();
  load(program(home, { argv: ["node", "pi"] }))(pi);
  await call("input", { text: "Yes, \"both\"\nof them", source: "interactive" });
  await call("message_end", { message: { role: "assistant", content: [{ type: "thinking", thinking: "…" }, { type: "text", text: "Done." }] } });
  await call("message_end", { message: { role: "assistant", content: [{ type: "toolCall" }] } });
  await call("message_end", { message: { role: "user", content: [{ type: "text", text: "Yes" }] } });
  const lines = record("pi", "main");
  assert.deepEqual(lines.map(({ time, ...line }) => line), [{ author: "person", cwd: "/project", text: "Yes, \"both\"\nof them" }, { author: "agent", cwd: "/project", text: "Done." }]);
  for (const { time } of lines) {
    assert.match(time, TIME);
    assert.ok(Math.abs(Date.now() - Date.parse(time)) < 60_000);
  }
});

test("@spec s-kx8mj6w8zznr3xh in Pi, a message is not recorded as typed by a person where standard input is not a terminal, the message was not sent from the terminal interface, an extension sent it, or its text is an argument of the command that started Pi", async () => {
  const typed = { text: "Agreed", source: "interactive" };
  const cases: Array<[string, Partial<Shared.Program>, Partial<Context>, { text: string; source: string }]> = [
    ["standard input is not a terminal", { terminal: false }, {}, typed],
    ["pi -p", {}, { mode: "print" }, typed],
    ["pi --mode rpc", {}, { mode: "rpc" }, { ...typed, source: "rpc" }],
    ["an extension", {}, {}, { ...typed, source: "extension" }],
    ["an argument", { argv: ["node", "pi", "--model", "x", "Agreed"] }, {}, typed],
    ["a file named by an argument", { argv: ["node", "pi", "@decision.md"] }, {}, { ...typed, text: "<file>Agreed</file>" }],
  ];
  for (const [name, over, context, event] of cases) {
    const { pi: load, home, record } = await copy();
    const { pi, call } = piHost(context);
    load(program(home, { argv: ["node", "pi"], ...over }))(pi);
    await call("session_start", { reason: "startup" });
    await call("input", event);
    assert.deepEqual(record("pi", "main"), [], name);
    if (name === "a file named by an argument") {
      await call("input", typed);
      assert.deepEqual(written(record("pi", "main")), [["person", "Agreed"]], "the next message is typed");
    }
    await call("before_agent_start", {});
  }
});

test("@spec s-kx8mj6w8zznr3xh in OpenCode 1, the record contains each message that a person typed into the terminal interface and each message from the agent", async () => {
  const { opencode, home, record } = await copy();
  // The conditions take half a second to check. The time in the record is still the one at which the person sent the message.
  const slow = () => new Promise<string[]>((done) => setTimeout(done, 500, ["opencode"]));
  const hooks = await opencode(program(home, { commandLine: slow })).server(input1());
  const times = [Date.now()];
  await hooks["chat.message"]({ sessionID: "main" }, { parts: [{ type: "text", text: "Agreed" }, { type: "text", text: "the text of an attached file", synthetic: true }, { type: "file" }] });
  times.push(Date.now());
  await until(() => record("opencode", "main").length === 1);
  times.push(Date.now());
  await hooks["experimental.text.complete"]({ sessionID: "main" }, { text: "Done." });
  times.push(Date.now());
  const lines = record("opencode", "main");
  assert.deepEqual(lines.map(({ time, ...line }) => line), [{ author: "person", cwd: "/project", text: "Agreed" }, { author: "agent", cwd: "/project", text: "Done." }]);
  for (const [i, { time }] of lines.entries()) {
    assert.match(time, TIME);
    assert.ok(Date.parse(time) >= times[2 * i]! && Date.parse(time) <= times[2 * i + 1]!, `${time}, not from ${times[2 * i]} to ${times[2 * i + 1]}`);
  }
  await hooks["experimental.chat.system.transform"]({}, { system: [] });
});

test("@spec s-kx8mj6w8zznr3xh in OpenCode 1, a message is not recorded as typed by a person where standard input is not a terminal, a program other than the terminal interface runs the agent, the session is a subagent's, the text comes from a slash command or is an argument of the command that started OpenCode, or a server answers at the address that OpenCode gives the plugin as that of its own server", async () => {
  const listening = createServer().listen(0, "127.0.0.1");
  await new Promise((done) => listening.once("listening", done));
  after(() => listening.close());
  const { port } = listening.address() as AddressInfo;
  const cases: Array<[string, Partial<Shared.Program>, Partial<Input1>, string]> = [
    ["standard input is not a terminal", { terminal: false }, {}, "main"],
    ["opencode run", { argv: ["bun", "/$bunfs/root/opencode", "run"] }, {}, "main"],
    ["a subagent's session", {}, {}, "child"],
    ["a session that OpenCode does not know", {}, { client: { session: { get: async () => ({}) } } }, "main"],
    ["an argument", { commandLine: async () => ["opencode", "--prompt", "Agreed"] }, {}, "main"],
    ["an argument with an equals sign", { commandLine: async () => ["opencode", "--prompt=Agreed"] }, {}, "main"],
    ["an argument in a command line given as one text", { commandLine: async () => 'C:\\opencode.exe --prompt "Agreed"\r\n' }, {}, "main"],
    ["a command line that cannot be read", { commandLine: async () => { throw new Error("no such process"); } }, {}, "main"],
    ["a server that answers", {}, { serverUrl: new URL(`http://127.0.0.1:${port}/`) }, "main"],
    ["a server that answers on every address of the machine", {}, { serverUrl: `http://0.0.0.0:${port}` }, "main"],
  ];
  for (const [name, over, given, sessionID] of cases) {
    const { opencode, home, record } = await copy();
    const hooks = await opencode(program(home, over)).server(input1(given));
    await hooks["chat.message"]({ sessionID }, { parts: [{ type: "text", text: "Agreed" }] });
    await new Promise((done) => setTimeout(done, 300));
    assert.deepEqual(record("opencode", sessionID), [], name);
    await hooks["experimental.chat.system.transform"]({}, { system: [] });
  }
  const { opencode, home, record } = await copy();
  const hooks = await opencode(program(home)).server(input1());
  await hooks["command.execute.before"]({ sessionID: "main" });
  for (const text of ["the text of the command", "Agreed"]) await hooks["chat.message"]({ sessionID: "main" }, { parts: [{ type: "text", text }] });
  await until(() => record("opencode", "main").length > 0);
  await new Promise((done) => setTimeout(done, 300));
  assert.deepEqual(written(record("opencode", "main")), [["person", "Agreed"]], "only the message that a slash command makes is left out");
  await hooks["experimental.chat.system.transform"]({}, { system: [] });
});

test("@spec s-kx8mj6w8zznr3xh the plugin's code determines the user's home folder and whether the standard input of the program that runs it is a terminal", async () => {
  const { home, tools } = await copy();
  const file = `${folder("script")}/terminal.mjs`;
  writeFileSync(file, `import { thisProgram } from ${JSON.stringify(pathToFileURL(`${tools}/dist/opencode-pi/shared.js`).href)};\nconst { home, terminal } = thisProgram();\nconsole.log(JSON.stringify([home, terminal]));\n`);
  // The test has no terminal to pass to a program, so a module that is loaded first says that standard input is one.
  const terminal = ["--import", "data:text/javascript,process.stdin.isTTY=true;"];
  for (const [options, expected] of [[terminal, true], [[], false]] as const) {
    const { stdout, stderr } = spawnSync(process.execPath, [...options, file], { env: { ...process.env, HOME: home, USERPROFILE: home }, input: "", encoding: "utf8" });
    const [found, isTerminal] = JSON.parse(stdout || "[]");
    assert.deepEqual([slashed(found ?? ""), isTerminal], [home, expected], stderr);
  }
});

test("@spec s-kx8mj6w8zznr3xh the plugin's code finds the text of an argument in the command line of the program that runs it", async () => {
  const { tools } = await copy();
  const script = `import { isArgument, thisProgram } from ${JSON.stringify(pathToFileURL(`${tools}/dist/opencode-pi/shared.js`).href)};
const line = await thisProgram().commandLine();
console.log(JSON.stringify(["Согласовано, оба", "say \\"yes\\" now", "one\\ntwo", "Согласовано", "never passed"].map((text) => isArgument(text, line))));`;
  const file = `${folder("script")}/line.mjs`;
  writeFileSync(file, script);
  const run = spawnSync(process.execPath, [file, "--prompt", "Согласовано, оба", "say \"yes\" now", "--text=one\ntwo"], { encoding: "utf8" });
  // Windows gives the command line as one text, in which a part of an argument can look like an argument. Such a message is left out of the record.
  const [whole, quoted, lines, , never] = JSON.parse(run.stdout || "[]");
  assert.deepEqual([whole, quoted, lines, never], [true, true, true, false], run.stderr);
});

test("@spec s-kx8mj6w8zznr3xh the plugin's code finds a multi-line argument in a command line in which ps has written each line break and each backslash as an escape sequence", async () => {
  const { shared } = await copy();
  const text = "I agree\nwith C:\\wording B";
  for (const written of ["I agree\\012with C:\\\\wording B", "I agree\\012with C:\\134wording B", "I agree^Jwith C:\\wording B", "I agree\\nwith C:\\wording B"]) assert.ok(shared.isArgument(text, `opencode --prompt ${written}\n`), written);
  assert.ok(!shared.isArgument("I agree\nwith wording C", "opencode --prompt I agree\\012with wording B\n"));
});

test("@spec s-kx8mj6w8zznr3xh in OpenCode 2, the record contains each message from the agent. The code that runs with the agent adds these messages, and only in the sessions of the project for which it was loaded", async () => {
  const { opencode, home, record } = await copy();
  const created = Date.parse("2026-12-26T10:00:00.123Z");
  const { context } = opencode2([
    { created, location: { directory: "/other" }, data: { sessionID: "other", text: "Not here." } },
    { created, location: { directory: "/project" }, data: { sessionID: "main", text: "Done." } },
  ]);
  const stop = await opencode(program(home, { terminal: false })).setup(context);
  await until(() => record("opencode", "main").length === 1);
  assert.deepEqual(record("opencode", "main"), [{ author: "agent", time: "2026-12-26T10:00:00.123Z", cwd: "/project", text: "Done." }]);
  assert.deepEqual(record("opencode", "other"), []);
  stop!();
});

/** Stands in for the terminal interface of OpenCode 2. `state` is what it shows, `press` presses a key, and `arrive` delivers a message. */
function interface2() {
  const state = { session: "main" as string | undefined, field: "", permissions: {} as Record<string, unknown[]>, forms: {} as Record<string, unknown[]>, now: Date.parse("2026-12-26T10:00:00.000Z") };
  let onKey: (key: { name: string }) => void = () => assert.fail("no listener for keys");
  let onEvent: (event: { details: { type: string; data?: unknown } }) => void = () => {};
  const context: TerminalContext = {
    renderer: { keyInput: { prependListener: (_, run) => (onKey = run) }, get currentFocusedRenderable() { return { plainText: state.field }; } },
    ui: { router: { current: () => (state.session ? { type: "session", sessionID: state.session } : { type: "home" }) } },
    data: { location: { default: () => ({ directory: "/project" }) }, listen: (run) => (onEvent = run), session: { permission: { list: (session) => state.permissions[session] }, form: { list: (session) => state.forms[session] } } },
  };
  return {
    context,
    state,
    press: (name: string) => onKey({ name }),
    arrive: (text: string, sessionID = "main", type = "user") => onEvent({ details: { type: "session.inbox.enqueued", data: { sessionID, item: { type, payload: { text } } } } }),
  };
}

test("@spec s-kx8mj6w8zznr3xh in OpenCode 2, the code in the terminal interface records the first message that arrives in the session shown, if it arrives no more than one second after a person entered text and pressed Enter", async () => {
  const { terminal, home, record } = await copy();
  const { context, state, press, arrive } = interface2();
  terminal(program(home), () => state.now).setup(context);
  // The first message starts the session, which the interface shows by the time the message arrives.
  Object.assign(state, { session: undefined, field: "Agreed" });
  press("return");
  Object.assign(state, { session: "main", field: "" });
  state.now += 1000;
  arrive("Agreed");
  arrive("sent by a program");
  assert.deepEqual(record("opencode", "main"), [{ author: "person", time: "2026-12-26T10:00:00.000Z", cwd: "/project", text: "Agreed" }]);
  Object.assign(state, { field: "Yes", permissions: { other: [{}], main: [] }, forms: { other: [{}] } });
  press("return");
  arrive("Yes");
  assert.deepEqual(written(record("opencode", "main")), [["person", "Agreed"], ["person", "Yes"]], "a request that waits in another session does not matter");
});

test("@spec s-kx8mj6w8zznr3xh in OpenCode 2, a message is not recorded as typed by a person where standard input is not a terminal, no text was entered, the text begins with a slash, the message arrives more than one second after Enter was pressed or in a session other than the one shown, or a permission request or a form was waiting for an answer when Enter was pressed", async () => {
  type Screen = ReturnType<typeof interface2>;
  const cases: Record<string, (screen: Screen) => void> = {
    "no key was pressed": ({ arrive }) => arrive("Agreed"),
    "another key was pressed": ({ press, arrive }) => (press("a"), arrive("Agreed")),
    "no text was entered": ({ state, press, arrive }) => ((state.field = "  "), press("return"), arrive("Agreed")),
    "a slash command": ({ state, press, arrive }) => ((state.field = "/agree"), press("return"), arrive("Agreed")),
    "a late message": ({ state, press, arrive }) => (press("return"), (state.now += 1001), arrive("Agreed")),
    "another session": ({ press, arrive }) => (press("return"), arrive("Agreed", "other")),
    "a subagent's result": ({ press, arrive }) => (press("return"), arrive("Agreed", "main", "synthetic")),
    "a permission request": ({ state, press, arrive }) => ((state.permissions = { main: [{}] }), press("return"), (state.permissions = {}), arrive("Agreed")),
    "a form": ({ state, press, arrive }) => ((state.forms = { main: [{}] }), press("return"), (state.forms = {}), arrive("Agreed")),
  };
  for (const [name, act] of Object.entries(cases)) {
    const { terminal, home } = await copy();
    const screen = interface2();
    screen.state.field = "Agreed";
    terminal(program(home), () => screen.state.now).setup(screen.context);
    act(screen);
    assert.equal(existsSync(`${home}/.specsheriff/sessions`), false, name);
  }
  const { terminal, home } = await copy();
  const screen = interface2();
  screen.context.renderer.keyInput.prependListener = () => assert.fail("standard input is not a terminal, so the keys do not come from a person");
  terminal(program(home, { terminal: false })).setup(screen.context);
});

test("@spec s-kx8mj6w8zznr3xh each time OpenCode or Pi loads the plugin, the records to which no line has been added for 30 days are deleted", async () => {
  for (const load of [
    async ({ opencode, home }: Awaited<ReturnType<typeof copy>>) => void (await (await opencode(program(home)).server(input1()))["experimental.chat.system.transform"]({}, { system: [] })),
    async ({ opencode, home }: Awaited<ReturnType<typeof copy>>) => void (await opencode(program(home)).setup(opencode2().context)),
    async ({ pi, home }: Awaited<ReturnType<typeof copy>>) => pi(program(home))(piHost().pi),
  ]) {
    const plugin = await copy();
    const sessions = `${plugin.home}/.specsheriff/sessions`;
    const day = 24 * 60 * 60;
    for (const harness of ["opencode", "pi"]) {
      mkdirSync(`${sessions}/${harness}`, { recursive: true });
      for (const [name, days] of [["old.jsonl", 30.1], ["kept.jsonl", 29.9], ["other.txt", 40]] as const) {
        writeFileSync(`${sessions}/${harness}/${name}`, "{}\n");
        const at = Date.now() / 1000 - days * day;
        utimesSync(`${sessions}/${harness}/${name}`, at, at);
      }
    }
    await load(plugin);
    for (const harness of ["opencode", "pi"]) assert.deepEqual(readdirSync(`${sessions}/${harness}`).sort(), ["kept.jsonl", "other.txt"]);
  }
});

test("@spec s-kx8mj6w8zznr3xh where the plugin's code cannot delete a record, it deletes the other old records and the agent's work goes on", async () => {
  const { pi: load, opencode, home } = await copy();
  const folder = `${home}/.specsheriff/sessions/pi`;
  // A folder with the name of a record stands in for a record that cannot be deleted.
  mkdirSync(`${folder}/a.jsonl/inside`, { recursive: true });
  const old = () => {
    writeFileSync(`${folder}/b.jsonl`, "{}\n");
    for (const name of ["a.jsonl", "b.jsonl"]) utimesSync(`${folder}/${name}`, 0, 0);
  };
  old();
  const { pi, call } = piHost();
  load(program(home, { argv: ["node", "pi"] }))(pi);
  assert.deepEqual(readdirSync(folder), ["a.jsonl"]);
  assert.equal(await call("tool_call", { toolName: "write", input: {} }), undefined);
  old();
  const hooks = await opencode(program(home)).server(input1());
  assert.deepEqual(readdirSync(folder), ["a.jsonl"]);
  assert.equal(await reason(hooks["tool.execute.before"]({ tool: "write" }, { args: {} })), null);
  await hooks["experimental.chat.system.transform"]({}, { system: [] });
});

test("@spec s-kx8mj6w8zznr3xh where the plugin's code cannot write a record, the agent's work goes on", async () => {
  const { pi: load, opencode, home } = await copy();
  writeFileSync(`${home}/.specsheriff/sessions`, "a file where the folder of the records should be\n");
  const { pi, call } = piHost();
  load(program(home, { argv: ["node", "pi"] }))(pi);
  await call("input", { text: "Agreed", source: "interactive" });
  await call("message_end", { message: { role: "assistant", content: [{ type: "text", text: "Done." }] } });
  const hooks = await opencode(program(home)).server(input1());
  await hooks["experimental.text.complete"]({ sessionID: "main" }, { text: "Done." });
  assert.equal(await reason(hooks["tool.execute.before"]({ tool: "write" }, { args: {} })), null);
  await hooks["experimental.chat.system.transform"]({}, { system: [] });
});
