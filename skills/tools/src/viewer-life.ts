import { spawn, spawnSync } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync, writeSync } from "node:fs";
import { createServer } from "node:net";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * How long the `sheriff view` process runs (s-wyy7j3cmte47wag): the files that record the processes on whose behalf it runs, the file
 * `server` that names the process serving the project, and the process table that tells which of them are still running.
 */

const HERE = dirname(fileURLToPath(import.meta.url));

/** The range of ports from which `sheriff view` takes the first free one where `--port` is not given (s-282zba8mtxvxnm5). */
export const DEFAULT_PORT = 5278;
export const LAST_PORT = 5297;

/** A running process, as the system's process table shows it. `started` tells a process apart from a later one given the same ID. */
export interface ProcessInfo {
  pid: number;
  ppid: number;
  name: string;
  command: string;
  started: string;
}

/** The file of a recorded process. */
export interface Recorded {
  pid: number;
  started: string;
  release: string;
  cli: string;
  sessions?: string[];
}

/** The file `server`: the `sheriff view` process that serves the project, or, while `port` is 0, the `sheriff view` command starting it. */
export interface ServerFile {
  port: number;
  pid: number;
  started: string;
}

/** The processes running on the machine. */
export function processTable(): Map<number, ProcessInfo> {
  const table = new Map<number, ProcessInfo>();
  if (process.platform === "win32") {
    const script =
      "Get-CimInstance Win32_Process | ForEach-Object { $s = if ($_.CreationDate) { $_.CreationDate.ToUniversalTime().ToString('o') } else { '' }; " +
      '"$($_.ProcessId)`t$($_.ParentProcessId)`t$s`t$($_.Name)`t$($_.CommandLine)" }';
    const out = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8", windowsHide: true, maxBuffer: 1 << 26 });
    for (const line of (out.stdout ?? "").split(/\r?\n/)) {
      const [pid, ppid, started, name, ...command] = line.split("\t");
      if (pid && /^\d+$/.test(pid)) table.set(Number(pid), { pid: Number(pid), ppid: Number(ppid), started: started ?? "", name: name ?? "", command: command.join("\t") });
    }
    return table;
  }
  const out = spawnSync("ps", ["-A", "-o", "pid=,ppid=,lstart=,args="], { encoding: "utf8", env: { ...process.env, LC_ALL: "C" }, maxBuffer: 1 << 26 });
  for (const line of (out.stdout ?? "").split("\n")) {
    const hit = /^\s*(\d+)\s+(\d+)\s+(\S+\s+\S+\s+\d+\s+[\d:]+\s+\d+)\s+(.*)$/.exec(line);
    if (!hit) continue;
    const command = hit[4]!;
    table.set(Number(hit[1]), { pid: Number(hit[1]), ppid: Number(hit[2]), started: hit[3]!, name: basename(command.split(/\s+/)[0] ?? "").replace(/^-/, ""), command });
  }
  // Where `ps` is missing or reports no start times, the table does not even contain this process. That happens in a Linux
  // container without procps, or with the BusyBox `ps`, and Linux then provides the same information in /proc.
  return table.has(process.pid) ? table : procTable();
}

/**
 * The processes running on the machine, read from /proc: each process's parent ID and start time from `/proc/<pid>/stat`, and its
 * command from `/proc/<pid>/cmdline`. The start time is the one that /proc reports, in clock ticks since the machine booted. The
 * table is empty where /proc cannot be read.
 */
export function procTable(): Map<number, ProcessInfo> {
  const table = new Map<number, ProcessInfo>();
  let entries: string[] = [];
  try {
    entries = readdirSync("/proc").filter((name) => /^\d+$/.test(name));
  } catch {
    return table;
  }
  for (const entry of entries) {
    try {
      const stat = readFileSync(`/proc/${entry}/stat`, "utf8");
      // The process's name, in parentheses, may itself contain spaces and parentheses. The fields after the last ")" are separated by spaces.
      const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
      const args = readFileSync(`/proc/${entry}/cmdline`, "utf8").split("\0").filter(Boolean);
      const command = args.join(" ") || stat.slice(stat.indexOf("(") + 1, stat.lastIndexOf(")"));
      table.set(Number(entry), { pid: Number(entry), ppid: Number(fields[1]), started: `ticks ${fields[19]}`, name: basename(args[0] ?? command).replace(/^-/, ""), command });
    } catch {
      // a process that ended while the table was being read
    }
  }
  return table;
}

const HARNESS = /^(claude|codex)(\.exe)?$/i;
const SHELL = /^-?(bash|sh|zsh|fish|dash|ksh|mksh|tcsh|csh|pwsh|powershell|cmd|nu)(\.exe)?$/i;
const isHarness = (p: ProcessInfo) => HARNESS.test(p.name) || /@anthropic-ai[\\/]claude-code|@openai[\\/]codex/.test(p.command);
/**
 * The end of the command line of a process started to run the script of one of the agent's hooks, or the project's hook file for
 * Gemini CLI or Qwen Code. A harness's command line can mention either of them elsewhere, as in a prompt.
 */
