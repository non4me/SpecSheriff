import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);
import {
  noneAlone,
  readCode,
  tagOf
} from "./chunk-V5EVL5CV.js";
import {
  APPROVAL_RULE,
  EXTENSION,
  PROJECT,
  SID,
  TESTS_PASS_RULE,
  builtStatuses,
  fingerprint,
  incoming,
  isArchive,
  isContainer,
  locations,
  missingExtensions,
  noCommentGlobs,
  ownersOf,
  partOf,
  schemaRefusals,
  statusNow,
  testsRunRule,
  unchosenExtensions,
  versionRefusals,
  writtenVersion
} from "./chunk-WARSEKRB.js";
import {
  canonical,
  cellNodes,
  loadConfig,
  loadSpecification,
  readsAs,
  specPaths,
  specificationOf,
  withTaken,
  writeSpecFile,
  writesGuidelines
} from "./chunk-XLZRCDFC.js";
import {
  matchesGlob
} from "./chunk-UTF2GJGU.js";

// dist/diff.js
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
var EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
function git(root, ...args) {
  const run = spawnSync("git", ["-c", "core.quotePath=false", ...args], { cwd: root, encoding: "utf8", maxBuffer: 1 << 28, windowsHide: true });
  return { ok: run.status === 0, out: run.stdout ?? "" };
}
function unquoted(path) {
  if (!path.startsWith('"') || !path.endsWith('"'))
    return path;
  const escapes = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13, '"': 34, "\\": 92 };
  const bytes = [];
  for (let i = 1; i < path.length - 1; i++) {
    if (path[i] !== "\\") {
      bytes.push(...Buffer.from(path[i], "utf8"));
      continue;
    }
    const next = path[++i];
    if (/[0-7]/.test(next)) {
      bytes.push(parseInt(path.slice(i, i + 3), 8));
      i += 2;
    } else
      bytes.push(escapes[next] ?? next.charCodeAt(0));
  }
  return Buffer.from(bytes).toString("utf8");
}
function base(root) {
  return git(root, "rev-parse", "--verify", "-q", "HEAD").ok ? "HEAD" : EMPTY_TREE;
}
function before(root, path) {
  const shown = git(root, "show", `${base(root)}:${path}`);
  return shown.ok ? shown.out : null;
}
var listedFiles = (out) => out.split("\0").filter((p) => p && !p.endsWith("/"));
function trackedFiles(root) {
  const listed = git(root, "ls-files", "-z", "--cached", "--others", "--exclude-standard");
  return [...new Set(listedFiles(listed.out))].sort();
}
function changes(root) {
  const out = [];
  let current = null;
  let oldAt = 0;
  let newAt = 0;
  let inHunk = false;
  for (const raw of git(root, "diff", base(root), "-U0", "-M", "--no-color", "--no-ext-diff").out.split("\n")) {
    if (raw.startsWith("diff --git ")) {
      const m = / ("b\/(?:[^"\\]|\\.)*"|b\/.*)$/.exec(raw);
      current = { path: m ? unquoted(m[1]).slice(2) : "", added: [], removed: [] };
      out.push(current);
      inHunk = false;
    } else if (!current)
      continue;
    else if (inHunk && (raw.startsWith("-") || raw.startsWith("+"))) {
      if (raw.startsWith("-"))
        current.removed.push({ line: oldAt++, text: raw.slice(1) });
      else
        current.added.push({ line: newAt++, text: raw.slice(1) });
    } else if (raw.startsWith("rename from "))
      current.before = unquoted(raw.slice("rename from ".length));
    else if (raw.startsWith("+++ "))
      current.path = raw === "+++ /dev/null" ? current.path : unquoted(raw.slice(4)).slice(2);
    else if (raw.startsWith("--- ")) {
      const was = unquoted(raw.slice(4)).slice(2);
      if (raw !== "--- /dev/null" && !current.before && was !== current.path)
        current.before = was;
    } else if (raw.startsWith("@@")) {
      const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw);
      oldAt = Number(m[1]);
      newAt = Number(m[2]);
      inHunk = true;
    }
  }
  for (const path of listedFiles(git(root, "ls-files", "-z", "--others", "--exclude-standard").out)) {
    let text;
    try {
      if (!lstatSync(join(root, path)).isFile())
        continue;
      text = readFileSync(join(root, path), "utf8");
    } catch {
      continue;
    }
    const lines2 = text.split("\n");
    if (lines2.at(-1) === "")
      lines2.pop();
    out.push({ path, added: lines2.map((text2, i) => ({ line: i + 1, text: text2 })), removed: [] });
  }
  return out;
}

// dist/approvals.js
import { existsSync as existsSync2, readFileSync as readFileSync3 } from "node:fs";
import { join as join3 } from "node:path";

