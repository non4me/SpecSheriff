import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);
import {
  BINDINGS,
  RENAMED_KINDS,
  addedApprovals,
  allSymbols,
  approvedWordings,
  base,
  before,
  boundLists,
  changes,
  codeReader,
  git,
  headerIndex,
  inForce,
  isUnionLine,
  journal,
  judgedHere,
  keysTwice,
  moveApprovals,
  newSid,
  noCommentFormats,
  parseBindings,
  readAll,
  readBindings,
  readOwnTools,
  reindex,
  renameEarlier,
  trackedFiles,
  writeLists
} from "./chunk-ECNMQE6Y.js";
import {
  readCode,
  readsForTags
} from "./chunk-V5EVL5CV.js";
import {
  placeIgnored
} from "./chunk-PUV4PTW5.js";
import {
  APPROVAL_RULE,
  EXTENSION,
  PROJECT,
  REMOVED,
  builtStatuses,
  citations,
  fingerprint,
  fixtureGlobs,
  incoming,
  isArchive,
  isContainer,
  isDomain,
  isFixture,
  isProjectKind,
  levelsOf,
  loadSchema,
  locations,
  missingExtensions,
  modelOf,
  needsCode,
  ownersOf,
  partOf,
  readExtension,
  removalManifest,
  removedGenerator,
  require__,
  ruleKinds,
  schemaRefusals,
  specificationOwners,
  statusNow,
  testsRunRule,
  versionRefusals,
  writtenVersion
} from "./chunk-3E2WAFZD.js";
import {
  CARRIED,
  canonical,
  cellNodes,
  extensionDelivered,
  loadConfig,
  loadSpecification,
  modelFlags,
  ownerSettings,
  readsAs,
  schemaDir,
  specPaths,
  specificationOf,
  strictDefault,
  withTaken,
  writesGuidelines
} from "./chunk-GUQWNYGV.js";
import {
  matchesGlob
} from "./chunk-UTF2GJGU.js";
import {
  __toESM
} from "./chunk-DW76U43K.js";

// dist/binding.js
import { spawnSync as spawnSync2 } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, posix as posix2 } from "node:path";

// dist/versions.js
var tagText = (t) => t.sid ? `@spec ${t.sid}` : `@spec none ${t.none}`;
function unitsOf(file, tests = false) {
  const units = [];
  const seen = /* @__PURE__ */ new Map();
  const keyed = (key) => {
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    return n ? `${key}#${n}` : key;
  };
  const visit = (s, outer) => {
    const key = keyed(`${outer}${s.name}`);
    units.push({ kind: "symbol", key, tags: s.tags, shape: s.shape, text: s.text, symbol: s });
    for (const inner of s.inner)
      visit(inner, `${key}/`);
  };
  if (!tests)
    file.symbols.forEach((s) => visit(s, ""));
  for (const t of file.tests) {
    units.push({ kind: "test", key: keyed(`test:${t.name}`), tags: t.sid ? [{ line: t.at, sid: t.sid }] : [], shape: t.shape, text: t.text, test: t });
  }
  if (!tests && (file.whole || file.fileShape || file.fileTags.length))
    units.push({ kind: "file", key: "", tags: file.fileTags, shape: file.fileShape, text: file.fileText });
  return units;
}
function compareFiles(was, now, tests = false) {
  const textual = Boolean(was?.syntaxError || now?.syntaxError);
  const tags = (u) => u.tags.map(tagText).sort().join("\n");
  const same = (a, b) => (textual ? a.text === b.text : a.shape === b.shape) && tags(a) === tags(b);
  const old = was ? unitsOf(was, tests) : [];
  const byKey = new Map(old.map((u) => [`${u.kind}:${u.key}`, u]));
  const kept = /* @__PURE__ */ new Set();
  const out = { added: [], changed: [], removed: [] };
  for (const u of now ? unitsOf(now, tests) : []) {
    const o = byKey.get(`${u.kind}:${u.key}`);
    if (!o)
      out.added.push(u);
    else {
      kept.add(o);
      if (!same(o, u))
        out.changed.push({ ...u, was: o });
    }
  }
  const removed = old.filter((o) => !kept.has(o));
  out.added = out.added.filter((u) => {
    const i = u.kind === "test" ? removed.findIndex((o) => o.kind === "test" && same(o, u)) : -1;
    if (i >= 0)
      removed.splice(i, 1);
    return i < 0;
  });
  out.removed = removed;
  return out;
}

// dist/generators.js
import { spawnSync } from "node:child_process";
import { isAbsolute, posix } from "node:path";
function runGenerators(root, spec, config, drafts = false) {
  const files = [];
  const said = [];
  const refusals = [];
  const waiting = /* @__PURE__ */ new Set();
  if (!config.generators.length)
    return { files, refusals, waiting: [], said, named: [] };
  const wordings = approvedWordings(root, spec);
  const model = modelOf(spec, modelFlags(root, config, spec), wordings);
  const handed = new Set(model.nodes.map((n) => n.sid));
  const input = JSON.stringify(model);
  for (const g of config.generators) {
    const where = `generator "${g.name}"`;
    const rule = spec.nodes.get(g.rule)?.node;
    const list = rule?.list;
    const listed = list?.members?.some((m) => Boolean(m) && typeof m === "object" && m[list.property ?? "name"] === g.name);
    if (!listed) {
      refusals.push({ where, message: `the settings name a generator that the rule ${g.rule} does not list` });
      continue;
    }
    const draft = rule?.status !== "approved";
    if (draft)
      waiting.add(g.rule);
    if (draft && !drafts)
      continue;
    const run = spawnSync(g.command, { cwd: root, input, shell: true, encoding: "utf8", maxBuffer: 1 << 26 });
    const lines = (run.stderr ?? "").split(/\r?\n/);
    if (lines.at(-1) === "")
      lines.pop();
    said.push(...lines.map((line) => `${g.name}: ${line}`));
    if (run.status !== 0) {
      refusals.push({ where, message: (run.stdout ?? "").trim() || `ended with exit status ${run.status}` });
      continue;
    }
    let printed;
    try {
      printed = JSON.parse(run.stdout);
    } catch {
      printed = null;
    }
    const isFile = (f) => Boolean(f) && typeof f === "object" && typeof f.path === "string" && typeof f.content === "string" && Array.isArray(f.sids);
    if (!Array.isArray(printed) || !printed.every(isFile)) {
      refusals.push({ where, message: "printed something other than a JSON array of objects holding path, content and sids" });
      continue;
    }
    for (const f of printed) {
      const raw = f.path.replaceAll("\\", "/");
      const path = posix.normalize(raw);
      if (!raw || isAbsolute(raw) || /^[A-Za-z]:/.test(raw) || path === ".." || path.startsWith("../") || readsAs(config, path) === null) {
        refusals.push({ where, message: `prints ${raw}, a path outside the system's code` });
        continue;
      }
      const sids = f.sids.map(String);
      const foreign = sids.filter((s) => !handed.has(s));
      if (foreign.length) {
        refusals.push({ where, message: `prints ${path} from ${foreign.join(", ")}, outside the model that it is handed` });
        continue;
      }
      files.push({ path, text: f.content, sids, generator: g.name, rule: g.rule, draft });
    }
  }
  return { files, refusals, waiting: [...waiting], said, named: [...new Set(wordings.named)] };
}
function clashes(files) {
  const byPath = /* @__PURE__ */ new Map();
  for (const f of files)
    byPath.set(f.path, [...byPath.get(f.path) ?? [], f]);
  const found = [];
  for (const [path, all] of byPath) {
    if (new Set(all.map((f) => f.text)).size < 2)
      continue;
    const writers = [...new Set(all.map((f) => f.by))];
    found.push({ where: path, message: `sheriff types would write different texts at this path: those of ${writers.join(" and ")}` });
  }
  return found;
}

