import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);
import {
  processTable,
  readServer,
  record,
  records,
  recordsDir,
  requester,
  startViewer,
  viewModel
} from "./chunk-AZL2YBBB.js";
import "./chunk-ECNMQE6Y.js";
import "./chunk-V5EVL5CV.js";
import "./chunk-3E2WAFZD.js";
import {
  loadConfig
} from "./chunk-GUQWNYGV.js";
import "./chunk-UTF2GJGU.js";
import "./chunk-DW76U43K.js";

// dist/viewer-session.js
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
var HERE = dirname(fileURLToPath(import.meta.url));
var CLI = join(HERE, "cli.js");
var mode = process.argv[2];
var root = process.argv[3] ?? process.cwd();
function serverRuns(dir) {
  const server = readServer(dir);
  if (!server?.port)
    return false;
  try {
    process.kill(server.pid, 0);
    return true;
  } catch {
    return false;
  }
}
function join_(dir) {
  let session = "";
  try {
    if (!process.stdin.isTTY)
      session = String(JSON.parse(readFileSync(0, "utf8")).session_id ?? "");
  } catch {
    session = "";
  }
  if (session && records(dir).some((r) => r.sessions?.includes(session)))
    return;
  const asking = requester(processTable());
  if (asking)
    record(dir, asking, CLI, session || void 0);
}
try {
  const dir = recordsDir(root);
  if (mode === "start" && loadConfig(root).viewerAutostart) {
    viewModel(root);
    try {
      process.stdout.write(`SpecSheriff: the viewer of the specification: ${await startViewer(root, CLI)}
`);
    } catch (refusal) {
      process.stdout.write(`SpecSheriff: sheriff view refused to start the viewer: ${refusal.message}
`);
    }
  } else if (serverRuns(dir)) {
    join_(dir);
  }
} catch {
}