// dist/history-cache.js
import { spawnSync as spawnSync2 } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync as readFileSync2, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join as join2 } from "node:path";
var HASH = /^[0-9a-f]{40,64}$/;
var LIMIT = 64 << 20;
var stores = /* @__PURE__ */ new Map();
function readCache(file) {
  try {
    if (statSync(file).size > LIMIT)
      return empty();
    const data = JSON.parse(readFileSync2(file, "utf8"));
    return { outputs: data.outputs ?? {}, texts: data.texts ?? {}, picks: data.picks ?? {} };
  } catch {
    return empty();
  }
}
var empty = () => ({ outputs: {}, texts: {}, picks: {} });
function store(root) {
  let found = stores.get(root);
  if (!found) {
    const dir = spawnSync2("git", ["rev-parse", "--absolute-git-dir"], { cwd: root, encoding: "utf8", windowsHide: true });
    const file = dir.status === 0 ? join2(dir.stdout.trim(), "specsheriff", "history.json") : "";
    found = { file, cache: file ? readCache(file) : empty(), changed: /* @__PURE__ */ new Set(), dirty: false };
    if (!stores.size)
      process.once("exit", saveAll);
    stores.set(root, found);
  }
  return found;
}
function saveAll() {
  for (const s of stores.values()) {
    if (!s.dirty || !s.file)
      continue;
    s.dirty = false;
    const disk = readCache(s.file);
    const picks = { ...disk.picks };
    for (const option of s.changed)
      picks[option] = s.cache.picks[option];
    const merged = { outputs: { ...disk.outputs, ...s.cache.outputs }, texts: { ...disk.texts, ...s.cache.texts }, picks };
    const temporary = `${s.file}.${process.pid}`;
    try {
      mkdirSync(join2(s.file, ".."), { recursive: true });
      writeFileSync(temporary, JSON.stringify(merged));
      renameSync(temporary, s.file);
    } catch {
      rmSync(temporary, { force: true });
    }
  }
}
function markDirty(s) {
  if (s.dirty)
    return;
  s.dirty = true;
  setTimeout(saveAll, 0).unref();
}
function cachedGit(root, pin, ...args) {
  if (!HASH.test(pin))
    return git(root, ...args);
  const s = store(root);
  const key = args.join("\0");
  const id = s.cache.outputs[key];
  const text = id === void 0 ? void 0 : s.cache.texts[id];
  if (text)
    return { ok: text[0], out: text[1] };
  const run = git(root, ...args);
  const newId = createHash("sha256").update(`${run.ok}\0${run.out}`).digest("hex").slice(0, 32);
  s.cache.outputs[key] = newId;
  s.cache.texts[newId] = [run.ok, run.out];
  markDirty(s);
  return run;
}
var lines = /* @__PURE__ */ new Map();
function inLine(root, base2, from) {
  const key = [root, base2, from].join("\0");
  const known = lines.get(key);
  if (known !== void 0)
    return known;
  const listed = git(root, "rev-list", "--parents", `${base2}..${from}`);
  const parents = new Map(listed.out.split("\n").filter(Boolean).map((l) => [l.split(" ")[0], l.split(" ").slice(1)]));
  let at = from;
  let seen = 0;
  while (listed.ok && at !== base2 && parents.get(at)?.length === 1) {
    at = parents.get(at)[0];
    seen++;
  }
  const line = listed.ok && at === base2 && seen === parents.size;
  lines.set(key, line);
  return line;
}
function cachedPicks(root, from, option = "") {
  const s = store(root);
  const cached = s.cache.picks[option];
  if (cached?.base === from)
    return cached.commits;
  const log = (range) => git(root, "log", "--format=%H", ...option ? [option] : [], range, "--", "specs/");
  let commits;
  if (cached && inLine(root, cached.base, from)) {
    const added = log(`${cached.base}..${from}`);
    if (added.ok)
      commits = [...added.out.split("\n").filter(Boolean), ...cached.commits];
  }
  if (!commits) {
    const all = log(from);
    if (!all.ok)
      return [];
    commits = all.out.split("\n").filter(Boolean);
  }
  s.cache.picks[option] = { base: from, commits };
  s.changed.add(option);
  markDirty(s);
  return commits;
}

// dist/approvals.js
var APPROVALS = "specs/_approvals.jsonl";
var CONFIRMATIONS = "specs/_confirmations.jsonl";
var UNION_LINE = `${APPROVALS} merge=union`;
var isUnionLine = (line) => line.trim().split(/\s+/).join(" ") === UNION_LINE;
function parseJournal(text, name = APPROVALS) {
  return text.split("\n").filter((line) => line.trim()).map((line, i) => {
    let value;
    try {
      value = JSON.parse(line);
    } catch (error) {
      throw new Error(`${name}: line ${i + 1}: ${error.message}`);
    }
    const { owner, by, ...rest } = value;
    return { ...rest, by: by ?? owner };
  });
}
function journal(root, ref) {
  const read = (path) => {
    if (ref === void 0)
      return existsSync2(join3(root, path)) ? readFileSync3(join3(root, path), "utf8") : "";
    const shown = cachedGit(root, ref, "show", `${ref}:${path}`);
    return shown.ok ? shown.out : "";
  };
  return [...parseJournal(read(APPROVALS)), ...parseJournal(read(CONFIRMATIONS), CONFIRMATIONS)];
}
function inForce(node, print) {
  return node.approval?.fingerprint === print && !node.approval.withdrawnBy;
}
var now = () => (/* @__PURE__ */ new Date()).toISOString().replace(/\.\d{3}Z$/, "Z");
function setApproval(node, approval) {
  const entries = Object.entries(node).filter(([k]) => k !== "approval");
  const after = entries.findIndex(([k]) => k === "status") + 1;
  entries.splice(after || entries.length, 0, ["approval", approval]);
  for (const k of Object.keys(node))
    delete node[k];
  Object.assign(node, Object.fromEntries(entries));
}
function moveApprovals(spec, lines2) {
  if (!lines2.length)
    return;
  for (const [sid, { node, file, cell }] of spec.nodes) {
    if (file.taken || node.approval || isContainer(node.kind))
      continue;
    const own = lines2.findLast((l) => l.sid === sid && l.fingerprint === fingerprint(node, cell));
    const last = own && !own.withdrawn ? own : lines2.findLast((l) => l.sid === sid && !l.withdrawn);
    if (!last)
      continue;
    const withdrawal = lines2.slice(lines2.lastIndexOf(last) + 1).findLast((l) => l.sid === sid && l.fingerprint === last.fingerprint && l.withdrawn);
    setApproval(node, { fingerprint: last.fingerprint, by: last.by, ...withdrawal ? { withdrawnBy: withdrawal.by } : {} });
  }
}
function adds(now2, was) {
  if (!now2)
    return false;
  return !was || now2.fingerprint !== was.fingerprint || now2.by !== was.by || !now2.withdrawnBy && !!was.withdrawnBy;
}
function addedApprovals(spec, parent) {
  const added = [];
  for (const [sid, { node, file }] of spec.nodes) {
    if (file.taken)
      continue;
    const now2 = node.approval;
    if (now2 && adds(now2, parent?.nodes.get(sid)?.node.approval))
      added.push({ sid, approval: now2 });
  }
  return added;
}
function approve(root, sids, { me, withdraw = false }) {
  const spec = loadSpecification(root);
  for (const sid of sids) {
    const at = spec.nodes.get(sid);
    if (!at)
      throw new Error(`${sid}: no node in the files that the repository keeps holds this sid`);
    if (at.file.taken) {
      throw new Error(`${sid}: no node in the files that the repository keeps holds this sid: it names a node of the SpecSheriff guidelines or of a chosen extension, which this project takes from the plugin and which is approved only where it is written`);
    }
    if (isContainer(at.node.kind)) {
      throw new Error(`${sid}: a ${at.node.kind === "header" ? "domain's header" : "section"}, whose status is built from the nodes under it, so nobody approves it`);
    }
    if (withdraw)
      continue;
    const owners = ownersOf(spec, sid);
    if (!owners.length)
      throw new Error(`${sid}: no owner is named for this node`);
    if (!owners.includes(me))
      throw new Error(`${sid}: its owners are ${owners.join(", ")}, not ${me}`);
  }
  const named = withdraw ? sids : sids.flatMap((sid) => [sid, ...cellNodes(spec.nodes.get(sid).node).map((c) => c.node.sid)]);
  const changed = /* @__PURE__ */ new Set();
  const updatedAt = now();
  for (const sid of named) {
    const at = spec.nodes.get(sid);
    const was = JSON.stringify(at.node);
    const approval = at.node.approval;
    if (withdraw) {
      if (approval && !approval.withdrawnBy) {
        setApproval(at.node, { fingerprint: approval.fingerprint, by: approval.by, ...approval.byReviewer ? { byReviewer: true } : {}, withdrawnBy: me, updatedAt });
      }
      at.node.status = "draft";
    } else {
      const print = fingerprint(at.node, at.cell);
      if (!inForce(at.node, print) || approval?.byReviewer)
        setApproval(at.node, { fingerprint: print, by: me, updatedAt });
      at.node.status = "approved";
    }
    if (JSON.stringify(at.node) !== was)
      changed.add(at.file.path);
  }
  for (const f of spec.files)
    if (changed.has(f.path))
      writeSpecFile(root, f);
}

