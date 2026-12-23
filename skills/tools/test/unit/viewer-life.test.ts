import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { compareReleases, processTable, procTable, readServer, record, recordsDir, requester, startViewer, type ProcessInfo } from "../../src/viewer-life.ts";

/** A clone of an empty repository, with its git directory. */
function clone(): string {
  const root = mkdtempSync(join(tmpdir(), "sheriff-life-"));
  spawnSync("git", ["init", "-q"], { cwd: root });
  return root;
}

/** A process table from rows of [pid, ppid, name, command]. */
const table = (rows: Array<[number, number, string, string?]>) =>
  new Map<number, ProcessInfo>(rows.map(([pid, ppid, name, command]) => [pid, { pid, ppid, name, command: command ?? name, started: `t${pid}` }]));

/** Whether the process with this ID is running. */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (failure) {
    return (failure as NodeJS.ErrnoException).code === "EPERM";
  }
}

test("@spec s-wyy7j3cmte47wag records the process of the harness that runs the session, found among the ancestors of the process that records it", () => {
  const rows = table([[1, 0, "explorer.exe"], [2, 1, "pwsh.exe"], [3, 2, "claude.exe"], [4, 3, "bash.exe"], [5, 4, "sh.exe"], [6, 5, "node.exe"]]);
  assert.equal(requester(rows, 6)?.pid, 3);
  // Codex CLI installed with npm runs as a Node.js process, and its command line names its package.
  const codex = table([[1, 0, "zsh"], [2, 1, "node", "node /usr/lib/node_modules/@openai/codex/bin/codex.js"], [3, 2, "sh"], [4, 3, "node"]]);
  assert.equal(requester(codex, 4)?.pid, 2);
});

test("@spec s-wyy7j3cmte47wag records the outermost command-line shell among the ancestors where none of them is a harness, and, where none of them is a command-line shell, the process that ran sheriff view", () => {
  // A wrapper that npm creates on Windows runs `sheriff` through cmd.exe, as a child of the terminal's shell.
  const terminal = table([[1, 0, "WindowsTerminal.exe"], [2, 1, "pwsh.exe"], [3, 2, "cmd.exe"], [4, 3, "node.exe"]]);
  assert.equal(requester(terminal, 4)?.pid, 2);
  const login = table([[1, 0, "sshd"], [2, 1, "-bash", "-bash"], [3, 2, "node"]]);
  assert.equal(requester(login, 3)?.pid, 2);
  const noShell = table([[1, 0, "launchd"], [2, 1, "python3"], [3, 2, "node"]]);
  assert.equal(requester(noShell, 3)?.pid, 2);
});

test("@spec s-wyy7j3cmte47wag reads the process table, including the parent and the start time of each process", () => {
  const rows = processTable();
  const self = rows.get(process.pid);
  assert.ok(self, "the table holds this process");
  assert.equal(self.ppid, process.ppid);
  assert.ok(self.started.length > 0);
});

test("@spec s-wyy7j3cmte47wag compares releases as semantic versions", () => {
  assert.ok(compareReleases("0.10.0", "0.9.3") > 0);
  assert.ok(compareReleases("1.0.0", "1.0.0") === 0);
  assert.ok(compareReleases("0.7.0", "0.7.1") < 0);
});

test("@spec s-wyy7j3cmte47wag records a process in a file named after the process's ID, in specsheriff/viewer/ in the clone's git directory", () => {
  const root = clone();
  const dir = recordsDir(root);
  assert.equal(dir.replaceAll("\\", "/"), join(root, ".git", "specsheriff", "viewer").replaceAll("\\", "/"));
  record(dir, { pid: 4242, started: "then" }, "/tools/dist/cli.js");
  const recorded = JSON.parse(readFileSync(join(dir, "4242"), "utf8"));
  assert.equal(recorded.pid, 4242);
  assert.equal(recorded.started, "then");
  assert.equal(recorded.cli, "/tools/dist/cli.js");
  assert.match(recorded.release, /^\d+\.\d+\.\d+/);
});

test("@spec s-wyy7j3cmte47wag refuses to record a process where the folder of the records cannot be written to, naming the folder", () => {
  const root = clone();
  const blocked = join(root, "a file");
  writeFileSync(blocked, "");
  assert.throws(() => record(join(blocked, "viewer"), { pid: 1, started: "" }, "cli.js"), /a file/);
});

test("@spec s-282zba8mtxvxnm5 sheriff view takes the port of the running sheriff view process that the file `server` identifies, and starts no other process", async () => {
  const root = clone();
  const dir = recordsDir(root);
  mkdirSync(dir, { recursive: true });
  const self = processTable().get(process.pid)!;
  writeFileSync(join(dir, "server"), JSON.stringify({ port: 41999, pid: self.pid, started: self.started }));
  assert.equal(await startViewer(root, "cli.js"), "http://127.0.0.1:41999/");
  assert.equal(readServer(dir)?.pid, self.pid);
});

