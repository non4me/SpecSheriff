import { after, test } from "node:test";
import assert from "node:assert/strict";
import childProcess, { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import { request } from "node:http";
import { createServer } from "node:net";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { reindex } from "../../src/reindex.ts";
import { buildId, serve } from "../../src/view-server.ts";
import { processTable, readServer, record, records, recordsDir, release } from "../../src/viewer-life.ts";
import { file, freePorts, node, OWNER, repo, sid } from "../fixture.ts";

/**
 * Each test gets ten ports of its own, well outside the range of ports that the viewer uses by default. That way, no test's ports collide
 * with those of a `sheriff view` process that is already running on the machine. Before a test uses its ports, they are probed, since
 * another program may be using them or Windows may have reserved them.
 */
let next = 41000 + (process.pid % 500) * 10;
async function ports(): Promise<{ first: number; last: number }> {
  const first = await freePorts(next + 1, 10);
  next = first + 9;
  return { first, last: first + 9 };
}

function project(): string {
  const root = repo({
    "sheriff.config.json": { code: [], tests: [], extensions: [{ name: "views", chosen: true, by: OWNER }] },
    "specs/_guidelines/spec.json": file("_guidelines", "spec", node("base", { kind: "section", text: "The base.", children: [node("base rule")] })),
  });
  reindex(root);
  spawnSync("git", ["init", "-q"], { cwd: root });
  spawnSync("git", ["add", "-A"], { cwd: root });
  spawnSync("git", ["-c", "user.email=o@example.org", "-c", "user.name=O", "commit", "-qm", "start", "--no-verify"], { cwd: root });
  return root;
}

/** Waits for the next `model` event on the server's event stream, after `act` has run. */
async function nextModelEvent(url: string, act: () => void): Promise<{ built: string | null; error: string | null }> {
  const controller = new AbortController();
  const res = await fetch(`${url}events`, { signal: controller.signal });
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let text = "";
  // The stream opens with its retry line; `act` runs as soon as the stream is open.
  while (!text.includes("retry:")) text += decoder.decode((await reader.read()).value);
  act();
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const { value, done } = await reader.read();
    if (done) break;
    text += decoder.decode(value);
    const hit = /event: model\ndata: (.*)\n\n/.exec(text);
    if (hit) {
      controller.abort();
      return JSON.parse(hit[1]!);
    }
  }
  controller.abort();
  throw new Error("no model event");
}

/**
 * The processes that sleeper() starts. The `after` hook kills each of them once the file's tests have run, including a process whose
 * test failed before the test could kill it. Otherwise the test run would wait indefinitely for such a process.
 */
const sleepers: ChildProcess[] = [];
after(() => {
  for (const child of sleepers) child.kill();
});

/** A process that runs until it is killed, recorded as one on whose behalf the viewer runs, with its start time. */
function sleeper(dir: string, cli = "cli.js"): ChildProcess {
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1e6)"], { stdio: "ignore" });
  sleepers.push(child);
  const started = processTable().get(child.pid!)?.started ?? "";
  record(dir, { pid: child.pid!, started }, cli);
  return child;
}

/** Settles with true once `closed` settles, or with false after `ms` milliseconds. */
const within = (closed: Promise<void>, ms: number) => Promise.race([closed.then(() => true), new Promise<boolean>((done) => setTimeout(() => done(false), ms))]);