// dist/reindex.js
import { randomInt } from "node:crypto";
import { existsSync as existsSync5, mkdirSync as mkdirSync2, readFileSync as readFileSync6, rmSync as rmSync2, writeFileSync as writeFileSync2 } from "node:fs";
import { dirname, join as join6 } from "node:path";

// dist/json-text.js
function parse(text) {
  let at = 0;
  const starts = [0];
  for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", i + 1))
    starts.push(i + 1);
  const lineAt = (i) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = lo + hi + 1 >> 1;
      if (starts[mid] <= i)
        lo = mid;
      else
        hi = mid - 1;
    }
    return lo + 1;
  };
  const fail = (what) => {
    throw new Error(`line ${lineAt(at)}: ${what}`);
  };
  const space = () => {
    while (/\s/.test(text[at] ?? ""))
      at++;
  };
  const string = () => {
    const match = /^"(?:[^"\\\u0000-\u001f]|\\.)*"/.exec(text.slice(at));
    if (!match)
      fail("a string expected");
    at += match[0].length;
    return JSON.parse(match[0]);
  };
  const value = () => {
    space();
    const c = text[at];
    if (c === "{") {
      at++;
      const entries = [];
      space();
      if (text[at] === "}")
        return at++, { kind: "object", entries };
      for (; ; ) {
        space();
        const line = lineAt(at);
        const key = string();
        space();
        if (text[at++] !== ":")
          fail("':' expected");
        entries.push({ key, line, value: value() });
        space();
        const next = text[at++];
        if (next === "}")
          return { kind: "object", entries };
        if (next !== ",")
          fail("',' or '}' expected");
      }
    }
    if (c === "[") {
      at++;
      const items = [];
      space();
      if (text[at] === "]")
        return at++, { kind: "array", items };
      for (; ; ) {
        items.push(value());
        space();
        const next = text[at++];
        if (next === "]")
          return { kind: "array", items };
        if (next !== ",")
          fail("',' or ']' expected");
      }
    }
    if (c === '"')
      return { kind: "scalar", value: string() };
    const match = /^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(text.slice(at));
    if (!match)
      return fail("a value expected");
    at += match[0].length;
    return { kind: "scalar", value: JSON.parse(match[0]) };
  };
  const root = value();
  space();
  if (at < text.length)
    fail("nothing expected after the value");
  return root;
}
var pointer = (path, key) => `${path}/${String(key).replace(/~/g, "~0").replace(/\//g, "~1")}`;
function keysTwice(text) {
  const found = [];
  const walk = (node, path) => {
    if (node.kind === "array")
      node.items.forEach((item, i) => walk(item, pointer(path, i)));
    if (node.kind !== "object")
      return;
    const lines2 = /* @__PURE__ */ new Map();
    for (const entry of node.entries) {
      lines2.set(entry.key, [...lines2.get(entry.key) ?? [], entry.line]);
      walk(entry.value, pointer(path, entry.key));
    }
    for (const [key, at] of lines2)
      if (at.length > 1)
        found.push({ path, key, lines: at });
  };
  walk(parse(text), "");
  return found;
}
function jsonEqual(a, b) {
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => jsonEqual(x, b[i]));
  }
  if (a !== null && b !== null && typeof a === "object" && typeof b === "object") {
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((k) => k in b && jsonEqual(a[k], b[k]));
  }
  return a === b;
}
function merge(a, b) {
  if (jsonEqual(a, b))
    return a;
  if (Array.isArray(a) && Array.isArray(b))
    return [...a, ...b.filter((x) => !a.some((y) => jsonEqual(x, y)))];
  const isObject2 = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
  if (isObject2(a) && isObject2(b)) {
    const out = { ...a };
    for (const [k, v] of Object.entries(b))
      out[k] = k in out ? merge(out[k], v) : v;
    return out;
  }
  throw new Error("cannot merge");
}
function mergeKeys(text) {
  const merged = [];
  const build = (node, path) => {
    if (node.kind === "scalar")
      return node.value;
    if (node.kind === "array")
      return node.items.map((item, i) => build(item, pointer(path, i)));
    const out = {};
    const lines2 = /* @__PURE__ */ new Map();
    for (const { key, line, value } of node.entries) {
      const built = build(value, pointer(path, key));
      const before2 = lines2.get(key);
      lines2.set(key, [...before2 ?? [], line]);
      if (!before2) {
        out[key] = built;
        continue;
      }
      try {
        out[key] = merge(out[key], built);
      } catch {
        throw new Error(`"${key}" at ${path || "/"} cannot be merged: line ${before2.at(-1)}: ${JSON.stringify(out[key])}; line ${line}: ${JSON.stringify(built)}`);
      }
    }
    for (const [key, at] of lines2)
      if (at.length > 1)
        merged.push({ path, key, lines: at });
    return out;
  };
  return { value: build(parse(text), ""), merged };
}

