import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { reindex } from "../../src/reindex.ts";
import { buildId } from "../../src/view-server.ts";
import { processTable, readServer, record, records, recordsDir, spawnServing } from "../../src/viewer-life.ts";
import { file, freePorts, node, OWNER, repo } from "../fixture.ts";

const CLI = fileURLToPath(new URL("../../src/cli.ts", import.meta.url));
const sheriff = (root: string, ...args: string[]) => spawnSync(process.execPath, [CLI, ...args], { cwd: root, encoding: "utf8", timeout: 30000 });

/**
 * Each test gets a port of its own and passes it to `sheriff view` with `--port`. The port lies well outside the range of ports that the
 * viewer uses by default. That way, no test's port collides with the port of a `sheriff view` process that is already running on the
 * machine. Before a test uses its port, the port is probed, since another program may be using it or Windows may have reserved it.
 */
let next = 46000 + (process.pid % 300) * 10;
const port = async () => (next = await freePorts(next + 1, 1));

function project(extensions = ["views"], settings: Record<string, unknown> = {}): string {
  const root = repo({
    "sheriff.config.json": { code: [], tests: [], extensions: extensions.map((name) => ({ name, chosen: true, by: OWNER })), ...settings },
    "specs/_guidelines/spec.json": file("_guidelines", "spec", node("base", { kind: "section", text: "The base.", children: [node("base rule")] })),
  });
  reindex(root);
  spawnSync("git", ["init", "-q"], { cwd: root });
  return root;
}

const health = async (p: number) => {
  try {
    return await (await fetch(`http://127.0.0.1:${p}/health`)).json();
  } catch {
    return null;
  }
};

/** Ends the `sheriff view` process that serves the project, since the shell that runs the test, which is recorded as a process on whose behalf it runs, outlives the test. */
function end(root: string): void {
  const server = readServer(recordsDir(root));
  if (server?.pid) {
    try {
      process.kill(server.pid);
    } catch {
      // The process has already exited.
    }
  }
}

test("@spec s-282zba8mtxvxnm5 sheriff view refuses to run where the project has chosen neither the Views nor the Domains extension, naming both extensions and sheriff settings", async () => {
  const run = sheriff(project([]), "view", "--port", String(await port()));
  assert.equal(run.status, 1);
  assert.match(run.stderr, /Views/);
  assert.match(run.stderr, /Domains/);
  assert.match(run.stderr, /sheriff settings/);
});

test("@spec s-282zba8mtxvxnm5 sheriff view starts the sheriff view process in the background, prints its address and the notice, and a second sheriff view starts no second process", async () => {
  const root = project();
  const p = await port();
  try {
    const first = sheriff(root, "view", "--port", String(p));
    assert.equal(first.status, 0, first.stderr);
    const lines = first.stdout.trim().split(/\r?\n/);
    assert.equal(lines[0], `Specification viewer: http://127.0.0.1:${p}/`);
    assert.match(lines[1] ?? "", /"viewerAutostart": true/);
    assert.deepEqual(await health(p), { root: resolve(root), build: buildId() });
    const serving = readServer(recordsDir(root))?.pid;
    const second = sheriff(root, "view", "--port", String(p + 1000));
    assert.equal(second.status, 0, second.stderr);
    assert.equal(second.stdout.split(/\r?\n/)[0], `Specification viewer: http://127.0.0.1:${p}/`);
    assert.equal(readServer(recordsDir(root))?.pid, serving);
  } finally {
    end(root);
  }
});

test("@spec s-wyy7j3cmte47wag a sheriff view command that no hook runs records the process of Claude Code, with its start time, the release of the SpecSheriff tools and the path to the script that runs the command, even where Claude Code runs that command through another program", async () => {
  const root = project();
  const p = await port();
  const scratch = mkdtempSync(join(tmpdir(), "sheriff-claude-"));
  // A program that runs `sheriff view`. If a hook made the record, this program would be taken for the session's harness.
  const program = join(scratch, "program.mjs");
  writeFileSync(program, `import { spawnSync } from "node:child_process";
process.exit(spawnSync(process.execPath, [process.env.SHERIFF_CLI, "view", "--port", process.env.SHERIFF_PORT], { stdio: ["ignore", "ignore", "inherit"] }).status ?? 1);
`);
  // A stand-in for Claude Code, which `sheriff view` recognizes by the path of its script. It starts the program and prints its own process ID and start time.
  const claude = join(scratch, "@anthropic-ai", "claude-code", "cli.mjs");
  mkdirSync(dirname(claude), { recursive: true });
  writeFileSync(claude, `import { spawnSync } from "node:child_process";
import { processTable } from ${JSON.stringify(pathToFileURL(join(dirname(CLI), "viewer-life.ts")).href)};
console.log(JSON.stringify({ pid: process.pid, started: processTable().get(process.pid).started }));
process.exit(spawnSync(process.execPath, [process.env.SHERIFF_PROGRAM], { stdio: ["ignore", "ignore", "inherit"] }).status ?? 1);
`);
  try {
    const run = spawnSync(process.execPath, [claude], { cwd: root, encoding: "utf8", timeout: 30000, env: { ...process.env, SHERIFF_CLI: CLI, SHERIFF_PORT: String(p), SHERIFF_PROGRAM: program } });
    assert.equal(run.status, 0, run.stderr);
    const { version } = JSON.parse(readFileSync(join(dirname(CLI), "..", "package.json"), "utf8"));
    assert.deepEqual(records(recordsDir(root)), [{ ...JSON.parse(run.stdout), release: version, cli: CLI }]);
  } finally {
    end(root);
  }
});