test("@spec s-282zba8mtxvxnm5 answers a health-check request with the project's root and the identifier of the build of the SpecSheriff tools", async () => {
  const root = project();
  const viewer = await serve(root, await ports());
  try {
    assert.match(viewer.url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
    const health = await (await fetch(`${viewer.url}health`)).json();
    assert.deepEqual(health, { root: resolve(root), build: buildId() });
    const model = await (await fetch(`${viewer.url}model.json`)).json();
    assert.equal(model.nodes[sid("base rule")].title, "base rule");
  } finally {
    await viewer.close();
  }
});

test("@spec s-282zba8mtxvxnm5 reads the specification again after a file of the specification changes, and tells each open web page to redraw", async () => {
  const root = project();
  const viewer = await serve(root, await ports());
  try {
    const event = await nextModelEvent(viewer.url, () => {
      writeFileSync(join(root, "specs", "_guidelines", "spec.json"), JSON.stringify(file("_guidelines", "spec", node("base", { kind: "section", text: "The base.", children: [node("base rule", { title: "a new title" })] })), null, 2) + "\n");
    });
    assert.equal(event.error, null);
    const model = await (await fetch(`${viewer.url}model.json`)).json();
    assert.equal(model.nodes[sid("base rule")].title, "a new title");
  } finally {
    await viewer.close();
  }
});

test("@spec s-282zba8mtxvxnm5 reports that it cannot read the specification, and keeps what it last read successfully", async () => {
  const root = project();
  const viewer = await serve(root, await ports());
  try {
    const event = await nextModelEvent(viewer.url, () => writeFileSync(join(root, "specs", "_guidelines", "spec.json"), "{ not json"));
    assert.match(event.error ?? "", /spec\.json/);
    const model = await (await fetch(`${viewer.url}model.json`)).json();
    assert.equal(model.nodes[sid("base rule")].title, "base rule");
    // A web page opened after the failure to read the specification learns about it from the server's status endpoint.
    assert.match((await (await fetch(`${viewer.url}status`)).json()).error, /spec\.json/);
  } finally {
    await viewer.close();
  }
});

test("@spec s-282zba8mtxvxnm5 reports that the settings, read again, show that the project has chosen neither the Views nor the Domains extension", async () => {
  const root = project();
  const viewer = await serve(root, await ports());
  try {
    const event = await nextModelEvent(viewer.url, () => writeFileSync(join(root, "sheriff.config.json"), JSON.stringify({ code: [], tests: [], extensions: [{ name: "views", chosen: false, by: OWNER }] })));
    assert.match(event.error ?? "", /Views/);
  } finally {
    await viewer.close();
  }
});

test("@spec s-282zba8mtxvxnm5 takes the first free port in its range, and refuses to run on the port that `--port` sets where that port is in use", async () => {
  const root = project();
  const range = await ports();
  const taken = createServer().listen(range.first, "127.0.0.1");
  await new Promise((done) => taken.once("listening", done));
  try {
    const viewer = await serve(root, range);
    try {
      assert.equal(viewer.port, range.first + 1);
    } finally {
      await viewer.close();
    }
    await assert.rejects(serve(root, { port: range.first }), new RegExp(String(range.first)));
  } finally {
    taken.close();
  }
});

test("@spec s-282zba8mtxvxnm5 refuses to run where no port in its range is free, naming the range", async () => {
  const root = project();
  const range = await ports();
  const held = [];
  for (let p = range.first; p <= range.first + 1; p++) {
    const s = createServer().listen(p, "127.0.0.1");
    await new Promise((done) => s.once("listening", done));
    held.push(s);
  }
  try {
    await assert.rejects(serve(root, { first: range.first, last: range.first + 1 }), new RegExp(`${range.first}.*${range.first + 1}`));
  } finally {
    for (const s of held) s.close();
  }
});

/** Sends a request with the given headers and returns the status of its response. */
function statusOf(url: string, path: string, method: string, headers: Record<string, string>): Promise<number> {
  return new Promise((done, fail) => {
    const req = request(new URL(path, url), { method, headers }, (res) => {
      res.resume();
      done(res.statusCode ?? 0);
    });
    req.on("error", fail);
    req.end();
  });
}

test("@spec s-282zba8mtxvxnm5 answers only requests addressed to the machine on which it runs", async () => {
  const root = project();
  const viewer = await serve(root, await ports());
  try {
    const own = `127.0.0.1:${viewer.port}`;
    assert.equal(await statusOf(viewer.url, "/model.json", "GET", { Host: own }), 200);
    assert.equal(await statusOf(viewer.url, "/model.json", "GET", { Host: `localhost:${viewer.port}` }), 200);
    // A web page on another site whose domain name was set up to resolve to 127.0.0.1 sends that name in the Host header of its request.
    assert.equal(await statusOf(viewer.url, "/model.json", "GET", { Host: `elsewhere.example:${viewer.port}` }), 403);
    assert.equal((await fetch(`${viewer.url}health`)).status, 200);
  } finally {
    await viewer.close();
  }
});

test("@spec s-282zba8mtxvxnm5 only reads files: the working tree is unchanged after the web page has been served", async () => {
  const root = project();
  const viewer = await serve(root, await ports());
  try {
    await fetch(viewer.url);
    await fetch(`${viewer.url}model.json`);
  } finally {
    await viewer.close();
  }
  assert.equal(spawnSync("git", ["status", "--porcelain", "--ignored"], { cwd: root, encoding: "utf8" }).stdout, "");
});

test("@spec s-ecbzxstef64ddzu the sheriff view process starts every program with the `windowsHide` option while it reads the specification and checks whether the processes on whose behalf it runs are still running", { skip: process.platform !== "win32" }, async () => {
  const root = project();
  const dir = recordsDir(root);
  const child = sleeper(dir);
  const range = await ports();
  const started: Array<{ command: string; hidden: boolean }> = [];
  const original = { spawnSync: childProcess.spawnSync, spawn: childProcess.spawn };
  const optionsOf = (rest: unknown[]) => (Array.isArray(rest[0]) ? rest[1] : rest[0]) as { windowsHide?: boolean } | undefined;
  childProcess.spawnSync = ((command: string, ...rest: unknown[]) => {
    started.push({ command, hidden: optionsOf(rest)?.windowsHide === true });
    return (original.spawnSync as (...a: unknown[]) => unknown)(command, ...rest);
  }) as typeof childProcess.spawnSync;
  childProcess.spawn = ((command: string, ...rest: unknown[]) => {
    started.push({ command, hidden: optionsOf(rest)?.windowsHide === true });
    return (original.spawn as (...a: unknown[]) => unknown)(command, ...rest);
  }) as typeof childProcess.spawn;
  syncBuiltinESMExports();
  let viewer: Awaited<ReturnType<typeof serve>> | undefined;
  try {
    // The sheriff view process itself uses git to find the folder in which it records the processes on whose behalf it runs. It does so before it serves the web page.
    viewer = await serve(root, { ...range, records: recordsDir(root), interval: 100 });
    await (await fetch(`${viewer.url}model.json`)).json();
    // In this test, the sheriff view process checks whether the recorded processes are still running every 100 milliseconds, instead of every 30 seconds.
    await new Promise((done) => setTimeout(done, 500));
  } finally {
    childProcess.spawnSync = original.spawnSync;
    childProcess.spawn = original.spawn;
    syncBuiltinESMExports();
    child.kill();
    await viewer?.close();
  }
  assert.ok(started.some((s) => s.command === "git"), "the process starts git");
  assert.deepEqual(started.filter((s) => !s.hidden), []);
});

test("@spec s-wyy7j3cmte47wag writes its port, its process ID and its start time into the file `server`, and exits once no recorded process is running", async () => {
  const root = project();
  const dir = recordsDir(root);
  const child = sleeper(dir);
  const viewer = await serve(root, { ...(await ports()), records: dir, interval: 100 });
  try {
    const named = readServer(dir);
    assert.equal(named?.port, viewer.port);
    assert.equal(named?.pid, process.pid);
    assert.equal(named?.started, processTable().get(process.pid)?.started);
    assert.equal(await within(viewer.closed, 1500), false, "it keeps serving while the recorded process runs");
    child.kill();
    assert.equal(await within(viewer.closed, 10000), true, "it exits once the recorded process has ended");
    assert.equal(existsSync(join(dir, "server")), false);
  } finally {
    child.kill();
    await viewer.close();
  }
});

test("@spec s-wyy7j3cmte47wag keeps running while at least one recorded process is running, and removes the file of each recorded process that no longer runs", async () => {
  const root = project();
  const dir = recordsDir(root);
  const ended = sleeper(dir);
  const runs = sleeper(dir);
  const viewer = await serve(root, { ...(await ports()), records: dir, interval: 100 });
  try {
    ended.kill();
    const deadline = Date.now() + 10000;
    while (existsSync(join(dir, String(ended.pid))) && Date.now() < deadline) await new Promise((done) => setTimeout(done, 100));
    assert.equal(existsSync(join(dir, String(ended.pid))), false);
    assert.equal(existsSync(join(dir, String(runs.pid))), true);
    assert.equal((await fetch(`${viewer.url}health`)).status, 200);
    // A request to stop is a request like any other: the viewer has no path that stops it.
    assert.equal(await statusOf(viewer.url, "/stop", "POST", { Host: `127.0.0.1:${viewer.port}` }), 404);
    assert.equal(await within(viewer.closed, 500), false);
  } finally {
    ended.kill();
    runs.kill();
    await viewer.close();
  }
});

test("@spec s-wyy7j3cmte47wag treats a file whose process ID belongs to a process that started at a different time as that of a process that no longer runs", async () => {
  const root = project();
  const dir = recordsDir(root);
  record(dir, { pid: process.pid, started: "a different time" }, "cli.js");
  const viewer = await serve(root, { ...(await ports()), records: dir, interval: 100 });
  try {
    assert.equal(await within(viewer.closed, 10000), true);
  } finally {
    await viewer.close();
  }
});

test("@spec s-wyy7j3cmte47wag hands over to the sheriff view process of a later release, on the port that it served", async () => {
  const root = project();
  const dir = recordsDir(root);
  const scratch = mkdtempSync(join(tmpdir(), "sheriff-later-"));
  const mark = join(scratch, "started.json");
  const later = join(scratch, "cli.js");
  writeFileSync(later, `require("node:fs").writeFileSync(${JSON.stringify(mark)}, JSON.stringify({ argv: process.argv.slice(2), port: process.env.SPECSHERIFF_VIEW_SERVE, pid: process.pid }));\nsetTimeout(() => {}, 60000);\n`);
  const child = sleeper(dir);
  const viewer = await serve(root, { ...(await ports()), records: dir, interval: 100 });
  try {
    writeFileSync(join(dir, String(child.pid)), JSON.stringify({ ...JSON.parse(readFileSync(join(dir, String(child.pid)), "utf8")), release: "999.0.0", cli: later }));
    assert.equal(await within(viewer.closed, 10000), true, "it stops serving");
    const deadline = Date.now() + 10000;
    while (!existsSync(mark) && Date.now() < deadline) await new Promise((done) => setTimeout(done, 100));
    const started = JSON.parse(readFileSync(mark, "utf8"));
    assert.deepEqual(started.argv, ["view"]);
    assert.equal(started.port, String(viewer.port));
    try {
      assert.deepEqual(readServer(dir), { port: viewer.port, pid: started.pid, started: processTable().get(started.pid)?.started });
    } finally {
      process.kill(started.pid);
    }
  } finally {
    child.kill();
    await viewer.close();
  }
});

test("@spec s-wyy7j3cmte47wag checks the recorded processes every 30 seconds, and exits at the first check at which none of them is running", async (t) => {
  const root = project();
  const dir = recordsDir(root);
  const range = await ports();
  const child = sleeper(dir);
  t.mock.timers.enable({ apis: ["setInterval"] });
  const viewer = await serve(root, { ...range, records: dir });
  try {
    t.mock.timers.tick(30000);
    assert.equal(await within(viewer.closed, 1000), false, "the recorded process is running at the first check");
    const ended = new Promise((done) => child.once("exit", done));
    child.kill();
    await ended;
    t.mock.timers.tick(29999);
    assert.equal(await within(viewer.closed, 1000), false, "less than 30 seconds have passed since the first check");
    t.mock.timers.tick(1);
    assert.equal(await within(viewer.closed, 10000), true, "30 seconds have passed since the first check");
  } finally {
    child.kill();
    await viewer.close();
  }
});

test("@spec s-wyy7j3cmte47wag where several later releases wrote the files of recorded processes, at the next 30-second check the sheriff view process hands over only to the sheriff view process of the latest such release", async (t) => {
  const root = project();
  const dir = recordsDir(root);
  const range = await ports();
  const scratch = mkdtempSync(join(tmpdir(), "sheriff-later-"));
  // Compared as strings, 1000.0.0 would be earlier than 999.0.0.
  const releases = ["999.0.0", "1000.0.0", "999.5.0"];
  const mark = (release: string) => join(scratch, `${release}.json`);
  const children = releases.map(() => sleeper(dir));
  // The latest release is that of the record that is read neither first nor last.
  records(dir).forEach((recorded, i) => {
    const cli = join(scratch, `${releases[i]}.cjs`);
    writeFileSync(cli, `require("node:fs").writeFileSync(${JSON.stringify(mark(releases[i]!))}, JSON.stringify({ pid: process.pid }));\n`);
    writeFileSync(join(dir, String(recorded.pid)), JSON.stringify({ ...recorded, release: releases[i], cli }));
  });
  t.mock.timers.enable({ apis: ["setInterval"] });
  const viewer = await serve(root, { ...range, records: dir });
  try {
    t.mock.timers.tick(29999);
    assert.equal(await within(viewer.closed, 1000), false, "it keeps serving until the check");
    t.mock.timers.tick(1);
    assert.equal(await within(viewer.closed, 10000), true, "it stops serving at the check");
    const deadline = Date.now() + 10000;
    while (!existsSync(mark("1000.0.0")) && Date.now() < deadline) await new Promise((done) => setTimeout(done, 100));
    assert.deepEqual(releases.filter((release) => existsSync(mark(release))), ["1000.0.0"]);
    assert.equal(readServer(dir)?.pid, JSON.parse(readFileSync(mark("1000.0.0"), "utf8")).pid);
    assert.equal(readServer(dir)?.port, viewer.port);
  } finally {
    for (const child of children) child.kill();
    await viewer.close();
  }
});

test("@spec s-wyy7j3cmte47wag the sheriff view process does not hand over to an earlier release or to its own release, even though their dist/cli.js files exist", async () => {
  const root = project();
  const dir = recordsDir(root);
  const scratch = mkdtempSync(join(tmpdir(), "sheriff-earlier-"));
  const mark = join(scratch, "started");
  const cli = join(scratch, "cli.cjs");
  writeFileSync(cli, `require("node:fs").writeFileSync(${JSON.stringify(mark)}, "");\n`);
  const children = ["0.0.1", release()].map((recorded) => {
    const child = sleeper(dir, cli);
    const path = join(dir, String(child.pid));
    writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, "utf8")), release: recorded }));
    return child;
  });
  const viewer = await serve(root, { ...(await ports()), records: dir, interval: 100 });
  try {
    assert.equal(await within(viewer.closed, 1500), false, "it keeps serving");
    assert.equal(existsSync(mark), false, "it starts no other process");
  } finally {
    for (const child of children) child.kill();
    await viewer.close();
  }
});