test("@spec s-282zba8mtxvxnm5 sheriff view refuses to start the process on a port in use, naming the port", async () => {
  const root = clone();
  const taken = createServer().listen(41997, "127.0.0.1");
  await new Promise((done) => taken.once("listening", done));
  try {
    await assert.rejects(startViewer(root, "cli.js", { port: 41997 }), /41997/);
  } finally {
    taken.close();
  }
});

test("@spec s-wyy7j3cmte47wag sheriff view removes a file `server` that does not identify a running process, creates the file itself and starts the sheriff view process", async () => {
  const root = clone();
  const dir = recordsDir(root);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "server"), JSON.stringify({ port: 41998, pid: process.pid, started: "a different time" }));
  // A stand-in for the `sheriff view` process, which writes its port and process ID into the file `server` as the real process does, and then exits.
  const cli = join(mkdtempSync(join(tmpdir(), "sheriff-serving-")), "cli.cjs");
  writeFileSync(cli, `const { writeFileSync } = require("node:fs");
writeFileSync(${JSON.stringify(join(dir, "server"))}, JSON.stringify({ port: Number(process.env.SPECSHERIFF_VIEW_SERVE), pid: process.pid, started: "now" }));
`);
  assert.equal(await startViewer(root, cli, { port: 41995 }), "http://127.0.0.1:41995/");
  const named = readServer(dir);
  assert.equal(named?.port, 41995);
  assert.notEqual(named?.pid, process.pid);
});

test("@spec s-wyy7j3cmte47wag where two sheriff view commands run at the same time, only the one that has created the file `server` starts a sheriff view process", async () => {
  const root = clone();
  const dir = recordsDir(root);
  const scratch = mkdtempSync(join(tmpdir(), "sheriff-serving-"));
  const tools = JSON.stringify(pathToFileURL(join(import.meta.dirname, "..", "..", "src", "viewer-life.ts")).href);
  // A stand-in for the `sheriff view` process. It notes what the file `server` held when it started, names itself there and keeps running.
  const cli = join(scratch, "cli.mjs");
  const log = join(scratch, "started.jsonl");
  writeFileSync(cli, `import { appendFileSync, writeFileSync } from "node:fs";
import { processTable, readServer } from ${tools};
const dir = ${JSON.stringify(dir)};
appendFileSync(${JSON.stringify(log)}, JSON.stringify({ pid: process.pid, server: readServer(dir) }) + "\\n");
writeFileSync(dir + "/server", JSON.stringify({ port: Number(process.env.SPECSHERIFF_VIEW_SERVE), pid: process.pid, started: processTable().get(process.pid).started }));
setTimeout(() => {}, 60000);
`);
  const command = join(scratch, "command.mjs");
  writeFileSync(command, `import { startViewer } from ${tools};
await startViewer(${JSON.stringify(root)}, ${JSON.stringify(cli)}, { first: 41980, last: 41989 });
console.log(process.pid);
`);
  const view = () => new Promise<string>((done) => {
    const child = spawn(process.execPath, [command], { stdio: ["ignore", "pipe", "inherit"], windowsHide: true });
    let out = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => (out += chunk));
    child.once("close", () => done(out.trim()));
  });
  const commands = (await Promise.all([view(), view()])).map(Number);
  const started = readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line));
  try {
    assert.equal(started.length, 1, "one sheriff view process is started");
    assert.equal(started[0].server?.port, 0, "the file `server` exists before the process starts");
    assert.ok(commands.includes(started[0].server?.pid), "one of the two commands created the file `server`");
  } finally {
    for (const { pid } of started) process.kill(pid);
  }
});

test("@spec s-282zba8mtxvxnm5 sheriff view prints the address of a sheriff view process that writes its port only after 20 seconds", async () => {
  const root = clone();
  const dir = recordsDir(root);
  // A stand-in for a `sheriff view` process that reads a large specification before it writes its port into the file `server`.
  const cli = join(mkdtempSync(join(tmpdir(), "sheriff-serving-")), "cli.cjs");
  writeFileSync(cli, `const { writeFileSync } = require("node:fs");
setTimeout(() => writeFileSync(${JSON.stringify(join(dir, "server"))}, JSON.stringify({ port: Number(process.env.SPECSHERIFF_VIEW_SERVE), pid: process.pid, started: "now" })), 20000);
`);
  assert.equal(await startViewer(root, cli, { port: 41993 }), "http://127.0.0.1:41993/");
});

