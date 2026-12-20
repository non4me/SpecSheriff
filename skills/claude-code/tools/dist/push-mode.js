import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);
import {
  approvingCommit,
  git,
  nodeAt
} from "./chunk-ECNMQE6Y.js";
import "./chunk-V5EVL5CV.js";
import {
  PROJECT,
  TESTS_PASS_RULE,
  fingerprint
} from "./chunk-3E2WAFZD.js";
import "./chunk-GUQWNYGV.js";
import "./chunk-UTF2GJGU.js";
import "./chunk-DW76U43K.js";

// dist/push-mode.js
var root = process.cwd();
var show = (commit, path) => {
  const shown = git(root, "show", `${commit}:${path}`);
  return shown.ok ? shown.out : null;
};
var read = (commit, path) => {
  const text = show(commit, path);
  if (text === null)
    return void 0;
  try {
    return JSON.parse(text);
  } catch {
    return void 0;
  }
};
var nodesOf = (data) => {
  const nodes = [];
  const walk = (ns = []) => ns.forEach((n) => (nodes.push(n), walk(n.children)));
  walk(data?.nodes);
  return nodes;
};
function approved(commit) {
  const entries = read(commit, "sheriff.config.json")?.approvalStatus;
  return Array.isArray(entries) && entries.at(-1)?.status === "approved";
}
function namesPush(commit) {
  for (const node of nodesOf(read(commit, PROJECT))) {
    const approval = nodeAt(root, commit, node.sid)?.node.approval;
    if (!approval)
      continue;
    const added = approvingCommit(root, node.sid, approval, commit);
    if (!added)
      continue;
    const linked = nodesOf(read(added, PROJECT)).find((n) => n.sid === node.sid);
    if (!linked?.refs?.some((r) => r.type === "refines" && r.to === TESTS_PASS_RULE))
      continue;
    const wording = fingerprint(node) === approval.fingerprint ? node : earlierWording(commit, node.sid, approval.fingerprint);
    const list = wording?.list;
    const valueOf = (m) => m && typeof m === "object" ? m[list?.property ?? ""] : m;
    if (list?.members?.some((m) => valueOf(m) === "push"))
      return true;
  }
  return false;
}
function earlierWording(commit, sid, print) {
  for (const sha of git(root, "log", "--format=%H", commit, "--", PROJECT).out.split("\n").filter(Boolean)) {
    const node = nodesOf(read(sha, PROJECT)).find((n) => n.sid === sid);
    if (node && fingerprint(node) === print)
      return node;
  }
  return void 0;
}
var args = process.argv.slice(2);
var reasons = [];
var meeting = [];
for (let i = 0; i + 1 < args.length; i += 2) {
  const [ref, commit] = [args[i], args[i + 1]];
  const why = [
    ...approved(commit) ? [] : ["the specification is a draft"],
    ...namesPush(commit) ? [] : ["the project's own guidelines do not name a push as the moment at which the tests run"]
  ];
  if (!why.length)
    meeting.push(commit);
  else
    reasons.push(`${ref}: ${why.join(", and ")}`);
}
for (const line of meeting.length ? [...new Set(meeting)].map((c) => `run ${c}`) : reasons)
  process.stdout.write(`${line}
`);
process.exit(meeting.length ? 0 : 3);