test("@spec s-wyy7j3cmte47wag where the dist/cli.js of the latest of several later releases no longer exists, the sheriff view process does not hand over to any of them", async () => {
  const root = project();
  const dir = recordsDir(root);
  const scratch = mkdtempSync(join(tmpdir(), "sheriff-missing-"));
  const mark = join(scratch, "started");
  const existing = join(scratch, "cli.cjs");
  writeFileSync(existing, `require("node:fs").writeFileSync(${JSON.stringify(mark)}, "");\n`);
  const children = [["999.0.0", existing], ["1000.0.0", join(scratch, "no-such-release", "cli.js")]].map(([recorded, cli]) => {
    const child = sleeper(dir, cli);
    const path = join(dir, String(child.pid));
    writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, "utf8")), release: recorded }));
    return child;
  });
  const viewer = await serve(root, { ...(await ports()), records: dir, interval: 100 });
  try {
    assert.equal(await within(viewer.closed, 1500), false, "it keeps serving");
    assert.equal(existsSync(mark), false, "it starts no other process");
  } finally {
    for (const child of children) child.kill();
    await viewer.close();
  }
});

test("@spec s-wyy7j3cmte47wag does not hand over to a release whose dist/cli.js no longer exists, and counts its file only as the record of its process", async () => {
  const root = project();
  const dir = recordsDir(root);
  const child = sleeper(dir, join(tmpdir(), "no-such-release", "cli.js"));
  writeFileSync(join(dir, String(child.pid)), JSON.stringify({ ...JSON.parse(readFileSync(join(dir, String(child.pid)), "utf8")), release: "999.0.0" }));
  const viewer = await serve(root, { ...(await ports()), records: dir, interval: 100 });
  try {
    assert.equal(await within(viewer.closed, 1500), false);
    child.kill();
    assert.equal(await within(viewer.closed, 10000), true);
  } finally {
    child.kill();
    await viewer.close();
  }
});