// dist/lists.js
import { existsSync as existsSync4, readFileSync as readFileSync5 } from "node:fs";
import { join as join5 } from "node:path";

// dist/approved-wording.js
function approvedWordings(root, spec) {
  const named = [];
  const history = /* @__PURE__ */ new Map();
  const cache = /* @__PURE__ */ new Map();
  let head;
  const headRef = () => (head ??= git(root, "rev-parse", "-q", "--verify", "HEAD^{commit}").out.trim()) || "HEAD";
  function* versions(sid) {
    let read = history.get(sid);
    if (!read)
      history.set(sid, read = { found: [], commits: 0 });
    const commits = commitsOf(root, headRef());
    for (let i = 0; ; i++) {
      while (i >= read.found.length && read.commits < commits.length) {
        const at = nodeAt(root, commits[read.commits++], sid);
        if (at)
          read.found.push(at);
      }
      if (i >= read.found.length)
        return;
      yield read.found[i];
    }
  }
  const held = (sid, print) => {
    const now2 = spec.nodes.get(sid);
    if (now2 && fingerprint(now2.node, now2.cell) === print)
      return now2.node;
    for (const v of versions(sid))
      if (fingerprint(v.node, v.cell) === print)
        return v.node;
    return void 0;
  };
  const wording = (sid) => {
    if (cache.has(sid))
      return cache.get(sid);
    const last = spec.nodes.get(sid)?.node.approval;
    let found = last ? held(sid, last.fingerprint) : void 0;
    if (last && !found) {
      const earlier = [...new Set([...versions(sid)].flatMap((v) => v.node.approval ? [v.node.approval.fingerprint] : []))].filter((p) => p !== last.fingerprint);
      for (const print of earlier)
        if (found = held(sid, print))
          break;
      named.push(sid);
    }
    cache.set(sid, found);
    return found;
  };
  const links = (sid) => {
    const at = spec.nodes.get(sid);
    const now2 = at?.node.refs ?? [];
    const commit = at?.node.approval ? approvingCommit(root, sid, at.node.approval, headRef()) : void 0;
    return commit ? nodeAt(root, commit, sid)?.node.refs ?? now2 : now2;
  };
  return { wording, links, named };
}
function nodeAt(root, commit, sid) {
  if (!HASH.test(commit))
    return readNodeAt(root, commit, sid);
  const key = [root, commit, sid].join("\0");
  if (!nodes.has(key))
    nodes.set(key, readNodeAt(root, commit, sid));
  const kept = nodes.get(key);
  return kept && structuredClone(kept);
}
var nodes = /* @__PURE__ */ new Map();
function readNodeAt(root, commit, sid) {
  const paths = cachedGit(root, commit, "grep", "-l", "-F", sid, commit, "--", "specs/").out.split("\n").filter(Boolean).map((p) => p.slice(commit.length + 1));
  const files = [];
  for (const path of paths.filter((p) => p.endsWith(".json") && !p.startsWith("specs/_archive/"))) {
    const shown = cachedGit(root, commit, "show", `${commit}:${path}`);
    if (!shown.ok)
      continue;
    try {
      files.push({ path, data: JSON.parse(shown.out) });
    } catch {
      continue;
    }
  }
  renameEarlier(files);
  const spec = specificationOf(files);
  moveApprovals(spec, journal(root, commit).filter((l) => l.sid === sid));
  const at = spec.nodes.get(sid);
  return at ? { node: at.node, ...at.cell ? { cell: at.cell } : {} } : void 0;
}
function approvingCommit(root, sid, approval, ref = "HEAD") {
  const start = HASH.test(ref) ? ref : git(root, "rev-parse", "-q", "--verify", `${ref}^{commit}`).out.trim();
  const key = [root, sid, start, JSON.stringify(approval)].join("\0");
  if (start && approvingCommits.has(key))
    return approvingCommits.get(key);
  const from = start || ref;
  const parentOf = (commit) => cachedGit(root, commit, "rev-parse", "-q", "--verify", `${commit}^1`).out.trim();
  const at = (commit) => commit ? nodeAt(root, commit, sid)?.node.approval : void 0;
  const same = (a) => a?.fingerprint === approval.fingerprint && a.by === approval.by;
  const search = () => {
    if (adds(approval, at(from)))
      return void 0;
    const candidates = /* @__PURE__ */ new Set([...commitsOf(root, from, `-S${approval.fingerprint}`), ...commitsOf(root, from, "-SwithdrawnBy")]);
    for (const commit of commitsOf(root, from).filter((c) => candidates.has(c))) {
      const now2 = at(commit);
      if (same(now2) && adds(now2, at(parentOf(commit))))
        return commit;
    }
    return void 0;
  };
  const found = search();
  if (start)
    approvingCommits.set(key, found);
  return found;
}
var approvingCommits = /* @__PURE__ */ new Map();
function commitsOf(root, commit, option = "") {
  if (HASH.test(commit))
    return cachedPicks(root, commit, option);
  return git(root, "log", "--format=%H", ...option ? [option] : [], commit, "--", "specs/").out.split("\n").filter(Boolean);
}

