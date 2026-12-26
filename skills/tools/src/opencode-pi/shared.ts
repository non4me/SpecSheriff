/**
 * What the code of the plugin for OpenCode and Pi does in the same way in both harnesses (s-54zv8kp3kapmcwy): it runs the scripts of the
 * agent's hooks and keeps the record of a session (s-kx8mj6w8zznr3xh). OpenCode loads this file into Bun, and Pi into Node.js.
 */
import { execFile, spawn } from "node:child_process";
import { appendFileSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

/** The harnesses that load the plugin, by the names that `sheriff hook --agent` takes. */
export type Harness = "opencode" | "pi";

/** A tool call, as the hook protocol of OpenCode and Pi describes it to a hook (s-dj9er8zyus2p42z). */
export interface Call {
  cwd: string;
  tool: string;
  input: unknown;
}

type Kind = "session-start" | "before-edit" | "before-command" | "after-edit";

/** The plugin's folder in the copy of the npm package that contains this file. */
const PLUGIN = join(dirname(dirname(dirname(fileURLToPath(import.meta.url)))), "plugin");

/** The path to the plugin's skills. */
export const SKILLS = join(PLUGIN, "skills");

/** The tools whose calls the hook protocol lists, each with the hook that runs before it. */
const BEFORE: Record<Harness, Record<string, "before-edit" | "before-command">> = {
  opencode: { write: "before-edit", edit: "before-edit", apply_patch: "before-edit", patch: "before-edit", bash: "before-command", shell: "before-command" },
  pi: { write: "before-edit", edit: "before-edit", bash: "before-command", powershell: "before-command" },
};

/** What the agent is told where the script of a hook fails, before the error itself. */
const FAILURES: Record<Kind, string> = {
  "session-start": "SpecSheriff could not carry out what it does when a session starts",
  "before-edit": "SpecSheriff could not judge the edit, which is therefore refused",
  "before-command": "SpecSheriff could not judge the shell command, which is therefore refused",
  "after-edit": "SpecSheriff could not run the checks after the edit or the shell command",
};

/** How long the script of each hook may run, in milliseconds. */
export const LIMITS: Record<Kind, number> = { "session-start": 600_000, "before-edit": 60_000, "before-command": 60_000, "after-edit": 600_000 };

/** The path to a program that is part of Windows. A program that Windows finds by its name alone could be one in the project. */
const system32 = (...path: string[]) => join(process.env.SystemRoot ?? "C:\\Windows", "System32", ...path);

/** The text in the answer of a hook's script, or null where the script wrote nothing. Throws where the answer is not one that the hook protocol specifies. */
function textIn(answer: string): string | null {
  if (!answer.trim()) return null;
  let given: unknown;
  try {
    given = JSON.parse(answer);
  } catch {
    given = null;
  }
  const text = (given as { text?: unknown } | null)?.text;
  if (typeof text !== "string") throw new Error(`its script gave an answer that the hook protocol does not specify: ${answer.trim().slice(0, 500)}`);
  return text;
}

/**
 * Runs the script of the hook `kind` with the Node.js on the PATH, and gives what the script tells the agent, or null where it tells nothing. Where the
 * script fails, the function gives the error instead. The script and every process that it has started are stopped once `limit` milliseconds have passed.
 */
export function runHook(harness: Harness, kind: Kind, input: { cwd: string } | Call, limit = LIMITS[kind]): Promise<string | null> {
  return new Promise<string | null>((done, fail) => {
    const windows = process.platform === "win32";
    // Windows looks for a program in the current directory before it looks on the PATH. So the script runs in the plugin's folder, not in the project, where
    // a node.exe would run in place of Node.js.
    // Outside Windows, the script leads a process group of its own, so that the whole group can be stopped.
    const child = spawn("node", [join(PLUGIN, "hooks", "hook.mjs"), kind, "--agent", harness], { cwd: PLUGIN, stdio: ["pipe", "pipe", "pipe"], windowsHide: true, detached: !windows });
    const said = { out: "", err: "" };
    child.stdout.setEncoding("utf8").on("data", (text: string) => (said.out += text));
    child.stderr.setEncoding("utf8").on("data", (text: string) => (said.err += text));
    const timer = setTimeout(() => {
      fail(new Error(`its script did not finish within ${limit / 1000} seconds`));
      if (windows) spawn(system32("taskkill.exe"), ["/T", "/F", "/PID", String(child.pid)], { stdio: "ignore", windowsHide: true }).on("error", () => child.kill("SIGKILL"));
      else {
        try {
          process.kill(-child.pid!, "SIGKILL");
        } catch {
          child.kill("SIGKILL");
        }
      }
    }, limit);
    child.on("error", (error) => {
      clearTimeout(timer);
      fail(error);
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      if (code !== 0) return fail(new Error(said.err.trim() || `its script ended with ${code === null ? `the signal ${signal}` : `exit code ${code}`}`));
      try {
        done(textIn(said.out));
      } catch (error) {
        fail(error);
      }
    });
    // The script may end before it has read its input, for example because Node.js is too old. Its exit code then tells why.
    child.stdin.on("error", () => {});
    child.stdin.end(JSON.stringify(input));
  }).catch((error: Error) => `${FAILURES[kind]}: ${error.message}`);
}

/** Why the call may not be made, or null where it may be made or where no hook judges calls of the tool. */
export async function refusal(harness: Harness, call: Call): Promise<string | null> {
  const kind = Object.hasOwn(BEFORE[harness], call.tool) ? BEFORE[harness][call.tool]! : null;
  return kind && runHook(harness, kind, call);
}

/** What the agent is told after the call, or null where there is nothing to tell or where no hook runs after calls of the tool. */
export const findings = async (harness: Harness, call: Call): Promise<string | null> => (Object.hasOwn(BEFORE[harness], call.tool) ? runHook(harness, "after-edit", call) : null);

/** A skill of the plugin, as its SKILL.md describes it. */
export interface Skill {
  name: string;
  description: string;
  path: string;
  content: string;
}

/** The plugin's skills. */
export const skills = (): Skill[] =>
  readdirSync(SKILLS).map((folder) => {
    const path = join(SKILLS, folder, "SKILL.md");
    const [, head, content] = /^---\r?\n(.*?)\r?\n---\r?\n(.*)$/s.exec(readFileSync(path, "utf8"))!;
    const field = (name: string) => new RegExp(`^${name}: (.*)$`, "m").exec(head!)![1]!;
    return { name: field("name"), description: field("description"), path, content: content! };
  });

/** What the plugin's code needs to know about the program that runs it. The tests pass in descriptions of other programs. */
export interface Program {
  /** The arguments of the program, or, in a worker thread of OpenCode 1, those of the thread. The first is the path to the program itself. */
  argv: string[];
  /** Whether the program's standard input is a terminal. */
  terminal: boolean;
  /** The user's home folder. */
  home: string;
  /** The command line that started the program: its arguments or, where the system gives only a single string, that string. */
  commandLine: () => Promise<string[] | string>;
}

const execute = promisify(execFile);

/** The command line that started this process. In a worker thread, `process.argv` does not contain it. */
async function commandLine(): Promise<string[] | string> {
  if (process.platform === "linux") return readFileSync("/proc/self/cmdline", "utf8").split("\0");
  if (process.platform !== "win32") {
    // Without a UTF-8 locale, ps would write each character outside ASCII as an escape sequence.
    return (await execute("/bin/ps", ["-ww", "-o", "args=", "-p", String(process.pid)], { env: { ...process.env, LC_ALL: "en_US.UTF-8" } })).stdout;
  }
  const script = `[Console]::OutputEncoding = [Text.Encoding]::UTF8; [Console]::Write((Get-CimInstance Win32_Process -Filter 'ProcessId=${process.pid}').CommandLine)`;
  const { stdout } = await execute(system32("WindowsPowerShell", "v1.0", "powershell.exe"), ["-NoProfile", "-NonInteractive", "-Command", script], { windowsHide: true });
  if (!stdout.trim()) throw new Error("Windows does not give the command line of this process");
  return stdout;
}

/** The program that runs this code. */
export const thisProgram = (): Program => {
  let line: Promise<string[] | string> | undefined;
  return { argv: process.argv, terminal: process.stdin.isTTY === true, home: homedir(), commandLine: () => (line ??= commandLine()) };
};

/** Whether `text` is one of the arguments of the command line, or the value of an argument of the form `--name=value`. */
export function isArgument(text: string, line: string[] | string): boolean {
  const plain = (value: string) => value.replaceAll("\r\n", "\n").trim();
  const wanted = plain(text);
  if (Array.isArray(line)) return line.some((argument) => plain(argument) === wanted || plain(argument.replace(/^--?[\w-]+=/, "")) === wanted);
  // In one text, an argument is found by what surrounds it: a space, a quotation mark, an equals sign, or the start or the end of the text.
  const all = plain(line);
  // On macOS, ps replaces each line break, tab and backslash with an escape sequence. A message that contains one of them is therefore compared word by word.
  if (/[\n\t\\]/.test(wanted) && (wanted.match(/[\p{L}\p{N}]+/gu) ?? []).every((word) => all.includes(word))) return true;
  return [wanted, wanted.replaceAll('"', '\\"')].some((form) => {
    for (let at = all.indexOf(form); at >= 0; at = all.indexOf(form, at + 1)) {
      if (/^$|[\s"'=]$/.test(all.slice(0, at).slice(-1)) && /^$|^[\s"']/.test(all.slice(at + form.length).slice(0, 1))) return true;
    }
    return false;
  });
}

/** The folder that holds the records of the sessions of each harness. */
const sessions = (home: string) => join(home, ".specsheriff", "sessions");

/** How long a record is kept after its last line is added, in milliseconds. */
const KEPT = 30 * 24 * 60 * 60 * 1000;

/** Deletes each record to which no line has been added for 30 days. Where a record cannot be deleted, the agent's work goes on. */
export function deleteOldRecords(home: string, now = Date.now()): void {
  const attempt = <T>(work: () => T, otherwise: T): T => {
    try {
      return work();
    } catch {
      return otherwise;
    }
  };
  for (const harness of attempt(() => readdirSync(sessions(home)), [])) {
    const folder = join(sessions(home), harness);
    for (const name of attempt(() => readdirSync(folder), [])) {
      const file = join(folder, name);
      attempt(() => name.endsWith(".jsonl") && now - statSync(file).mtimeMs > KEPT && rmSync(file), undefined);
    }
  }
}

/** A message for the record of a session. */
export interface Message {
  author: "person" | "agent";
  /** The time at which the person sent the message or the agent finished writing it. Where it is left out, it is the present time. */
  time?: Date;
  /** The folder in which the agent works. */
  cwd: string;
  text: string;
}

/**
 * Adds a message to the record of the session `session`. Only the user can read the record, because it holds what the user and the agent have written to each
 * other. Where the message cannot be written, or the session's ID cannot be the name of a file, the agent's work goes on.
 */
export function recordMessage(harness: Harness, session: string, { author, time = new Date(), cwd, text }: Message, home: string): void {
  if (!/^\w[\w-]*$/.test(session) || !text.trim()) return;
  try {
    const folder = join(sessions(home), harness);
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    appendFileSync(join(folder, `${session}.jsonl`), `${JSON.stringify({ author, time: time.toISOString(), cwd, text })}\n`, { mode: 0o600 });
  } catch {
    // The rule on the record says that the agent's work goes on (s-kx8mj6w8zznr3xh).
  }
}
