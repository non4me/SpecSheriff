import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig, ownerSettings, strictDefault } from "./config.ts";
import { viewModel } from "./view.ts";
import { processTable, readServer, record, records, recordsDir, requester, running, startViewer } from "./viewer-life.ts";

/**
 * The agent's hooks run this script (s-8hp4kz9xthqc6u8). The hook that runs when a session starts passes `start`. The script then
 * acts only in a project that has chosen the Views or the Domains extension. Where `viewerAutostart` is true, it runs what
 * `sheriff view` runs and prints the web page's address or the refusal. Otherwise, it records the process of the session's harness
 * where the file `server` names a running `sheriff view` process. The hook that runs after an edit or a shell command passes `join`.
 * The script then makes the same record, whatever the project's settings say.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, "cli.js");
const mode = process.argv[2];
const root = process.argv[3] ?? process.cwd();

/** Whether the process that the file `server` names is running, by its process ID alone, which costs nothing. */
function serverRuns(dir: string): boolean {
  const server = readServer(dir);
  if (!server?.port) return false;
  try {
    process.kill(server.pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Records the process of the session's harness. That process is looked up once for each session. The hook's input names the session in the
 * field `session_id` or, in Antigravity, `conversationId`. Reading the process table takes a fraction of a second on Windows.
 */
function join_(dir: string): void {
  let session = "";
  try {
    if (!process.stdin.isTTY) {
      const input = JSON.parse(readFileSync(0, "utf8"));
      session = String(input.session_id ?? input.conversationId ?? "");
    }
  } catch {
    session = "";
  }
  if (session && records(dir).some((r) => r.sessions?.includes(session))) return;
  const table = processTable();
  // The operating system can give the ID of a process that has ended to another process, which started at a different time.
  const server = readServer(dir);
  if (!server || !running(table, server.pid, server.started)) return;
  const asking = requester(table, process.pid, true);
  if (asking) record(dir, asking, CLI, session || undefined);
}

try {
  const dir = recordsDir(root);
  // After an edit or a shell command, the session is recorded whatever the settings say, even where they cannot be read.
  const config = mode === "start" ? loadConfig(root) : null;
  const chosen = config && ownerSettings(config, strictDefault(root)).extensions;
  const acts = !chosen || chosen.has("views") || chosen.has("domains");
  if (acts && config?.viewerAutostart) {
    try {
      // This first reading of the specification refuses what `sheriff view` refuses before it starts the viewer.
      viewModel(root);
      process.stdout.write(`SpecSheriff: the viewer of the specification: ${await startViewer(root, CLI, { byHook: true })}\n`);
    } catch (refusal) {
      process.stdout.write(`SpecSheriff: sheriff view refused to start the viewer: ${(refusal as Error).message}\n`);
    }
  } else if (acts && serverRuns(dir)) {
    join_(dir);
  }
} catch {
  // Outside a git repository, there is no viewer to record. Where the settings cannot be read, a session start does nothing here.
}
