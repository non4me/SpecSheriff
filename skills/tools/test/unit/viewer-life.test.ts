import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

test("@spec s-wyy7j3cmte47wag reads each process's parent and start time from /proc where ps cannot give them, as in a container without procps", { skip: !existsSync("/proc/self/stat") }, () => {
  const first = procTable();
  const own = first.get(process.pid);
  assert.equal(own?.ppid, process.ppid);
  assert.ok(own?.started, "a start time");
  assert.equal(procTable().get(process.pid)?.started, own?.started, "the same start time at each reading");
  assert.ok(own?.command.includes(process.execPath) || own?.command.includes("node"), own?.command);
});