// dist/bindings.js
import { existsSync as existsSync3, readFileSync as readFileSync4 } from "node:fs";
import { join as join4 } from "node:path";
var BINDINGS = "sheriff.bindings.json";
var isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
function readBindings(root) {
  return parseBindings(existsSync3(join4(root, BINDINGS)) ? readFileSync4(join4(root, BINDINGS), "utf8") : null);
}
function parseBindings(text) {
  const out = { entries: /* @__PURE__ */ new Map(), lines: /* @__PURE__ */ new Map(), problems: [], entryProblems: /* @__PURE__ */ new Map() };
  if (text === null)
    return out;
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    out.problems.push({ line: null, message: "is not valid JSON" });
    return out;
  }
  if (!isObject(data) || !Object.values(data).every((v) => Array.isArray(v) && v.every((s) => typeof s === "string"))) {
    out.problems.push({ line: null, message: "is not a JSON object whose every key, a path, maps to a list of SpecTags, each a string" });
    return out;
  }
  const lines2 = text.split("\n");
  for (const [path, strings] of Object.entries(data)) {
    const line = lines2.findIndex((l) => l.includes(JSON.stringify(path))) + 1 || 1;
    const problems = [];
    const tags = strings.map((s) => tagOf(s, line, problems)).filter((t) => t !== null);
    noneAlone(tags, problems);
    out.entries.set(path, tags);
    out.lines.set(path, line);
    out.entryProblems.set(path, problems);
  }
  return out;
}

// dist/lists.js
function codeReader(root, spec, bindings = readBindings(root)) {
  const noComments = noCommentFormats(root, spec);
  return async (path, text) => {
    const file = await readCode(path, text, { allowsComments: !noComments(path) });
    if (file?.whole && noComments(path)) {
      file.fileTags = bindings.entries.get(path) ?? [];
      file.fromBindings = true;
    }
    return file;
  };
}
function noCommentFormats(root, spec) {
  const globs = noCommentGlobs(spec, approvedWordings(root, spec));
  return (path) => path.endsWith(".json") || globs.some((g) => matchesGlob(path, g));
}
async function readAll(root, paths, read) {
  const files = [];
  for (const path of paths) {
    const file = await read(path, readFileSync5(join5(root, path), "utf8"));
    if (file)
      files.push(file);
  }
  return files;
}
var allSymbols = (symbols) => symbols.flatMap((s) => [s, ...allSymbols(s.inner)]);
async function readOwnTools(root, config, spec, read = codeReader(root, spec)) {
  const reads = (path) => readsAs(config, path);
  const tools = [...config.checks, ...config.generators];
  const matches = (globs, path) => globs.some((g) => matchesGlob(path, g));
  const tracked = trackedFiles(root).filter((p) => existsSync4(join5(root, p)) && reads(p) === null);
  const tests = tracked.filter((p) => tools.some((t) => matches(t.tests, p)));
  const code = tracked.filter((p) => !tests.includes(p) && tools.some((t) => matches(t.code, p)));
  return { codeFiles: await readAll(root, code, read), testFiles: await readAll(root, tests, read) };
}
async function readBound(root, config, spec) {
  const reads = (path) => readsAs(config, path);
  const read = codeReader(root, spec);
  const tracked = trackedFiles(root).filter((p) => existsSync4(join5(root, p)));
  const own = await readOwnTools(root, config, spec, read);
  return {
    codeFiles: [...await readAll(root, tracked.filter((p) => reads(p) === "code"), read), ...own.codeFiles],
    testFiles: [...await readAll(root, tracked.filter((p) => reads(p) === "tests"), read), ...own.testFiles]
  };
}
function boundLists(codeFiles, testFiles) {
  const code = /* @__PURE__ */ new Map();
  for (const file of codeFiles) {
    for (const t of file.fileTags) {
      if (!t.sid)
        continue;
      if (!code.has(t.sid))
        code.set(t.sid, /* @__PURE__ */ new Set());
      code.get(t.sid).add(file.path);
    }
    for (const s of allSymbols(file.symbols))
      for (const t of s.tags) {
        if (!t.sid)
          continue;
        if (!code.has(t.sid))
          code.set(t.sid, /* @__PURE__ */ new Set());
        code.get(t.sid).add(file.path);
      }
  }
  const tests = /* @__PURE__ */ new Map();
  for (const file of testFiles)
    for (const t of file.tests) {
      if (!t.sid)
        continue;
      if (!tests.has(t.sid))
        tests.set(t.sid, /* @__PURE__ */ new Set());
      tests.get(t.sid).add(`${file.path}::${t.name}`);
    }
  return { code, tests };
}

