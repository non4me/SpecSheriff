import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { reindex } from "../../src/reindex.ts";
import { buildId } from "../../src/view-server.ts";
import { readServer, recordsDir } from "../../src/viewer-life.ts";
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
  const run = sheriff(project(["recordtype"]), "view", "--port", String(await port()));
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