const HOOK = /([\\/]hooks[\\/]hook|\.(gemini|qwen)[\\/]specsheriff)\.mjs["']?\s+(session-start|before-edit|before-command|after-edit)(\s+--agent\s+[a-z]+)?\s*$/;

/**
 * The process to record on behalf of the process `from` (s-wyy7j3cmte47wag). Where one of the agent's hooks makes the record (`byHook`),
 * that is the process of the harness, the program that runs the agent's session. The harness is the nearest ancestor of `from` that is
 * neither a command-line shell nor a process started to run the script of a hook or the project's hook file for Gemini CLI or
 * Qwen Code. In any other case, or where there is no such ancestor, the process to record is the first of these that exists:
 * - the nearest process of Claude Code or of Codex CLI among the ancestors of `from`;
 * - the outermost command-line shell among those ancestors;
 * - the process that started `from`.
 */
export function requester(table: Map<number, ProcessInfo>, from = process.pid, byHook = false): ProcessInfo | null {
  const chain: ProcessInfo[] = [];
  const seen = new Set<number>([from]);
  for (let pid = table.get(from)?.ppid; pid && table.has(pid) && !seen.has(pid); pid = table.get(pid)!.ppid) {
    seen.add(pid);
    chain.push(table.get(pid)!);
  }
  const harness = byHook ? chain.find((p) => !SHELL.test(p.name) && !HOOK.test(p.command)) : undefined;
  return harness ?? chain.find(isHarness) ?? chain.filter((p) => SHELL.test(p.name)).at(-1) ?? chain[0] ?? null;
}

/** Whether the process that `pid` and `started` name is still running: the same ID, and a process that started at the same time. */
export const running = (table: Map<number, ProcessInfo>, pid: number, started: string) => table.get(pid)?.started === started;

/** The folder of the records: `specsheriff/viewer/` in the clone's git directory. */
export function recordsDir(root: string): string {
  // On Windows, the `sheriff view` process has no console, and a console program that it starts without the `windowsHide` option can hang.
  const git = spawnSync("git", ["rev-parse", "--absolute-git-dir"], { cwd: root, encoding: "utf8", windowsHide: true });
  if (git.status !== 0) throw new Error(`${resolve(root)} is not a git repository, so sheriff view has nowhere to record the processes it runs for`);
  return join(git.stdout.trim(), "specsheriff", "viewer");
}

/** The release of the SpecSheriff tools that this code belongs to. */
export function release(): string {
  try {
    return String(JSON.parse(readFileSync(join(HERE, "..", "package.json"), "utf8")).version ?? "0.0.0");
  } catch {
    return "0.0.0";
  }
}

/** Compares two releases as semantic versions: negative where `a` is earlier, positive where it is later. */
export function compareReleases(a: string, b: string): number {
  const parts = (v: string) => v.split("-")[0]!.split(".").map((n) => Number.parseInt(n, 10) || 0);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
}

/**
 * Writes the file of the recorded process `p` into `dir`, and throws where `dir` cannot be written to. The file also keeps the IDs
 * of the sessions whose hooks have recorded that process, so that a later hook of the same session finds its record without reading the
 * process table.
 */
export function record(dir: string, p: { pid: number; started: string }, cli: string, session?: string): void {
  try {
    mkdirSync(dir, { recursive: true });
    const earlier = records(dir).find((r) => r.pid === p.pid && r.started === p.started);
    const sessions = [...new Set([...(earlier?.sessions ?? []), ...(session ? [session] : [])])];
    const recorded: Recorded = { pid: p.pid, started: p.started, release: release(), cli, ...(sessions.length ? { sessions } : {}) };
    writeFileSync(join(dir, String(p.pid)), JSON.stringify(recorded) + "\n");
  } catch {
    throw new Error(`sheriff view cannot write to ${dir}`);
  }
}

/** The files of the recorded processes in `dir`. */
export function records(dir: string): Recorded[] {
  if (!existsSync(dir)) return [];
  const found: Recorded[] = [];
  for (const name of readdirSync(dir)) {
    if (!/^\d+$/.test(name)) continue;
    try {
      found.push(JSON.parse(readFileSync(join(dir, name), "utf8")) as Recorded);
    } catch {
      // A file being written is read again at the next check.
    }
  }
  return found;
}

export const serverPath = (dir: string) => join(dir, "server");

export function readServer(dir: string): ServerFile | null {
  try {
    return JSON.parse(readFileSync(serverPath(dir), "utf8")) as ServerFile;
  } catch {
    return null;
  }
}

/** Whether `port` is free on 127.0.0.1. */
function free(port: number): Promise<boolean> {
  return new Promise((done) => {
    const probe = createServer();
    probe.once("error", () => done(false));
    probe.listen(port, "127.0.0.1", () => probe.close(() => done(true)));
  });
}

export const NOTICE = 'To start the viewer whenever a session starts, set "viewerAutostart": true in sheriff.config.json.';

/**
 * The command `sheriff view` waits up to 2 minutes for the `sheriff view` process to write its port to the file `server`. The
 * tests set a shorter time limit with the `startup` option of `startViewer`.
 */
const STARTUP = 120000;

/**
 * `sheriff view` (s-282zba8mtxvxnm5): records the process on whose behalf it runs, takes the port of the running `sheriff view` process
 * that the file `server` names or starts one in the background, and returns the web page's address.
 */
export async function startViewer(rootGiven: string, cli: string, opts: { port?: number; first?: number; last?: number; from?: number; byHook?: boolean; startup?: number } = {}): Promise<string> {
  const root = resolve(rootGiven);
  const dir = recordsDir(root);
  let table = processTable();
  const own = table.get(process.pid);
  const asking = requester(table, opts.from ?? process.pid, opts.byHook) ?? { pid: process.ppid, started: table.get(process.ppid)?.started ?? "" };
  record(dir, asking, cli);

  const deadline = Date.now() + (opts.startup ?? STARTUP);
  for (;;) {
    const server = readServer(dir);
    if (server && server.port && running(table, server.pid, server.started)) return `http://127.0.0.1:${server.port}/`;
    if (!server || !running(table, server.pid, server.started)) {
      // A file `server` that names no running process is left by a process that ended without removing it.
      if (server) rmSync(serverPath(dir), { force: true });
      let fd: number;
      try {
        fd = openSync(serverPath(dir), "wx");
      } catch {
        fd = -1;
      }
      if (fd >= 0) {
        writeSync(fd, JSON.stringify({ port: 0, pid: process.pid, started: own?.started ?? "" } satisfies ServerFile) + "\n");
        closeSync(fd);
        return await launch(root, dir, cli, opts);
      }
    }
    if (Date.now() > deadline) throw new Error("another sheriff view is starting the viewer of this project, and it has not started within 2 minutes");
    await new Promise((done) => setTimeout(done, 200));
    table = processTable();
  }
}

/** Starts the `sheriff view` process in the background, once this command has created the file `server`. */
async function launch(root: string, dir: string, cli: string, opts: { port?: number; first?: number; last?: number; startup?: number }): Promise<string> {
  let port = 0;
  try {
    if (opts.port !== undefined) {
      if (!(await free(opts.port))) throw new Error(`port ${opts.port} is already in use`);
      port = opts.port;
    } else {
      const first = opts.first ?? DEFAULT_PORT;
      const last = opts.last ?? LAST_PORT;
      for (let p = first; p <= last && !port; p++) if (await free(p)) port = p;
      if (!port) throw new Error(`no port from ${first} to ${last} is free`);
    }
  } catch (refusal) {
    rmSync(serverPath(dir), { force: true });
    throw refusal;
  }
  const pid = spawnServing(root, cli, port);
  const written = () => {
    const server = readServer(dir);
    return server !== null && server.port === port && server.pid !== process.pid;
  };
  // The process writes its port only after it has read the whole specification, which takes a long time in a large project.
  // The command therefore waits as long as the process is running, but no longer than `STARTUP` allows. Whether the process
  // is still running is checked before the file `server` is read, since the process may write its port just before it ends.
  const deadline = Date.now() + (opts.startup ?? STARTUP);
  while (Date.now() < deadline) {
    const alive = pid > 0 && runs(pid);
    if (written()) return `http://127.0.0.1:${port}/`;
    if (!alive) {
      rmSync(serverPath(dir), { force: true });
      throw new Error(`the viewer process ended without serving on port ${port}`);
    }
    await new Promise((done) => setTimeout(done, 100));
  }
  // This command ends the process that it started, and only then removes the file `server`. Otherwise another `sheriff view`
  // command could find no file `server` and start a second process for the same project. The first process could then still
  // begin to serve the web page.
  try {
    if (pid > 0) process.kill(pid);
  } catch {
    // The process has exited by itself since this command last checked it, so there is nothing left to end.
  }
  rmSync(serverPath(dir), { force: true });
  throw new Error(`the viewer did not start on port ${port} within 2 minutes`);
}

/** Whether the process with this ID is running. */
function runs(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (failure) {
    // A process that runs as another user cannot be signalled, but it is running.
    return (failure as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Runs `cli` as the `sheriff view` process serving on `port`, in the background and detached from this process, and returns its process ID. */
export function spawnServing(root: string, cli: string, port: number): number {
  const child = spawn(process.execPath, [cli, "view"], {
    cwd: root,
    detached: true,
    stdio: "ignore",
    windowsHide: true,
    env: { ...process.env, SPECSHERIFF_VIEW_SERVE: String(port) },
  });
  child.unref();
  return child.pid ?? 0;
}