// dist/reindex.js
var EARLIER_MAP = "specs/_viewer/";
function removeEarlierMap(root, remove = (path) => rmSync2(path, { recursive: true, force: true })) {
  const path = join6(root, EARLIER_MAP);
  if (!existsSync5(path))
    return { removed: [], failed: [] };
  try {
    remove(path);
    return { removed: [EARLIER_MAP], failed: [] };
  } catch (failure) {
    return { removed: [], failed: [{ path: EARLIER_MAP, reason: String(failure?.message ?? failure) }] };
  }
}
function replaceApprovingRule(root, files, report) {
  const project = files.find((f) => f.path === PROJECT);
  const settingsPath = join6(root, "sheriff.config.json");
  const settings = JSON.parse(readFileSync6(settingsPath, "utf8"));
  if (!project || Array.isArray(settings.approvalStatus) && settings.approvalStatus.length)
    return false;
  const removed = [];
  const refining = (n, to) => n.refs?.some((r) => r.type === "refines" && r.to === to);
  const strip = (ns) => ns.filter((n) => {
    if (refining(n, APPROVAL_RULE))
      return removed.push(n), false;
    if (n.children)
      n.children = strip(n.children);
    return true;
  });
  project.data.nodes = strip(project.data.nodes ?? []);
  if (!removed.length)
    return false;
  const archivePath = "specs/_archive/guidelines.json";
  const archive = () => {
    let f = files.find((x) => x.path === archivePath);
    if (!f)
      files.push(f = { path: archivePath, data: { schemaVersion: writtenVersion(), scope: "_guidelines", section: "guidelines", nodes: [] } });
    return f;
  };
  const date = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
  for (const rule of removed) {
    const { sid: _, refs, ...rest } = rule;
    const entry = (reason) => archive().data.nodes.push({ ...rest, refs: (refs ?? []).filter((r) => !r.from), archived: { date, reason } });
    if (statusNow(rule.status) === "approved" && rule.approval) {
      settings.approvalStatus = [{ status: "approved", by: rule.approval.by }];
      entry("Replaced by the entry in `sheriff.config.json` that records the specification's approval status");
    } else if (rule.approval)
      entry("The specification's approval status is recorded in `sheriff.config.json`");
  }
  if (settings.approvalStatus) {
    writeFileSync2(settingsPath, JSON.stringify(settings, null, 2) + "\n");
    report.written.push("sheriff.config.json");
  }
  const all = [];
  const walk = (ns = []) => ns.forEach((n) => (all.push(n), walk(n.children)));
  walk(project.data.nodes);
  const top = project.data.nodes[0];
  if (!top || all.some((n) => refining(n, TESTS_PASS_RULE)))
    return false;
  top.children = [...top.children ?? [], { location: "", ...testsRunRule() }];
  return true;
}
function addedTestsRule(files) {
  const top = files.find((f) => f.path === PROJECT)?.data.nodes[0];
  return (top?.children ?? []).filter((n) => n.title === "When the tests run" && n.refs?.some((r) => r.type === "refines" && r.to === TESTS_PASS_RULE)).map((n) => n.sid).slice(-1);
}
var ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";
function newSid(taken) {
  for (; ; ) {
    let sid = "s-";
    for (let i = 0; i < 15; i++)
      sid += ALPHABET[randomInt(ALPHABET.length)];
    if (!taken.has(sid))
      return taken.add(sid), sid;
  }
}
var RENAMED_KEYS = { id: "location", rationale: "reason" };
var RENAMED_KINDS = { rule: "TextRule", domain: "header" };
function rewrittenList(list) {
  const isObject2 = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
  const renamed = (v, to) => Object.fromEntries(Object.entries(v).map(([k, x]) => [k === "declaration" ? to : k, x]));
  return Object.fromEntries(Object.entries(list).flatMap(([k, v]) => {
    if (k === "declaredIn" && isObject2(v)) {
      if (v.file === EXTENSION && typeof v.declaration === "string" && /^#?\/kinds$/.test(v.declaration))
        return [];
      return String(v.file).endsWith(".json") ? [["jsonSchema", renamed(v, "pointer")]] : [["valueList", renamed(v, "symbol")]];
    }
    if (k === "jsonSchema" && isObject2(v))
      return [[k, renamed(v, "pointer")]];
    if (k === "valueList" && isObject2(v))
      return [[k, renamed(v, "symbol")]];
    return [[k, v]];
  }));
}
function renamedExtension(root) {
  const path = join6(root, EXTENSION);
  if (!existsSync5(path))
    return null;
  let ext;
  try {
    ext = JSON.parse(readFileSync6(path, "utf8"));
  } catch {
    return null;
  }
  const fields = ext?.fields;
  if (!fields || typeof fields !== "object" || !Object.keys(fields).some((k) => RENAMED_KINDS[k]))
    return null;
  return { ...ext, fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [RENAMED_KINDS[k] ?? k, v])) };
}
function renameEarlier(files) {
  const rename = (n) => {
    if (!n || typeof n !== "object" || Array.isArray(n))
      return n;
    const entries = Object.entries(n).flatMap(([k, v]) => {
      const now2 = RENAMED_KEYS[k];
      if (!now2)
        return [[k, v]];
      return now2 in n ? [] : [[now2, v]];
    });
    const node = Object.fromEntries(entries);
    if (RENAMED_KINDS[node.kind])
      node.kind = RENAMED_KINDS[node.kind];
    if (node.status === "")
      node.status = "draft";
    if (node.status === "checked")
      node.status = "approved";
    if (typeof node.owner === "string") {
      const renamed = Object.entries(node).map(([k, v]) => k === "owner" ? ["owners", [v]] : [k, v]);
      for (const k of Object.keys(node))
        delete node[k];
      Object.assign(node, Object.fromEntries(renamed));
    }
    if (node.list && typeof node.list === "object" && !Array.isArray(node.list))
      node.list = rewrittenList(node.list);
    if (Array.isArray(node.refs))
      node.refs = node.refs.filter((r) => !(r && r.type === "supersedes"));
    if (node.kind === "header")
      delete node.code;
    if (Array.isArray(node.refs)) {
      for (const r of node.refs)
        if (r && typeof r.ratio === "string")
          r.ratio = r.ratio.replaceAll("N", "*");
    }
    if (Array.isArray(node.children))
      node.children = node.children.map(rename);
    return node;
  };
  for (const f of files)
    if (Array.isArray(f.data.nodes))
      f.data.nodes = f.data.nodes.map(rename);
  for (const f of files.filter((f2) => isArchive(f2.path))) {
    for (const n of f.data.nodes ?? []) {
      if (!n || typeof n !== "object")
        continue;
      delete n.sid;
      if (Array.isArray(n.refs))
        n.refs = n.refs.filter((r) => !r.from);
    }
  }
}
var A_SID = ["s", "222222222222222"].join("-");
function asValidated(f) {
  const archived = partOf(f.path).part.startsWith("_archive");
  const copy = structuredClone(f.data);
  const isObject2 = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
  const visit = (n) => {
    if (!isObject2(n))
      return;
    if (Array.isArray(n.refs))
      n.refs = n.refs.filter((r) => !(isObject2(r) && "from" in r));
    if (!archived) {
      if (!("sid" in n))
        n.sid = A_SID;
      n.location = "x";
      if (n.kind === "header")
        n.sections = [];
      if (isContainer(n.kind))
        n.status = "draft";
      if (isObject2(n.meta)) {
        delete n.meta.code;
        delete n.meta.tests;
      }
    }
    if (Array.isArray(n.children))
      n.children.forEach(visit);
    if (Array.isArray(n.groups))
      for (const g of n.groups.filter(isObject2))
        for (const r of (Array.isArray(g.rows) ? g.rows : []).filter(isObject2)) {
          for (const c of Object.values(isObject2(r.cells) ? r.cells : {}))
            if (isObject2(c))
              visit(c.node);
        }
  };
  if (Array.isArray(copy.nodes))
    copy.nodes.forEach(visit);
  return copy;
}
function giveSids(files) {
  const taken = /* @__PURE__ */ new Set();
  const each = (nodes2, visit) => {
    for (const n of nodes2)
      visit(n), each(n.children ?? [], visit), each(cellNodes(n).map((c) => c.node), visit);
  };
  for (const f of files)
    each(f.data.nodes ?? [], (n) => typeof n.sid === "string" && taken.add(n.sid));
  const settle = (nodes2) => nodes2.map((n) => {
    const sid = typeof n.sid === "string" && SID.test(n.sid) ? n.sid : newSid(taken);
    const { location = "", sid: _, ...rest } = n;
    const settled = { location, sid, ...rest };
    if (settled.children)
      settled.children = settle(settled.children);
    for (const g of settled.groups ?? []) {
      for (const r of g.rows)
        for (const c of Object.values(r.cells))
          if (c.node)
            c.node = settle([c.node])[0];
    }
    return settled;
  });
  for (const f of files)
    if (!partOf(f.path).part.startsWith("_archive"))
      f.data.nodes = settle(f.data.nodes ?? []);
}
function headers(spec) {
  const parts = /* @__PURE__ */ new Map();
  for (const f of spec.files) {
    const { part } = partOf(f.path);
    if (["_guidelines", "tech", "contracts"].includes(part))
      continue;
    if (!parts.has(part))
      parts.set(part, { sections: [] });
    const entry = parts.get(part);
    for (const n of f.data.nodes) {
      if (n.kind === "header") {
        entry.header = n;
        entry.sections.push(...(n.children ?? []).filter((c) => c.kind === "section"));
      } else if (n.kind === "section")
        entry.sections.push(n);
    }
  }
  return [...parts.values()].filter((e) => e.header).map((e) => ({ header: e.header, sections: e.sections }));
}
function headerIndex(spec, sections, built) {
  if (!sections.length)
    return void 0;
  return sections.map((s) => {
    const usedBy = (built.get(s.sid) ?? []).filter((r) => r.type === "consumes" && spec.nodes.get(r.from)?.node.kind === "header").map((r) => r.from);
    return { sid: s.sid, title: s.title, text: s.text, ...usedBy.length ? { usedBy } : {} };
  });
}
function removeJournal(root, report) {
  for (const path of [APPROVALS, CONFIRMATIONS]) {
    if (!existsSync5(join6(root, path)))
      continue;
    rmSync2(join6(root, path));
    report.removedJournal.push(path);
  }
  const attributes = join6(root, ".gitattributes");
  if (!existsSync5(attributes))
    return;
  const lines2 = readFileSync6(attributes, "utf8").split(/(?<=\n)/);
  const kept = lines2.filter((l) => !isUnionLine(l));
  if (kept.length === lines2.length)
    return;
  if (kept.join("").trim()) {
    writeFileSync2(attributes, kept.join(""));
    report.rewritten.push(".gitattributes");
  } else {
    rmSync2(attributes);
    report.removedJournal.push(".gitattributes");
  }
}
function judgedHere(path, writesSpecSheriffGuidelines) {
  return writesSpecSheriffGuidelines || !partOf(path).specSheriffGuidelines;
}
function reindex(root) {
  loadConfig(root);
  const missing = missingExtensions(root);
  if (missing.length)
    throw new Error(`the installed plugin lacks a chosen extension, so the reindex writes no file:
${missing.map((m) => `${m.where}: ${m.message}`).join("\n")}`);
  const later = versionRefusals(root, { converting: true });
  if (later.length)
    throw new Error(`a file states a later version of the structure than this release writes, so the reindex writes no file:
${later.map((m) => `${m.where}: ${m.message}`).join("\n")}`);
  const writesSpecSheriffGuidelines = writesGuidelines(root);
  const report = { merged: [], drafted: [], written: [], added: [], rewritten: [], removed: [], notRemoved: [], removedJournal: [] };
  const texts = /* @__PURE__ */ new Map();
  const files = specPaths(root).map((path) => {
    const text = readFileSync6(join6(root, path), "utf8");
    texts.set(path, text);
    try {
      const { value, merged } = mergeKeys(text);
      report.merged.push(...merged.map((m) => ({ file: path, ...m })));
      return { path, data: value };
    } catch (error) {
      throw new Error(`${path}: ${error.message}`);
    }
  });
  const earlier = files.map((f) => JSON.stringify(f.data));
  renameEarlier(files);
  const writes = writtenVersion();
  for (const f of files)
    if (typeof f.data.schemaVersion === "number" && f.data.schemaVersion < writes)
      f.data.schemaVersion = writes;
  const journalled = [APPROVALS, CONFIRMATIONS].some((path) => existsSync5(join6(root, path)));
  if (journalled)
    moveApprovals(specificationOf(files), journal(root));
  files.forEach((f, i) => JSON.stringify(f.data) !== earlier[i] && report.rewritten.push(f.path));
  const extension = renamedExtension(root);
  const refused = schemaRefusals(root, files.map((f) => ({ path: f.path, data: asValidated(f) })), extension ?? void 0);
  if (refused.length)
    throw new Error(`the schema refuses what the reindex reads, so it writes no file:
${[...unchosenExtensions(root, files), ...refused.map((r) => `${r.where}: ${r.message}`)].join("\n")}`);
  const testsRun = replaceApprovingRule(root, files, report);
  giveSids(files);
  if (testsRun)
    report.added.push(...addedTestsRule(files));
  const spec = withTaken(root, files);
  const ids = locations(spec);
  const built = incoming(spec);
  for (const [sid, { node }] of spec.nodes) {
    if (ids.has(sid))
      node.location = ids.get(sid);
    node.refs = [...(node.refs ?? []).filter((r) => !r.from), ...built.get(sid) ?? []];
  }
  const unlinked = (nodes2) => nodes2.forEach((n) => (n.refs = (n.refs ?? []).filter((r) => !r.from), unlinked(n.children ?? [])));
  for (const f of spec.archive)
    unlinked(f.data.nodes ?? []);
  for (const { header, sections } of headers(spec)) {
    const index = headerIndex(spec, sections, built);
    if (index)
      header.sections = index;
    else
      delete header.sections;
  }
  for (const [sid, { node, file, cell }] of spec.nodes) {
    if (isContainer(node.kind) || !judgedHere(file.path, writesSpecSheriffGuidelines))
      continue;
    if (node.status === "approved" && !inForce(node, fingerprint(node, cell))) {
      node.status = "draft";
      report.drafted.push(sid);
    }
  }
  for (const [sid, status] of builtStatuses(spec)) {
    const at = spec.nodes.get(sid);
    if (judgedHere(at.file.path, writesSpecSheriffGuidelines))
      at.node.status = status;
  }
  for (const f of [...spec.files, ...spec.archive]) {
    if (!files.includes(f))
      continue;
    const text = canonical(f.data);
    if (text !== texts.get(f.path)) {
      mkdirSync2(dirname(join6(root, f.path)), { recursive: true });
      writeFileSync2(join6(root, f.path), text);
      report.written.push(f.path);
    }
  }
  if (extension) {
    writeFileSync2(join6(root, EXTENSION), canonical(extension));
    report.written.push(EXTENSION);
  }
  const settings = join6(root, "sheriff.config.json");
  const raw = JSON.parse(readFileSync6(settings, "utf8"));
  if ("writesSpecSheriffGuidelines" in raw) {
    delete raw.writesSpecSheriffGuidelines;
    writeFileSync2(settings, JSON.stringify(raw, null, 2) + "\n");
    report.written.push("sheriff.config.json");
  }
  if (journalled)
    removeJournal(root, report);
  const { removed, failed } = removeEarlierMap(root);
  report.removed.push(...removed);
  report.notRemoved.push(...failed);
  return report;
}
var escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
async function writeLists(root) {
  const config = loadConfig(root);
  const spec = withTaken(root, specPaths(root).map((path) => ({ path, data: JSON.parse(readFileSync6(join6(root, path), "utf8")) })));
  const { codeFiles, testFiles } = await readBound(root, config, spec);
  const lists = boundLists(codeFiles, testFiles);
  const written = [];
  for (const f of spec.files.filter((f2) => !f2.taken && !isArchive(f2.path))) {
    const before2 = canonical(f.data);
    const visit = (n) => {
      const meta = { ...n.meta ?? {} };
      const code = [...lists.code.get(n.sid) ?? []].sort();
      const tests = [...lists.tests.get(n.sid) ?? []].sort();
      if (code.length)
        meta.code = code.map((file) => ({ file }));
      else
        delete meta.code;
      if (tests.length)
        meta.tests = tests;
      else
        delete meta.tests;
      if (Object.keys(meta).length)
        n.meta = meta;
      else
        delete n.meta;
      (n.children ?? []).forEach(visit);
      cellNodes(n).forEach(({ node }) => visit(node));
    };
    (f.data.nodes ?? []).forEach(visit);
    if (canonical(f.data) !== before2) {
      writeFileSync2(join6(root, f.path), canonical(f.data));
      written.push(f.path);
    }
  }
  return written;
}
async function rewriteTests(root) {
  const config = loadConfig(root);
  const own = [...config.checks, ...config.generators].flatMap((t) => t.tests);
  const isTests = (p) => readsAs(config, p) === "tests" || own.some((g) => matchesGlob(p, g));
  const renamed = /* @__PURE__ */ new Map();
  const rewritten = [];
  for (const path of trackedFiles(root).filter((p) => isTests(p) && existsSync5(join6(root, p)))) {
    const text = readFileSync6(join6(root, path), "utf8");
    const file = await readCode(path, text);
    const bare = (file?.tests ?? []).filter((t) => t.bare);
    if (!bare.length)
      continue;
    const lines2 = text.split("\n");
    for (const t of bare) {
      const at = t.at - 1;
      const sid = new RegExp(`(["'\`])${escaped(t.bare)}(?=[\\s"'\`])`);
      if (!sid.test(lines2[at] ?? ""))
        continue;
      lines2[at] = lines2[at].replace(sid, `$1@spec ${t.bare}`);
      if (t.name.startsWith(t.bare))
        renamed.set(`${path}::${t.name}`, `${path}::@spec ${t.name}`);
    }
    const now2 = lines2.join("\n");
    if (now2 === text)
      continue;
    writeFileSync2(join6(root, path), now2);
    rewritten.push(path);
  }
  if (renamed.size) {
    for (const path of specPaths(root)) {
      const data = mergeKeys(readFileSync6(join6(root, path), "utf8")).value;
      let changed = false;
      const walk = (nodes2 = []) => nodes2.forEach((n) => {
        const meta = n.meta;
        if (Array.isArray(meta?.tests)) {
          meta.tests = meta.tests.map((t) => {
            const to = renamed.get(t);
            if (to)
              changed = true;
            return to ?? t;
          });
        }
        walk(n.children);
      });
      walk(data.nodes);
      if (changed) {
        writeFileSync2(join6(root, path), canonical(data));
        rewritten.push(path);
      }
    }
  }
  return rewritten.sort();
}

export {
  git,
  base,
  before,
  trackedFiles,
  changes,
  APPROVALS,
  CONFIRMATIONS,
  isUnionLine,
  journal,
  inForce,
  now,
  setApproval,
  moveApprovals,
  addedApprovals,
  approve,
  keysTwice,
  newSid,
  RENAMED_KINDS,
  renameEarlier,
  headerIndex,
  judgedHere,
  reindex,
  writeLists,
  rewriteTests,
  approvedWordings,
  nodeAt,
  approvingCommit,
  BINDINGS,
  readBindings,
  parseBindings,
  codeReader,
  noCommentFormats,
  readAll,
  allSymbols,
  readOwnTools,
  boundLists
};