// dist/binding.js
var import__ = __toESM(require__(), 1);
var SID_ANYWHERE = /\bs-[2-9a-hjkmnp-z]{15}\b/g;
async function readCommit(root, config, spec = loadSpecification(root)) {
  const reads = (path) => readsAs(config, path);
  const bindings = readBindings(root);
  const parentBindings = parseBindings(before(root, BINDINGS));
  const read2 = codeReader(root, spec, bindings);
  const readParent = codeReader(root, spec, parentBindings);
  const tracked = trackedFiles(root).filter((p) => existsSync(join(root, p)));
  const codeFiles = await readAll(root, tracked.filter((p) => reads(p) === "code"), read2);
  const testFiles = await readAll(root, tracked.filter((p) => reads(p) === "tests"), read2);
  const now = new Map([...codeFiles, ...testFiles].map((f) => [f.path, f]));
  const changed = changes(root);
  const compared = changed.filter((c) => reads(c.path) !== null).map((c) => ({ path: c.path, before: c.before ?? c.path }));
  const commit = { codeFiles, testFiles, changedSymbols: /* @__PURE__ */ new Map(), changedTests: /* @__PURE__ */ new Map(), changedFiles: /* @__PURE__ */ new Set(), removed: [], addedLines: /* @__PURE__ */ new Map(), earlier: /* @__PURE__ */ new Map(), changedEntries: /* @__PURE__ */ new Set(), changedComments: /* @__PURE__ */ new Map() };
  for (const c of changed)
    commit.addedLines.set(c.path, new Set(c.added.map((l) => l.line)));
  const entry = (tags) => (tags ?? []).map(tagText).sort().join("\n");
  for (const path of /* @__PURE__ */ new Set([...bindings.entries.keys(), ...parentBindings.entries.keys()])) {
    const raw = (b) => b.entries.has(path) ? `${entry(b.entries.get(path))}|${(b.entryProblems.get(path) ?? []).length}` : null;
    if (raw(bindings) === raw(parentBindings))
      continue;
    if (bindings.entries.has(path))
      commit.changedEntries.add(path);
    if (reads(path) !== null && !compared.some((c) => c.path === path))
      compared.push({ path, before: path });
  }
  for (const c of compared) {
    const was = before(root, c.before);
    const old = was === null ? null : await readParent(c.before, was);
    const { added, changed: changed2, removed } = compareFiles(old, now.get(c.path) ?? null, reads(c.path) === "tests");
    const earlierComments = new Set((old?.comments ?? []).map((x) => x.key));
    const fresh = (now.get(c.path)?.comments ?? []).filter((x) => x.key && !earlierComments.has(x.key));
    if (fresh.length)
      commit.changedComments.set(c.path, fresh);
    const symbols = /* @__PURE__ */ new Set();
    const tests = /* @__PURE__ */ new Set();
    for (const u of [...added, ...changed2]) {
      if (u.symbol)
        symbols.add(u.symbol);
      else if (u.test)
        tests.add(u.test.name);
      else
        commit.changedFiles.add(c.path);
    }
    for (const u of changed2)
      commit.earlier.set(u.symbol ?? (u.test ? `test:${c.path}::${u.test.name}` : `file:${c.path}`), u.was?.tags ?? []);
    commit.changedSymbols.set(c.path, symbols);
    commit.changedTests.set(c.path, tests);
    for (const u of removed) {
      commit.removed.push({ path: c.before, key: u.key, kind: u.kind, name: u.symbol?.name ?? u.test?.name ?? c.before, line: u.symbol?.start ?? u.test?.start ?? 1, tags: u.tags });
    }
  }
  return commit;
}
async function untagged(root) {
  const config = loadConfig(root);
  const spec = loadSpecification(root);
  const isRule = ruleKinds(root);
  const kindOf = (sid) => spec.nodes.get(sid)?.node.kind;
  const bound = (tags) => tags.some((t) => t.none !== void 0 ? tags.length === 1 : Boolean(t.sid && isRule(kindOf(t.sid))));
  const { codeFiles, testFiles } = await readCommit(root, config, spec);
  const found = [];
  for (const file of codeFiles) {
    for (const s of file.symbols)
      if (!bound(s.tags))
        found.push({ path: file.path, line: s.start, text: `${file.path}:${s.start} ${s.name}` });
    if ((file.whole || file.outside.length) && !bound(file.fileTags))
      found.push({ path: file.path, line: 0, text: file.path });
  }
  for (const file of testFiles) {
    for (const t of file.tests) {
      if (!t.sid || !isRule(kindOf(t.sid)))
        found.push({ path: file.path, line: t.start, text: `${file.path}:${t.start} the test "${t.name}"` });
    }
  }
  return found.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : a.line - b.line).map((f) => f.text);
}
async function binding(root) {
  const versions = versionRefusals(root);
  if (versions.length)
    return versions;
  const unread = [];
  const read2 = specPaths(root).flatMap((path) => {
    try {
      return [{ path, data: JSON.parse(readFileSync(join(root, path), "utf8")) }];
    } catch (error) {
      unread.push({ where: path, message: error.message });
      return [];
    }
  });
  const refused = [...unread, ...schemaRefusals(root, read2)];
  if (refused.length)
    return refused;
  const findings = [];
  const config = loadConfig(root);
  const spec = loadSpecification(root);
  const needs = needsCode(root);
  const coded = (kind) => kind === "TextRule" || Boolean(kind && isProjectKind(kind) && needs(kind));
  const isRule = ruleKinds(root);
  const commit = await readCommit(root, config, spec);
  const { codeFiles, testFiles } = commit;
  findings.push(...entryFindings(root, config, spec));
  const bindings = readBindings(root);
  findings.push(...bindingsFindings(root, bindings));
  findings.push(...await specTagFindings(root, spec, config, commit, bindings, isRule));
  const own = await readOwnTools(root, config, spec);
  const { code: producedCode, tests: producedTests } = boundLists([...codeFiles, ...own.codeFiles], [...testFiles, ...own.testFiles]);
  for (const [sid, { node, file }] of spec.nodes) {
    if (!judgedHere(file.path, writesGuidelines(root)))
      continue;
    const meta = node.meta ?? {};
    const listed = (meta.code ?? []).map((c) => c.file).sort();
    const want = [...producedCode.get(sid) ?? []].sort();
    if (listed.join("|") !== want.join("|")) {
      findings.push({ where: nodeWhere(spec, sid), message: `its list of code, ${listed.join(", ") || "none"}, is not what the SpecTags produce: ${want.join(", ") || "none"}` });
    }
    const listedTests = [...meta.tests ?? []].sort();
    const wantTests = [...producedTests.get(sid) ?? []].sort();
    if (listedTests.join("|") !== wantTests.join("|")) {
      findings.push({ where: nodeWhere(spec, sid), message: `its list of tests is not what the tests' SpecTags produce: ${wantTests.join(", ") || "none"}` });
    }
    findings.push(...await listFindings(root, spec, sid, node));
  }
  findings.push(...ownKindFindings(root, spec));
  const running = new Set(testFiles.flatMap((f) => f.tests.filter((t) => t.sid && !t.skipped).map((t) => t.sid)));
  findings.push(...implementationFindings(root, spec, config, commit, new Set(producedCode.keys()), running, isRule));
  findings.push(...generatedCopies(root, spec, config));
  findings.push(...locationsOutside(root, config, spec));
  return findings;
}
function parentSpecification(root, ref = "HEAD") {
  const listed = git(root, "ls-tree", "-r", "-z", "--name-only", ref, "specs");
  if (!listed.ok)
    return null;
  const files = [];
  const paths = listed.out.split("\0").filter((p) => p.endsWith(".json") && !/^specs\/_(schema|viewer)\//.test(p));
  const texts = shownAll(root, ref, paths);
  for (const path of paths) {
    try {
      const text = texts.get(path);
      if (text !== void 0)
        files.push({ path, data: JSON.parse(text) });
    } catch {
    }
  }
  const spec = specificationOf(files);
  moveApprovals(spec, journal(root, ref));
  return spec;
}
function shownAll(root, ref, paths) {
  const texts = /* @__PURE__ */ new Map();
  const batched = paths.filter((p) => !/[\r\n]/.test(p));
  for (const path of paths.filter((p) => /[\r\n]/.test(p))) {
    const shown2 = git(root, "show", `${ref}:${path}`);
    if (shown2.ok)
      texts.set(path, shown2.out);
  }
  if (!batched.length)
    return texts;
  const run = spawnSync2("git", ["cat-file", "--batch"], { cwd: root, input: batched.map((p) => `${ref}:${p}
`).join(""), maxBuffer: 1 << 28, windowsHide: true });
  if (run.status !== 0 || !run.stdout)
    return texts;
  const out = run.stdout;
  let at = 0;
  for (const path of batched) {
    const end = out.indexOf(10, at);
    if (end < 0)
      break;
    const header = out.toString("utf8", at, end).split(" ");
    at = end + 1;
    const size = Number(header[2]);
    if (header.length !== 3 || !Number.isInteger(size))
      continue;
    if (header[1] === "blob")
      texts.set(path, out.toString("utf8", at, at + size));
    at += size + 1;
  }
  return texts;
}
function implementing(spec, sid) {
  const chain = /* @__PURE__ */ new Set([sid]);
  for (const s of chain)
    for (const [other, { node }] of spec.nodes)
      if (node.refs.some((r) => r.type === "implements" && r.to === s))
        chain.add(other);
  return chain;
}
function implemented(spec, sid) {
  const chain = /* @__PURE__ */ new Set([sid]);
  for (const s of chain)
    for (const r of spec.nodes.get(s)?.node.refs ?? [])
      if (r.type === "implements" && r.to)
        chain.add(r.to);
  return chain;
}
function exception(spec, sid, isRule) {
  const at = spec.nodes.get(sid);
  if (!at || !isRule(at.node.kind))
    return true;
  if (at.file.path.startsWith("specs/_guidelines/") || at.file.path === "specs/tech/debt.json")
    return true;
  const exempted = /* @__PURE__ */ new Set();
  for (const { node } of spec.nodes.values()) {
    if (node.status !== "approved")
      continue;
    for (const r of node.refs)
      if (r.type === "exempts" && r.to)
        exempted.add(r.to);
  }
  for (let up = at; up; up = up.parent ? spec.nodes.get(up.parent.sid) : void 0)
    if (exempted.has(up.node.sid))
      return true;
  return false;
}
function implementationFindings(root, spec, config, commit, tagged, tested, isRule) {
  if (!ownerSettings(config, strictDefault(root)).approved)
    return [];
  const parent = parentSpecification(root);
  const included = /* @__PURE__ */ new Set();
  const include = (sids, state) => {
    for (const s of sids)
      for (const r of implemented(state ?? spec, s))
        included.add(r);
  };
  for (const { sid } of addedApprovals(spec, parent))
    included.add(sid);
  const touched = (tags) => tags.flatMap((t) => t.sid ? [t.sid] : []);
  for (const symbols of commit.changedSymbols.values())
    for (const s of symbols) {
      include(touched(s.tags), spec);
      include(touched(commit.earlier.get(s) ?? []), parent);
    }
  for (const file of commit.testFiles)
    for (const t of file.tests) {
      if (!commit.changedTests.get(file.path)?.has(t.name))
        continue;
      if (t.sid)
        include([t.sid], spec);
      include(touched(commit.earlier.get(`test:${file.path}::${t.name}`) ?? []), parent);
    }
  for (const file of commit.codeFiles) {
    if (!commit.changedFiles.has(file.path))
      continue;
    include(touched(file.fileTags), spec);
    include(touched(commit.earlier.get(`file:${file.path}`) ?? []), parent);
  }
  for (const r of commit.removed)
    include(touched(r.tags), parent);
  if (parent) {
    const bound = (sid) => [...implementing(parent, sid)].some((s) => {
      const meta = parent.nodes.get(s)?.node.meta;
      return Boolean(meta?.code?.length || meta?.tests?.length);
    });
    for (const [sid, { node }] of parent.nodes) {
      for (const r of node.refs) {
        if (r.type !== "implements" || !r.to)
          continue;
        const kept = spec.nodes.get(sid)?.node.refs.some((k) => k.type === "implements" && k.to === r.to);
        if (!kept && bound(sid))
          include([r.to], parent);
      }
    }
    for (const sid of spec.nodes.keys())
      if (parent.nodes.has(sid) && exception(parent, sid, isRule) && !exception(spec, sid, isRule))
        included.add(sid);
  }
  const found = [];
  for (const sid of included) {
    const node = spec.nodes.get(sid)?.node;
    if (!node || node.status !== "approved" || exception(spec, sid, isRule))
      continue;
    const chain = [...implementing(spec, sid)];
    const hasCode = chain.some((s) => tagged.has(s));
    const hasTest = chain.some((s) => tested.has(s));
    if (hasCode && hasTest)
      continue;
    const lacks = hasCode ? "a test that runs" : hasTest ? "code of the system other than tests" : "code of the system other than tests and a test that runs";
    found.push({ where: nodeWhere(spec, sid), message: `an approved rule that the commit includes lacks ${lacks}` });
  }
  return found;
}
function generatedCopies(root, spec, config) {
  const own = runGenerators(root, spec, config, true);
  const ready = own.files.filter((f) => !f.draft);
  const found = [...own.refusals, ...clashes(ready.map((f) => ({ ...f, by: `the generator "${f.generator}"` })))];
  const read2 = (text) => (text ?? null)?.replace(/\r\n/g, "\n") ?? null;
  for (const f of own.files) {
    const path = join(root, f.path);
    const kept = read2(existsSync(path) ? readFileSync(path, "utf8") : null);
    if (f.draft) {
      if (kept !== read2(before(root, f.path)))
        found.push({ where: f.path, message: `the commit changes a file that the generator "${f.generator}" prints, while ${f.rule}, the rule that lists it, is a draft` });
    } else if (kept === null)
      found.push({ where: f.path, message: `missing: a file that the generator "${f.generator}" prints, which sheriff types writes` });
    else if (kept !== f.text)
      found.push({ where: f.path, message: `not what the generator "${f.generator}" generates now; sheriff types writes it anew` });
  }
  return found;
}
function bindingsFindings(root, bindings) {
  const found = bindings.problems.map((p) => ({ where: p.line === null ? BINDINGS : `${BINDINGS}:${p.line}`, message: p.message }));
  for (const [path, line] of bindings.lines) {
    if (!existsSync(join(root, path)))
      found.push({ where: `${BINDINGS}:${line}`, message: `the entry for ${path} names no file that the commit leaves in the repository` });
  }
  return found;
}
async function specTagFindings(root, spec, config, commit, bindings, isRule) {
  const found = [];
  const at = (path, line) => `${path}:${line}`;
  const kindOf = (sid) => spec.nodes.get(sid)?.node.kind;
  const named2 = (kind) => kind === "header" ? "a domain's header" : `a ${kind}`;
  const bound = (tags) => tags.some((t) => t.none !== void 0 ? tags.length === 1 : Boolean(t.sid && isRule(kindOf(t.sid))));
  const ruleAt = (sid) => {
    const n = spec.nodes.get(sid);
    return `${sid} (${n.node.location}) in ${n.file.path}`;
  };
  let unbound = 0;
  const rulesChanged = /* @__PURE__ */ new Set();
  const testSids = /* @__PURE__ */ new Set();
  const checkTags = (where, name, tags, changed) => {
    for (const t of tags) {
      if (!t.sid)
        continue;
      if (!spec.nodes.has(t.sid))
        found.push({ where: where(t), message: `the SpecTag ${t.sid} on ${name} names no node` });
      else if (changed && !isRule(kindOf(t.sid)))
        found.push({ where: where(t), message: `the SpecTag ${t.sid} on ${name} names ${named2(kindOf(t.sid))}, which is not a rule` });
    }
  };
  const drafts = (where, what, how, tags) => {
    for (const sid of new Set(tags.flatMap((t) => t.sid ? [t.sid] : []))) {
      const node = spec.nodes.get(sid)?.node;
      if (node && isRule(node.kind) && node.status !== "approved")
        found.push({ where, message: `${what}, which the commit ${how}, is bound to ${ruleAt(sid)}, a draft rule` });
    }
  };
  const ruleTags = (tags) => tags.forEach((t) => t.sid && isRule(kindOf(t.sid)) && rulesChanged.add(t.sid));
  for (const file of commit.codeFiles) {
    const added = commit.addedLines.get(file.path) ?? /* @__PURE__ */ new Set();
    for (const p of file.problems)
      if (added.has(p.line))
        found.push({ where: at(file.path, p.line), message: p.message });
    const symbols = commit.changedSymbols.get(file.path) ?? /* @__PURE__ */ new Set();
    for (const s of allSymbols(file.symbols)) {
      const changed2 = symbols.has(s);
      checkTags((t) => at(file.path, t.line), s.name, s.tags, changed2);
      if (!changed2)
        continue;
      const was = commit.earlier.get(s);
      drafts(at(file.path, s.start), s.name, was ? "changes" : "adds", [...s.tags, ...was ?? []]);
      ruleTags(s.tags);
    }
    for (const s of file.symbols) {
      if (bound(s.tags))
        continue;
      if (symbols.has(s))
        found.push({ where: at(file.path, s.start), message: `${s.name} carries no SpecTag that binds it` });
      else
        unbound++;
    }
    const changed = commit.changedFiles.has(file.path);
    checkTags((t) => file.fromBindings ? `${BINDINGS}:${t.line}` : at(file.path, t.line), file.path, file.fileTags, changed);
    if (!file.whole && !file.outside.length)
      continue;
    const own = file.whole ? file.path : `the code outside every symbol of ${file.path}`;
    if (changed) {
      const was = commit.earlier.get(`file:${file.path}`);
      drafts(file.path, own, was ? "changes" : "adds", [...file.fileTags, ...was ?? []]);
      ruleTags(file.fileTags);
    }
    if (bound(file.fileTags))
      continue;
    if (!changed)
      unbound++;
    else if (!file.whole)
      found.push({ where: file.path, message: "the code outside every symbol, imports aside, carries no SpecTag: SpecTags in the file's first comment bind it" });
    else
      found.push({ where: file.path, message: `the file is bound as a whole, and no SpecTag binds it: ${file.fromBindings ? "an entry in sheriff.bindings.json" : "SpecTags at its start"} bind such a file` });
  }
  for (const file of commit.testFiles) {
    const changedHere = commit.changedTests.get(file.path) ?? /* @__PURE__ */ new Set();
    for (const t of file.tests) {
      const where = at(file.path, t.start);
      const changed = changedHere.has(t.name);
      if (t.sid)
        testSids.add(t.sid);
      if (!t.sid) {
        if (!changed)
          unbound++;
        else
          found.push({ where, message: t.bare ? `the test "${t.name}" carries the bare sid ${t.bare}, the form an earlier release read, and so no SpecTag: sheriff reindex writes it` : `the test "${t.name}" carries no SpecTag` });
        continue;
      }
      if (!spec.nodes.has(t.sid))
        found.push({ where, message: `the test "${t.name}" carries ${t.sid}, which names no node` });
      else if (!isRule(kindOf(t.sid))) {
        if (!changed)
          unbound++;
        else
          found.push({ where, message: `the test "${t.name}" carries ${t.sid}, ${named2(kindOf(t.sid))}, where a test carries the SpecTag of a rule` });
      }
      if (changed) {
        const was = commit.earlier.get(`test:${file.path}::${t.name}`);
        drafts(where, `the test "${t.name}"`, was ? "changes" : "adds", [{ line: t.at, sid: t.sid }, ...was ?? []]);
      }
    }
  }
  for (const r of commit.removed)
    drafts(at(r.path, r.line), r.kind === "test" ? `the test "${r.name}"` : r.name, "removes", r.tags);
  for (const sid of rulesChanged) {
    if (!testSids.has(sid))
      found.push({ where: nodeWhere(spec, sid), message: "a rule whose code the commit adds or changes, and no test carries its SpecTag" });
  }
  const reads = (path) => readsAs(config, path);
  const noComments = noCommentFormats(root, spec);
  for (const path of commit.changedEntries) {
    for (const p of bindings.entryProblems.get(path) ?? [])
      found.push({ where: `${BINDINGS}:${p.line}`, message: p.message });
    const text = existsSync(join(root, path)) ? readFileSync(join(root, path), "utf8") : null;
    if (text === null)
      continue;
    const reason = reads(path) !== "code" ? "the file is not part of the system's code other than tests" : readsForTags(path, text) ? "a description covers the file's language" : !noComments(path) ? "the file's format allows comments" : null;
    if (reason)
      found.push({ where: `${BINDINGS}:${bindings.lines.get(path)}`, message: `the entry for ${path} binds nothing: ${reason}` });
  }
  const settings = ownerSettings(config, strictDefault(root));
  if (unbound && settings.approved) {
    const pieces = unbound === 1 ? "1 piece of code or tests that the commit leaves unchanged is" : `${unbound} pieces of code and tests that the commit leaves unchanged are`;
    found.push({ where: "the code and the tests", message: `${pieces} bound by no SpecTag: sheriff untagged lists them`, ...settings.strict ? {} : { reported: true } });
  }
  return found;
}
function nodeWhere(spec, sid) {
  const at = spec.nodes.get(sid);
  return `${at.file.path}: ${sid} (${at.node.location})`;
}
var isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
function atPointer(doc, pointer) {
  let value = doc;
  for (const step of pointer.replace(/^#\/?/, "").split("/").filter(Boolean)) {
    if (!isObject(value) && !Array.isArray(value))
      return void 0;
    value = value[step.replace(/~1/g, "/").replace(/~0/g, "~")];
  }
  return value;
}
function enumOf(doc, schema, depth = 0) {
  if (!isObject(schema) || depth > 32)
    return null;
  if (Array.isArray(schema.enum))
    return schema.enum;
  return typeof schema.$ref === "string" && schema.$ref.startsWith("#") ? enumOf(doc, atPointer(doc, schema.$ref), depth + 1) : null;
}
async function listFindings(root, spec, sid, node) {
  const list = node.list;
  if (!list || !Array.isArray(list.members) || !list.jsonSchema && !list.valueList)
    return [];
  if (list.members.some((m) => isObject(m) && !(list.property && list.property in m)))
    return [];
  const values = list.members.map((m) => isObject(m) ? m[list.property] : m);
  const show = (v) => typeof v === "string" ? v : JSON.stringify(v);
  const refuse = (message) => [{ where: nodeWhere(spec, sid), message: `its list of ${list.of} ${message}` }];
  const { file } = list.jsonSchema ?? list.valueList;
  const text = existsSync(join(root, file)) ? readFileSync(join(root, file), "utf8") : null;
  if (text === null)
    return refuse(`points to the file ${file}, which cannot be found`);
  if (list.valueList) {
    const { symbol } = list.valueList;
    const read2 = await readCode(file, text);
    const found = read2 && allSymbols(read2.symbols).find((s) => s.name === symbol);
    if (!found)
      return refuse(`names the symbol ${symbol} in ${file}, which cannot be found`);
    const declared = new Set(found.strings);
    const listed = new Set(values.map(show));
    const parts2 = [...[...listed].filter((v) => !declared.has(v)).map((v) => `${v} is not declared there`), ...[...declared].filter((v) => !listed.has(v)).map((v) => `${v} is declared there and not listed`)];
    return parts2.length ? refuse(`does not match the symbol ${symbol} in ${file}: ${parts2.join("; ")}`) : [];
  }
  const { pointer } = list.jsonSchema;
  let doc;
  try {
    doc = JSON.parse(text);
  } catch {
    return refuse(`points to the file ${file}, which is not valid JSON`);
  }
  const schema = atPointer(doc, pointer);
  if (schema === void 0)
    return refuse(`points to ${pointer} in ${file}, which cannot be found`);
  const id = `https://specsheriff.invalid/${file}`;
  const ajv = new import__.Ajv2020({ strict: false, validateSchema: false, allErrors: true });
  const { $schema: _dialect, ...rest } = isObject(doc) ? doc : {};
  ajv.addSchema({ ...rest, $id: id });
  let validate2;
  try {
    validate2 = ajv.getSchema(`${id}${pointer.startsWith("#") ? pointer : `#${pointer}`}`);
  } catch (error) {
    return refuse(`points to ${pointer} in ${file}, whose schema cannot be compiled: ${error.message}`);
  }
  if (!validate2)
    return refuse(`points to ${pointer} in ${file}, which cannot be found`);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const parts = [
    ...values.filter((v) => !validate2(v)).map((v) => `${show(v)} is not valid against it`),
    ...(enumOf(doc, schema) ?? []).filter((e) => !values.some((v) => same(v, e))).map((e) => `${show(e)} is a value of its enum and not listed`)
  ];
  return parts.length ? refuse(`does not match ${pointer} in ${file}: ${parts.join("; ")}`) : [];
}
var OWN_KINDS_RULE = "s-vsh384ybt4w25a2";
function ownKindFindings(root, spec) {
  const file = "specs/_schema/project.schema.json";
  let kinds = {};
  try {
    kinds = JSON.parse(readFileSync(join(root, file), "utf8")).kinds ?? {};
  } catch {
  }
  const wordings = approvedWordings(root, spec);
  const rules = [];
  const walk2 = (nodes) => nodes.forEach((n) => {
    const list = wordings.wording(n.sid)?.list;
    if (list && Array.isArray(list.members) && wordings.links(n.sid).some((r) => r.type === "refines" && r.to === OWN_KINDS_RULE))
      rules.push({ sid: n.sid, list });
    walk2(n.children ?? []);
  });
  walk2(spec.files.find((f) => f.path === PROJECT)?.data.nodes ?? []);
  if (rules.some(({ list }) => list.members.some((m) => isObject(m) && !(list.property && list.property in m))))
    return [];
  const found = [];
  const listed = /* @__PURE__ */ new Set();
  for (const { sid, list } of rules) {
    for (const m of list.members) {
      const name = String(isObject(m) ? m[list.property] : m);
      const needs = isObject(m) && m.needsCode === true;
      listed.add(name);
      if (!(name in kinds))
        found.push({ where: nodeWhere(spec, sid), message: `lists the kind ${name}, which the field kinds of project.schema.json does not add` });
      else if (needs !== (kinds[name].needsCode === true)) {
        found.push({ where: nodeWhere(spec, sid), message: `lists the kind ${name} with needsCode ${needs}, where the field kinds of project.schema.json gives it needsCode ${kinds[name].needsCode === true}` });
      }
    }
  }
  for (const kind of Object.keys(kinds)) {
    if (!listed.has(kind))
      found.push({ where: file, message: `the kind ${kind}, which the field kinds adds, is listed by no rule that refines ${OWN_KINDS_RULE}` });
  }
  return found;
}
function keptOutside(root, fixtures) {
  return trackedFiles(root).filter((p) => {
    if (p.startsWith("specs/") || p === BINDINGS || isFixture(fixtures, p) || !existsSync(join(root, p)))
      return false;
    return !readFileSync(join(root, p)).subarray(0, 8e3).includes(0);
  });
}
function locationsOutside(root, config, spec) {
  const prefixes = /* @__PURE__ */ new Set();
  for (const f of spec.files) {
    const { part } = partOf(f.path);
    const first = f.data.nodes[0]?.location;
    if (part === "_guidelines" || part === "tech") {
      if (first)
        prefixes.add(first);
    } else
      prefixes.add(part);
  }
  const escape = (p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const escaped = [...prefixes].map(escape).join("|");
  const named2 = [...locations(spec).values()].filter((a) => a.includes("/") && !/\/\d+(?:\.\d+)*$/.test(a)).sort((a, b) => b.length - a.length).map(escape).join("|");
  const end = "(?![\\w-]|[./][A-Za-z0-9])";
  const pattern = new RegExp(`(?<![\\w./-])(?:(?:${escaped})/\\d+(?:\\.\\d+)*${end}${named2 ? `|(?:${named2})${end}` : ""})`, "gi");
  const found = [];
  for (const path of keptOutside(root, fixtureGlobs(spec, approvedWordings(root, spec)))) {
    readFileSync(join(root, path), "utf8").split("\n").forEach((text, i) => {
      for (const m of text.matchAll(pattern))
        found.push({ where: `${path}:${i + 1}`, message: `${m[0]} is a node's location; cite the node by its sid` });
    });
  }
  return found;
}
async function citationsOutside(root) {
  const config = loadConfig(root);
  const spec = loadSpecification(root);
  const reads = (path) => readsAs(config, path);
  const ruleOfGuidelines = (sid) => {
    const at = spec.nodes.get(sid);
    return Boolean(at && at.file.path.startsWith("specs/_guidelines/") && at.node.kind !== "section" && at.node.kind !== "term" && at.node.kind !== "header");
  };
  const found = [];
  for (const path of keptOutside(root, fixtureGlobs(spec, approvedWordings(root, spec)))) {
    const code = reads(path) !== null;
    readFileSync(join(root, path), "utf8").split("\n").forEach((text, i) => {
      const where = `${path}:${i + 1}`;
      const tagged = /* @__PURE__ */ new Set();
      for (const m of text.matchAll(/@spec (s-[2-9a-hjkmnp-z]{15})\b/g)) {
        const sid = m[1];
        const at = m.index + "@spec ".length;
        if (code)
          tagged.add(at);
        else if (spec.nodes.has(sid) && !ruleOfGuidelines(sid)) {
          tagged.add(at);
          found.push({ where, message: `the SpecTag @spec ${sid} is outside the system's code and names a node that is not a rule of the guidelines` });
        }
      }
      for (const m of text.matchAll(SID_ANYWHERE)) {
        if (!tagged.has(m.index) && !spec.nodes.has(m[0]))
          found.push({ where, message: `${m[0]} names no node` });
      }
      for (const m of text.matchAll(/§\d[\d.]*/g))
        found.push({ where, message: `${m[0].replace(/\.$/, "")} names a node by a number; cite it by its sid` });
    });
  }
  return found;
}
function entryFindings(root, config, spec) {
  const found = [];
  let parent = {};
  try {
    parent = JSON.parse(before(root, "sheriff.config.json") ?? "{}");
  } catch {
    parent = {};
  }
  if (!(Array.isArray(parent.approvalStatus) && parent.approvalStatus.length)) {
    const by = approvingRuleOwner(root);
    if (by)
      parent.approvalStatus = [{ status: "approved", by }];
  }
  const owners = specificationOwners(spec);
  const named2 = owners.join(", ") || "none named";
  for (const key of ["approvalStatus", "strict", "extensions"]) {
    const was = Array.isArray(parent[key]) ? parent[key] : [];
    const now = config[key];
    if (!was.every((e, i) => JSON.stringify(e) === JSON.stringify(now[i]))) {
      found.push({ where: "sheriff.config.json", message: `${key}: the entries ${JSON.stringify(was)} of the commit's parent are not the first entries, unchanged and in the same order; the specification's owners are ${named2}` });
      continue;
    }
    for (const e of now.slice(was.length)) {
      if (!owners.includes(e.by))
        found.push({ where: "sheriff.config.json", message: `${key}: the entry ${JSON.stringify(e)} names no owner of the specification; the specification's owners are ${named2}` });
    }
  }
  return found;
}
function approvingRuleOwner(root) {
  let nodes = [];
  try {
    nodes = JSON.parse(before(root, PROJECT) ?? "{}").nodes ?? [];
  } catch {
    return void 0;
  }
  const all = [];
  const walk2 = (ns = []) => ns.forEach((n) => (all.push(n), walk2(n.children)));
  walk2(nodes);
  const rule = all.find((n) => n.refs?.some((r) => r.type === "refines" && r.to === APPROVAL_RULE) && statusNow(n.status) === "approved");
  if (!rule)
    return void 0;
  return rule.approval?.by ?? journal(root, base(root)).filter((a) => a.sid === rule.sid && !a.withdrawn).at(-1)?.by;
}

// dist/validate.js
import { spawnSync as spawnSync3 } from "node:child_process";
import { existsSync as existsSync2, readdirSync, readFileSync as readFileSync2, statSync } from "node:fs";
import { join as join2, posix as posix3 } from "node:path";
import { createHash } from "node:crypto";
var REQUIRING = { has: (kind) => kind !== "section" && kind !== "header" };
var isBase = (path) => !["_guidelines", "tech"].includes(partOf(path).part);
function validate(root, { before: before2, strict = false } = {}) {
  const findings = [];
  const config = loadConfig(root);
  const missing = missingExtensions(root);
  if (missing.length)
    return missing;
  const paths = specPaths(root);
  const writes = writesGuidelines(root);
  if (!writes) {
    const schemaDir2 = join2(root, "specs", "_schema");
    const schemaFiles = existsSync2(schemaDir2) ? readdirSync(schemaDir2, { recursive: true, encoding: "utf8" }).filter((p) => statSync(join2(schemaDir2, p)).isFile()).map((p) => `specs/_schema/${p.replaceAll("\\", "/")}`).filter((p) => p !== EXTENSION) : [];
    for (const path of [...paths.filter((p) => partOf(p).specSheriffGuidelines), ...schemaFiles].sort()) {
      findings.push({ where: path, message: "a copy of a file that the SpecSheriff plugin delivers, which the SpecSheriff tools read from the plugin" });
    }
    if (findings.length)
      return findings;
  }
  const versions = versionRefusals(root);
  if (versions.length)
    return versions;
  const read2 = readAgainstSchema(root, paths);
  findings.push(...read2.findings);
  const files = read2.files;
  if (findings.length)
    return findings;
  const spec = withTaken(root, files);
  const at = (sid) => {
    const n = spec.nodes.get(sid);
    return `${n.file.path}: ${sid} (${n.node.location})`;
  };
  const refuse = (sid, message) => findings.push({ where: at(sid), message });
  findings.push(...projectChecks(root, config, spec, strict));
  const chosen2 = ownerSettings(config, strictDefault(root)).extensions;
  const kept = [...spec.nodes].filter(([, { file }]) => !file.taken);
  const count = (values, what) => {
    const seen = /* @__PURE__ */ new Map();
    for (const [v, where] of values)
      seen.set(v, [...seen.get(v) ?? [], where]);
    for (const [v, wheres] of seen)
      if (wheres.length > 1)
        findings.push({ where: wheres.join(", "), message: what(v) });
  };
  const live = [];
  for (const f of spec.files)
    walk(f.data.nodes, (node) => live.push({ node, path: f.path }));
  const held = ({ node, path }) => `${path} (${node.location})`;
  count(live.map((l) => [l.node.sid, held(l)]), (v) => `sid ${v} is held by more than one node`);
  count(live.filter(({ node }) => node.kind === "term").map((l) => [l.node.title.toLowerCase(), held(l)]), (v) => `term "${v}" is named by more than one term node`);
  for (const [sid, { node, file }] of kept) {
    const { part } = partOf(file.path);
    if (node.kind !== "term" || part === "contracts" || chosen2.has("domains") && isDomain(part))
      continue;
    refuse(sid, `a term node outside the contracts section${chosen2.has("domains") ? " and outside the folder of every domain" : ""}`);
  }
  const ids = locations(spec);
  for (const [sid, { node }] of kept) {
    const want = ids.get(sid);
    if (want === void 0 || want === node.location)
      continue;
    refuse(sid, node.location ? `location ${node.location} differs from the location computed for it, ${want}` : `has no location; the location computed for it is ${want}`);
  }
  const statuses = builtStatuses(spec);
  for (const [sid, { node, cell }] of kept) {
    if (isContainer(node.kind)) {
      if (statuses.get(sid) !== node.status)
        refuse(sid, `its status is ${node.status}, while the nodes under it make it ${statuses.get(sid)} (s-9kfdycuq34beqvs)`);
    } else if (node.status === "approved" && !inForce(node, fingerprint(node, cell))) {
      refuse(sid, "approved, but no approval of its current wording is in force");
    }
  }
  for (const [sid, { node }] of spec.nodes)
    if (node.archived)
      refuse(sid, "carries the reason of its removal, but is not in the archive");
  for (const { sid, approval } of addedApprovals(spec, before2 ?? null)) {
    const owners = ownersOf(spec, sid);
    if (!owners.includes(approval.by))
      refuse(sid, `approved by ${approval.by}, who is none of its owners (${owners.join(", ") || "none named"})`);
  }
  if (before2)
    findings.push(...archiveFindings(spec, before2, writes));
  const built = incoming(spec);
  const isTerm = (sid) => spec.nodes.get(sid)?.node.kind === "term";
  for (const [sid, { node }] of kept) {
    const out = node.refs.filter((r) => r.to);
    for (const r of out)
      if (!spec.nodes.has(r.to))
        refuse(sid, `its ${r.type} link to ${r.to} names no node`);
    const cited = citations(node);
    for (const c of cited.sids)
      if (!out.some((r) => r.to === c))
        refuse(sid, `cites ${c} but holds no link to it`);
    for (const a of cited.locations)
      refuse(sid, `cites ${a} by its location, not its sid`);
    for (const r of out.filter((r2) => r2.type === "cites")) {
      if (!cited.sids.includes(r.to))
        refuse(sid, `holds a cites link to ${r.to} but does not cite it`);
      if (out.some((o) => o.to === r.to && o.type !== "cites"))
        refuse(sid, `holds a cites link to ${r.to} beside a link of another type to it`);
    }
    for (const r of out.filter((r2) => spec.nodes.has(r2.to))) {
      const twoTerms = isTerm(sid) && isTerm(r.to);
      if ((r.type === "term-relation" || r.type === "uses") && !twoTerms)
        refuse(sid, `its ${r.type} link to ${r.to} does not bind two terms; settle it with the specification's owners`);
      if (r.type !== "term-relation" && r.type !== "uses" && twoTerms)
        refuse(sid, `its ${r.type} link to ${r.to} binds two terms; settle it with the specification's owners`);
    }
    for (const r of out.filter((r2) => typeof r2.ratio === "string")) {
      const reversed = r.ratio.split(":").some((end) => {
        const [low, high] = end.split("..");
        return high !== void 0 && high !== "*" && Number(low) > Number(high);
      });
      if (reversed)
        refuse(sid, `its ${r.type} link to ${r.to} has a ratio with a range whose lower bound is greater than its upper bound: "${r.ratio}"`);
    }
    const key = (r) => `${r.type} ${r.from} ${r.ratio ?? ""}`;
    const stored = node.refs.filter((r) => r.from).map(key).sort();
    const want = (built.get(sid) ?? []).map(key).sort();
    if (stored.join("|") !== want.join("|"))
      refuse(sid, "its incoming links are not what the outgoing ones produce");
  }
  const word = String.raw`(?<![\p{L}\p{N}_])\p{Lu}[\p{Lu}\p{N}-]*[\p{Lu}\p{N}](?![\p{L}\p{N}_])`;
  const run = new RegExp(`${word}(?:[ \\t]+${word}){2,}`, "gu");
  for (const [sid, { node }] of kept) {
    if (node.kind === "section" && !holdsRule(node))
      refuse(sid, "a section that holds no rule");
    for (const [field, value] of wordsRead(node)) {
      const bare = value.replace(/`[^`]*`/g, "").replace(/"[^"]*"|“[^”]*”/g, "");
      for (const m of bare.matchAll(run))
        refuse(sid, `its ${field} sets "${m[0]}" in capitals`);
    }
  }
  for (const [sid, { node, file }] of kept) {
    for (const r of node.refs.filter((r2) => r2.type === "exempts" && r2.to && spec.nodes.has(r2.to))) {
      const target = spec.nodes.get(r.to).node.kind;
      const rule = ["section", "TextRule", "TableRule"].includes(target) || isProjectKind(target);
      if (file.path !== PROJECT || !rule || !citations(node).sids.includes(r.to)) {
        refuse(sid, `its exempts link to ${r.to} is not allowed: an exempts link goes from a node of the project's own guidelines that cites its target, to a section or a rule`);
      }
    }
  }
  if (chosen2.has("domains"))
    domains(root, spec, kept, built, refuse, findings);
  objectsInLists(kept, refuse);
  appendices(spec, kept, chosen2, refuse, findings);
  if (writes) {
    for (const [sid, { node, file }] of spec.nodes) {
      if (file.path !== "specs/_guidelines/spec.json" || node.kind === "section")
        continue;
      for (const r of node.refs) {
        const target = r.to ? spec.nodes.get(r.to) : void 0;
        const extension = target?.file.path.match(/^specs\/_guidelines\/extensions\/(.+)\.json$/)?.[1];
        if (extension)
          refuse(sid, `declares a link of the type ${r.type} to ${r.to}, a node of the extension ${extension} of the guidelines`);
      }
    }
  }
  return findings;
}
function readAgainstSchema(root, paths = specPaths(root)) {
  const findings = [];
  const schema = loadSchema(root);
  findings.push(...schema.extension);
  const files = [];
  for (const path of [...paths, ...schemaPaths(root)]) {
    const text = readFileSync2(join2(root, path), "utf8");
    try {
      for (const k of keysTwice(text)) {
        findings.push({ where: path, message: `"${k.key}" is written ${k.lines.length} times in one object, on lines ${k.lines.join(", ")}; sheriff reindex merges such values wherever it can keep all of them` });
      }
    } catch (error) {
      findings.push({ where: path, message: error.message });
      continue;
    }
    if (!paths.includes(path))
      continue;
    const data = JSON.parse(text);
    for (const e of isArchive(path) ? schema.checkArchive(data) : schema.check(data))
      findings.push({ where: path, message: e });
    files.push({ path, data });
  }
  return { findings, files };
}
function strictOwnChecks(root) {
  const spec = withTaken(root, readAgainstSchema(root).files);
  return projectChecks(root, loadConfig(root), spec, true).filter((f) => !f.reported);
}
function projectChecks(root, config, spec, strict) {
  const found = [];
  if (!config.checks.length)
    return found;
  const flags = strict ? { approved: true, strict: true } : modelFlags(root, config, spec);
  const model = JSON.stringify(modelOf(spec, flags));
  const wordings = approvedWordings(root, spec);
  for (const check of config.checks) {
    const where = `check "${check.name}"`;
    const list = wordings.wording(check.rule)?.list;
    const valueOf = (m) => m && typeof m === "object" ? m[list?.property ?? ""] : m;
    const member = list?.members?.find((m) => valueOf(m) === check.name);
    if (member === void 0) {
      found.push({ where, message: `the last approved wording of the rule ${check.rule} does not list the check` });
      continue;
    }
    const before2 = snapshot(root);
    const run = spawnSync3(check.command, { cwd: root, input: model, shell: true, encoding: "utf8", maxBuffer: 1 << 26 });
    const after = snapshot(root);
    if (before2 && after) {
      const changed = [.../* @__PURE__ */ new Set([...before2.keys(), ...after.keys()])].filter((p) => before2.get(p) !== after.get(p)).sort();
      if (changed.length)
        found.push({ where, message: `the check changed files it may not change: ${changed.join(", ")}` });
    }
    if (run.status === 0)
      continue;
    const output = `${run.stdout ?? ""}${run.stderr ?? ""}`.trim();
    const onFailure = member && typeof member === "object" ? member.onFailure : void 0;
    const reported = onFailure === "reported" || onFailure === "reportedUnlessStrict" && !flags.strict;
    found.push({ where, message: output || `ended with exit status ${run.status}`, ...reported ? { reported: true } : {} });
  }
  return found;
}
function snapshot(root) {
  const listed = (...args) => {
    const run = git(root, ...args);
    return run.ok ? run.out.split("\0").filter(Boolean) : null;
  };
  const untracked = listed("ls-files", "-z", "-o", "--exclude-standard")?.filter((p) => !p.endsWith("/")) ?? null;
  const changed = listed("diff", "-z", "--name-only", "--relative");
  if (!untracked || !changed)
    return null;
  const content = (p) => existsSync2(join2(root, p)) ? createHash("sha1").update(readFileSync2(join2(root, p))).digest("hex") : "";
  return new Map([.../* @__PURE__ */ new Set([...untracked, ...changed])].map((p) => [p, content(p)]));
}
function schemaPaths(root) {
  const dir = join2(root, "specs", "_schema");
  if (!existsSync2(dir))
    return [];
  return readdirSync(dir, { recursive: true, encoding: "utf8" }).map((p) => p.replaceAll("\\", "/")).filter((p) => p.endsWith(".json") && statSync(join2(dir, p)).isFile()).sort().map((p) => `specs/_schema/${p}`);
}
function archiveFindings(spec, before2, writesGuidelines2) {
  const key = (n) => `${n.location}\0${RENAMED_KINDS[n.kind] ?? n.kind}\0${fingerprint(n)}`;
  const counted = (s) => {
    const out = /* @__PURE__ */ new Map();
    for (const f of s.archive)
      for (const node of f.data.nodes ?? [])
        out.set(key(node), [...out.get(key(node)) ?? [], { node, path: f.path }]);
    return out;
  };
  const [now, was] = [counted(spec), counted(before2)];
  const added = /* @__PURE__ */ new Map();
  for (const [k, list] of now) {
    const extra = list.slice(was.get(k)?.length ?? 0);
    if (extra.length)
      added.set(k, extra);
  }
  const findings = [];
  for (const [sid, at] of before2.nodes) {
    if (spec.nodes.has(sid) || !judgedHere(at.file.path, writesGuidelines2))
      continue;
    const approval = at.node.approval;
    if (isContainer(at.node.kind) || !approval)
      continue;
    const entries = added.get(key(at.node)) ?? [];
    const same = entries.findIndex((e) => sameApproval(e.node.approval, approval));
    if (same >= 0)
      entries.splice(same, 1);
    else if (entries.length) {
      const { node, path } = entries.shift();
      findings.push({ where: `${path}: ${node.location}`, message: `the entry of the removed node ${sid} lacks the approval that the node had before the commit` });
    } else
      findings.push({ where: `${at.file.path}: ${sid} (${at.node.location})`, message: "removed after an approval was given for it, but not in the archive with its location, kind and wording" });
  }
  for (const entries of added.values()) {
    for (const { node, path } of entries)
      findings.push({ where: `${path}: ${node.location}`, message: "added to the archive, but is the entry of no removed node that must be archived" });
  }
  return findings;
}
var sameApproval = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
function walk(nodes, visit) {
  for (const n of nodes ?? [])
    visit(n), walk(n.children, visit), walk(cellNodes(n).map((c) => c.node), visit);
}
function holdsRule(section) {
  return (section.children ?? []).some((c) => REQUIRING.has(c.kind) || c.kind === "section" && holdsRule(c));
}
function wordsRead(node) {
  const read2 = [];
  for (const field of ["title", "text", "reason"])
    if (typeof node[field] === "string")
      read2.push([field, node[field]]);
  const strings = (v) => typeof v === "string" ? [v] : Array.isArray(v) ? v.flatMap(strings) : v && typeof v === "object" ? Object.values(v).flatMap(strings) : [];
  for (const s of strings(node.list?.members))
    read2.push(["list", s]);
  for (const g of node.groups ?? []) {
    for (const r of g.rows ?? [])
      for (const c of Object.values(r.cells ?? {}))
        if (typeof c.text === "string")
          read2.push(["text cell", c.text]);
  }
  return read2;
}
function domains(root, spec, kept, built, refuse, findings) {
  const parts = /* @__PURE__ */ new Map();
  for (const f of spec.files) {
    const { part } = partOf(f.path);
    if (!isDomain(part))
      continue;
    if (!parts.has(part))
      parts.set(part, { headers: [], sections: [] });
    const entry = parts.get(part);
    for (const n of f.data.nodes) {
      if (n.kind === "header")
        entry.headers.push({ node: n, path: f.path }), entry.sections.push(...(n.children ?? []).filter((c) => c.kind === "section"));
      else if (n.kind === "section")
        entry.sections.push(n);
    }
  }
  const levels = levelsOf(spec, approvedWordings(root, spec));
  const domainOf = /* @__PURE__ */ new Map();
  for (const [part, { sections }] of parts)
    for (const s of sections)
      walk([s], (n) => domainOf.set(n.sid, part));
  const uses = /* @__PURE__ */ new Map();
  for (const [part, { headers, sections }] of parts) {
    if (headers.length !== 1) {
      const named2 = headers.map((h) => `${h.path} ${h.node.sid}`).join(", ");
      findings.push({ where: `specs/${part}/`, message: headers.length ? `domain ${part} has more than one header: ${named2}` : `domain ${part} has no header` });
      continue;
    }
    const header = headers[0].node;
    domainOf.set(header.sid, part);
    if (JSON.stringify(header.sections) !== JSON.stringify(headerIndex(spec, sections, built))) {
      refuse(header.sid, "the index in its header is not what the domain's sections produce");
    }
    const level = header.level;
    if (level !== void 0 && !levels.includes(level))
      refuse(header.sid, `level "${level}" is not listed in the last approved wording of a rule of the project's own guidelines`);
  }
  for (const [sid, { node }] of kept) {
    for (const r of node.refs.filter((r2) => r2.type === "consumes" && r2.to && spec.nodes.has(r2.to))) {
      const from = node.kind === "header" ? domainOf.get(sid) : void 0;
      const to = spec.nodes.get(r.to)?.node.kind === "section" ? domainOf.get(r.to) : void 0;
      if (!from || !to || from === to) {
        refuse(sid, `its consumes link to ${r.to} must go from a domain's header to a section of another domain`);
        continue;
      }
      if (!uses.has(from))
        uses.set(from, /* @__PURE__ */ new Set());
      uses.get(from).add(to);
    }
  }
  const cycle = findCycle(uses);
  if (cycle)
    findings.push({ where: "specs/", message: `the domains use one another in a cycle: ${cycle.join(" \u2192 ")}` });
  const users = /* @__PURE__ */ new Map();
  for (const [sid, { node, file }] of spec.nodes) {
    const targets = /* @__PURE__ */ new Set([...node.refs.filter((r) => r.to).map((r) => r.to), ...citations(node).sids]);
    for (const t of targets)
      if (t !== sid && spec.nodes.get(t)?.node.kind === "term")
        users.set(t, [...users.get(t) ?? [], { sid, path: file.path }]);
  }
  const domainAt = (path) => {
    const { part, file } = partOf(path);
    return isDomain(part) ? part : part === "tech" && parts.has(file) ? file : void 0;
  };
  for (const [sid, { node, file }] of kept) {
    if (node.kind !== "term")
      continue;
    const { part } = partOf(file.path);
    const using = users.get(sid) ?? [];
    if (isDomain(part)) {
      const outside = using.filter((u) => domainAt(u.path) !== part);
      if (outside.length)
        refuse(sid, `a term of the domain ${part}, cited or linked to from outside the domain ${part}: ${outside.map((u) => `${u.path} ${u.sid}`).join(", ")}`);
    } else if (part === "contracts" && using.length) {
      const only = new Set(using.map((u) => domainAt(u.path)));
      const [domain] = only;
      if (only.size === 1 && domain)
        refuse(sid, `only the domain ${domain} cites or links to it; move it into that domain`);
    }
  }
}
function findCycle(uses) {
  const state = /* @__PURE__ */ new Map();
  const path = [];
  const visit = (d) => {
    if (state.get(d) === "done")
      return null;
    if (state.get(d) === "open")
      return [...path.slice(path.indexOf(d)), d];
    state.set(d, "open");
    path.push(d);
    for (const next of [...uses.get(d) ?? []].sort()) {
      const found = visit(next);
      if (found)
        return found;
    }
    path.pop();
    state.set(d, "done");
    return null;
  };
  for (const d of [...uses.keys()].sort()) {
    const found = visit(d);
    if (found)
      return found;
  }
  return null;
}
function objectsInLists(kept, refuse) {
  for (const [sid, { node }] of kept) {
    const list = node.list;
    (list?.members ?? []).forEach((m, i) => {
      if (!m || typeof m !== "object" || Array.isArray(m))
        return;
      if (!list.property)
        refuse(sid, `member ${i + 1} of its list is an object, and the list names no property holding its value`);
      else if (!(list.property in m))
        refuse(sid, `member ${i + 1} of its list lacks the property "${list.property}" the list names`);
    });
  }
}
function appendices(spec, kept, chosen2, refuse, findings) {
  const linksTo = (n, type, ok) => n.refs.some((r) => r.to && r.type === type && spec.nodes.has(r.to) && ok(spec.nodes.get(r.to)));
  const SPEC = "specs/_guidelines/spec.json";
  const EXTENSIONS = "specs/_guidelines/extensions/";
  const rule = (t) => t.node.kind !== "section";
  const ownFiles = spec.files.filter((f) => !f.taken);
  if (chosen2.has("domains")) {
    const domains2 = new Set(spec.files.map((f) => partOf(f.path).part).filter(isDomain));
    for (const f of ownFiles) {
      const { part, file: name } = partOf(f.path);
      if (part === "tech" && name !== "stack" && name !== "debt" && !domains2.has(name))
        findings.push({ where: f.path, message: "a file of the technical appendix named after no domain" });
    }
  }
  for (const [sid, { node, file }] of kept) {
    const { part, file: name } = partOf(file.path);
    if (node.kind === "section")
      continue;
    if (part === "tech" && name !== "stack" && name !== "debt") {
      if (!linksTo(node, "implements", (t) => isBase(t.file.path)))
        refuse(sid, "a node of the technical appendix that implements no node of the base specification");
    } else if (part === "_guidelines" && name === "tools") {
      if (!linksTo(node, "implements", (t) => rule(t) && (t.file.path === SPEC || t.file.path.startsWith(EXTENSIONS)))) {
        refuse(sid, "a rule of the appendix of the tools that implements no rule of the SpecSheriff guidelines or of an extension of them");
      }
    } else if (part === "_guidelines" && name === "project") {
      const extensionChosen = (path) => path.startsWith(EXTENSIONS) && chosen2.has(posix3.basename(path, ".json"));
      if (!linksTo(node, "refines", (t) => rule(t) && (t.file.path === SPEC || extensionChosen(t.file.path)))) {
        refuse(sid, "a rule of the project's own guidelines that refines no rule of the SpecSheriff guidelines or of an extension the project has chosen");
      }
    }
  }
  const key = (titles) => JSON.stringify(titles);
  const paths = /* @__PURE__ */ new Map();
  const collect = (nodes, above, into) => {
    for (const n of nodes) {
      if (n.kind === "section") {
        const here = [...above, n.title];
        into.add(key(here));
        collect(n.children ?? [], here, into);
      } else if (n.kind === "header" && chosen2.has("domains"))
        collect(n.children ?? [], above, into);
    }
  };
  for (const f of spec.files) {
    const { part } = partOf(f.path);
    if (!isBase(f.path))
      continue;
    if (!paths.has(part))
      paths.set(part, /* @__PURE__ */ new Set());
    collect(f.data.nodes, [], paths.get(part));
  }
  const everywhere = new Set([...paths.values()].flatMap((s) => [...s]));
  const match = (nodes, above, known2) => {
    for (const n of nodes) {
      if (n.kind !== "section")
        continue;
      const here = [...above, n.title];
      if (!known2.has(key(here)))
        refuse(n.sid, `a section of the technical appendix titled "${n.title}" whose path of titles leads to no section of the base specification`);
      match(n.children ?? [], here, known2);
    }
  };
  for (const f of ownFiles) {
    const { part, file: name } = partOf(f.path);
    if (part !== "tech" || name === "stack" || name === "debt")
      continue;
    const [first, ...more] = f.data.nodes;
    if (!first)
      continue;
    const under = [...first.children ?? [], ...more];
    if (paths.has(name))
      match(under, [], paths.get(name));
    else
      match([{ ...first, children: under }], [], everywhere);
  }
}

// dist/withdraw.js
import { copyFileSync, existsSync as existsSync3, mkdirSync, readFileSync as readFileSync3, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join as join3 } from "node:path";
import { fileURLToPath } from "node:url";
var TOOLS = fileURLToPath(new URL("../", import.meta.url));
var CONFIG = "sheriff.config.json";
var OWN_GUIDELINES = "s-u7tw6m8npxmv5tu";
var OWN_KINDS = "s-vsh384ybt4w25a2";
var OWN_GENERATORS = "s-km4x4s26kv7pjze";
var EXITS = {
  domains: {
    things: [
      { thing: "kind:header", states: "equivalent" },
      { thing: "property:header.owners", states: "equivalent" },
      { thing: "property:header.sections", states: "generated" },
      { thing: "property:header.level", states: "ask" },
      { thing: "link-type:consumes", states: "ask" }
    ],
    generated: [],
    converts: { header: "section" },
    convert: (work) => convertDomains(work)
  },
  views: { things: [], generated: ["specs/_map/", "md-version/"] }
};
var isObject2 = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
var propertiesOf = (schema) => Object.keys(isObject2(schema) && isObject2(schema.properties) ? schema.properties : {});
var byCodePoint = (a, b) => a < b ? -1 : a > b ? 1 : 0;
function sourceOf(root, name, removed) {
  const nodeSids = (data) => {
    const sids = /* @__PURE__ */ new Set();
    const walk2 = (ns = []) => ns.forEach((n) => (sids.add(n.sid), walk2(n.children), walk2(cellNodes(n).map((c) => c.node))));
    walk2(data?.nodes);
    return sids;
  };
  if (extensionDelivered(root, name)) {
    const dir = writesGuidelines(root) ? join3(root, "specs", "_guidelines", "extensions") : join3(CARRIED, "extensions");
    const schemaPath = join3(schemaDir(root), "extensions", `${name}.schema.json`);
    const exit = EXITS[name] ?? { things: [], generated: [] };
    const generatorRule = join3(TOOLS, "generators", `${name}.json`);
    return {
      name,
      nodes: nodeSids(JSON.parse(readFileSync3(join3(dir, `${name}.json`), "utf8"))),
      schema: existsSync3(schemaPath) ? JSON.parse(readFileSync3(schemaPath, "utf8")) : {},
      things: exit.things,
      generated: exit.generated,
      converts: exit.converts ?? {},
      convert: exit.convert,
      ...existsSync3(generatorRule) ? { generatorRule: JSON.parse(readFileSync3(generatorRule, "utf8")), generator: join3(TOOLS, "generators", `${name}.mjs`) } : {}
    };
  }
  const manifest = removalManifest(name, removed);
  if (!manifest)
    return null;
  return {
    name,
    nodes: nodeSids(manifest.file),
    schema: manifest.schema,
    things: manifest.things,
    generated: manifest.generated,
    listingRule: manifest.listingRule,
    generatorRule: manifest.generatorRule,
    generator: manifest.generatorRule ? removedGenerator(name, removed) : void 0,
    converts: {}
  };
}
function readFiles(root) {
  const files = specPaths(root).map((path) => ({ path, data: JSON.parse(readFileSync3(join3(root, path), "utf8")) }));
  renameEarlier(files);
  const writes = writtenVersion();
  for (const f of files)
    if (typeof f.data.schemaVersion === "number" && f.data.schemaVersion < writes)
      f.data.schemaVersion = writes;
  const ids = locations(specificationOf(files));
  eachNode(files.filter((f) => !f.path.startsWith("specs/_archive/")), (n) => ids.has(n.sid) && (n.location = ids.get(n.sid)));
  return files;
}
function searched(root, files, name) {
  const own = writesGuidelines(root);
  return files.filter((f) => !f.path.startsWith("specs/_archive/") && f.path !== `specs/_guidelines/extensions/${name}.json` && (own || !partOf(f.path).specSheriffGuidelines));
}
function eachNode(files, visit) {
  const walk2 = (ns = [], f) => ns.forEach((n) => (visit(n, f), walk2(n.children, f), walk2(cellNodes(n).map((c) => c.node), f)));
  for (const f of files)
    walk2(f.data.nodes, f);
}
var named = (n, f) => `${f.path}: ${n.sid} (${n.location})`;
function listedPaths(files, listingRule) {
  if (!listingRule)
    return [];
  const out = [];
  eachNode(files, (n) => {
    if (!(n.refs ?? []).some((r) => r.type === "implements" && r.to === listingRule))
      return;
    const list = n.list;
    for (const m of list?.members ?? []) {
      const path = typeof m === "string" ? m : isObject2(m) ? m[list?.property ?? "name"] : void 0;
      if (typeof path === "string")
        out.push(path);
    }
  });
  return out;
}
function usesOf(root, files, source) {
  const { schema, things } = source;
  const listed = new Set(things.map((t) => t.thing));
  const kinds = schema.kinds ?? {};
  const linkTypes = new Set(schema.linkTypes ?? []);
  const linkProps = propertiesOf(schema.link);
  const uses = [];
  eachNode(searched(root, files, source.name), (n, f) => {
    const at = named(n, f);
    if (n.kind in kinds) {
      uses.push({ thing: `kind:${n.kind}`, where: at });
      for (const p of propertiesOf(kinds[n.kind].schema)) {
        if (p in n)
          uses.push({ thing: listed.has(`property:${n.kind}.${p}`) ? `property:${n.kind}.${p}` : `kind:${n.kind}`, where: `${at}: ${p}` });
      }
    }
    for (const p of propertiesOf(schema.fields?.[n.kind]))
      if (p in n)
        uses.push({ thing: `property:${n.kind}.${p}`, where: `${at}: ${p}` });
    for (const r of n.refs ?? []) {
      if (r.from)
        continue;
      if (linkTypes.has(r.type))
        uses.push({ thing: `link-type:${r.type}`, where: `${at}: a link of the type ${r.type} to ${r.to}` });
      for (const p of linkProps)
        if (p in r)
          uses.push({ thing: `link-property:${p}`, where: `${at}: ${p} in its link to ${r.to}` });
      if (r.to && source.nodes.has(r.to))
        uses.push({ where: `${at}: a link of the type ${r.type} to ${r.to}, a node of the extension` });
    }
    for (const s of citedIn(n))
      if (source.nodes.has(s))
        uses.push({ where: `${at}: a citation of ${s}, a node of the extension` });
  });
  for (const f of searched(root, files, source.name))
    for (const p of propertiesOf(schema.file))
      if (p in f.data)
        uses.push({ thing: `file-property:${p}`, where: `${f.path}: ${p}` });
  const project = readExtension(root);
  if (project) {
    const defs = new Set(Object.keys(schema.$defs ?? {}));
    const visit = (value, pointer) => {
      if (!value || typeof value !== "object")
        return;
      for (const [key, inner] of Object.entries(value)) {
        const at = `${pointer}/${key.replaceAll("~", "~0").replaceAll("/", "~1")}`;
        if (key === "$ref" && typeof inner === "string" && defs.has(inner.replace(/^.*#\/\$defs\//, "")))
          uses.push({ where: `${EXTENSION}: ${at}` });
        visit(inner, at);
      }
    };
    visit(project, "");
    for (const kind of Object.keys(project.fields ?? {}))
      if (kind in kinds)
        uses.push({ thing: `kind:${kind}`, where: `${EXTENSION}: /fields/${kind}` });
  }
  for (const path of source.generated)
    if (existsSync3(join3(root, path)))
      uses.push({ where: path });
  for (const path of listedPaths(searched(root, files, source.name), source.listingRule))
    uses.push({ thing: "generator", where: path });
  return uses;
}
function citedIn(n) {
  const out = [];
  eachText(n, (text) => {
    for (const m of text.matchAll(/§(s-[2-9a-hjkmnp-z]{15})(?![0-9a-z])/g))
      out.push(m[1]);
    return text;
  });
  return out;
}
function eachText(n, rewrite) {
  const visit = (value) => {
    if (typeof value === "string")
      return rewrite(value);
    if (Array.isArray(value))
      return value.map(visit);
    if (isObject2(value))
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, visit(v)]));
    return value;
  };
  const node = n;
  for (const key of Object.keys(node)) {
    if (["refs", "children", "sections", "sid", "location"].includes(key))
      continue;
    if (key === "groups" && Array.isArray(node.groups)) {
      for (const g of node.groups) {
        if (typeof g.heading === "string")
          g.heading = rewrite(g.heading);
        for (const r of g.rows ?? [])
          for (const c of Object.values(r.cells ?? {}))
            if (typeof c.text === "string")
              c.text = rewrite(c.text);
      }
      continue;
    }
    node[key] = visit(node[key]);
  }
}
function withoutCitation(text, sid) {
  const cite = `\xA7${sid}`;
  const alone = /^§s-[2-9a-hjkmnp-z]{15}$/;
  const inParentheses = text.replace(/( ?)\(([^()]*)\)/g, (whole, space, inside) => {
    const items = inside.split(", ");
    if (!items.includes(cite) || !items.every((i) => alone.test(i)))
      return whole;
    const kept = items.filter((i) => i !== cite);
    return kept.length ? `${space}(${kept.join(", ")})` : "";
  });
  return inParentheses.split(cite).join("");
}
function questionsOf(source, uses) {
  const asked = source.things.filter((t) => t.states === "ask").map((t) => t.thing);
  const out = [];
  for (const name of asked) {
    const covered = uses.filter((u) => u.thing === name).map((u) => u.where);
    if (!covered.length)
      continue;
    const [kind, what] = name.split(/:(.*)/s);
    const thing = { kind: `the kind of node ${what}`, property: `the property ${what}`, "file-property": `the property ${what} of a file`, "link-type": `the type of link ${what}`, "link-property": `the property ${what} of a link` }[kind] ?? name;
    out.push({
      name,
      answers: ["keep", "delete"],
      byDefault: "keep",
      uses: covered,
      does: {
        keep: `declares ${thing} in ${EXTENSION} as the project's own, and keeps each use of it`,
        delete: kind === "kind" ? `deletes each node of ${thing}, putting its children in its place, and each link to such a node` : `deletes each use of ${thing}`
      }
    });
  }
  const generated = uses.filter((u) => u.thing === "generator").map((u) => u.where);
  if (generated.length) {
    out.push({
      name: "generator",
      answers: ["take-over", "keep-files"],
      byDefault: "take-over",
      uses: generated,
      does: {
        "take-over": `writes the extension's generator to tools/specsheriff-${source.name}.mjs, adds a rule that lists it to the project's own guidelines, and adds it to the generators in ${CONFIG}`,
        "keep-files": "keeps the generated files, which are then edited by hand"
      }
    });
  }
  return out;
}
function exitPlan(root, name, { removed = REMOVED } = {}) {
  const source = sourceOf(root, name, removed);
  if (!source)
    return null;
  const uses = usesOf(root, readFiles(root), source);
  return { uses, questions: questionsOf(source, uses) };
}
function questionText(q, answer) {
  return [
    `${q.name}${answer ? ` (answered: ${answer})` : ""}`,
    "  uses:",
    ...q.uses.map((u) => `    ${u}`),
    ...q.answers.map((a) => `  ${a}: ${q.does[a]}`),
    `  default: ${q.byDefault}`
  ].join("\n");
}
async function answerAtTerminal(questions, given, ask) {
  const answers = { ...given };
  for (const q of questions) {
    while (!(q.name in answers)) {
      const reply = (await ask(`${questionText(q)}
Answer ${q.answers.join(" or ")}, or press Enter for ${q.byDefault}: `)).trim();
      if (!reply)
        answers[q.name] = q.byDefault;
      else if (q.answers.includes(reply))
        answers[q.name] = reply;
    }
  }
  return answers;
}
var empty = () => ({ created: [], deleted: [], moved: [], rewritten: [], nodes: [] });
async function withdraw(root, name, { me, answers = {}, defaults = false, removed = REMOVED }) {
  const refuse = (...refused) => ({ recorded: false, refused, report: empty() });
  const source = sourceOf(root, name, removed);
  if (!source)
    return refuse(`the installed SpecSheriff plugin delivers neither the file nor the removal manifest of the extension "${name}"`);
  const files = readFiles(root);
  const uses = usesOf(root, files, source);
  const questions = questionsOf(source, uses);
  const wrong = Object.entries(answers).flatMap(([q, a]) => {
    const question = questions.find((x) => x.name === q);
    if (!question)
      return [`--answer ${q}=${a}: no question of that name is asked; the questions are ${questions.map((x) => x.name).join(", ") || "none"}`];
    return question.answers.includes(a) ? [] : [`--answer ${q}=${a}: the answers to ${q} are ${question.answers.join(" and ")}`];
  });
  if (wrong.length)
    return refuse(...wrong);
  const chosen2 = { ...answers };
  for (const q of questions)
    if (!(q.name in chosen2) && defaults)
      chosen2[q.name] = q.byDefault;
  if (questions.some((q) => !(q.name in chosen2))) {
    return { recorded: false, refused: [], unanswered: questions.map((q) => questionText(q, answers[q.name])), report: empty() };
  }
  const tool = `tools/specsheriff-${name}.mjs`;
  const config = loadConfig(root);
  if (chosen2.generator === "take-over") {
    if (existsSync3(join3(root, tool)))
      return refuse(`${tool}: a file already exists at the path to which the extension's generator would be written`);
    if (readsAs(config, tool) !== null)
      return refuse(`${tool}: the path matches a glob pattern of the system's code or its tests in ${CONFIG}, and a project's own generator is not part of the system's code`);
  }
  const before2 = snapshot2(root, name);
  const prints = /* @__PURE__ */ new Map();
  eachNode(files, (n) => prints.set(n.sid, fingerprint(n)));
  const work = { root, files, gone: /* @__PURE__ */ new Set(), moves: [], answers: chosen2 };
  const ownFiles = () => searched(root, work.files, name);
  const ext = readExtension(root) ?? {};
  const settings = JSON.parse(readFileSync3(join3(root, CONFIG), "utf8"));
  const taken = /* @__PURE__ */ new Set();
  eachNode(work.files, (n) => taken.add(n.sid));
  for (const s of source.nodes)
    taken.add(s);
  for (const [q, a] of Object.entries(chosen2))
    if (a === "delete")
      deleteUses(work, ownFiles(), q, name);
  for (const f of ownFiles()) {
    eachNode([f], (n) => {
      const dropped = (n.refs ?? []).filter((r) => !r.from && r.to && source.nodes.has(r.to));
      if (!dropped.length && !citedIn(n).some((s) => source.nodes.has(s)))
        return;
      const refined = (n.refs ?? []).some((r) => r.type === "refines");
      n.refs = (n.refs ?? []).filter((r) => !dropped.includes(r));
      for (const s of new Set(citedIn(n)))
        if (source.nodes.has(s))
          eachText(n, (t) => withoutCitation(t, s));
      if (f.path === PROJECT && n.kind !== "section" && refined && !n.refs.some((r) => r.type === "refines"))
        n.refs.push({ type: "refines", to: OWN_GUIDELINES });
    });
  }
  if (source.convert) {
    const refusal = source.convert(work);
    if (refusal)
      return refuse(refusal);
  }
  const kept = declareKept(ext, source, chosen2);
  if (kept.length) {
    addRule(work, taken, {
      title: `The kinds of node kept from the ${name} extension`,
      text: `The project keeps these kinds of node, which the ${name} extension added, as its own.`,
      reason: `The project's nodes of these kinds keep their meaning after the project stops using the ${name} extension.`,
      refines: OWN_KINDS,
      list: { of: `the kinds of node kept from the ${name} extension`, property: "name", members: kept.map((k) => ({ name: k, needsCode: source.schema.kinds[k].needsCode })) }
    });
  }
  if (chosen2.generator === "take-over" && source.generator && source.generatorRule) {
    const rule = addRule(work, taken, {
      title: `The generator kept from the ${name} extension`,
      text: source.generatorRule.text,
      reason: source.generatorRule.reason,
      refines: OWN_GENERATORS,
      list: { of: `the generators kept from the ${name} extension`, property: "name", members: [{ name }] }
    });
    const paths = uses.filter((u) => u.thing === "generator").map((u) => /\s/.test(u.where) ? JSON.stringify(u.where) : u.where);
    settings.generators = [...Array.isArray(settings.generators) ? settings.generators : [], { rule, name, command: ["node", tool, ...paths].join(" "), code: [tool] }];
  }
  settings.extensions = [...Array.isArray(settings.extensions) ? settings.extensions : [], { name, chosen: false, by: me }];
  try {
    for (const path of work.gone)
      rmSync(join3(root, path), { force: true });
    for (const f of work.files)
      if (!work.gone.has(f.path))
        put(root, f.path, canonical(f.data));
    if (Object.keys(ext).length)
      put(root, EXTENSION, canonical(ext));
    else
      rmSync(join3(root, EXTENSION), { force: true });
    if (chosen2.generator === "take-over" && source.generator) {
      mkdirSync(join3(root, "tools"), { recursive: true });
      copyFileSync(source.generator, join3(root, tool));
    }
    put(root, CONFIG, JSON.stringify(settings, null, 2) + "\n");
    for (const path of work.gone)
      removeEmptyFolders(root, dirname(path));
    reindex(root);
    await writeLists(root);
  } catch (error) {
    restore(root, before2);
    if (existsSync3(join3(root, tool)) && !before2.has(tool))
      rmSync(join3(root, tool));
    return refuse(`nothing is changed: ${error.message}`);
  }
  const deletedGenerated = source.generated.filter((path) => existsSync3(join3(root, path)));
  for (const path of deletedGenerated)
    rmSync(join3(root, path), { recursive: true, force: true });
  return { recorded: true, refused: [], report: reportOf(root, name, before2, deletedGenerated, prints, work.moves) };
}
function deleteUses(work, files, question, name) {
  const [kind, what] = question.split(/:(.*)/s);
  if (kind === "kind") {
    const doomed = /* @__PURE__ */ new Set();
    eachNode(files, (n) => n.kind === what && doomed.add(n.sid));
    eachNode(files, (n) => {
      const dropped = (n.refs ?? []).filter((r) => !r.from && r.to && doomed.has(r.to));
      if (!dropped.length)
        return;
      n.refs = (n.refs ?? []).filter((r) => !dropped.includes(r));
      for (const r of dropped)
        eachText(n, (t) => withoutCitation(t, r.to));
    });
    const date = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
    for (const f of files) {
      const replace = (ns = []) => ns.flatMap((n) => {
        if (n.children)
          n.children = replace(n.children);
        if (!doomed.has(n.sid))
          return [n];
        if (n.approval || n.status === "approved")
          archive(work, f, n, date, `The project stopped using the ${name} extension, and the nodes of the kind ${what} were deleted.`);
        return n.children ?? [];
      });
      f.data.nodes = replace(f.data.nodes);
    }
    return;
  }
  if (kind === "property") {
    const [owner, prop] = what.split(/\.(.*)/s);
    eachNode(files, (n) => n.kind === owner && delete n[prop]);
  }
  if (kind === "file-property")
    for (const f of files)
      delete f.data[what];
  if (kind === "link-type") {
    eachNode(files, (n) => {
      const dropped = (n.refs ?? []).filter((r) => !r.from && r.type === what);
      if (!dropped.length)
        return;
      n.refs = (n.refs ?? []).filter((r) => !dropped.includes(r));
      for (const r of dropped)
        if (r.to && !(n.refs ?? []).some((x) => x.to === r.to))
          eachText(n, (t) => withoutCitation(t, r.to));
    });
  }
  if (kind === "link-property")
    eachNode(files, (n) => (n.refs ?? []).forEach((r) => delete r[what]));
}
function archive(work, from, n, date, reason) {
  const part = partOf(from.path).part.replace(/^_/, "");
  const path = `specs/_archive/${part}.json`;
  let file = work.files.find((f) => f.path === path);
  if (!file)
    work.files.push(file = { path, data: { schemaVersion: writtenVersion(), scope: partOf(from.path).part, section: part, nodes: [] } });
  const { sid: _, children: __, refs, ...rest } = n;
  file.data.nodes.push({ ...rest, refs: (refs ?? []).filter((r) => !r.from), archived: { date, reason } });
}
function declareKept(ext, source, answers) {
  const schema = source.schema;
  const after = (kind) => source.converts[kind] ?? kind;
  const keptKinds = [];
  const section = (key) => ext[key] ??= {};
  const fieldOf = (kind) => (section("fields")[kind] ??= {}).properties ??= {};
  for (const kind of Object.keys(ext.fields ?? {})) {
    if (answers[`kind:${kind}`] === "delete")
      delete ext.fields[kind];
    else if (source.converts[kind]) {
      const moved = ext.fields[kind];
      delete ext.fields[kind];
      Object.assign(fieldOf(after(kind)), moved?.properties ?? {});
    }
  }
  for (const [q, a] of Object.entries(answers)) {
    if (a !== "keep")
      continue;
    const [kind, what] = q.split(/:(.*)/s);
    if (kind === "kind") {
      section("kinds")[what] = schema.kinds[what];
      keptKinds.push(what);
    } else if (kind === "property") {
      const [owner, prop] = what.split(/\.(.*)/s);
      const def = schema.fields?.[owner]?.properties?.[prop] ?? schema.kinds?.[owner]?.schema?.properties?.[prop];
      if (def !== void 0 && answers[`kind:${owner}`] !== "keep")
        fieldOf(after(owner))[prop] = def;
    } else if (kind === "file-property")
      (section("file").properties ??= {})[what] = schema.file.properties[what];
    else if (kind === "link-type")
      ext.linkTypes = [...Array.isArray(ext.linkTypes) ? ext.linkTypes : [], what];
    else if (kind === "link-property")
      (section("link").properties ??= {})[what] = schema.link.properties[what];
  }
  const defs = schema.$defs ?? {};
  for (let added = true; added; ) {
    added = false;
    const refs = JSON.stringify(ext).matchAll(/"\$ref":"#\/\$defs\/([^"/]+)"/g);
    for (const [, def] of refs) {
      if (def in defs && !(def in (ext.$defs ?? {}))) {
        section("$defs")[def] = defs[def];
        added = true;
      }
    }
  }
  for (const key of Object.keys(ext))
    if (isObject2(ext[key]) && !Object.keys(ext[key]).length)
      delete ext[key];
  if (isObject2(ext.fields)) {
    for (const kind of Object.keys(ext.fields))
      if (isObject2(ext.fields[kind]?.properties) && !Object.keys(ext.fields[kind].properties).length)
        delete ext.fields[kind];
  }
  if (isObject2(ext.fields) && !Object.keys(ext.fields).length)
    delete ext.fields;
  return keptKinds;
}
function addRule(work, taken, rule) {
  let file = work.files.find((f) => f.path === PROJECT);
  if (!file)
    work.files.push(file = { path: PROJECT, data: { schemaVersion: writtenVersion(), scope: "_guidelines", section: "project", nodes: [] } });
  const sid = newSid(taken);
  const node = { location: "", sid, kind: "TextRule", title: rule.title, status: "draft", text: rule.text, reason: rule.reason, list: rule.list, refs: [{ type: "refines", to: rule.refines }] };
  const top = file.data.nodes[0];
  if (top)
    top.children = [...top.children ?? [], node];
  else
    file.data.nodes.push(node);
  return sid;
}
function convertDomains(work) {
  const version = writtenVersion();
  const files = work.files.filter((f) => !f.path.startsWith("specs/_archive/"));
  const domains2 = [...new Set(files.map((f) => partOf(f.path).part).filter(isDomain))].sort(byCodePoint);
  const deleteLevel = work.answers["property:header.level"] === "delete";
  const terms = [];
  const techMoves = [];
  for (const domain of domains2) {
    const own = files.filter((f) => partOf(f.path).part === domain);
    const header = own.flatMap((f) => f.data.nodes ?? []).find((n) => n.kind === "header");
    if (!header)
      return `specs/${domain}/: the folder contains no header of a domain, so the domain cannot be converted into a section of the base specification`;
    const children = own.flatMap((f) => (f.data.nodes ?? []).flatMap((n) => n === header ? header.children ?? [] : [n]));
    const section = Object.fromEntries(Object.entries(header).filter(([k]) => k !== "sections" && !(k === "level" && deleteLevel)).map(([k, v]) => [k, k === "kind" ? "section" : k === "children" ? children : v]));
    section.children = children;
    const lift = (ns) => ns.flatMap((n) => {
      if (n.kind === "term")
        return terms.push(n), [];
      if (!n.children)
        return [n];
      const had = n.children.length;
      n.children = lift(n.children);
      return n.kind === "section" && had && !n.children.length ? [] : [n];
    });
    section.children = lift(section.children);
    for (const f of own)
      work.gone.add(f.path);
    work.files.push({ path: `specs/base/${domain}.json`, data: { schemaVersion: version, scope: "base", section: domain, nodes: [section] } });
    work.moves.push({ from: own.map((f) => f.path), to: `specs/base/${domain}.json` });
    const tech = work.files.find((f) => f.path === `specs/tech/${domain}.json`);
    if (tech)
      techMoves.push({ title: header.title, file: tech });
  }
  if (terms.length) {
    let contracts = work.files.filter((f) => f.path.startsWith("specs/contracts/") && !work.gone.has(f.path)).sort((a, b) => byCodePoint(a.path, b.path))[0];
    if (!contracts?.data.nodes?.[0]) {
      contracts = { path: "specs/contracts/terms.json", data: { schemaVersion: version, scope: "contracts", section: "terms", nodes: [container("Terms", "The terms that the specification defines.")] } };
      work.files.push(contracts);
    }
    const top = contracts.data.nodes[0];
    top.children = [...top.children ?? [], ...terms];
  }
  if (techMoves.length) {
    let base2 = work.files.find((f) => f.path === "specs/tech/base.json");
    if (!base2?.data.nodes?.[0]) {
      base2 = { path: "specs/tech/base.json", data: { schemaVersion: version, scope: "tech", section: "base", nodes: [container("base", "How the base specification is built.")] } };
      work.files.push(base2);
    }
    const top = base2.data.nodes[0];
    for (const { title, file } of techMoves) {
      const [first, ...more] = file.data.nodes ?? [];
      if (!first)
        continue;
      top.children = [...top.children ?? [], { ...first, kind: "section", title, children: [...first.children ?? [], ...more] }];
      work.gone.add(file.path);
      work.moves.push({ from: [file.path], to: base2.path });
    }
  }
  return null;
}
var container = (title, text) => ({ location: "", kind: "section", title, status: "draft", text, refs: [], children: [] });
function snapshot2(root, name) {
  const out = /* @__PURE__ */ new Map();
  for (const path of [...specPaths(root), EXTENSION, CONFIG, "sheriff.bindings.json", `tools/specsheriff-${name}.mjs`])
    out.set(path, existsSync3(join3(root, path)) ? readFileSync3(join3(root, path), "utf8") : null);
  return out;
}
function restore(root, before2) {
  for (const path of specPaths(root))
    if (!before2.has(path))
      rmSync(join3(root, path), { force: true });
  for (const [path, text] of before2) {
    if (text === null)
      rmSync(join3(root, path), { force: true });
    else
      put(root, path, text);
  }
  for (const path of specPaths(root))
    removeEmptyFolders(root, dirname(path));
  removeEmptyFolders(root, "specs/base");
  removeEmptyFolders(root, "specs/_archive");
  removeEmptyFolders(root, "tools");
}
function put(root, path, text) {
  mkdirSync(dirname(join3(root, path)), { recursive: true });
  writeFileSync(join3(root, path), text);
}
function removeEmptyFolders(root, folder) {
  for (let at = folder; at && at !== "." && at !== "specs"; at = dirname(at)) {
    try {
      rmdirSync(join3(root, at));
    } catch {
      return;
    }
  }
}
function reportOf(root, name, before2, generated, prints, moves) {
  const report = empty();
  const after = snapshot2(root, name);
  const movedFrom = new Set(moves.flatMap((m) => m.from));
  const movedTo = new Set(moves.map((m) => m.to));
  for (const m of moves)
    report.moved.push(`${m.from.join(", ")} -> ${m.to}`);
  for (const path of /* @__PURE__ */ new Set([...before2.keys(), ...after.keys()])) {
    const [was, now] = [before2.get(path) ?? null, after.get(path) ?? null];
    if (movedFrom.has(path) || movedTo.has(path))
      continue;
    if (was === null && now !== null)
      report.created.push(path);
    else if (was !== null && now === null)
      report.deleted.push(path);
    else if (was !== now)
      report.rewritten.push(path);
  }
  for (const path of generated)
    report.deleted.push(path);
  const first = [];
  const rest = [];
  eachNode(readFiles(root), (n, f) => {
    if (f.path.startsWith("specs/_archive/"))
      return;
    const was = prints.get(n.sid);
    const line = was === void 0 ? `${named(n, f)}: created` : was !== fingerprint(n) ? `${named(n, f)}: its wording changed` : null;
    if (line)
      (f.path === PROJECT ? first : rest).push(f.path === PROJECT ? `${line}; an owner must approve it before a commit containing these changes is accepted` : line);
  });
  report.nodes = [...first, ...rest];
  return report;
}

// dist/settings.js
import { spawnSync as spawnSync4 } from "node:child_process";
import { copyFileSync as copyFileSync2, existsSync as existsSync4, mkdirSync as mkdirSync2, mkdtempSync, readdirSync as readdirSync2, readFileSync as readFileSync4, rmSync as rmSync2, statSync as statSync2, writeFileSync as writeFileSync2 } from "node:fs";
import { tmpdir } from "node:os";
import { dirname as dirname2, join as join4 } from "node:path";
var FILE = "sheriff.config.json";
var USAGE = "sheriff settings takes no arguments, or one change: status approved [--confirm], status draft, strict on, strict off, extension <name> on or extension <name> off [--answer <question>=<answer> ...] [--defaults]";
function parseChange(args) {
  const confirm = args.at(-1) === "--confirm";
  let rest = confirm ? args.slice(0, -1) : args;
  const answers = {};
  let defaults = false;
  if (rest[0] === "extension" && rest[2] === "off") {
    const options = rest.slice(3);
    rest = rest.slice(0, 3);
    for (let i = 0; i < options.length; i++) {
      const option = options[i];
      const answer = option === "--answer" ? options[++i] : void 0;
      const at = answer?.indexOf("=") ?? -1;
      if (option === "--defaults")
        defaults = true;
      else if (answer && at > 0)
        answers[answer.slice(0, at)] = answer.slice(at + 1);
      else
        throw new Error(USAGE);
    }
  }
  const [what, a, b] = rest;
  let change = null;
  if (what === "status" && rest.length === 2 && (a === "approved" || a === "draft"))
    change = { status: a };
  else if (what === "strict" && rest.length === 2 && (a === "on" || a === "off"))
    change = { strict: a === "on" };
  else if (what === "extension" && rest.length === 3 && a && (b === "on" || b === "off"))
    change = { extension: a, chosen: b === "on" };
  if (!change || confirm && !("status" in change && change.status === "approved"))
    throw new Error(USAGE);
  return { change, confirm, ...Object.keys(answers).length ? { answers } : {}, ...defaults ? { defaults } : {} };
}
function deliveredExtensions(root) {
  const dir = writesGuidelines(root) ? join4(root, "specs", "_guidelines", "extensions") : join4(CARRIED, "extensions");
  return existsSync4(dir) ? readdirSync2(dir).filter((n) => n.endsWith(".json")).map((n) => n.slice(0, -".json".length)).sort() : [];
}
function settingsText(root, removed = REMOVED) {
  const { approved, strict, extensions } = ownerSettings(loadConfig(root), strictDefault(root));
  const delivered = deliveredExtensions(root);
  const kept = [...extensions].filter((name) => !delivered.includes(name) && removalManifest(name, removed)).sort();
  return [
    `status: ${approved ? "approved" : "draft"}`,
    `strict: ${strict ? "on" : "off"}`,
    ...delivered.map((name) => `extension ${name}: ${extensions.has(name) ? "chosen" : "not chosen"}`),
    ...kept.map((name) => `extension ${name}: chosen`),
    ""
  ].join("\n");
}
function append(root, key, entry) {
  const path = join4(root, FILE);
  const settings = JSON.parse(readFileSync4(path, "utf8"));
  settings[key] = [...Array.isArray(settings[key]) ? settings[key] : [], entry];
  writeFileSync2(path, JSON.stringify(settings, null, 2) + "\n");
}
async function changeSetting(root, change, { me, confirm = false, answers, defaults, removed }) {
  const out = { recorded: false, refused: [], found: [], unconfirmed: false };
  const spec = withTaken(root, readFiles(root));
  const owners = specificationOwners(spec);
  if (!owners.includes(me)) {
    return { ...out, refused: [`${me || "whoever has no email set in git"} is not an owner of the specification, whose owners are ${owners.join(", ") || "not named"}: only an owner changes these settings`] };
  }
  const now = ownerSettings(loadConfig(root), strictDefault(root));
  if ("status" in change) {
    const approving = change.status === "approved";
    if (now.approved === approving)
      return { ...out, note: `the specification is already ${change.status}` };
    if (approving) {
      if (now.strict) {
        const refused = await strictRefusals(root);
        if (refused.length)
          return { ...out, refused };
      }
      const found = await approvalChecks(root, me);
      if (found.length && !(typeof confirm === "function" ? await confirm(found) : confirm))
        return { ...out, found, unconfirmed: true };
      out.found = found;
    }
    append(root, "approvalStatus", { status: change.status, by: me });
  } else if ("strict" in change) {
    if (now.strict === change.strict)
      return { ...out, note: `the strict flag is already ${change.strict ? "on" : "off"}` };
    if (change.strict) {
      const refused = await strictRefusals(root);
      if (refused.length)
        return { ...out, refused };
    }
    append(root, "strict", { on: change.strict, by: me });
  } else {
    const { extension: name, chosen: chosen2 } = change;
    if (now.extensions.has(name) === chosen2)
      return { ...out, note: `the extension ${name} is already ${chosen2 ? "chosen" : "not chosen"}` };
    if (chosen2 && !deliveredExtensions(root).includes(name))
      return { ...out, refused: [`the installed SpecSheriff plugin delivers no extension "${name}"`] };
    if (!chosen2) {
      const done = await withdraw(root, name, { me, answers, defaults, removed });
      return { ...out, recorded: done.recorded, refused: done.refused, unanswered: done.unanswered, report: done.report };
    }
    append(root, "extensions", { name, chosen: chosen2, by: me });
  }
  return { ...out, recorded: true };
}
async function strictRefusals(root) {
  const read2 = readAgainstSchema(root);
  if (read2.findings.length)
    return [`${read2.findings.length} problems in the files of the specification, which the check for a key written more than once or the validation against their schema finds: sheriff validate lists them`];
  const refused = [];
  const unbound = await untagged(root);
  if (unbound.length)
    refused.push(`${unbound.length} pieces of code and tests are bound by no SpecTag: sheriff untagged lists them`);
  const own = strictOwnChecks(root);
  if (own.length)
    refused.push(`${own.length} of the project's own checks would refuse: sheriff validate --strict lists what they find`);
  return refused;
}
var shown = (f) => `${f.where}: ${f.reported ? "reported: " : ""}${f.message}`;
async function approvalChecks(root, me) {
  const base2 = mkdtempSync(join4(tmpdir(), "sheriff-approval-"));
  const copy = join4(base2, "repository");
  const marked = process.env.SPECSHERIFF_GUIDELINES_REPO;
  try {
    const config = loadConfig(root);
    const spec = loadSpecification(root);
    const reads = (path) => readsAs(config, path);
    const listed = git(root, "ls-files", "-co", "--exclude-standard", "-z");
    const paths = (listed.ok ? listed.out.split("\0") : []).filter((p) => p && existsSync4(join4(root, p)) && statSync2(join4(root, p)).isFile());
    const nodeFiles = new Set(specPaths(root).filter((p) => !isArchive(p)));
    const added = (path) => nodeFiles.has(path) || reads(path) !== null || path === BINDINGS;
    const settings = JSON.parse(readFileSync4(join4(root, FILE), "utf8"));
    settings.approvalStatus = [...Array.isArray(settings.approvalStatus) ? settings.approvalStatus : [], { status: "approved", by: me }];
    const put2 = (path, text) => {
      mkdirSync2(dirname2(join4(copy, path)), { recursive: true });
      if (text === null)
        copyFileSync2(join4(root, path), join4(copy, path));
      else
        writeFileSync2(join4(copy, path), text);
    };
    const empty2 = join4(base2, "empty.gitconfig");
    writeFileSync2(empty2, "");
    const env = { ...process.env, GIT_CONFIG_GLOBAL: empty2, GIT_CONFIG_SYSTEM: empty2, GIT_CONFIG_NOSYSTEM: "1" };
    const run = (...args) => spawnSync4("git", args, { cwd: copy, env, encoding: "utf8" });
    mkdirSync2(copy);
    for (const path of paths)
      if (!added(path) && path !== FILE)
        put2(path, null);
    for (const f of spec.files) {
      if (f.taken || !nodeFiles.has(f.path))
        continue;
      const nodes = draftApprovals(f.data.nodes ?? []);
      if (nodes.length)
        put2(f.path, JSON.stringify({ ...f.data, nodes }, null, 2) + "\n");
    }
    put2(FILE, JSON.stringify(settings, null, 2) + "\n");
    run("init", "-q");
    placeIgnored(root, copy, env);
    run("config", "user.email", me);
    run("config", "user.name", "sheriff settings");
    run("add", "-A");
    run("commit", "-q", "--allow-empty", "-m", "what the approval leaves unchanged");
    for (const path of paths)
      if (added(path))
        put2(path, null);
    run("add", "-A");
    if (writesGuidelines(root))
      process.env.SPECSHERIFF_GUIDELINES_REPO = copy;
    const found = [
      ...validate(copy, { before: parentSpecification(copy) ?? void 0 }).map(shown),
      ...(await binding(copy)).map(shown),
      ...(await citationsOutside(copy)).map(shown)
    ];
    const own = runGenerators(copy, loadSpecification(copy), loadConfig(copy));
    for (const line of own.said)
      found.push(`reported: ${line}`);
    for (const sid of own.named)
      found.push(`${sid}: reported: its last approved wording is found neither in the files nor on the current branch`);
    return found;
  } finally {
    if (marked === void 0)
      delete process.env.SPECSHERIFF_GUIDELINES_REPO;
    else
      process.env.SPECSHERIFF_GUIDELINES_REPO = marked;
    rmSync2(base2, { recursive: true, force: true });
  }
}
function draftApprovals(nodes) {
  const kept = (n) => n.status === "draft" && Boolean(n.approval);
  const holds = (n) => kept(n) || (n.children ?? []).some(holds) || cellNodes(n).some((c) => kept(c.node));
  const reduce = (n) => {
    const out = JSON.parse(JSON.stringify(n));
    if (!kept(n))
      delete out.approval;
    if (n.children)
      out.children = n.children.filter(holds).map(reduce);
    for (const c of cellNodes(out))
      if (!kept(c.node))
        delete c.node.approval;
    return out;
  };
  return nodes.filter(holds).map(reduce);
}

// dist/init.js
import { chmodSync, existsSync as existsSync6, mkdirSync as mkdirSync4, readdirSync as readdirSync4, readFileSync as readFileSync6, rmdirSync as rmdirSync2, rmSync as rmSync4, writeFileSync as writeFileSync4 } from "node:fs";
import { dirname as dirname4, isAbsolute as isAbsolute2, join as join6 } from "node:path";

// dist/instructions-block.js
import { existsSync as existsSync5, mkdirSync as mkdirSync3, readdirSync as readdirSync3, readFileSync as readFileSync5, rmSync as rmSync3, writeFileSync as writeFileSync3 } from "node:fs";
import { dirname as dirname3, join as join5 } from "node:path";
var ASSETS = new URL("../assets/", import.meta.url);
var BEGIN = "<!-- specsheriff:begin, rewritten by sheriff init -->";
var END = "<!-- specsheriff:end -->";
var TEXT = readFileSync5(new URL("instructions-block", ASSETS), "utf8");
var REMOVED_FROM = ["AGENTS.md", "AGENTS.override.md", "CLAUDE.md", ".claude/CLAUDE.md"];
var NAME = "SpecSheriff's block of instructions";
var MALFORMED = `in which a marker of ${NAME} is repeated, unpaired or out of order`;
var lf = (text) => text.replaceAll("\r\n", "\n");
function earlier(assets) {
  const dir = new URL("earlier/", assets);
  if (!existsSync5(dir))
    return [];
  return readdirSync3(dir).filter((f) => f.startsWith("instructions-block-")).map((f) => readFileSync5(new URL(f, dir), "utf8"));
}
var linesOf = (text) => text ? text.split(/(?<=\n)/) : [];
var endingOf = (text) => /^[^\n]*\r\n/.test(text) ? "\r\n" : "\n";
var block = (eol) => [BEGIN, ...lf(TEXT).split("\n").slice(0, -1), END].join(eol) + eol;
function markers(lines) {
  const at = (marker) => lines.flatMap((line, i) => line.trim() === marker ? [i] : []);
  const begins = at(BEGIN);
  const ends = at(END);
  if (!begins.length && !ends.length)
    return null;
  if (begins.length !== 1 || ends.length !== 1 || ends[0] < begins[0])
    return "malformed";
  return { begin: begins[0], end: ends[0] };
}
var known = (between, versions) => [TEXT, ...versions].some((v) => lf(v) === lf(between));
function withBlock(held, versions) {
  if (held === null)
    return { text: block("\n"), outcome: "written" };
  const lines = linesOf(held);
  const found = markers(lines);
  if (found === "malformed")
    return { text: held, outcome: "malformed" };
  const eol = endingOf(held);
  if (found === null) {
    let text = held;
    if (text && !text.endsWith("\n"))
      text += eol;
    if (text.trim() && !/\n\r?\n$/.test(text))
      text += eol;
    return { text: text + block(eol), outcome: "written" };
  }
  const between = lines.slice(found.begin + 1, found.end).join("");
  if (lf(between) === lf(TEXT))
    return { text: held, outcome: "unchanged" };
  if (!known(between, versions))
    return { text: held, outcome: "differs" };
  const written = lines[found.end].endsWith("\n") ? block(eol) : block(eol).slice(0, -eol.length);
  return { text: lines.slice(0, found.begin).join("") + written + lines.slice(found.end + 1).join(""), outcome: "replaced" };
}
function withoutBlock(held, versions) {
  const lines = linesOf(held);
  const found = markers(lines);
  if (found === null)
    return { text: held, outcome: "none" };
  if (found === "malformed")
    return { text: held, outcome: "malformed" };
  if (!known(lines.slice(found.begin + 1, found.end).join(""), versions))
    return { text: held, outcome: "differs" };
  const text = cut(lines, found);
  return { text: text.trim() ? text : null, outcome: "removed" };
}
var span = (lines, found) => [found.begin > 0 && !lines[found.begin - 1].trim() ? found.begin - 1 : found.begin, found.end + 1];
function cut(lines, found) {
  const [start, after] = span(lines, found);
  return lines.slice(0, start).join("") + lines.slice(after).join("");
}
function outsideLines(text) {
  const lines = linesOf(text);
  const found = markers(lines);
  const [start, after] = found === null || found === "malformed" ? [lines.length, lines.length] : span(lines, found);
  return lines.flatMap((line, i) => i < start || i >= after ? [{ number: i + 1, text: line.replace(/\r?\n$/, "") }] : []);
}
function outsideBlock(text) {
  const lines = linesOf(text);
  const found = markers(lines);
  return found === null || found === "malformed" ? text : cut(lines, found);
}
var ignored = (root, path) => git(root, "check-ignore", "-q", "--", path).ok;
var read = (root, path) => existsSync5(join5(root, path)) ? readFileSync5(join5(root, path), "utf8") : null;
function chosen(root, agent) {
  if (agent === "codex")
    return read(root, "AGENTS.override.md")?.trim() ? "AGENTS.override.md" : "AGENTS.md";
  return ["CLAUDE.md", ".claude/CLAUDE.md", "AGENTS.md"].find((path) => existsSync5(join5(root, path))) ?? "CLAUDE.md";
}
function blockFault(root, agent, assets = ASSETS) {
  const path = chosen(root, agent);
  if (ignored(root, path))
    return null;
  const lines = linesOf(read(root, path) ?? "");
  const found = markers(lines);
  if (found === null)
    return `${path} lacks ${NAME}. Running sheriff init again writes it.`;
  if (found === "malformed")
    return `${path} lacks one pair of markers of ${NAME}: a marker is repeated, unpaired or out of order.`;
  const between = lines.slice(found.begin + 1, found.end).join("");
  if (lf(between) === lf(TEXT) || !earlier(assets).some((v) => lf(v) === lf(between)))
    return null;
  return `${path} contains ${NAME} as an earlier release of sheriff init wrote it. Running sheriff init again replaces it.`;
}
function writeBlock(root, agent, report, assets = ASSETS) {
  const path = chosen(root, agent);
  if (ignored(root, path))
    return void report.notes.push(`left as it is: ${path}, which git ignores, so ${NAME} is not written into it`);
  const held = read(root, path);
  const { text, outcome } = withBlock(held, earlier(assets));
  if (outcome === "unchanged")
    return;
  if (outcome === "differs")
    return void report.left.push(`${NAME} in ${path}`);
  if (outcome === "malformed")
    return void report.notes.push(`left as it is: ${path}, ${MALFORMED}`);
  if (outcome === "replaced")
    report.replaced.push(`${NAME} in ${path}`);
  else
    report.written.push(held === null ? path : `${NAME} in ${path}`);
  mkdirSync3(dirname3(join5(root, path)), { recursive: true });
  writeFileSync3(join5(root, path), text);
}
function removeBlock(root, report, assets = ASSETS) {
  for (const path of REMOVED_FROM) {
    const held = read(root, path);
    if (held === null)
      continue;
    if (ignored(root, path)) {
      report.left.push(`${path}, which git ignores`);
      continue;
    }
    const { text, outcome } = withoutBlock(held, earlier(assets));
    if (outcome === "differs")
      report.left.push(`${NAME} in ${path}, which differs from what sheriff init writes`);
    else if (outcome === "malformed")
      report.left.push(`${path}, ${MALFORMED}`);
    else if (outcome === "removed" && text === null) {
      rmSync3(join5(root, path));
      report.removed.push(path);
    } else if (outcome === "removed") {
      writeFileSync3(join5(root, path), text);
      report.removed.push(`from ${path}, ${NAME}`);
    }
  }
}

// dist/init.js
var AGENTS = ["claude", "codex"];
var ASSETS2 = new URL("../assets/", import.meta.url);
var HOOKS = ["pre-commit", "commit-msg", "pre-push"];
var HOOK = readFileSync6(new URL("githook", ASSETS2), "utf8");
function earlier2(kind, assets = ASSETS2) {
  const dir = new URL("earlier/", assets);
  if (!existsSync6(dir))
    return [];
  return readdirSync4(dir).filter((f) => f.startsWith(`${kind}-`)).map((f) => readFileSync6(new URL(f, dir), "utf8"));
}
var lf2 = (text) => text.replaceAll("\r\n", "\n");
var writtenBefore = (kind, text, assets = ASSETS2) => earlier2(kind, assets).some((e) => lf2(e) === lf2(text));
var DECLARED = {
  extraKnownMarketplaces: {
    "specsheriff-marketplace": { source: { source: "github", repo: "non4me/SpecSheriff", ref: "release" }, autoUpdate: true }
  },
  enabledPlugins: { "specsheriff@specsheriff-marketplace": true }
};
var codexCommand = (script) => `sh -c 'h=\${CODEX_HOME:-$HOME/.codex}; case $h in *\\\\*) h=$(printf %s "$h" | tr "\\\\\\\\" /) ;; esac; for p in "$h"/plugins/cache/specsheriff-marketplace/specsheriff/*/; do :; done; if [ -f "\${p}hooks/${script}" ]; then exec sh "\${p}hooks/${script}"; fi'`;
var CODEX_HOOKS = [
  { event: "SessionStart", script: "session-start.sh" },
  { event: "PreToolUse", matcher: "Edit|Write", script: "guard.sh" },
  { event: "PreToolUse", matcher: "Bash", script: "before-command.sh" },
  { event: "PostToolUse", matcher: "Edit|Write|Bash", script: "after-edit.sh" }
];
var CODEX_EVENTS = [...new Set(CODEX_HOOKS.map((h) => h.event))];
var codexEntry = ({ matcher, script }) => ({
  ...matcher ? { matcher } : {},
  hooks: [{ type: "command", command: codexCommand(script) }]
});
var codexEntries = (event) => CODEX_HOOKS.filter((h) => h.event === event).map(codexEntry);
var sameEntry = (a, b) => JSON.stringify(a) === JSON.stringify(b);
var codexEntryBefore = (event, entry, assets = ASSETS2) => writtenBefore(`codex-${event}`, JSON.stringify(entry), assets);
var callsPlugin = (entry) => JSON.stringify(entry).includes("plugins/cache/specsheriff-marketplace/specsheriff/");
var claudeDeclaration = (key, name) => `the declaration "${name}" under ${key} in .claude/settings.json`;
var codexHook = (event, entry) => {
  const matcher = entry?.matcher;
  return `the ${event} hook${typeof matcher === "string" ? ` for ${matcher}` : ""} in .codex/hooks.json`;
};
function readSettings(root, path, notes, left) {
  const full = join6(root, path);
  if (!existsSync6(full))
    return {};
  try {
    return JSON.parse(readFileSync6(full, "utf8"));
  } catch {
    left.push(path);
    notes.push(`${path} is not JSON: left as it is`);
    return null;
  }
}
var writeSettings = (root, path, settings) => {
  mkdirSync4(dirname4(join6(root, path)), { recursive: true });
  writeFileSync4(join6(root, path), JSON.stringify(settings, null, 2) + "\n");
};
var ATTRIBUTES = ".gitattributes";
function init(root, agent = "claude") {
  if (!AGENTS.includes(agent))
    throw new Error(`sheriff init sets a repository up for the agent ${AGENTS.join(" or ")}, not ${agent}`);
  const report = { written: [], replaced: [], left: [], notes: [] };
  const write = (path, text, executable = false, kind) => {
    const full = join6(root, path);
    if (existsSync6(full)) {
      const held = readFileSync6(full, "utf8");
      if (lf2(held) === lf2(text))
        return;
      if (!kind || !writtenBefore(kind, held))
        return void report.left.push(path);
      report.replaced.push(path);
    } else
      report.written.push(path);
    mkdirSync4(dirname4(full), { recursive: true });
    writeFileSync4(full, text);
    if (executable)
      chmodSync(full, 493);
  };
  for (const hook of HOOKS)
    write(`.githooks/${hook}`, HOOK, true, "githook");
  for (const hook of HOOKS) {
    const path = `.githooks/${hook}`;
    if (lf2(readFileSync6(join6(root, path), "utf8")) !== lf2(HOOK))
      continue;
    if (git(root, "ls-files", "-s", "--", path).out.startsWith("100755 "))
      continue;
    if (git(root, "add", "--chmod=+x", "--", path).ok)
      report.notes.push(`staged executable: ${path}`);
    else
      report.notes.push(`${path} is not staged executable: git add --chmod=+x ${path} once git can stage it`);
  }
  if (agent === "claude")
    declareToClaude(root, report);
  else
    writeCodexHooks(root, report);
  writeBlock(root, agent, report);
  const hooksPath = git(root, "config", "core.hooksPath").out.trim();
  if (hooksPath !== ".githooks") {
    const dir = (hooksPath || git(root, "rev-parse", "--git-path", "hooks").out.trim() || ".git/hooks").replaceAll("\\", "/");
    const full = isAbsolute2(dir) ? dir : join6(root, dir);
    if (existsSync6(full)) {
      for (const name of readdirSync4(full).filter((n) => !n.endsWith(".sample")).sort()) {
        report.notes.push(`${dir}/${name} no longer runs, since the git hooks now run from .githooks; move it into .githooks/${name}.d/ to keep it running`);
      }
    }
  }
  if (git(root, "config", "core.hooksPath").out.trim() !== ".githooks") {
    if (git(root, "config", "core.hooksPath", ".githooks").ok)
      report.notes.push("the git hooks are turned on: core.hooksPath is .githooks");
    else
      report.notes.push("not a git repository: turn the hooks on with git config core.hooksPath .githooks");
  }
  if (!existsSync6(join6(root, "sheriff.config.json"))) {
    write("sheriff.config.json", JSON.stringify({ code: [], tests: [] }, null, 2) + "\n");
    report.notes.push("name in sheriff.config.json where the system's code and its tests live, and the testCommand");
  } else {
    let settings = {};
    try {
      settings = JSON.parse(readFileSync6(join6(root, "sheriff.config.json"), "utf8"));
    } catch {
    }
    const globs = [!settings.code?.length && "the system's code", !settings.tests?.length && "the tests"].filter((g) => !!g);
    let lacks = globs.length ? `names no glob pattern for ${globs.join(" or ")}` : "";
    if (!settings.testCommand)
      lacks = lacks ? `${lacks}, and no testCommand` : "names no testCommand";
    if (lacks)
      report.notes.push(`sheriff.config.json ${lacks}: name them there`);
  }
  if (!existsSync6(join6(root, "specs", "_guidelines", "project.json"))) {
    const owner = git(root, "config", "user.email").out.trim();
    if (!owner)
      report.notes.push("git names no email: specs/_guidelines/project.json was not written; set git config user.email and run sheriff init again");
    else {
      const project = { schemaVersion: writtenVersion(), scope: "_guidelines", section: "project", nodes: [{
        location: ["_guidelines", "project"].join("/"),
        sid: newSid(/* @__PURE__ */ new Set()),
        kind: "section",
        title: "The project's own guidelines",
        status: "draft",
        text: "What only this project's specification needs beyond the SpecSheriff guidelines.",
        owners: [owner],
        refs: [],
        // Every project holds the rule on when the tests run, a draft until its owners approve it (s-7unxytshhc4md54).
        children: [{ location: ["_guidelines", "project", "1"].join("/"), sid: newSid(/* @__PURE__ */ new Set()), ...testsRunRule() }]
      }] };
      write("specs/_guidelines/project.json", canonical(project));
    }
  }
  chooseViews(root, report);
  return report;
}
function chooseViews(root, report) {
  const me = git(root, "config", "user.email").out.trim();
  if (!me)
    return;
  try {
    if (loadConfig(root).extensions.some((e) => e.name === "views"))
      return;
    if (!specificationOwners(loadSpecification(root)).includes(me))
      return;
  } catch {
    return;
  }
  append(root, "extensions", { name: "views", chosen: true, by: me });
  report.notes.push(`the Views extension has been chosen on behalf of ${me}: run sheriff view to see the specification in the viewer, or sheriff settings extension views off to withdraw the choice`);
}
function declareToClaude(root, report) {
  const path = ".claude/settings.json";
  const settings = readSettings(root, path, report.notes, report.left);
  if (!settings)
    return;
  let changed = false;
  const replaced = [];
  for (const [key, entries] of Object.entries(DECLARED)) {
    const held = settings[key] ??= {};
    for (const [name, value] of Object.entries(entries)) {
      if (!(name in held))
        held[name] = value, changed = true;
      else if (JSON.stringify(held[name]) === JSON.stringify(value))
        continue;
      else if (writtenBefore(`claude-${key}`, JSON.stringify(held[name])))
        held[name] = value, replaced.push(claudeDeclaration(key, name));
      else
        report.left.push(claudeDeclaration(key, name));
    }
  }
  report.replaced.push(...replaced);
  if (!replaced.length && changed)
    report.written.push(path);
  if (changed || replaced.length)
    writeSettings(root, path, settings);
}
function writeCodexHooks(root, report) {
  const path = ".codex/hooks.json";
  const settings = readSettings(root, path, report.notes, report.left);
  if (!settings)
    return;
  const hooks = settings.hooks ??= {};
  let changed = false;
  const replaced = [];
  const differing = /* @__PURE__ */ new Set();
  for (const event of CODEX_EVENTS) {
    const entries = hooks[event] ??= [];
    const all = codexEntries(event);
    for (const ours of all) {
      if (entries.some((e) => sameEntry(e, ours)))
        continue;
      const before2 = entries.findIndex((e) => codexEntryBefore(event, e));
      if (before2 >= 0) {
        entries[before2] = ours;
        replaced.push(codexHook(event, ours));
        continue;
      }
      const theirs = entries.filter((e) => callsPlugin(e) && !all.some((o) => sameEntry(e, o)));
      for (const e of theirs)
        differing.add(codexHook(event, e));
      if (!theirs.length)
        entries.push(ours), changed = true;
    }
  }
  report.left.push(...differing);
  report.replaced.push(...replaced);
  if (!replaced.length && changed)
    report.written.push(path);
  if (changed || replaced.length)
    writeSettings(root, path, settings);
}
function hookFaults(root, assets = ASSETS2) {
  return HOOKS.flatMap((hook) => {
    const path = join6(root, ".githooks", hook);
    if (!existsSync6(path))
      return [`the git hook .githooks/${hook}, which sheriff init writes, is missing. Running sheriff init again writes it.`];
    const held = readFileSync6(path, "utf8");
    if (lf2(held) === lf2(HOOK) || !writtenBefore("githook", held, assets))
      return [];
    return [`the git hook .githooks/${hook} contains what an earlier release of sheriff init wrote. Running sheriff init again replaces it.`];
  });
}
function missingDeclarations(root, agent) {
  const path = agent === "claude" ? ".claude/settings.json" : ".codex/hooks.json";
  const settings = readSettings(root, path, [], []);
  if (!settings)
    return [`${path} is not JSON, so it holds none of the declarations that sheriff init writes.`];
  const missing = (what) => `${what} is missing. Running sheriff init again writes it.`;
  if (agent === "claude") {
    return Object.entries(DECLARED).flatMap(([key, entries]) => Object.keys(entries).filter((name) => !(name in (settings[key] ?? {}))).map((name) => missing(claudeDeclaration(key, name))));
  }
  return CODEX_EVENTS.flatMap((event) => {
    const entries = settings.hooks?.[event] ?? [];
    const all = codexEntries(event);
    if (entries.some((e) => codexEntryBefore(event, e) || callsPlugin(e) && !all.some((o) => sameEntry(e, o))))
      return [];
    return all.filter((ours) => !entries.some((e) => sameEntry(e, ours))).map((ours) => missing(codexHook(event, ours)));
  });
}
function earlierDeclarations(root, assets = ASSETS2) {
  const replaced = (what) => `${what} contains what an earlier release of sheriff init wrote. Running sheriff init again replaces it.`;
  const claude = readSettings(root, ".claude/settings.json", [], []) ?? {};
  const codex = readSettings(root, ".codex/hooks.json", [], []) ?? {};
  return [
    ...Object.entries(DECLARED).flatMap(([key, entries]) => Object.entries(entries).flatMap(([name, value]) => {
      const held = claude[key]?.[name];
      if (held === void 0 || JSON.stringify(held) === JSON.stringify(value))
        return [];
      return writtenBefore(`claude-${key}`, JSON.stringify(held), assets) ? [replaced(claudeDeclaration(key, name))] : [];
    })),
    ...CODEX_EVENTS.flatMap((event) => (codex.hooks?.[event] ?? []).filter((e) => codexEntryBefore(event, e, assets)).map((e) => replaced(codexHook(event, e))))
  ];
}
function remove(root) {
  const report = { removed: [], left: [], notes: [] };
  const drop = (path) => {
    rmSync4(join6(root, path));
    report.removed.push(path);
  };
  for (const hook of HOOKS) {
    const path = `.githooks/${hook}`;
    if (!existsSync6(join6(root, path)))
      continue;
    const text = readFileSync6(join6(root, path), "utf8");
    if (lf2(text) === lf2(HOOK) || writtenBefore("githook", text))
      drop(path);
    else
      report.left.push(`${path}, which differs from what sheriff init writes`);
  }
  const claudePath = ".claude/settings.json";
  const claude = existsSync6(join6(root, claudePath)) ? readSettings(root, claudePath, report.notes, report.left) : null;
  if (claude) {
    let took = false;
    for (const [key, entries] of Object.entries(DECLARED)) {
      const held = claude[key];
      if (!held || typeof held !== "object")
        continue;
      for (const [name, value] of Object.entries(entries)) {
        if (!(name in held))
          continue;
        const text = JSON.stringify(held[name]);
        if (text === JSON.stringify(value) || writtenBefore(`claude-${key}`, text))
          delete held[name], took = true;
        else
          report.left.push(`${claudeDeclaration(key, name)}, which differs from what sheriff init writes`);
      }
      if (!Object.keys(held).length)
        delete claude[key];
    }
    if (took)
      settle(root, claudePath, claude, report);
  }
  const codexPath = ".codex/hooks.json";
  const codex = existsSync6(join6(root, codexPath)) ? readSettings(root, codexPath, report.notes, report.left) : null;
  if (codex?.hooks && typeof codex.hooks === "object") {
    let took = false;
    for (const event of CODEX_EVENTS) {
      const entries = codex.hooks[event];
      if (!Array.isArray(entries))
        continue;
      const kept = entries.filter((e) => !codexEntries(event).some((o) => sameEntry(e, o)) && !codexEntryBefore(event, e));
      for (const e of kept.filter(callsPlugin))
        report.left.push(`${codexHook(event, e)}, which differs from what sheriff init writes`);
      if (kept.length === entries.length)
        continue;
      took = true;
      if (kept.length)
        codex.hooks[event] = kept;
      else
        delete codex.hooks[event];
    }
    if (!Object.keys(codex.hooks).length)
      delete codex.hooks;
    if (took)
      settle(root, codexPath, codex, report);
  }
  if (existsSync6(join6(root, ATTRIBUTES))) {
    const lines = readFileSync6(join6(root, ATTRIBUTES), "utf8").split(/(?<=\n)/);
    const kept = lines.filter((l) => !isUnionLine(l));
    if (kept.length !== lines.length) {
      if (kept.join("").trim()) {
        writeFileSync4(join6(root, ATTRIBUTES), kept.join(""));
        report.removed.push(`from ${ATTRIBUTES}, what sheriff init writes there`);
      } else
        drop(ATTRIBUTES);
    }
  }
  if (git(root, "config", "--local", "core.hooksPath").out.trim() === ".githooks" && git(root, "config", "--local", "--unset", "core.hooksPath").ok) {
    report.notes.push("unset: core.hooksPath, which named .githooks");
  }
  if (existsSync6(join6(root, ".githooks"))) {
    for (const name of readdirSync4(join6(root, ".githooks")).filter((n) => n.endsWith(".d")).sort()) {
      report.notes.push(`.githooks/${name} is left, and the project's own tools in it no longer run`);
    }
  }
  removeBlock(root, report);
  if (existsSync6(join6(root, "sheriff.config.json")))
    drop("sheriff.config.json");
  for (const dir of [".githooks", ".claude", ".codex"]) {
    if (existsSync6(join6(root, dir)) && !readdirSync4(join6(root, dir)).length)
      rmdirSync2(join6(root, dir));
  }
  if (existsSync6(join6(root, "specs")))
    report.left.push("specs/, the project's specification, which remains its own");
  if (existsSync6(join6(root, "sheriff.bindings.json")))
    report.left.push("sheriff.bindings.json, which binds files of the system's code to the rules that they implement");
  return report;
}
function settle(root, path, settings, report) {
  if (Object.keys(settings).length) {
    writeSettings(root, path, settings);
    report.removed.push(`from ${path}, what sheriff init writes there`);
  } else {
    rmSync4(join6(root, path));
    report.removed.push(path);
  }
}

// dist/setup-checks.js
import { spawnSync as spawnSync5 } from "node:child_process";
import { existsSync as existsSync9, readdirSync as readdirSync5, readFileSync as readFileSync8, statSync as statSync3 } from "node:fs";
import { homedir } from "node:os";
import { join as join9 } from "node:path";

// dist/instruction-snapshot.js
import { existsSync as existsSync8, mkdirSync as mkdirSync5, readFileSync as readFileSync7, writeFileSync as writeFileSync5 } from "node:fs";
import { dirname as dirname5, join as join8 } from "node:path";

// dist/instruction-files.js
import { existsSync as existsSync7 } from "node:fs";
import { join as join7 } from "node:path";
var NAMES = /* @__PURE__ */ new Set(["AGENTS.md", "AGENTS.override.md", "CLAUDE.md", "GEMINI.md", ".cursorrules", ".windsurfrules"]);
var RULES_DIRECTORY = /(^|\/)\.(claude|cursor|windsurf)\/rules\//;
function instructionFiles(root) {
  const globs = existsSync7(join7(root, "sheriff.config.json")) ? loadConfig(root).instructionFiles : [];
  return trackedFiles(root).filter((path) => NAMES.has(path.slice(path.lastIndexOf("/") + 1)) || RULES_DIRECTORY.test(path) || path === ".github/copilot-instructions.md" || path.startsWith(".github/instructions/") || globs.some((glob) => matchesGlob(path, glob)));
}

// dist/instruction-snapshot.js
function snapshotPath(root) {
  return join8(git(root, "rev-parse", "--absolute-git-dir").out.trim(), "specsheriff", "instruction-files.json");
}
function currentTexts(root) {
  const files = {};
  for (const path of instructionFiles(root)) {
    if (!existsSync8(join8(root, path)))
      continue;
    const text = outsideBlock(readFileSync7(join8(root, path), "utf8"));
    if (text.trim())
      files[path] = text;
  }
  return files;
}
function readSnapshot(root) {
  const path = snapshotPath(root);
  return existsSync8(path) ? JSON.parse(readFileSync7(path, "utf8")) : null;
}
function writeSnapshot(root, byDoctor) {
  const snapshot3 = { byDoctor, files: currentTexts(root) };
  const path = snapshotPath(root);
  mkdirSync5(dirname5(path), { recursive: true });
  writeFileSync5(path, JSON.stringify(snapshot3, null, 2) + "\n");
  return snapshot3;
}

// dist/setup-checks.js
var GIT_HOOKS = /* @__PURE__ */ new Set([
  "applypatch-msg",
  "pre-applypatch",
  "post-applypatch",
  "pre-commit",
  "pre-merge-commit",
  "prepare-commit-msg",
  "commit-msg",
  "post-commit",
  "pre-rebase",
  "post-checkout",
  "post-merge",
  "pre-push",
  "pre-receive",
  "update",
  "proc-receive",
  "post-receive",
  "post-update",
  "reference-transaction",
  "push-to-checkout",
  "pre-auto-gc",
  "post-rewrite",
  "sendemail-validate",
  "fsmonitor-watchman",
  "p4-changelist",
  "p4-prepare-changelist",
  "p4-post-changelist",
  "p4-pre-submit",
  "post-index-change"
]);
function setupChecks(root, agent, options = {}) {
  return [
    { name: "git's core.hooksPath names .githooks", faults: hooksPathFaults(root) },
    { name: "the git hooks that sheriff init writes are in .githooks/, as this release writes them", faults: hookFaults(root, options.assets) },
    { name: "the git hooks in .githooks/ are executable", faults: executableFaults(root) },
    { name: `the declarations of the plugin for ${agent === "claude" ? "Claude Code" : "Codex CLI"} that sheriff init writes are present`, faults: missingDeclarations(root, agent) },
    { name: "no declaration or hook in the agents' settings contains what an earlier release of sheriff init wrote", faults: earlierDeclarations(root, options.assets) },
    { name: "the git hooks find SpecSheriff tools that can run", faults: toolsFaults(options.env ?? process.env, options.node ?? process.versions.node) },
    { name: "sheriff validate accepts the specification", faults: validateFaults(root) },
    { name: "SpecSheriff's block of instructions is in the file into which sheriff init writes it, as this release writes it", faults: [blockFault(root, agent, options.assets)].filter((f) => f !== null) },
    { name: "the instruction files for agents are unchanged since the snapshot of the instruction files was written", faults: snapshotFaults(root) }
  ];
}
function hooksPathFaults(root) {
  const path = git(root, "config", "core.hooksPath").out.trim();
  if (path === ".githooks")
    return [];
  if (!path)
    return ["git's core.hooksPath is unset, so git runs none of the git hooks in .githooks/. Running sheriff init again sets it to .githooks."];
  return [`git's core.hooksPath names ${path}, not .githooks, so git runs none of the git hooks that sheriff init writes. Running sheriff init again sets it to .githooks.`];
}
function executableFaults(root) {
  const keepsBit = git(root, "config", "--bool", "core.fileMode").out.trim() !== "false";
  const modes = new Map(git(root, "ls-files", "-s", "--", ".githooks").out.split("\n").filter(Boolean).map((line) => {
    const [info, file] = line.split("	");
    return [file, info.split(" ")[0]];
  }));
  const dir = join9(root, ".githooks");
  const files = /* @__PURE__ */ new Set([...modes.keys(), ...existsSync9(dir) ? readdirSync5(dir).map((name) => `.githooks/${name}`) : []]);
  return [...files].filter((file) => {
    const name = file.slice(".githooks/".length);
    if (name.includes("/") || !GIT_HOOKS.has(name))
      return false;
    const mode = modes.get(file);
    if (mode !== void 0 && mode !== "100755")
      return true;
    const full = join9(root, file);
    return keepsBit && existsSync9(full) && statSync3(full).isFile() && (statSync3(full).mode & 73) === 0;
  }).sort().map((file) => `the git hook ${file} is not executable, so git skips it. To make it executable on every system, run chmod +x ${file} and git update-index --chmod=+x ${file}, then commit the change.`);
}
var versionOf = (text) => (/\d+(\.\d+)*/.exec(text)?.[0] ?? "0").split(".").map(Number);
function higher(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++)
    if ((a[i] ?? 0) !== (b[i] ?? 0))
      return (a[i] ?? 0) > (b[i] ?? 0);
  return false;
}
function toolsFaults(env, node) {
  const slashed = (path) => path.replaceAll("\\", "/");
  const home = env.HOME || env.USERPROFILE || homedir();
  const recorded = spawnSync5("git", ["config", "--global", "--get", "specsheriff.claudePluginData"], { env, encoding: "utf8", windowsHide: true }).stdout?.trim();
  const plugins = env.CLAUDE_CODE_PLUGIN_CACHE_DIR || `${env.CLAUDE_CONFIG_DIR || `${home}/.claude`}/plugins`;
  const cache = `${slashed(env.CODEX_HOME || `${home}/.codex`)}/plugins/cache/specsheriff-marketplace/specsheriff`;
  const dirs = [
    ...recorded ? [slashed(recorded)] : [],
    `${plugins}/data/specsheriff-specsheriff-marketplace`,
    ...existsSync9(cache) ? readdirSync5(cache).map((version) => `${cache}/${version}/tools`) : []
  ];
  let found = null;
  for (const dir of dirs) {
    if (!existsSync9(join9(dir, "release")))
      continue;
    const version = versionOf(readFileSync8(join9(dir, "release"), "utf8").split(/\s/)[0] ?? "");
    if (!found || higher(version, found.version))
      found = { dir, version };
  }
  if (!found)
    return ["the git hooks find no SpecSheriff tools in the directories where they look for them, so they run no check of SpecSheriff."];
  let need = "0";
  try {
    need = String(JSON.parse(readFileSync8(join9(found.dir, "package.json"), "utf8")).engines?.node ?? "0");
  } catch {
  }
  if (!higher(versionOf(need), versionOf(node)))
    return [];
  return [`the SpecSheriff tools that the git hooks find, in ${found.dir}, need Node.js ${versionOf(need).join(".")} or later, and this machine runs Node.js ${node}, so the git hooks run no check of SpecSheriff.`];
}
function validateFaults(root) {
  try {
    const refused = validate(root, { before: parentSpecification(root) ?? void 0 }).filter((f) => !f.reported);
    return refused.length ? [`sheriff validate refuses the specification, with ${refused.length} finding${refused.length > 1 ? "s" : ""}. Run sheriff validate to see them.`] : [];
  } catch (error) {
    return [`sheriff validate refuses the specification: ${error.message}`];
  }
}
function snapshotFaults(root) {
  const snapshot3 = readSnapshot(root);
  if (!snapshot3) {
    writeSnapshot(root, false);
    return [];
  }
  const now = currentTexts(root);
  const changed = [.../* @__PURE__ */ new Set([...Object.keys(now), ...Object.keys(snapshot3.files)])].filter((path) => now[path] !== snapshot3.files[path]).sort();
  if (!changed.length)
    return [];
  return [`the instruction files for agents have changed since the snapshot of the instruction files was written: ${changed.join(", ")}. sheriff doctor --read has the reader of instruction files for agents read the change, and sheriff doctor --snapshot then writes the snapshot anew.`];
}

export {
  compareFiles,
  runGenerators,
  clashes,
  readCommit,
  untagged,
  binding,
  parentSpecification,
  implementing,
  implemented,
  citationsOutside,
  outsideLines,
  currentTexts,
  readSnapshot,
  writeSnapshot,
  validate,
  readAgainstSchema,
  exitPlan,
  answerAtTerminal,
  parseChange,
  settingsText,
  changeSetting,
  init,
  remove,
  setupChecks
};
