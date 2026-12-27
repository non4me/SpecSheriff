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

test("@spec s-wyy7j3cmte47wag where a sheriff view command that no hook runs makes the record, records the nearest process of Claude Code or of Codex CLI among the command's ancestors", () => {
  const rows = table([[1, 0, "explorer.exe"], [2, 1, "pwsh.exe"], [3, 2, "claude.exe"], [4, 3, "bash.exe"], [5, 4, "sh.exe"], [6, 5, "node.exe"]]);
  assert.equal(requester(rows, 6)?.pid, 3);
  // Codex CLI installed with npm runs as a Node.js process, and its command line names its package.
  const codex = table([[1, 0, "zsh"], [2, 1, "node", "node /usr/lib/node_modules/@openai/codex/bin/codex.js"], [3, 2, "sh"], [4, 3, "node"]]);
  assert.equal(requester(codex, 4)?.pid, 2);
  // On Windows, that Node.js process starts codex.exe, which runs the session.
  const nested = table([[1, 0, "node.exe", "node.exe C:\\npm\\node_modules\\@openai\\codex\\bin\\codex.js"], [2, 1, "codex.exe"], [3, 2, "pwsh.exe"], [4, 3, "node.exe"]]);
  assert.equal(requester(nested, 4)?.pid, 2);
});

/** Two rows of a process table. The first process runs the script of the agent's hook of kind `kind`. That script starts the second process, whose ID is 100, to make the record. */
const hookRows = (shell: number, kind = "after-edit"): Array<[number, number, string, string?]> => [
  [99, shell, "node", `node /plugins/specsheriff/hooks/hook.mjs ${kind}`],
  [100, 99, "node", "node /plugins/specsheriff/tools/dist/viewer-session.js join /project"],
];

test("@spec s-wyy7j3cmte47wag in every harness, where one of the agent's hooks makes the record, records the hook's nearest ancestor that is neither a command-line shell nor a process started to run a script of the agent's hooks", () => {
  // The ancestors of a hook's process as each harness was seen to start it. The process with the ID 10 runs the session.
  const harnesses: Record<string, Array<[number, number, string, string?]>> = {
    "Claude Code on Windows": [[1, 0, "pwsh.exe"], [10, 1, "claude.exe"], [11, 10, "bash.exe"], [12, 11, "bash.exe"], ...hookRows(12)],
    "Codex CLI on Windows": [[1, 0, "node.exe", "node.exe C:\\npm\\node_modules\\@openai\\codex\\bin\\codex.js"], [10, 1, "codex.exe"], [11, 10, "pwsh.exe"], [12, 11, "sh.exe"], ...hookRows(12)],
    "Copilot CLI on Windows": [[1, 0, "node.exe", "node.exe C:\\npm\\node_modules\\@github\\copilot\\npm-loader.js"], [10, 1, "copilot.exe"], [11, 10, "pwsh.exe"], ...hookRows(11)],
    "Copilot in VS Code": [[1, 0, "explorer.exe"], [2, 1, "Code.exe"], [3, 2, "Code.exe"], [10, 3, "copilot-runtime.exe"], [11, 10, "pwsh.exe"], ...hookRows(11)],
    "Copilot CLI on Linux, which starts the hook without a shell": [[1, 0, "node", "node /usr/lib/node_modules/@github/copilot/npm-loader.js"], [10, 1, "copilot"], ...hookRows(10)],
    "Grok Build on Windows": [[1, 0, "grok.exe"], [10, 1, "node.exe", "C:\\Users\\me\\.grok\\runtime\\node.exe agent.js"], [11, 10, "pwsh.exe"], ...hookRows(11)],
    "Grok Build on Linux, under a shell that supervises it": [[1, 0, "grok"], [2, 1, "sh"], [10, 2, "node", "/home/me/.grok/runtime/node agent.js"], [11, 10, "sh"], ...hookRows(11)],
    "Cursor CLI on Windows, started in a terminal": [[1, 0, "WindowsTerminal.exe"], [2, 1, "pwsh.exe"], [10, 2, "node.exe", "C:\\cursor-agent\\node.exe index.js"], [11, 10, "pwsh.exe"], ...hookRows(11)],
  };
  for (const [harness, rows] of Object.entries(harnesses)) assert.equal(requester(table(rows), 100, true)?.pid, 10, harness);
});