/** Waits until `condition` holds, for at most `ms` milliseconds, and returns whether it holds. */
async function holds(condition: () => boolean | Promise<boolean>, ms: number): Promise<boolean> {
  for (const deadline = Date.now() + ms; Date.now() < deadline; ) {
    if (await condition()) return true;
    await new Promise((done) => setTimeout(done, 100));
  }
  return false;
}

const runs = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test("@spec s-wyy7j3cmte47wag the sheriff view process itself exits, both once no recorded process is running and once it has handed over to a later release", async () => {
  const mark = join(mkdtempSync(join(tmpdir(), "sheriff-later-")), "port");
  const later = join(dirname(mark), "cli.cjs");
  writeFileSync(later, `require("node:fs").writeFileSync(${JSON.stringify(mark)}, process.env.SPECSHERIFF_VIEW_SERVE);\n`);
  /** Creates a new project, records one running process for it and starts the project's sheriff view process. */
  const start = async () => {
    const root = project();
    const dir = recordsDir(root);
    const p = await port();
    const recorded = spawn(process.execPath, ["-e", "setInterval(() => {}, 1e6)"], { stdio: "ignore" });
    record(dir, { pid: recorded.pid!, started: processTable().get(recorded.pid!)?.started ?? "" }, later);
    return { dir, p, recorded, pid: spawnServing(root, CLI, p) };
  };
  const [ended, handsOver] = [await start(), await start()];
  try {
    for (const { p, pid } of [ended, handsOver]) {
      assert.ok(await holds(async () => (await health(p)) !== null, 20000), "it serves");
      assert.ok(runs(pid));
    }
    ended.recorded.kill();
    const path = join(handsOver.dir, String(handsOver.recorded.pid));
    writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, "utf8")), release: "999.0.0" }));
    // The process checks the records every 30 seconds. The two processes are waited for together.
    const exits = await Promise.all([ended, handsOver].map(({ pid }) => holds(() => !runs(pid), 45000)));
    assert.deepEqual(exits, [true, true]);
    assert.equal(existsSync(join(ended.dir, "server")), false);
    assert.ok(await holds(() => existsSync(mark), 10000), "it starts the process of the later release");
    assert.equal(readFileSync(mark, "utf8"), String(handsOver.p));
  } finally {
    for (const { pid, recorded } of [ended, handsOver]) {
      recorded.kill();
      if (runs(pid)) process.kill(pid);
    }
  }
});

test("@spec s-wyy7j3cmte47wag sheriff view refuses to run where it cannot write to the folder of the records, naming the folder", async () => {
  const root = project();
  const dir = recordsDir(root);
  mkdirSync(dirname(dir), { recursive: true });
  // A file stands where the folder belongs.
  writeFileSync(dir, "");
  const run = sheriff(root, "view", "--port", String(await port()));
  assert.equal(run.status, 1);
  assert.ok(run.stderr.includes(dir), run.stderr);
});

test("@spec s-282zba8mtxvxnm5 sheriff view prints no notice where viewerAutostart is true", async () => {
  const root = project(["views"], { viewerAutostart: true });
  const p = await port();
  try {
    const run = sheriff(root, "view", "--port", String(p));
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stdout.trim(), `Specification viewer: http://127.0.0.1:${p}/`);
  } finally {
    end(root);
  }
});

test("@spec s-282zba8mtxvxnm5 sheriff view refuses to start the process where the port that --port sets is in use, naming the port", async () => {
  const root = project();
  const p = await port();
  const taken = createServer().listen(p, "127.0.0.1");
  await new Promise((done) => taken.once("listening", done));
  try {
    const run = sheriff(root, "view", "--port", String(p));
    assert.equal(run.status, 1);
    assert.match(run.stderr, new RegExp(String(p)));
  } finally {
    taken.close();
    end(root);
  }
});
