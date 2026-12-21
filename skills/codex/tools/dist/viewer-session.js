import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "./config.js";
import { viewModel } from "./view.js";
import { processTable, readServer, record, records, recordsDir, requester, startViewer } from "./viewer-life.js";
/**
 * The agent's hooks run this script (s-8hp4kz9xthqc6u8). The hook that runs when a session starts passes `start`. Where `viewerAutostart`
 * is true, the script runs what `sheriff view` runs and prints the web page's address or the refusal. The hook that runs after an edit
 * or a shell command passes `join`. In both cases, where the file `server` names a running `sheriff view` process, the script records
 * the process of the session's harness.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, "cli.js");
const mode = process.argv[2];
const root = process.argv[3] ?? process.cwd();
/** Whether the process that the file `server` names is running, by its process ID alone, which costs nothing. */
function serverRuns(dir) {
    const server = readServer(dir);
    if (!server?.port)
        return false;
    try {
        process.kill(server.pid, 0);
        return true;
    }
    catch {
        return false;
    }
}
/**
 * Records the process of the session's harness. That process is looked up once for each session that the hook's input names. Reading
 * the process table takes a fraction of a second on Windows.
 */
function join_(dir) {
    let session = "";
    try {
        if (!process.stdin.isTTY)
            session = String(JSON.parse(readFileSync(0, "utf8")).session_id ?? "");
    }
    catch {
        session = "";
    }
    if (session && records(dir).some((r) => r.sessions?.includes(session)))
        return;
    const asking = requester(processTable());
    if (asking)
        record(dir, asking, CLI, session || undefined);
}
try {
    const dir = recordsDir(root);
    if (mode === "start" && loadConfig(root).viewerAutostart) {
        viewModel(root);
        try {
            process.stdout.write(`SpecSheriff: the viewer of the specification: ${await startViewer(root, CLI)}\n`);
        }
        catch (refusal) {
            process.stdout.write(`SpecSheriff: sheriff view refused to start the viewer: ${refusal.message}\n`);
        }
    }
    else if (serverRuns(dir)) {
        join_(dir);
    }
}
catch {
    // A project that has chosen neither the Views nor the Domains extension, or that is not a git repository, has no viewer to record.
}