test("@spec s-wyy7j3cmte47wag where one of the agent's hooks makes the record, skips every process started to run a script of the agent's hooks, and does not skip a harness whose command line only mentions such a script", () => {
  for (const kind of ["session-start", "before-edit", "before-command", "after-edit"]) {
    assert.equal(requester(table([[10, 0, "copilot"], ...hookRows(10, kind)]), 100, true)?.pid, 10, kind);
  }
  // A version manager's stand-in for node starts the real node with the same arguments. The path to the script can contain a space, and be in quotation marks.
  const script = '"C:\\Users\\A User\\plugins\\hooks\\hook.mjs" session-start';
  const shim = table([[10, 0, "copilot.exe"], [11, 10, "pwsh.exe"], [12, 11, "node.exe", `node ${script}`], [13, 12, "node.exe", `"C:\\Program Files\\nodejs\\node.exe" ${script}`], [14, 13, "node.exe"]]);
  assert.equal(requester(shim, 14, true)?.pid, 10);
  const prompt = table([[1, 0, "WindowsTerminal.exe"], [10, 1, "claude.exe", 'claude.exe -p "why does hooks/hook.mjs after-edit fail in this project?"'], [11, 10, "bash.exe"], ...hookRows(11)]);
  assert.equal(requester(prompt, 100, true)?.pid, 10);
});

test("@spec s-wyy7j3cmte47wag where one of the agent's hooks makes the record, skips every process started to run the project's hook file for Gemini CLI or Qwen Code, and does not skip a harness whose command line only mentions that file", () => {
  for (const [agent, script] of [["gemini", "gemini-cli\\bundle\\gemini.js"], ["qwen", "qwen-code\\cli.js"]] as const) {
    for (const kind of ["session-start", "before-edit", "before-command", "after-edit"]) {
      for (const file of [`.${agent}/specsheriff.mjs`, `"C:\\A User\\project\\.${agent}\\specsheriff.mjs"`]) {
        const rows = table([
          [1, 0, "pwsh.exe"], [10, 1, "node.exe", `node.exe C:\\npm\\node_modules\\${script} -i "why does .${agent}/specsheriff.mjs ${kind} fail?"`], [11, 10, "pwsh.exe"],
          [12, 11, "node.exe", `node ${file} ${kind}`],
          [13, 12, "node.exe", `"C:\\Program Files\\nodejs\\node.exe" C:\\Users\\me\\.specsheriff\\tools\\plugin\\hooks\\hook.mjs ${kind} --agent ${agent}`],
          [100, 13, "node.exe", "node.exe C:\\Users\\me\\.specsheriff\\tools\\dist\\viewer-session.js join C:\\project"],
        ]);
        assert.equal(requester(rows, 100, true)?.pid, 10, `${file} ${kind}`);
      }
    }
  }
});

test("@spec s-wyy7j3cmte47wag where one of the agent's hooks makes the record and the hook's only ancestors are command-line shells and processes that run its script, records the outermost shell or, where there is no shell, the process that started the process that makes the record", () => {
  assert.equal(requester(table([[1, 0, "bash"], [2, 1, "sh"], ...hookRows(2)]), 100, true)?.pid, 1);
  assert.equal(requester(table(hookRows(0)), 100, true)?.pid, 99);
});

test("@spec s-wyy7j3cmte47wag where a sheriff view command that no hook runs makes the record, records the outermost command-line shell among the command's ancestors where no process of Claude Code or of Codex CLI is among them, and, where no command-line shell is among them either, the process that started the process that makes the record", () => {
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