test("@spec s-282zba8mtxvxnm5 sheriff view takes the port of a sheriff view process that another sheriff view command is still starting after 20 seconds", async () => {
  const root = clone();
  const dir = recordsDir(root);
  mkdirSync(dir, { recursive: true });
  const self = processTable().get(process.pid)!;
  // The file `server` identifies a running command that does not yet know the port of the process that the command started.
  writeFileSync(join(dir, "server"), JSON.stringify({ port: 0, pid: self.pid, started: self.started }));
  const naming = setTimeout(() => writeFileSync(join(dir, "server"), JSON.stringify({ port: 41992, pid: self.pid, started: self.started })), 20000);
  try {
    assert.equal(await startViewer(root, "cli.js"), "http://127.0.0.1:41992/");
  } finally {
    clearTimeout(naming);
  }
});

test("@spec s-282zba8mtxvxnm5 sheriff view removes the file `server` and stops at once with an error that names the port where the sheriff view process that it started exits before writing its port", async () => {
  const root = clone();
  const dir = recordsDir(root);
  // A stand-in for a `sheriff view` process that fails before it has read the specification.
  const cli = join(mkdtempSync(join(tmpdir(), "sheriff-serving-")), "cli.cjs");
  writeFileSync(cli, "process.exit(1);\n");
  const began = Date.now();
  await assert.rejects(startViewer(root, cli, { port: 41994 }), /41994/);
  assert.ok(Date.now() - began < 5000, `refused after ${Date.now() - began} ms`);
  assert.equal(readServer(dir), null, "the file `server` is removed");
});

test("@spec s-282zba8mtxvxnm5 sheriff view ends the sheriff view process that it started, removes the file `server` and stops with an error that names the port where the time limit expires before the process writes its port", async () => {
  const root = clone();
  const dir = recordsDir(root);
  // A stand-in for a `sheriff view` process that never writes its port. It writes its process ID to a file that the test reads.
  const scratch = mkdtempSync(join(tmpdir(), "sheriff-serving-"));
  const pidFile = join(scratch, "pid");
  const cli = join(scratch, "cli.cjs");
  writeFileSync(cli, `require("node:fs").writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
setInterval(() => {}, 1000);
`);
  await assert.rejects(startViewer(root, cli, { port: 41991, startup: 1500 }), /41991/);
  assert.equal(readServer(dir), null, "the file `server` is removed");
  const pid = Number(readFileSync(pidFile, "utf8"));
  const until = Date.now() + 5000;
  while (alive(pid) && Date.now() < until) await new Promise((done) => setTimeout(done, 100));
  assert.equal(alive(pid), false, "the sheriff view process is ended");
});

test("@spec s-282zba8mtxvxnm5 sheriff view starts the sheriff view process itself where another sheriff view command that was starting it stops before the time limit expires", async () => {
  const root = clone();
  const dir = recordsDir(root);
  mkdirSync(dir, { recursive: true });
  // A stand-in for a second `sheriff view` command. That command has created the file `server`, and it exits before it receives the port.
  const other = spawn(process.execPath, ["-e", "setTimeout(() => {}, 1500)"], { stdio: "ignore", windowsHide: true });
  const started = processTable().get(other.pid!)?.started ?? "";
  writeFileSync(join(dir, "server"), JSON.stringify({ port: 0, pid: other.pid, started }));
  const cli = join(mkdtempSync(join(tmpdir(), "sheriff-serving-")), "cli.cjs");
  writeFileSync(cli, `const { writeFileSync } = require("node:fs");
writeFileSync(${JSON.stringify(join(dir, "server"))}, JSON.stringify({ port: Number(process.env.SPECSHERIFF_VIEW_SERVE), pid: process.pid, started: "now" }));
`);
  try {
    assert.equal(await startViewer(root, cli, { port: 41990, startup: 20000 }), "http://127.0.0.1:41990/");
    assert.equal(readServer(dir)?.port, 41990);
  } finally {
    other.kill();
  }
});

test("@spec s-282zba8mtxvxnm5 sheriff view stops with an error saying that the process has not started where the time limit expires while another sheriff view command is still starting the process", async () => {
  const root = clone();
  const dir = recordsDir(root);
  mkdirSync(dir, { recursive: true });
  const self = processTable().get(process.pid)!;
  // The file `server` identifies a running command that never receives the port of the process that the command started.
  writeFileSync(join(dir, "server"), JSON.stringify({ port: 0, pid: self.pid, started: self.started }));
  await assert.rejects(startViewer(root, "cli.js", { startup: 1000 }), /has not started/);
});

test("@spec s-wyy7j3cmte47wag reads each process's parent and start time from /proc where ps cannot give them, as in a container without procps", { skip: !existsSync("/proc/self/stat") }, () => {
  const first = procTable();
  const own = first.get(process.pid);
  assert.equal(own?.ppid, process.ppid);
  assert.ok(own?.started, "a start time");
  assert.equal(procTable().get(process.pid)?.started, own?.started, "the same start time at each reading");
  assert.ok(own?.command.includes(process.execPath) || own?.command.includes("node"), own?.command);
});
