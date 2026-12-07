#!/usr/bin/env node
import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);
import {
  DEFAULT_PORT,
  LAST_PORT,
  NOTICE,
  cellPlace,
  compareReleases,
  exportMarkdown,
  guide,
  processTable,
  readServer,
  records,
  recordsDir,
  release,
  render,
  running,
  serverPath,
  show,
  spawnServing,
  startViewer,
  todos,
  viewModel
} from "./chunk-IFFLCFMU.js";
import {
  APPROVALS,
  APPROVAL_RULE,
  BINDINGS,
  CARRIED,
  CONFIRMATIONS,
  EXTENSION,
  NOT_WORDING,
  PROJECT,
  RENAMED_KINDS,
  addedApprovals,
  allSymbols,
  approve,
  approvedWordings,
  approvingCommit,
  base,
  before,
  boundLists,
  builtStatuses,
  canonical,
  cellNodes,
  changes,
  citations,
  clashes,
  codeReader,
  fieldKey,
  fingerprint,
  fixtureGlobs,
  gather,
  generateTypes,
  git,
  headerIndex,
  inForce,
  incoming,
  isArchive,
  isContainer,
  isDomain,
  isFixture,
  isProjectKind,
  isUnionLine,
  journal,
  judgedHere,
  keysTwice,
  levelsOf,
  loadConfig,
  loadSchema,
  loadSpecification,
  locations,
  missingExtensions,
  modelFlags,
  modelOf,
  moveApprovals,
  needsCode,
  newSid,
  noCommentFormats,
  nodesOf,
  now,
  ownerSettings,
  ownersOf,
  parseBindings,
  partOf,
  readAll,
  readBindings,
  readCode,
  readExtension,
  readOwnTools,
  readableSpecFile,
  reader,
  readsAs,
  readsForTags,
  reindex,
  require__,
  rewriteTests,
  ruleKinds,
  runGenerators,
  schemaDir,
  schemaRefusals,
  schemasWithin,
  setApproval,
  sourcedFields,
  specPaths,
  specificationOf,
  specificationOwners,
  statusNow,
  strictDefault,
  testsRunRule,
  trackedFiles,
  typeFiles,
  withTaken,
  writeLists,
  writeSpecFile,
  writeTypes,
  writesGuidelines
} from "./chunk-UUY4OVFU.js";
import {
  __toESM
} from "./chunk-DW76U43K.js";

// dist/cli.js
import { spawnSync as spawnSync5 } from "node:child_process";
import { readFileSync as readFileSync11 } from "node:fs";

// dist/binding.js
import { existsSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";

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
function compareFiles(was, now2, tests = false) {
  const textual = Boolean(was?.syntaxError || now2?.syntaxError);
  const tags = (u) => u.tags.map(tagText).sort().join("\n");
  const same = (a, b) => (textual ? a.text === b.text : a.shape === b.shape) && tags(a) === tags(b);
  const old = was ? unitsOf(was, tests) : [];
  const byKey = new Map(old.map((u) => [`${u.kind}:${u.key}`, u]));
  const kept = /* @__PURE__ */ new Set();
  const out = { added: [], changed: [], removed: [] };
  for (const u of now2 ? unitsOf(now2, tests) : []) {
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

// dist/binding.js
var import__ = __toESM(require__(), 1);
var SID_ANYWHERE = /\bs-[2-9a-hjkmnp-z]{15}\b/g;
async function readCommit(root2, config, spec = loadSpecification(root2)) {
  const reads = reader(root2, config, spec);
  const bindings = readBindings(root2);
  const parentBindings = parseBindings(before(root2, BINDINGS));
  const read = codeReader(root2, spec, bindings);
  const readParent = codeReader(root2, spec, parentBindings);
  const tracked = trackedFiles(root2).filter((p) => existsSync(join(root2, p)));
  const codeFiles = await readAll(root2, tracked.filter((p) => reads(p) === "code"), read);
  const testFiles = await readAll(root2, tracked.filter((p) => reads(p) === "tests"), read);
  const now2 = new Map([...codeFiles, ...testFiles].map((f) => [f.path, f]));
  const changed = changes(root2);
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
    const was = before(root2, c.before);
    const old = was === null ? null : await readParent(c.before, was);
    const { added, changed: changed2, removed } = compareFiles(old, now2.get(c.path) ?? null, reads(c.path) === "tests");
    const earlierComments = new Set((old?.comments ?? []).map((x) => x.key));
    const fresh = (now2.get(c.path)?.comments ?? []).filter((x) => x.key && !earlierComments.has(x.key));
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
async function untagged(root2) {
  const config = loadConfig(root2);
  const spec = loadSpecification(root2);
  const isRule = ruleKinds(root2);
  const kindOf = (sid) => spec.nodes.get(sid)?.node.kind;
  const bound = (tags) => tags.some((t) => t.none !== void 0 ? tags.length === 1 : Boolean(t.sid && isRule(kindOf(t.sid))));
  const { codeFiles, testFiles } = await readCommit(root2, config, spec);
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
async function binding(root2) {
  const unread = [];
  const read = specPaths(root2).flatMap((path) => {
    try {
      return [{ path, data: JSON.parse(readFileSync(join(root2, path), "utf8")) }];
    } catch (error) {
      unread.push({ where: path, message: error.message });
      return [];
    }
  });
  const refused = [...unread, ...schemaRefusals(root2, read)];
  if (refused.length)
    return refused;
  const findings = [];
  const config = loadConfig(root2);
  const spec = loadSpecification(root2);
  const needs = needsCode(root2);
  const coded = (kind) => kind === "TextRule" || Boolean(kind && isProjectKind(kind) && needs(kind));
  const isRule = ruleKinds(root2);
  const commit = await readCommit(root2, config, spec);
  const { codeFiles, testFiles } = commit;
  findings.push(...entryFindings(root2, config, spec));
  const bindings = readBindings(root2);
  findings.push(...bindingsFindings(root2, bindings));
  findings.push(...await specTagFindings(root2, spec, config, commit, bindings, isRule));
  const own = await readOwnTools(root2, config, spec);
  const { code: producedCode, tests: producedTests } = boundLists([...codeFiles, ...own.codeFiles], [...testFiles, ...own.testFiles]);
  for (const [sid, { node, file }] of spec.nodes) {
    if (!judgedHere(file.path, writesGuidelines(root2)))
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
    findings.push(...await listFindings(root2, spec, sid, node));
  }
  findings.push(...ownKindFindings(root2, spec));
  const running2 = new Set(testFiles.flatMap((f) => f.tests.filter((t) => t.sid && !t.skipped).map((t) => t.sid)));
  findings.push(...implementationFindings(root2, spec, config, commit, new Set(producedCode.keys()), running2, isRule));
  findings.push(...generatedCopies(root2, spec, config));
  findings.push(...locationsOutside(root2, config, spec));
  return findings;
}
function parentSpecification(root2, ref = "HEAD") {
  const listed = git(root2, "ls-tree", "-r", "-z", "--name-only", ref, "specs");
  if (!listed.ok)
    return null;
  const files = [];
  for (const path of listed.out.split("\0").filter((p) => p.endsWith(".json") && !/^specs\/_(schema|viewer)\//.test(p))) {
    const shown4 = git(root2, "show", `${ref}:${path}`);
    try {
      if (shown4.ok)
        files.push({ path, data: JSON.parse(shown4.out) });
    } catch {
    }
  }
  const spec = specificationOf(files);
  moveApprovals(spec, journal(root2, ref));
  return spec;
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
function implementationFindings(root2, spec, config, commit, tagged, tested, isRule) {
  if (!ownerSettings(config, strictDefault(root2)).approved)
    return [];
  const parent = parentSpecification(root2);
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
function generatedCopies(root2, spec, config) {
  const { files, refusals } = generateTypes(root2, spec);
  const found = [...refusals, ...projectCopies(root2, spec, config, files)];
  for (const f of files) {
    const path = join(root2, f.path);
    const kept = existsSync(path) ? readFileSync(path, "utf8").replace(/\r\n/g, "\n") : null;
    if (kept === null)
      found.push({ where: f.path, message: "missing: a file of the generated types and runtime checks, which sheriff types writes" });
    else if (kept !== f.text)
      found.push({ where: f.path, message: "not what the RecordTypes generate now; sheriff types writes it anew" });
  }
  return found;
}
function projectCopies(root2, spec, config, typeFiles2) {
  const own = runGenerators(root2, spec, config, true);
  const ready = own.files.filter((f) => !f.draft);
  const found = [
    ...own.refusals,
    ...clashes([...typeFiles2.map((f) => ({ ...f, by: "sheriff types" })), ...ready.map((f) => ({ ...f, by: `the generator "${f.generator}"` }))])
  ];
  const read = (text) => (text ?? null)?.replace(/\r\n/g, "\n") ?? null;
  for (const f of own.files) {
    const path = join(root2, f.path);
    const kept = read(existsSync(path) ? readFileSync(path, "utf8") : null);
    if (f.draft) {
      if (kept !== read(before(root2, f.path)))
        found.push({ where: f.path, message: `the commit changes a file that the generator "${f.generator}" prints, while ${f.rule}, the rule that lists it, is a draft` });
    } else if (kept === null)
      found.push({ where: f.path, message: `missing: a file that the generator "${f.generator}" prints, which sheriff types writes` });
    else if (kept !== f.text)
      found.push({ where: f.path, message: `not what the generator "${f.generator}" generates now; sheriff types writes it anew` });
  }
  return found;
}
function bindingsFindings(root2, bindings) {
  const found = bindings.problems.map((p) => ({ where: p.line === null ? BINDINGS : `${BINDINGS}:${p.line}`, message: p.message }));
  for (const [path, line] of bindings.lines) {
    if (!existsSync(join(root2, path)))
      found.push({ where: `${BINDINGS}:${line}`, message: `the entry for ${path} names no file that the commit leaves in the repository` });
  }
  return found;
}
async function specTagFindings(root2, spec, config, commit, bindings, isRule) {
  const found = [];
  const at = (path, line) => `${path}:${line}`;
  const kindOf = (sid) => spec.nodes.get(sid)?.node.kind;
  const named2 = (kind) => kind === "RecordType" ? "a RecordType" : kind === "header" ? "a domain's header" : `a ${kind}`;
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
  const reads = reader(root2, config, spec);
  const noComments = noCommentFormats(root2, spec);
  for (const path of commit.changedEntries) {
    for (const p of bindings.entryProblems.get(path) ?? [])
      found.push({ where: `${BINDINGS}:${p.line}`, message: p.message });
    const text = existsSync(join(root2, path)) ? readFileSync(join(root2, path), "utf8") : null;
    if (text === null)
      continue;
    const reason = reads(path) !== "code" ? "the file is not part of the system's code other than tests" : readsForTags(path, text) ? "a description covers the file's language" : !noComments(path) ? "the file's format allows comments" : null;
    if (reason)
      found.push({ where: `${BINDINGS}:${bindings.lines.get(path)}`, message: `the entry for ${path} binds nothing: ${reason}` });
  }
  const settings = ownerSettings(config, strictDefault(root2));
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
async function listFindings(root2, spec, sid, node) {
  const list = node.list;
  if (!list || !Array.isArray(list.members) || !list.jsonSchema && !list.valueList)
    return [];
  if (list.members.some((m) => isObject(m) && !(list.property && list.property in m)))
    return [];
  const values = list.members.map((m) => isObject(m) ? m[list.property] : m);
  const show2 = (v) => typeof v === "string" ? v : JSON.stringify(v);
  const refuse = (message2) => [{ where: nodeWhere(spec, sid), message: `its list of ${list.of} ${message2}` }];
  const { file } = list.jsonSchema ?? list.valueList;
  const text = existsSync(join(root2, file)) ? readFileSync(join(root2, file), "utf8") : null;
  if (text === null)
    return refuse(`points to the file ${file}, which cannot be found`);
  if (list.valueList) {
    const { symbol } = list.valueList;
    const read = await readCode(file, text);
    const found = read && allSymbols(read.symbols).find((s) => s.name === symbol);
    if (!found)
      return refuse(`names the symbol ${symbol} in ${file}, which cannot be found`);
    const declared = new Set(found.strings);
    const listed = new Set(values.map(show2));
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
    ...values.filter((v) => !validate2(v)).map((v) => `${show2(v)} is not valid against it`),
    ...(enumOf(doc, schema) ?? []).filter((e) => !values.some((v) => same(v, e))).map((e) => `${show2(e)} is a value of its enum and not listed`)
  ];
  return parts.length ? refuse(`does not match ${pointer} in ${file}: ${parts.join("; ")}`) : [];
}
var OWN_KINDS_RULE = "s-vsh384ybt4w25a2";
function ownKindFindings(root2, spec) {
  const file = "specs/_schema/project.schema.json";
  let kinds = {};
  try {
    kinds = JSON.parse(readFileSync(join(root2, file), "utf8")).kinds ?? {};
  } catch {
  }
  const wordings = approvedWordings(root2, spec);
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
function keptOutside(root2, fixtures) {
  return trackedFiles(root2).filter((p) => {
    if (p.startsWith("specs/") || p === BINDINGS || isFixture(fixtures, p) || !existsSync(join(root2, p)))
      return false;
    return !readFileSync(join(root2, p)).subarray(0, 8e3).includes(0);
  });
}
function locationsOutside(root2, config, spec) {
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
  for (const path of keptOutside(root2, fixtureGlobs(spec, approvedWordings(root2, spec)))) {
    readFileSync(join(root2, path), "utf8").split("\n").forEach((text, i) => {
      for (const m of text.matchAll(pattern))
        found.push({ where: `${path}:${i + 1}`, message: `${m[0]} is a node's location; cite the node by its sid` });
    });
  }
  return found;
}
async function citationsOutside(root2) {
  const config = loadConfig(root2);
  const spec = loadSpecification(root2);
  const reads = reader(root2, config, spec);
  const ruleOfGuidelines = (sid) => {
    const at = spec.nodes.get(sid);
    return Boolean(at && at.file.path.startsWith("specs/_guidelines/") && at.node.kind !== "section" && at.node.kind !== "term" && at.node.kind !== "header");
  };
  const found = [];
  for (const path of keptOutside(root2, fixtureGlobs(spec, approvedWordings(root2, spec)))) {
    const code = reads(path) !== null;
    readFileSync(join(root2, path), "utf8").split("\n").forEach((text, i) => {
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
function entryFindings(root2, config, spec) {
  const found = [];
  let parent = {};
  try {
    parent = JSON.parse(before(root2, "sheriff.config.json") ?? "{}");
  } catch {
    parent = {};
  }
  if (!(Array.isArray(parent.approvalStatus) && parent.approvalStatus.length)) {
    const by = approvingRuleOwner(root2);
    if (by)
      parent.approvalStatus = [{ status: "approved", by }];
  }
  const owners = specificationOwners(spec);
  const named2 = owners.join(", ") || "none named";
  for (const key of ["approvalStatus", "strict", "extensions"]) {
    const was = Array.isArray(parent[key]) ? parent[key] : [];
    const now2 = config[key];
    if (!was.every((e, i) => JSON.stringify(e) === JSON.stringify(now2[i]))) {
      found.push({ where: "sheriff.config.json", message: `${key}: the entries ${JSON.stringify(was)} of the commit's parent are not the first entries, unchanged and in the same order; the specification's owners are ${named2}` });
      continue;
    }
    for (const e of now2.slice(was.length)) {
      if (!owners.includes(e.by))
        found.push({ where: "sheriff.config.json", message: `${key}: the entry ${JSON.stringify(e)} names no owner of the specification; the specification's owners are ${named2}` });
    }
  }
  return found;
}
function approvingRuleOwner(root2) {
  let nodes = [];
  try {
    nodes = JSON.parse(before(root2, PROJECT) ?? "{}").nodes ?? [];
  } catch {
    return void 0;
  }
  const all = [];
  const walk2 = (ns = []) => ns.forEach((n) => (all.push(n), walk2(n.children)));
  walk2(nodes);
  const rule = all.find((n) => n.refs?.some((r) => r.type === "refines" && r.to === APPROVAL_RULE) && statusNow(n.status) === "approved");
  if (!rule)
    return void 0;
  return rule.approval?.by ?? journal(root2, base(root2)).filter((a) => a.sid === rule.sid && !a.withdrawn).at(-1)?.by;
}

// dist/guard.js
import { existsSync as existsSync3, readdirSync, readFileSync as readFileSync3 } from "node:fs";
import { isAbsolute as isAbsolute2, join as join3, relative as relative2, sep as sep2 } from "node:path";

// dist/patch.js
import { existsSync as existsSync2, readFileSync as readFileSync2 } from "node:fs";
import { isAbsolute, join as join2, relative, resolve, sep } from "node:path";
var PatchError = class extends Error {
};
function readPatch(text) {
  const lines = text.replaceAll("\r\n", "\n").split("\n");
  while (lines.length && !lines.at(-1).trim())
    lines.pop();
  if (lines[0]?.trim() !== "*** Begin Patch" || lines.at(-1)?.trim() !== "*** End Patch") {
    throw new PatchError("cannot read the patch: it does not run from *** Begin Patch to *** End Patch");
  }
  const hunks = [];
  for (const line of lines.slice(1, -1)) {
    const file = /^\*\*\* (Add|Delete|Update) File: (.+)$/.exec(line);
    const move = /^\*\*\* Move to: (.+)$/.exec(line);
    const last = hunks.at(-1);
    if (file)
      hunks.push({ kind: file[1].toLowerCase(), path: file[2].trim(), lines: [] });
    else if (move && last?.kind === "update" && !last.moveTo && !last.lines.length)
      last.moveTo = move[1].trim();
    else if (!last || line.startsWith("*** ") && line !== "*** End of File")
      throw new PatchError(`cannot read the patch at the line: ${line}`);
    else
      last.lines.push(line);
  }
  if (!hunks.length)
    throw new PatchError("cannot read the patch: it names no file");
  for (const h of hunks) {
    if (h.kind === "add" && h.lines.some((l) => !l.startsWith("+")))
      throw new PatchError(`cannot read the patch: a line of the file it adds, ${h.path}, does not open with +`);
    if (h.kind === "delete" && h.lines.length)
      throw new PatchError(`cannot read the patch: it gives lines to the file it deletes, ${h.path}`);
  }
  return hunks;
}
function chunksOf(hunk) {
  const chunks = [];
  let current;
  for (const line of hunk.lines) {
    if (line.startsWith("@@")) {
      chunks.push(current = { context: line.slice(2).trim() || void 0, old: [], new: [], atEnd: false });
      continue;
    }
    if (line === "*** End of File") {
      if (!current)
        throw new PatchError(`cannot read the patch: *** End of File ends no change to ${hunk.path}`);
      current.atEnd = true;
      continue;
    }
    if (!current)
      chunks.push(current = { old: [], new: [], atEnd: false });
    const body = line.slice(1);
    if (line === "" || line.startsWith(" "))
      current.old.push(body), current.new.push(body);
    else if (line.startsWith("-"))
      current.old.push(body);
    else if (line.startsWith("+"))
      current.new.push(body);
    else
      throw new PatchError(`cannot read the patch at the line: ${line}`);
  }
  return chunks;
}
function seek(lines, pattern, from, atEnd) {
  for (const same of [(s) => s, (s) => s.trimEnd(), (s) => s.trim()]) {
    const holds = (at) => pattern.every((p, i) => same(lines[at + i]) === same(p));
    const last = lines.length - pattern.length;
    if (atEnd && last >= from && holds(last))
      return last;
    for (let at = from; at <= last; at++)
      if (holds(at))
        return at;
  }
  return -1;
}
function update(text, hunk) {
  const lines = text.replaceAll("\r\n", "\n").split("\n");
  if (lines.at(-1) === "")
    lines.pop();
  const cannot = (why) => new PatchError(`cannot apply the patch to ${hunk.path}: ${why}`);
  const replacements = [];
  let from = 0;
  for (const chunk of chunksOf(hunk)) {
    if (chunk.context !== void 0) {
      const at2 = seek(lines, [chunk.context], from, false);
      if (at2 < 0)
        throw cannot(`it finds no line ${chunk.context}`);
      from = at2 + 1;
    }
    if (!chunk.old.length) {
      replacements.push([lines.length, 0, chunk.new]);
      continue;
    }
    const at = seek(lines, chunk.old, from, chunk.atEnd);
    if (at < 0)
      throw cannot(`it finds no lines ${chunk.old.join("\\n")}`);
    replacements.push([at, chunk.old.length, chunk.new]);
    from = at + chunk.old.length;
  }
  for (const [at, count, put] of replacements.sort((a, b) => b[0] - a[0]))
    lines.splice(at, count, ...put);
  return lines.join("\n") + "\n";
}
function patchedFiles(root2, cwd, patch) {
  const fromRoot = (path) => relative(root2, isAbsolute(path) ? path : resolve(cwd, path)).split(sep).join("/");
  const read = (path) => existsSync2(join2(root2, path)) ? readFileSync2(join2(root2, path), "utf8") : null;
  const disk = /* @__PURE__ */ new Map();
  const now2 = /* @__PURE__ */ new Map();
  const current = (path) => now2.has(path) ? now2.get(path) : read(path);
  const set = (path, text) => {
    if (!disk.has(path))
      disk.set(path, read(path));
    now2.set(path, text);
  };
  for (const hunk of readPatch(patch)) {
    const path = fromRoot(hunk.path);
    if (hunk.kind === "add") {
      set(path, hunk.lines.map((l) => l.slice(1)).join("\n") + "\n");
      continue;
    }
    const before2 = current(path);
    if (before2 === null)
      throw new PatchError(`cannot apply the patch to ${hunk.path}: no such file`);
    if (hunk.kind === "delete") {
      set(path, null);
      continue;
    }
    const after = update(before2, hunk);
    if (!hunk.moveTo)
      set(path, after);
    else {
      set(path, null);
      set(fromRoot(hunk.moveTo), after);
    }
  }
  return [...now2].map(([path, after]) => ({ path, before: disk.get(path) ?? "", after }));
}

// dist/guard.js
var OWNER_LISTS = ["approvalStatus", "strict", "extensions"];
function apply(text, edit) {
  if (!text.includes(edit.old_string))
    return null;
  return edit.replace_all ? text.split(edit.old_string).join(edit.new_string) : text.replace(edit.old_string, () => edit.new_string);
}
function afterEdit(tool, input, current) {
  if (tool === "Write")
    return input.content ?? "";
  if (tool === "Edit")
    return apply(current, input);
  if (tool === "MultiEdit") {
    let text = current;
    for (const e of input.edits ?? [])
      text = text === null ? null : apply(text, e);
    return text;
  }
  return null;
}
var outside = (path) => path === ".." || path.startsWith("../");
async function guard(root2, input) {
  const tool = input.tool_name ?? "";
  const given = input.tool_input;
  let files;
  if (tool === "apply_patch") {
    try {
      files = patchedFiles(root2, input.cwd ?? root2, given?.command ?? "");
    } catch (error) {
      if (error instanceof PatchError)
        return error.message;
      throw error;
    }
  } else {
    if (!given?.file_path || !["Write", "Edit", "MultiEdit"].includes(tool))
      return null;
    const path = relative2(root2, isAbsolute2(given.file_path) ? given.file_path : join3(root2, given.file_path)).split(sep2).join("/");
    if (outside(path))
      return null;
    const current = existsSync3(join3(root2, path)) ? readFileSync3(join3(root2, path), "utf8") : "";
    const crlf = tool !== "Write" && current.includes("\r\n");
    const next = afterEdit(tool, given, crlf ? current.replaceAll("\r\n", "\n") : current);
    if (next === null)
      return null;
    files = [{ path, before: current, after: crlf ? next.replace(/\r?\n/g, "\r\n") : next }];
  }
  return judge(root2, files.filter((f) => !outside(f.path)).map((f) => ({ ...f, path: spelled(root2, f.path) })));
}
var IGNORES_CASE = process.platform === "win32" || process.platform === "darwin";
function spelled(root2, path) {
  if (!IGNORES_CASE)
    return path;
  let dir = root2;
  return path.split("/").map((part) => {
    let entries = [];
    try {
      entries = readdirSync(dir);
    } catch {
    }
    const name = entries.find((e) => e === part) ?? entries.find((e) => e.toLowerCase() === part.toLowerCase()) ?? part;
    dir = join3(dir, name);
    return name;
  }).join("/");
}
var isJournal = (path) => [APPROVALS, CONFIRMATIONS].some((j) => IGNORES_CASE ? j.toLowerCase() === path.toLowerCase() : j === path);
var named = (node) => node.sid ? `${node.sid} (${node.location})` : `the node "${node.title}", which has no sid yet`;
var sameApproval = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
function approvalEdits(root2, spec, edited, written) {
  let last;
  const committed = () => last === void 0 ? last = parentSpecification(root2) : last;
  const reasons = [];
  const refusal = "the edit changes its approval. Only sheriff approve records an owner's own approval and each withdrawal of an approval, and only sheriff request-approval records an approval that the independent reviewer gives";
  for (const { node, file } of written.filter((f) => !isArchive(f.path)).flatMap(nodesOf)) {
    const before2 = node.sid ? spec.nodes.get(node.sid) ?? committed()?.nodes.get(node.sid) : void 0;
    if (!sameApproval(node.approval, before2?.node.approval))
      reasons.push(`${file.path}: ${named(node)}: ${refusal}`);
  }
  const key = (n) => `${n.location}\0${n.kind}\0${fingerprint(n)}`;
  const entry = (n) => `${key(n)}\0${JSON.stringify(n.approval ?? null)}`;
  const held = /* @__PURE__ */ new Map();
  for (const f of spec.archive)
    if (edited.has(f.path))
      for (const n of f.data.nodes ?? [])
        held.set(entry(n), (held.get(entry(n)) ?? 0) + 1);
  for (const f of written.filter((w) => isArchive(w.path))) {
    for (const n of f.data.nodes ?? []) {
      const left = held.get(entry(n)) ?? 0;
      if (left) {
        held.set(entry(n), left - 1);
        continue;
      }
      const archived = [...spec.nodes.values(), ...committed()?.nodes.values() ?? []].find((at) => !at.file.taken && key(at.node) === key(n));
      if (!sameApproval(n.approval, archived?.node.approval))
        reasons.push(`${f.path}: ${n.location}: ${refusal}`);
    }
  }
  return reasons;
}
async function judge(root2, files) {
  try {
    return await judgeAll(root2, files);
  } catch (error) {
    if (error instanceof Unjudged)
      return error.message;
    throw error;
  }
}
var Unjudged = class extends Error {
};
async function judgeAll(root2, files) {
  const journals = files.filter((f) => isJournal(f.path));
  if (journals.length)
    return journals.map((f) => `${f.path}: the edit writes approvals that only sheriff approve records`).join("\n");
  const settings = files.find((f) => f.path === "sheriff.config.json");
  if (settings) {
    const lists = (text) => {
      let value = {};
      try {
        value = JSON.parse(text ?? "") ?? {};
      } catch {
      }
      return OWNER_LISTS.map((key) => JSON.stringify(value[key] ?? []));
    };
    const was = lists(settings.before);
    const now2 = lists(settings.after);
    const changed = OWNER_LISTS.filter((_, i) => was[i] !== now2[i]);
    if (changed.length)
      return `sheriff.config.json: the edit changes ${changed.join(", ")}, which an owner of the specification changes only with sheriff settings`;
  }
  const isSpecFile = (path) => path.startsWith("specs/") && path.endsWith(".json") && !path.startsWith("specs/_schema/");
  const unreadable = new Set(files.filter((f) => isSpecFile(f.path) && existsSync3(join3(root2, f.path)) && !readableSpecFile(root2, f.path)).map((f) => f.path));
  let config;
  try {
    config = loadConfig(root2);
  } catch (error) {
    if (!settings)
      return `${error.message}: sheriff guard cannot read sheriff.config.json, which it needs to judge the edit`;
    unreadable.add(settings.path);
    if (files.every((f) => unreadable.has(f.path)))
      return null;
    return `${error.message}: sheriff guard cannot read sheriff.config.json, which it needs to judge the rest of the edit`;
  }
  files = files.filter((f) => !unreadable.has(f.path));
  const specification = () => {
    try {
      return loadSpecification(root2, unreadable);
    } catch (error) {
      throw new Unjudged(`${error.message}: sheriff guard cannot read this file of the specification, which it needs to judge the edit`);
    }
  };
  const missing = missingExtensions(root2);
  if (missing.length)
    return missing.map((m) => `${m.where}: ${m.message}`).join("\n");
  const reasons = [];
  const edited = /* @__PURE__ */ new Map();
  for (const f of files.filter((f2) => f2.path.startsWith("specs/") && f2.path.endsWith(".json") && !f2.path.startsWith("specs/_schema/"))) {
    if (f.after === null)
      edited.set(f.path, null);
    else {
      try {
        edited.set(f.path, JSON.parse(f.after));
      } catch {
      }
    }
  }
  if (edited.size) {
    const spec = specification();
    const was = /* @__PURE__ */ new Map();
    for (const [sid, at] of spec.nodes)
      if (edited.has(at.file.path))
        was.set(sid, at);
    const written = [...edited].flatMap(([path, data]) => data ? [{ path, data }] : []);
    for (const { node, file, cell } of written.filter((f) => !isArchive(f.path)).flatMap(nodesOf)) {
      if (node.status !== "approved" || isContainer(node.kind) || !judgedHere(file.path, writesGuidelines(root2)))
        continue;
      if (inForce(node, fingerprint(node, cell)))
        continue;
      const old = node.sid ? was.get(node.sid) : void 0;
      const touched = !old || old.node.status !== "approved" || fingerprint(old.node, old.cell) !== fingerprint(node, cell);
      if (touched)
        reasons.push(`${file.path}: ${named(node)} would stand approved over a wording for which no approval is in force: leave it a draft for one of its owners to approve`);
    }
    reasons.push(...approvalEdits(root2, spec, edited, written));
  }
  const code = files.filter((f) => readsAs(config, f.path) === "code");
  const bindingsEdit = files.find((f) => f.path === BINDINGS);
  if (code.length || bindingsEdit) {
    const instead = new Map(files.map((f) => [f.path, f.after]));
    const touched = [];
    for (const { path, before: before2, after } of code) {
      const now2 = await readCode(path, after ?? "");
      if (!now2)
        continue;
      const { added, changed } = compareFiles(await readCode(path, before2), now2);
      for (const u of [...added, ...changed])
        touched.push(u.tags);
    }
    if (bindingsEdit) {
      const was = parseBindings(bindingsEdit.before).entries;
      const now2 = parseBindings(bindingsEdit.after).entries;
      for (const [path, tags] of now2)
        if (JSON.stringify(tags) !== JSON.stringify(was.get(path) ?? null))
          touched.push(tags);
    }
    const spec = specification();
    const isRule = ruleKinds(root2);
    const rules = /* @__PURE__ */ new Set();
    for (const tags of touched)
      for (const g of tags)
        if (g.sid && isRule(spec.nodes.get(g.sid)?.node.kind))
          rules.add(g.sid);
    if (rules.size) {
      const tested = /* @__PURE__ */ new Set();
      const bare = /* @__PURE__ */ new Set();
      const tests = new Set([...trackedFiles(root2), ...instead.keys()].filter((p) => readsAs(config, p) === "tests"));
      for (const p of tests) {
        const text = instead.has(p) ? instead.get(p) : existsSync3(join3(root2, p)) ? readFileSync3(join3(root2, p), "utf8") : null;
        if (text === null)
          continue;
        const read = await readCode(p, text);
        for (const t of read?.tests ?? []) {
          if (t.sid)
            tested.add(t.sid);
          else if (t.bare)
            bare.add(t.bare);
        }
      }
      for (const sid of rules) {
        if (tested.has(sid))
          continue;
        const reason = `no test carries the SpecTag of ${sid} (${spec.nodes.get(sid).node.location}), a rule whose code this edit changes`;
        reasons.push(bare.has(sid) ? `${reason}: a test names it by the bare sid, the form an earlier release read, and sheriff reindex writes its SpecTag` : `${reason}: write its test first`);
      }
    }
  }
  return reasons.length ? reasons.join("\n") : null;
}

// dist/init.js
import { chmodSync, existsSync as existsSync6, mkdirSync as mkdirSync2, readdirSync as readdirSync4, readFileSync as readFileSync6, rmdirSync, rmSync as rmSync2, writeFileSync as writeFileSync2 } from "node:fs";
import { dirname as dirname2, isAbsolute as isAbsolute3, join as join6 } from "node:path";

// dist/settings.js
import { spawnSync as spawnSync2 } from "node:child_process";
import { copyFileSync, existsSync as existsSync5, mkdirSync, mkdtempSync, readdirSync as readdirSync3, readFileSync as readFileSync5, rmSync, statSync as statSync2, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join as join5 } from "node:path";

// dist/validate.js
import { spawnSync } from "node:child_process";
import { existsSync as existsSync4, readdirSync as readdirSync2, readFileSync as readFileSync4, statSync } from "node:fs";
import { join as join4, posix as posix2 } from "node:path";
import { createHash } from "node:crypto";

// dist/recordtypes.js
var isObject2 = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
var SID = /^s-[23456789abcdefghjkmnpqrstuvwxyz]{15}$/;
function recordTypeChecks(spec, kept, options, refuse, report) {
  const records2 = kept.filter(([, { node }]) => node.kind === "RecordType");
  const recordOf = (sid) => typeof sid === "string" ? spec.nodes.get(sid)?.node : void 0;
  const isRecord = (n) => n?.kind === "RecordType";
  const refined = (n) => n.refs.filter((r) => r.type === "refines" && r.to).map((r) => recordOf(r.to)).filter(isRecord);
  const reached = (n) => {
    const out = [];
    const visit = (m) => {
      for (const r of refined(m))
        if (r !== n && !out.includes(r))
          out.push(r), visit(r);
    };
    visit(n);
    return out;
  };
  const declared = (n) => Object.keys(isObject2(n.schema) && isObject2(n.schema.properties) ? n.schema.properties : {});
  const fieldsOf = (n) => [.../* @__PURE__ */ new Set([...declared(n), ...reached(n).flatMap(declared)])];
  const schemasOf = (n, name) => [n, ...reached(n)].map((m) => isObject2(m.schema) && isObject2(m.schema.properties) ? m.schema.properties[name] : void 0).filter(isObject2);
  identifiers(records2, recordOf, fieldsOf, schemasOf, refuse);
  const gathered = gather(spec, { domains: options.domains });
  const valuesOf = (holder, pointer, schema) => Array.isArray(schema.enum) ? schema.enum.map(String) : isObject2(schema.enumSource) ? (gathered.get(fieldKey(holder, pointer)) ?? []).map((g) => g.value) : [];
  enums(records2, gathered, valuesOf, options.projectKinds, refuse);
  variants(spec, records2, { refined, reached, declared, fieldsOf, schemasOf }, gathered, refuse);
  references(spec, records2, recordOf, refined, options.domains, refuse, report);
}
function identifiers(records2, recordOf, fieldsOf, schemasOf, refuse) {
  const identifying = (sid) => {
    const target = recordOf(sid);
    if (target?.kind !== "RecordType" || typeof target.identifiedBy !== "string" || !fieldsOf(target).includes(target.identifiedBy))
      return null;
    const schemas = schemasOf(target, target.identifiedBy);
    return schemas.find((s) => "identifierOf" in s) ?? schemas[0] ?? {};
  };
  for (const [sid, { node }] of records2) {
    for (const { pointer, schema } of schemasWithin(node.schema)) {
      if (!("identifierOf" in schema))
        continue;
      const failed = [];
      let at = identifying(schema.identifierOf);
      if (!at)
        failed.push(`its identifierOf names ${String(schema.identifierOf)}, which names no field that identifies its data records`);
      const passed = /* @__PURE__ */ new Set([schema]);
      while (at && "identifierOf" in at) {
        if (passed.has(at))
          break;
        passed.add(at);
        at = identifying(at.identifierOf);
      }
      if (!at || "identifierOf" in at)
        failed.push("the chain of identifiers that starts at it does not end in a field without identifierOf");
      if (failed.length)
        refuse(sid, `the field ${pointer}: ${failed.join("; ")}`);
    }
  }
}
function enums(records2, gathered, valuesOf, projectKinds, refuse) {
  for (const [sid, { node }] of records2) {
    for (const { pointer, schema } of schemasWithin(node.schema)) {
      if (!("enum" in schema) && !isObject2(schema.enumSource))
        continue;
      const failed = [];
      if (!valuesOf(node, pointer, schema).length)
        failed.push("its source gives it no value");
      const source = schema.enumSource;
      if (source?.from === "kind" && !projectKinds.has(String(source.kind)))
        failed.push(`it names the kind ${String(source.kind)}, which the project's extension of the schema does not add`);
      if (failed.length)
        refuse(sid, `the field ${pointer}: ${failed.join("; ")}`);
    }
    for (const { pointer, source } of sourcedFields(node)) {
      const want = gathered.get(fieldKey(node, pointer)) ?? [];
      if (JSON.stringify(source.gathered ?? []) !== JSON.stringify(want))
        refuse(sid, `the values gathered beside ${pointer} are not what their source produces; sheriff reindex writes them`);
    }
  }
}
function variants(spec, records2, f, gathered, refuse) {
  const choosers = (n) => {
    let level = [n];
    const seen = /* @__PURE__ */ new Set();
    while (level.length) {
      const found = level.filter((m) => Array.isArray(m.chosenBy));
      if (found.length)
        return found;
      level.forEach((m) => seen.add(m));
      level = [...new Set(level.flatMap(f.refined))].filter((m) => !seen.has(m));
    }
    return [];
  };
  const selecting = (n) => {
    const found = choosers(n);
    if (!found.length)
      return null;
    const names = found.map((m) => JSON.stringify([...m.chosenBy].sort()));
    return new Set(names).size === 1 ? found[0].chosenBy : null;
  };
  const sectionOf = (sid) => {
    for (let at = spec.nodes.get(sid); at; at = at.parent ? spec.nodes.get(at.parent.sid) : void 0) {
      if (at.parent?.kind === "section")
        return at.parent.sid;
      if (!at.parent)
        return partOf(at.file.path).part;
    }
    return "";
  };
  const values = (n, name) => {
    for (const holder of [n, ...f.reached(n)]) {
      const schema = isObject2(holder.schema) && isObject2(holder.schema.properties) ? holder.schema.properties[name] : void 0;
      if (!isObject2(schema))
        continue;
      if (Array.isArray(schema.enum))
        return schema.enum.map(String);
      if (isObject2(schema.enumSource))
        return (gathered.get(fieldKey(holder, `/properties/${name.replaceAll("~", "~0").replaceAll("/", "~1")}`)) ?? []).map((g) => g.value);
    }
    return [];
  };
  const byRecord = /* @__PURE__ */ new Map();
  for (const [sid, { node }] of records2) {
    if (!isObject2(node.answersTo))
      continue;
    const candidates = f.refined(node).filter((r) => choosers(r).length);
    const record = candidates.length === 1 ? candidates[0] : void 0;
    const fields = record && selecting(record);
    if (!record || !fields) {
      const ambiguous = candidates.length === 1 ? choosers(candidates[0]).map((m) => m.sid).join(", ") : "";
      refuse(sid, `a RecordType variant must have a refines link to exactly one RecordType that has fields that select a variant${ambiguous ? `; the RecordTypes that name those fields name different ones: ${ambiguous}` : ""}`);
      continue;
    }
    byRecord.set(record, [...byRecord.get(record) ?? [], [sid, node]]);
    const failed = [];
    if (sectionOf(sid) !== sectionOf(record.sid))
      failed.push("it is not declared in the same section as its RecordType");
    const inherited = /* @__PURE__ */ new Set([record, ...f.reached(record)]);
    const added = [.../* @__PURE__ */ new Set([...f.declared(node), ...f.reached(node).filter((m) => !inherited.has(m)).flatMap(f.declared)])];
    if (!added.length)
      failed.push("it adds no field, while a RecordType variant adds at least one field");
    const clashing = added.filter((name) => f.fieldsOf(record).includes(name));
    if (clashing.length)
      failed.push(`it adds a field that its RecordType already has: ${clashing.join(", ")}`);
    const answers = node.answersTo;
    const named2 = Object.keys(answers);
    if ([...named2].sort().join() !== [...fields].sort().join())
      failed.push(`its answersTo names ${named2.join(", ")}, while the fields that select a variant are ${fields.join(", ")}`);
    for (const [name, value] of Object.entries(answers)) {
      if (fields.includes(name) && !values(record, name).includes(value))
        failed.push(`"${value}" is not one of the values of ${name}`);
    }
    if (failed.length)
      refuse(sid, `a RecordType variant that fails these conditions: ${failed.join("; ")}`);
  }
  for (const [record, variantsOf] of byRecord) {
    const sid = record.sid;
    if (isObject2(record.schema) && "additionalProperties" in record.schema && records2.some(([s]) => s === sid)) {
      refuse(sid, "a RecordType that has RecordType variants and holds additionalProperties at the top level of its schema");
    }
    for (const [one, variant] of variantsOf) {
      const same = variantsOf.filter(([other, v]) => other !== one && JSON.stringify(sortedEntries(v.answersTo)) === JSON.stringify(sortedEntries(variant.answersTo)));
      if (same.length)
        refuse(one, `a RecordType variant that answers to the same values as ${same.map(([s]) => s).join(", ")}`);
    }
  }
}
var sortedEntries = (o) => Object.entries(o).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
function references(spec, records2, recordOf, refined, domains2, refuse, report) {
  const partOfRecord = (sid) => {
    const at = spec.nodes.get(sid);
    if (!at)
      return "";
    const { part } = partOf(at.file.path);
    if (part === "contracts")
      return "contracts";
    if (domains2)
      return isDomain(part) ? part : `other:${part}`;
    if (part !== "base")
      return `other:${part}`;
    const top = /^base\/\d+/.exec(at.node.location ?? "");
    return top ? top[0] : "base";
  };
  for (const [sid, { node }] of records2) {
    const named2 = [];
    for (const { schema } of schemasWithin(node.schema)) {
      if ("$ref" in schema) {
        const ref = String(schema.$ref);
        const target = ref.startsWith("#") && SID.test(ref.slice(1)) ? recordOf(ref.slice(1)) : void 0;
        if (target?.kind !== "RecordType")
          refuse(sid, `a $ref that names no RecordType by # followed by its sid: "${ref}"`);
        else
          named2.push(target.sid);
      }
      if (typeof schema.identifierOf === "string" && recordOf(schema.identifierOf)?.kind === "RecordType")
        named2.push(schema.identifierOf);
    }
    named2.push(...refined(node).map((r) => r.sid));
    const mine = partOfRecord(sid);
    const outside2 = [...new Set(named2)].filter((to) => {
      const theirs = partOfRecord(to);
      return mine === "contracts" ? theirs !== "contracts" : theirs !== mine && theirs !== "contracts";
    });
    if (outside2.length) {
      report(sid, `${mine === "contracts" ? "a fragment of a format that refers to a RecordType outside the contracts section" : "a RecordType that refers to a RecordType of another part of the system"}: ${outside2.join(", ")}`);
    }
  }
}

// dist/validate.js
var REQUIRING = { has: (kind) => kind !== "section" && kind !== "header" };
var isBase = (path) => !["_guidelines", "tech"].includes(partOf(path).part);
function validate(root2, { before: before2, strict = false } = {}) {
  const findings = [];
  const config = loadConfig(root2);
  const missing = missingExtensions(root2);
  if (missing.length)
    return missing;
  const paths = specPaths(root2);
  const writes = writesGuidelines(root2);
  if (!writes) {
    const schemaDir2 = join4(root2, "specs", "_schema");
    const schemaFiles = existsSync4(schemaDir2) ? readdirSync2(schemaDir2, { recursive: true, encoding: "utf8" }).filter((p) => statSync(join4(schemaDir2, p)).isFile()).map((p) => `specs/_schema/${p.replaceAll("\\", "/")}`).filter((p) => p !== EXTENSION) : [];
    for (const path of [...paths.filter((p) => partOf(p).specSheriffGuidelines), ...schemaFiles].sort()) {
      findings.push({ where: path, message: "a copy of a file that the SpecSheriff plugin delivers, which the SpecSheriff tools read from the plugin" });
    }
    if (findings.length)
      return findings;
  }
  const read = readAgainstSchema(root2, paths);
  findings.push(...read.findings);
  const files = read.files;
  if (findings.length)
    return findings;
  const spec = withTaken(root2, files);
  const at = (sid) => {
    const n = spec.nodes.get(sid);
    return `${n.file.path}: ${sid} (${n.node.location})`;
  };
  const refuse = (sid, message2) => findings.push({ where: at(sid), message: message2 });
  findings.push(...projectChecks(root2, config, spec, strict));
  const chosen = ownerSettings(config, strictDefault(root2)).extensions;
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
  count(live.filter(({ node }) => node.kind === "RecordType").map((l) => [l.node.title.toLowerCase(), held(l)]), (v) => `RecordType "${v}" is the name of more than one RecordType`);
  for (const [sid, { node, file }] of kept) {
    const { part } = partOf(file.path);
    if (node.kind !== "term" || part === "contracts" || chosen.has("domains") && isDomain(part))
      continue;
    refuse(sid, `a term node outside the contracts section${chosen.has("domains") ? " and outside the folder of every domain" : ""}`);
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
  const run2 = new RegExp(`${word}(?:[ \\t]+${word}){2,}`, "gu");
  for (const [sid, { node }] of kept) {
    if (node.kind === "section" && !holdsRule(node))
      refuse(sid, "a section that holds no rule");
    for (const [field, value] of wordsRead(node)) {
      const bare = value.replace(/`[^`]*`/g, "").replace(/"[^"]*"|“[^”]*”/g, "");
      for (const m of bare.matchAll(run2))
        refuse(sid, `its ${field} sets "${m[0]}" in capitals`);
    }
  }
  for (const [sid, { node, file }] of kept) {
    for (const r of node.refs.filter((r2) => r2.type === "exempts" && r2.to && spec.nodes.has(r2.to))) {
      const target = spec.nodes.get(r.to).node.kind;
      const rule = ["section", "TextRule", "TableRule", "RecordType"].includes(target) || isProjectKind(target);
      if (file.path !== PROJECT || !rule || !citations(node).sids.includes(r.to)) {
        refuse(sid, `its exempts link to ${r.to} is not allowed: an exempts link goes from a node of the project's own guidelines that cites its target, to a section or a rule`);
      }
    }
  }
  if (chosen.has("domains"))
    domains(root2, spec, kept, built, refuse, findings);
  objectsInLists(kept, refuse);
  if (chosen.has("recordtype")) {
    const projectKinds = new Set(Object.keys(readExtension(root2)?.kinds ?? {}));
    const report = (sid, message2) => findings.push({ where: at(sid), message: message2, reported: true });
    recordTypeChecks(spec, kept, { domains: chosen.has("domains"), projectKinds }, refuse, report);
  }
  appendices(spec, kept, chosen, refuse, findings);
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
function readAgainstSchema(root2, paths = specPaths(root2)) {
  const findings = [];
  const schema = loadSchema(root2);
  findings.push(...schema.extension);
  const files = [];
  for (const path of [...paths, ...schemaPaths(root2)]) {
    const text = readFileSync4(join4(root2, path), "utf8");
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
function strictOwnChecks(root2) {
  const spec = withTaken(root2, readAgainstSchema(root2).files);
  return projectChecks(root2, loadConfig(root2), spec, true).filter((f) => !f.reported);
}
function projectChecks(root2, config, spec, strict) {
  const found = [];
  if (!config.checks.length)
    return found;
  const flags = strict ? { approved: true, strict: true } : modelFlags(root2, config, spec);
  const model = JSON.stringify(modelOf(spec, flags));
  const wordings = approvedWordings(root2, spec);
  for (const check of config.checks) {
    const where = `check "${check.name}"`;
    const list = wordings.wording(check.rule)?.list;
    const valueOf = (m) => m && typeof m === "object" ? m[list?.property ?? ""] : m;
    const member = list?.members?.find((m) => valueOf(m) === check.name);
    if (member === void 0) {
      found.push({ where, message: `the last approved wording of the rule ${check.rule} does not list the check` });
      continue;
    }
    const before2 = snapshot(root2);
    const run2 = spawnSync(check.command, { cwd: root2, input: model, shell: true, encoding: "utf8", maxBuffer: 1 << 26 });
    const after = snapshot(root2);
    if (before2 && after) {
      const changed = [.../* @__PURE__ */ new Set([...before2.keys(), ...after.keys()])].filter((p) => before2.get(p) !== after.get(p)).sort();
      if (changed.length)
        found.push({ where, message: `the check changed files it may not change: ${changed.join(", ")}` });
    }
    if (run2.status === 0)
      continue;
    const output = `${run2.stdout ?? ""}${run2.stderr ?? ""}`.trim();
    const onFailure = member && typeof member === "object" ? member.onFailure : void 0;
    const reported = onFailure === "reported" || onFailure === "reportedUnlessStrict" && !flags.strict;
    found.push({ where, message: output || `ended with exit status ${run2.status}`, ...reported ? { reported: true } : {} });
  }
  return found;
}
function snapshot(root2) {
  const listed = (...args2) => {
    const run2 = git(root2, ...args2);
    return run2.ok ? run2.out.split("\0").filter(Boolean) : null;
  };
  const untracked = listed("ls-files", "-z", "-o", "--exclude-standard")?.filter((p) => !p.endsWith("/")) ?? null;
  const changed = listed("diff", "-z", "--name-only", "--relative");
  if (!untracked || !changed)
    return null;
  const content = (p) => existsSync4(join4(root2, p)) ? createHash("sha1").update(readFileSync4(join4(root2, p))).digest("hex") : "";
  return new Map([.../* @__PURE__ */ new Set([...untracked, ...changed])].map((p) => [p, content(p)]));
}
function schemaPaths(root2) {
  const dir = join4(root2, "specs", "_schema");
  if (!existsSync4(dir))
    return [];
  return readdirSync2(dir, { recursive: true, encoding: "utf8" }).map((p) => p.replaceAll("\\", "/")).filter((p) => p.endsWith(".json") && statSync(join4(dir, p)).isFile()).sort().map((p) => `specs/_schema/${p}`);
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
  const [now2, was] = [counted(spec), counted(before2)];
  const added = /* @__PURE__ */ new Map();
  for (const [k, list] of now2) {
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
    const same = entries.findIndex((e) => sameApproval2(e.node.approval, approval));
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
var sameApproval2 = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
function walk(nodes, visit) {
  for (const n of nodes ?? [])
    visit(n), walk(n.children, visit), walk(cellNodes(n).map((c) => c.node), visit);
}
function holdsRule(section) {
  return (section.children ?? []).some((c) => REQUIRING.has(c.kind) || c.kind === "section" && holdsRule(c));
}
function wordsRead(node) {
  const read = [];
  for (const field of ["title", "text", "reason"])
    if (typeof node[field] === "string")
      read.push([field, node[field]]);
  const strings = (v) => typeof v === "string" ? [v] : Array.isArray(v) ? v.flatMap(strings) : v && typeof v === "object" ? Object.values(v).flatMap(strings) : [];
  for (const s of strings(node.list?.members))
    read.push(["list", s]);
  for (const g of node.groups ?? []) {
    for (const r of g.rows ?? [])
      for (const c of Object.values(r.cells ?? {}))
        if (typeof c.text === "string")
          read.push(["text cell", c.text]);
  }
  return read;
}
function domains(root2, spec, kept, built, refuse, findings) {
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
  const levels = levelsOf(spec, approvedWordings(root2, spec));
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
      const outside2 = using.filter((u) => domainAt(u.path) !== part);
      if (outside2.length)
        refuse(sid, `a term of the domain ${part}, cited or linked to from outside the domain ${part}: ${outside2.map((u) => `${u.path} ${u.sid}`).join(", ")}`);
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
function appendices(spec, kept, chosen, refuse, findings) {
  const linksTo = (n, type, ok) => n.refs.some((r) => r.to && r.type === type && spec.nodes.has(r.to) && ok(spec.nodes.get(r.to)));
  const SPEC = "specs/_guidelines/spec.json";
  const EXTENSIONS = "specs/_guidelines/extensions/";
  const rule = (t) => t.node.kind !== "section";
  const ownFiles = spec.files.filter((f) => !f.taken);
  if (chosen.has("domains")) {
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
      const extensionChosen = (path) => path.startsWith(EXTENSIONS) && chosen.has(posix2.basename(path, ".json"));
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
      } else if (n.kind === "header" && chosen.has("domains"))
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
  const match = (nodes, above, known) => {
    for (const n of nodes) {
      if (n.kind !== "section")
        continue;
      const here = [...above, n.title];
      if (!known.has(key(here)))
        refuse(n.sid, `a section of the technical appendix titled "${n.title}" whose path of titles leads to no section of the base specification`);
      match(n.children ?? [], here, known);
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

// dist/settings.js
var FILE = "sheriff.config.json";
var USAGE = "sheriff settings takes no arguments, or one change: status approved [--confirm], status draft, strict on, strict off, extension <name> on or extension <name> off";
function parseChange(args2) {
  const confirm = args2.at(-1) === "--confirm";
  const rest = confirm ? args2.slice(0, -1) : args2;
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
  return { change, confirm };
}
function deliveredExtensions(root2) {
  const dir = writesGuidelines(root2) ? join5(root2, "specs", "_guidelines", "extensions") : join5(CARRIED, "extensions");
  return existsSync5(dir) ? readdirSync3(dir).filter((n) => n.endsWith(".json")).map((n) => n.slice(0, -".json".length)).sort() : [];
}
function settingsText(root2) {
  const { approved, strict, extensions } = ownerSettings(loadConfig(root2), strictDefault(root2));
  return [
    `status: ${approved ? "approved" : "draft"}`,
    `strict: ${strict ? "on" : "off"}`,
    ...deliveredExtensions(root2).map((name) => `extension ${name}: ${extensions.has(name) ? "chosen" : "not chosen"}`),
    ""
  ].join("\n");
}
function append(root2, key, entry) {
  const path = join5(root2, FILE);
  const settings = JSON.parse(readFileSync5(path, "utf8"));
  settings[key] = [...Array.isArray(settings[key]) ? settings[key] : [], entry];
  writeFileSync(path, JSON.stringify(settings, null, 2) + "\n");
}
async function changeSetting(root2, change, { me, confirm = false }) {
  const out = { recorded: false, refused: [], found: [], unconfirmed: false };
  const spec = loadSpecification(root2);
  const owners = specificationOwners(spec);
  if (!owners.includes(me)) {
    return { ...out, refused: [`${me || "whoever has no email set in git"} is not an owner of the specification, whose owners are ${owners.join(", ") || "not named"}: only an owner changes these settings`] };
  }
  const now2 = ownerSettings(loadConfig(root2), strictDefault(root2));
  if ("status" in change) {
    const approving = change.status === "approved";
    if (now2.approved === approving)
      return { ...out, note: `the specification is already ${change.status}` };
    if (approving) {
      if (now2.strict) {
        const refused = await strictRefusals(root2);
        if (refused.length)
          return { ...out, refused };
      }
      const found = await approvalChecks(root2, me);
      if (found.length && !(typeof confirm === "function" ? await confirm(found) : confirm))
        return { ...out, found, unconfirmed: true };
      out.found = found;
    }
    append(root2, "approvalStatus", { status: change.status, by: me });
  } else if ("strict" in change) {
    if (now2.strict === change.strict)
      return { ...out, note: `the strict flag is already ${change.strict ? "on" : "off"}` };
    if (change.strict) {
      const refused = await strictRefusals(root2);
      if (refused.length)
        return { ...out, refused };
    }
    append(root2, "strict", { on: change.strict, by: me });
  } else {
    const { extension: name, chosen } = change;
    if (now2.extensions.has(name) === chosen)
      return { ...out, note: `the extension ${name} is already ${chosen ? "chosen" : "not chosen"}` };
    if (chosen && !deliveredExtensions(root2).includes(name))
      return { ...out, refused: [`the installed SpecSheriff plugin delivers no extension "${name}"`] };
    if (!chosen) {
      const refused = dependents(root2, spec, name);
      if (refused.length)
        return { ...out, refused };
    }
    append(root2, "extensions", { name, chosen, by: me });
  }
  return { ...out, recorded: true };
}
async function strictRefusals(root2) {
  const read = readAgainstSchema(root2);
  if (read.findings.length)
    return [`${read.findings.length} problems in the files of the specification, which the check for a key written more than once or the validation against their schema finds: sheriff validate lists them`];
  const refused = [];
  const unbound = await untagged(root2);
  if (unbound.length)
    refused.push(`${unbound.length} pieces of code and tests are bound by no SpecTag: sheriff untagged lists them`);
  const own = strictOwnChecks(root2);
  if (own.length)
    refused.push(`${own.length} of the project's own checks would refuse: sheriff validate --strict lists what they find`);
  return refused;
}
var shown = (f) => `${f.where}: ${f.reported ? "reported: " : ""}${f.message}`;
async function approvalChecks(root2, me) {
  const base2 = mkdtempSync(join5(tmpdir(), "sheriff-approval-"));
  const copy = join5(base2, "repository");
  const marked = process.env.SPECSHERIFF_GUIDELINES_REPO;
  try {
    const config = loadConfig(root2);
    const spec = loadSpecification(root2);
    const reads = reader(root2, config, spec);
    const listed = git(root2, "ls-files", "-co", "--exclude-standard", "-z");
    const paths = (listed.ok ? listed.out.split("\0") : []).filter((p) => p && existsSync5(join5(root2, p)) && statSync2(join5(root2, p)).isFile());
    const nodeFiles = new Set(specPaths(root2).filter((p) => !isArchive(p)));
    const added = (path) => nodeFiles.has(path) || reads(path) !== null || path === BINDINGS;
    const settings = JSON.parse(readFileSync5(join5(root2, FILE), "utf8"));
    settings.approvalStatus = [...Array.isArray(settings.approvalStatus) ? settings.approvalStatus : [], { status: "approved", by: me }];
    const put = (path, text) => {
      mkdirSync(dirname(join5(copy, path)), { recursive: true });
      if (text === null)
        copyFileSync(join5(root2, path), join5(copy, path));
      else
        writeFileSync(join5(copy, path), text);
    };
    const empty = join5(base2, "empty.gitconfig");
    writeFileSync(empty, "");
    const env = { ...process.env, GIT_CONFIG_GLOBAL: empty, GIT_CONFIG_SYSTEM: empty, GIT_CONFIG_NOSYSTEM: "1" };
    const run2 = (...args2) => spawnSync2("git", args2, { cwd: copy, env, encoding: "utf8" });
    mkdirSync(copy);
    for (const path of paths)
      if (!added(path) && path !== FILE)
        put(path, null);
    for (const f of spec.files) {
      if (f.taken || !nodeFiles.has(f.path))
        continue;
      const nodes = draftApprovals(f.data.nodes ?? []);
      if (nodes.length)
        put(f.path, JSON.stringify({ ...f.data, nodes }, null, 2) + "\n");
    }
    put(FILE, JSON.stringify(settings, null, 2) + "\n");
    run2("init", "-q");
    run2("config", "user.email", me);
    run2("config", "user.name", "sheriff settings");
    run2("add", "-A");
    run2("commit", "-q", "--allow-empty", "-m", "what the approval leaves unchanged");
    for (const path of paths)
      if (added(path))
        put(path, null);
    run2("add", "-A");
    if (writesGuidelines(root2))
      process.env.SPECSHERIFF_GUIDELINES_REPO = copy;
    const found = [
      ...validate(copy, { before: parentSpecification(copy) ?? void 0 }).map(shown),
      ...(await binding(copy)).map(shown),
      ...(await citationsOutside(copy)).map(shown)
    ];
    const types = generateTypes(copy);
    found.push(...types.refusals.map(shown));
    for (const sid of types.leftOut)
      found.push(`${sid}: reported: left out of the types, since it relies on a RecordType that has never been approved`);
    for (const sid of types.named)
      found.push(`${sid}: reported: its last approved wording is found neither in the files nor on the current branch`);
    return found;
  } finally {
    if (marked === void 0)
      delete process.env.SPECSHERIFF_GUIDELINES_REPO;
    else
      process.env.SPECSHERIFF_GUIDELINES_REPO = marked;
    rmSync(base2, { recursive: true, force: true });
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
function dependents(root2, spec, name) {
  const schemaPath = join5(schemaDir(root2), "extensions", `${name}.schema.json`);
  const ext = existsSync5(schemaPath) ? JSON.parse(readFileSync5(schemaPath, "utf8")) : {};
  const own = `specs/_guidelines/extensions/${name}.json`;
  const sids = new Set([...spec.nodes].filter(([, at]) => at.file.path === own).map(([sid]) => sid));
  const kinds = new Set(Object.keys(ext.kinds ?? {}));
  const linkTypes = new Set(ext.linkTypes ?? []);
  const keysOf = (schema) => {
    const s = schema ?? {};
    return new Set(Object.keys(s.properties ?? s));
  };
  const linkKeys = keysOf(ext.link);
  const why = (node, archived) => {
    const reasons = [];
    if (kinds.has(node.kind))
      reasons.push(`its kind ${node.kind} is one that the extension adds`);
    const fields = keysOf(ext.fields?.[node.kind]);
    for (const key of Object.keys(node))
      if (fields.has(key))
        reasons.push(`it holds ${key}, a property that the extension adds to its kind`);
    for (const r of node.refs ?? []) {
      if (r.from)
        continue;
      if (linkTypes.has(r.type))
        reasons.push(`it has a link of the type ${r.type}, which the extension adds`);
      for (const key of Object.keys(r))
        if (linkKeys.has(key) && !["type", "to", "from"].includes(key))
          reasons.push(`its link to ${r.to} holds ${key}, a property that the extension adds to a link`);
      if (!archived && r.to && sids.has(r.to))
        reasons.push(`it links to ${r.to}, a node of the extension`);
    }
    return reasons;
  };
  const refused = [];
  for (const [sid, { node, file }] of spec.nodes) {
    if (file.taken || file.path === own)
      continue;
    for (const reason of why(node, false))
      refused.push(`${file.path}: ${sid} (${node.location}): depends on the extension ${name}: ${reason}`);
  }
  for (const file of spec.archive) {
    const walk2 = (nodes) => nodes.forEach((node) => {
      for (const reason of why(node, true))
        refused.push(`${file.path}: ${node.location}: depends on the extension ${name}: ${reason}`);
      walk2(node.children ?? []);
    });
    walk2(file.data.nodes);
  }
  const project = readExtension(root2);
  if (project) {
    const defs = new Set(Object.keys(ext.$defs ?? {}));
    const visit = (value, pointer) => {
      if (!value || typeof value !== "object")
        return;
      for (const [key, inner] of Object.entries(value)) {
        const at = `${pointer}/${key.replaceAll("~", "~0").replaceAll("/", "~1")}`;
        if (key === "$ref" && typeof inner === "string" && defs.has(inner.replace(/^.*#\/\$defs\//, "")))
          refused.push(`specs/_schema/project.schema.json: ${at}: a reference to ${inner}, a definition that the extension ${name} adds`);
        visit(inner, at);
      }
    };
    visit(project, "");
    for (const kind of Object.keys(project.fields ?? {}))
      if (kinds.has(kind))
        refused.push(`specs/_schema/project.schema.json: /fields/${kind}: the fields of ${kind}, a kind that the extension ${name} adds`);
  }
  return refused;
}

// dist/init.js
var AGENTS = ["claude", "codex"];
var ASSETS = new URL("../assets/", import.meta.url);
var HOOKS = ["pre-commit", "commit-msg", "pre-push"];
var HOOK = readFileSync6(new URL("githook", ASSETS), "utf8");
function earlier(kind) {
  const dir = new URL("earlier/", ASSETS);
  if (!existsSync6(dir))
    return [];
  return readdirSync4(dir).filter((f) => f.startsWith(`${kind}-`)).map((f) => readFileSync6(new URL(f, dir), "utf8"));
}
var lf = (text) => text.replaceAll("\r\n", "\n");
var writtenBefore = (kind, text) => earlier(kind).some((e) => lf(e) === lf(text));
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
var codexEntryBefore = (event, entry) => writtenBefore(`codex-${event}`, JSON.stringify(entry));
var callsPlugin = (entry) => JSON.stringify(entry).includes("plugins/cache/specsheriff-marketplace/specsheriff/");
function readSettings(root2, path, notes, left) {
  const full = join6(root2, path);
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
var writeSettings = (root2, path, settings) => {
  mkdirSync2(dirname2(join6(root2, path)), { recursive: true });
  writeFileSync2(join6(root2, path), JSON.stringify(settings, null, 2) + "\n");
};
var ATTRIBUTES = ".gitattributes";
function init(root2, agent = "claude") {
  if (!AGENTS.includes(agent))
    throw new Error(`sheriff init sets a repository up for the agent ${AGENTS.join(" or ")}, not ${agent}`);
  const report = { written: [], replaced: [], left: [], notes: [] };
  const write = (path, text, executable = false, kind) => {
    const full = join6(root2, path);
    if (existsSync6(full)) {
      const held = readFileSync6(full, "utf8");
      if (lf(held) === lf(text))
        return;
      if (!kind || !writtenBefore(kind, held))
        return void report.left.push(path);
      report.replaced.push(path);
    } else
      report.written.push(path);
    mkdirSync2(dirname2(full), { recursive: true });
    writeFileSync2(full, text);
    if (executable)
      chmodSync(full, 493);
  };
  for (const hook of HOOKS)
    write(`.githooks/${hook}`, HOOK, true, "githook");
  for (const hook of HOOKS) {
    const path = `.githooks/${hook}`;
    if (lf(readFileSync6(join6(root2, path), "utf8")) !== lf(HOOK))
      continue;
    if (git(root2, "ls-files", "-s", "--", path).out.startsWith("100755 "))
      continue;
    if (git(root2, "add", "--chmod=+x", "--", path).ok)
      report.notes.push(`staged executable: ${path}`);
    else
      report.notes.push(`${path} is not staged executable: git add --chmod=+x ${path} once git can stage it`);
  }
  if (agent === "claude")
    declareToClaude(root2, report);
  else
    writeCodexHooks(root2, report);
  const hooksPath = git(root2, "config", "core.hooksPath").out.trim();
  if (hooksPath !== ".githooks") {
    const dir = (hooksPath || git(root2, "rev-parse", "--git-path", "hooks").out.trim() || ".git/hooks").replaceAll("\\", "/");
    const full = isAbsolute3(dir) ? dir : join6(root2, dir);
    if (existsSync6(full)) {
      for (const name of readdirSync4(full).filter((n) => !n.endsWith(".sample")).sort()) {
        report.notes.push(`${dir}/${name} no longer runs, since the git hooks now run from .githooks; move it into .githooks/${name}.d/ to keep it running`);
      }
    }
  }
  if (git(root2, "config", "core.hooksPath").out.trim() !== ".githooks") {
    if (git(root2, "config", "core.hooksPath", ".githooks").ok)
      report.notes.push("the git hooks are turned on: core.hooksPath is .githooks");
    else
      report.notes.push("not a git repository: turn the hooks on with git config core.hooksPath .githooks");
  }
  if (!existsSync6(join6(root2, "sheriff.config.json"))) {
    write("sheriff.config.json", JSON.stringify({ code: [], tests: [] }, null, 2) + "\n");
    report.notes.push("name in sheriff.config.json where the system's code and its tests live, and the testCommand");
  } else {
    let settings = {};
    try {
      settings = JSON.parse(readFileSync6(join6(root2, "sheriff.config.json"), "utf8"));
    } catch {
    }
    const globs = [!settings.code?.length && "the system's code", !settings.tests?.length && "the tests"].filter((g) => !!g);
    let lacks = globs.length ? `names no glob pattern for ${globs.join(" or ")}` : "";
    if (!settings.testCommand)
      lacks = lacks ? `${lacks}, and no testCommand` : "names no testCommand";
    if (lacks)
      report.notes.push(`sheriff.config.json ${lacks}: name them there`);
  }
  if (!existsSync6(join6(root2, "specs", "_guidelines", "project.json"))) {
    const owner = git(root2, "config", "user.email").out.trim();
    if (!owner)
      report.notes.push("git names no email: specs/_guidelines/project.json was not written; set git config user.email and run sheriff init again");
    else {
      const project = { schemaVersion: 1, scope: "_guidelines", section: "project", nodes: [{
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
  chooseViews(root2, report);
  return report;
}
function chooseViews(root2, report) {
  const me = git(root2, "config", "user.email").out.trim();
  if (!me)
    return;
  try {
    if (loadConfig(root2).extensions.some((e) => e.name === "views"))
      return;
    if (!specificationOwners(loadSpecification(root2)).includes(me))
      return;
  } catch {
    return;
  }
  append(root2, "extensions", { name: "views", chosen: true, by: me });
  report.notes.push(`the Views extension has been chosen on behalf of ${me}: run sheriff view to see the specification in the viewer, or sheriff settings extension views off to withdraw the choice`);
}
function declareToClaude(root2, report) {
  const path = ".claude/settings.json";
  const settings = readSettings(root2, path, report.notes, report.left);
  if (!settings)
    return;
  let changed = false;
  let replaced = false;
  let differs = false;
  for (const [key, entries] of Object.entries(DECLARED)) {
    const held = settings[key] ??= {};
    for (const [name, value] of Object.entries(entries)) {
      if (!(name in held))
        held[name] = value, changed = true;
      else if (JSON.stringify(held[name]) === JSON.stringify(value))
        continue;
      else if (writtenBefore(`claude-${key}`, JSON.stringify(held[name])))
        held[name] = value, replaced = true;
      else
        differs = true;
    }
  }
  if (differs)
    report.left.push(path);
  if (replaced)
    report.replaced.push(path);
  else if (changed)
    report.written.push(path);
  if (changed || replaced)
    writeSettings(root2, path, settings);
}
function writeCodexHooks(root2, report) {
  const path = ".codex/hooks.json";
  const settings = readSettings(root2, path, report.notes, report.left);
  if (!settings)
    return;
  const hooks = settings.hooks ??= {};
  let changed = false;
  let replaced = false;
  let differs = false;
  for (const event of CODEX_EVENTS) {
    const entries = hooks[event] ??= [];
    const all = codexEntries(event);
    for (const ours of all) {
      if (entries.some((e) => sameEntry(e, ours)))
        continue;
      const before2 = entries.findIndex((e) => codexEntryBefore(event, e));
      if (before2 >= 0)
        entries[before2] = ours, replaced = true;
      else if (entries.some((e) => callsPlugin(e) && !all.some((o) => sameEntry(e, o))))
        differs = true;
      else
        entries.push(ours), changed = true;
    }
  }
  if (differs)
    report.left.push(path);
  if (replaced)
    report.replaced.push(path);
  else if (changed)
    report.written.push(path);
  if (changed || replaced)
    writeSettings(root2, path, settings);
}
function remove(root2) {
  const report = { removed: [], left: [], notes: [] };
  const drop = (path) => {
    rmSync2(join6(root2, path));
    report.removed.push(path);
  };
  for (const hook of HOOKS) {
    const path = `.githooks/${hook}`;
    if (!existsSync6(join6(root2, path)))
      continue;
    const text = readFileSync6(join6(root2, path), "utf8");
    if (lf(text) === lf(HOOK) || writtenBefore("githook", text))
      drop(path);
    else
      report.left.push(`${path}, which differs from what sheriff init writes`);
  }
  const claudePath = ".claude/settings.json";
  const claude = existsSync6(join6(root2, claudePath)) ? readSettings(root2, claudePath, report.notes, report.left) : null;
  if (claude) {
    let took = false;
    let differs = false;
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
          differs = true;
      }
      if (!Object.keys(held).length)
        delete claude[key];
    }
    if (differs)
      report.left.push(`${claudePath}, which differs from what sheriff init writes`);
    if (took)
      settle(root2, claudePath, claude, report);
  }
  const codexPath = ".codex/hooks.json";
  const codex = existsSync6(join6(root2, codexPath)) ? readSettings(root2, codexPath, report.notes, report.left) : null;
  if (codex?.hooks && typeof codex.hooks === "object") {
    let took = false;
    let differs = false;
    for (const event of CODEX_EVENTS) {
      const entries = codex.hooks[event];
      if (!Array.isArray(entries))
        continue;
      const kept = entries.filter((e) => !codexEntries(event).some((o) => sameEntry(e, o)) && !codexEntryBefore(event, e));
      if (kept.some(callsPlugin))
        differs = true;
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
    if (differs)
      report.left.push(`${codexPath}, which differs from what sheriff init writes`);
    if (took)
      settle(root2, codexPath, codex, report);
  }
  if (existsSync6(join6(root2, ATTRIBUTES))) {
    const lines = readFileSync6(join6(root2, ATTRIBUTES), "utf8").split(/(?<=\n)/);
    const kept = lines.filter((l) => !isUnionLine(l));
    if (kept.length !== lines.length) {
      if (kept.join("").trim()) {
        writeFileSync2(join6(root2, ATTRIBUTES), kept.join(""));
        report.removed.push(`from ${ATTRIBUTES}, what sheriff init writes there`);
      } else
        drop(ATTRIBUTES);
    }
  }
  if (git(root2, "config", "--local", "core.hooksPath").out.trim() === ".githooks" && git(root2, "config", "--local", "--unset", "core.hooksPath").ok) {
    report.notes.push("unset: core.hooksPath, which named .githooks");
  }
  if (existsSync6(join6(root2, ".githooks"))) {
    for (const name of readdirSync4(join6(root2, ".githooks")).filter((n) => n.endsWith(".d")).sort()) {
      report.notes.push(`.githooks/${name} is left, and the project's own tools in it no longer run`);
    }
  }
  if (existsSync6(join6(root2, "sheriff.config.json")))
    drop("sheriff.config.json");
  for (const dir of [".githooks", ".claude", ".codex"]) {
    if (existsSync6(join6(root2, dir)) && !readdirSync4(join6(root2, dir)).length)
      rmdirSync(join6(root2, dir));
  }
  if (existsSync6(join6(root2, "specs")))
    report.left.push("specs/, the project's specification, which remains its own");
  if (existsSync6(join6(root2, "sheriff.bindings.json")))
    report.left.push("sheriff.bindings.json, which binds files of the system's code to the rules that they implement");
  return report;
}
function settle(root2, path, settings, report) {
  if (Object.keys(settings).length) {
    writeSettings(root2, path, settings);
    report.removed.push(`from ${path}, what sheriff init writes there`);
  } else {
    rmSync2(join6(root2, path));
    report.removed.push(path);
  }
}

// dist/message.js
import { spawnSync as spawnSync3 } from "node:child_process";
var SID2 = /^s-[2-9a-hjkmnp-z]{15}$/;
var SIDS = /\bs-[2-9a-hjkmnp-z]{15}\b/g;
var SCISSORS = `${"-".repeat(24)} >8 ${"-".repeat(24)}`;
function commentOf(root2) {
  return git(root2, "config", "--get", "core.commentString").out.trim() || git(root2, "config", "--get", "core.commentChar").out.trim() || "#";
}
function messageText(text, comment = "#") {
  const lines = text.split("\n");
  const scissors = (l) => comment === "auto" ? l.length === SCISSORS.length + 2 && l.slice(1) === ` ${SCISSORS}` : l === `${comment} ${SCISSORS}`;
  const cut = lines.findIndex(scissors);
  const own = cut < 0 ? lines : lines.slice(0, cut);
  return own.filter((l) => !l.startsWith(comment === "auto" ? "#" : comment)).join("\n");
}
function noChangeTrailers(root2, text) {
  const run2 = spawnSync3("git", ["interpret-trailers", "--parse"], { cwd: root2, input: messageText(text, commentOf(root2)), encoding: "utf8" });
  const sids = /* @__PURE__ */ new Set();
  for (const line of (run2.stdout ?? "").split("\n")) {
    const at = line.indexOf(":");
    if (at < 0 || line.slice(0, at) !== "Implementation-Needs-No-Change")
      continue;
    const value = line.slice(at + 1).trim();
    if (SID2.test(value))
      sids.add(value);
  }
  return sids;
}
async function boundByChangedCode(root2, spec, commit) {
  const merging = git(root2, "rev-parse", "-q", "--verify", "MERGE_HEAD").ok;
  const read = codeReader(root2, spec);
  const sids = /* @__PURE__ */ new Set();
  const add = (tags) => tags.forEach((t) => t.sid && sids.add(t.sid));
  for (const file of commit.codeFiles) {
    const symbols = commit.changedSymbols.get(file.path) ?? /* @__PURE__ */ new Set();
    const own = commit.changedFiles.has(file.path);
    if (!symbols.size && !own)
      continue;
    let fromOther = null;
    if (merging) {
      const shown4 = git(root2, "show", `MERGE_HEAD:${file.path}`);
      const { added, changed } = compareFiles(shown4.ok ? await read(file.path, shown4.out) : null, file);
      fromOther = new Set([...added, ...changed].map((u) => u.symbol ?? (u.kind === "file" ? "file" : u)));
    }
    for (const s of symbols)
      if (!fromOther || fromOther.has(s))
        add(s.tags);
    if (own && (!fromOther || fromOther.has("file")))
      add(file.fileTags);
  }
  return sids;
}
async function message(root2, text) {
  const spec = loadSpecification(root2);
  const named2 = new Set(messageText(text, commentOf(root2)).match(SIDS) ?? []);
  const findings = [];
  const config = loadConfig(root2);
  const commit = await readCommit(root2, config, spec);
  for (const sid of await boundByChangedCode(root2, spec, commit)) {
    if (named2.has(sid))
      continue;
    const at = spec.nodes.get(sid);
    const node = at ? `${sid} (${at.node.location}) in ${at.file.path}` : sid;
    findings.push({ where: "the message", message: `the commit adds or changes code bound to ${node}, and the message does not name it` });
  }
  if (ownerSettings(config, strictDefault(root2)).approved)
    findings.push(...lagging(root2, spec, commit, text));
  return findings;
}
function stateAt(root2, ref) {
  return { spec: parentSpecification(root2, ref) };
}
function lagging(root2, spec, commit, text) {
  const merging = git(root2, "rev-parse", "-q", "--verify", "MERGE_HEAD").ok;
  const parent = stateAt(root2, "HEAD");
  const parents = merging ? [parent, stateAt(root2, "MERGE_HEAD")] : [parent];
  const isRule = ruleKinds(root2);
  const tests = /* @__PURE__ */ new Set();
  const code = /* @__PURE__ */ new Set();
  const touch = (into, tags, state) => {
    for (const t of tags)
      if (t.sid)
        for (const r of implemented(state ?? spec, t.sid))
          into.add(r);
  };
  for (const file of commit.testFiles)
    for (const t of file.tests) {
      if (!commit.changedTests.get(file.path)?.has(t.name))
        continue;
      touch(tests, t.sid ? [{ line: t.at, sid: t.sid }] : [], spec);
      touch(tests, commit.earlier.get(`test:${file.path}::${t.name}`) ?? [], parent.spec);
    }
  for (const file of commit.codeFiles) {
    for (const s of commit.changedSymbols.get(file.path) ?? []) {
      touch(code, s.tags, spec);
      touch(code, commit.earlier.get(s) ?? [], parent.spec);
    }
    if (commit.changedFiles.has(file.path)) {
      touch(code, file.fileTags, spec);
      touch(code, commit.earlier.get(`file:${file.path}`) ?? [], parent.spec);
    }
  }
  for (const r of commit.removed)
    touch(r.kind === "test" ? tests : code, r.tags, parent.spec);
  const before2 = (sid, list) => Boolean(parent.spec) && [...implementing(parent.spec, sid)].some((s) => {
    const meta = parent.spec.nodes.get(s)?.node.meta;
    return Boolean(meta?.[list]?.length);
  });
  const stated = noChangeTrailers(root2, text);
  const found = [];
  for (const [sid, { node, file, cell }] of spec.nodes) {
    if (node.status !== "approved" || !isRule(node.kind) || stated.has(sid))
      continue;
    const now2 = fingerprint(node, cell);
    const reworded = parents.every(({ spec: was }) => {
      const last = was?.nodes.get(sid)?.node.approval;
      return last !== void 0 && last.fingerprint !== now2;
    });
    const testsLag = reworded && before2(sid, "tests") && !tests.has(sid);
    const codeLags = (reworded || tests.has(sid)) && before2(sid, "code") && !code.has(sid);
    if (!testsLag && !codeLags)
      continue;
    const what = testsLag && codeLags ? "its tests and its code lag" : testsLag ? "its tests lag" : "its code lags";
    found.push({ where: `${sid} (${node.location}) in ${file.path}`, message: `${what} behind it; where its implementation needs no change, the message says so with the trailer Implementation-Needs-No-Change: ${sid}` });
  }
  return found;
}

// dist/request-approval.js
import { readFileSync as readFileSync9 } from "node:fs";

// dist/review.js
import { spawnSync as spawnSync4 } from "node:child_process";
import { existsSync as existsSync7, mkdirSync as mkdirSync3, mkdtempSync as mkdtempSync2, readFileSync as readFileSync7, rmSync as rmSync3, writeFileSync as writeFileSync3 } from "node:fs";
import { homedir, tmpdir as tmpdir2 } from "node:os";
import { delimiter, isAbsolute as isAbsolute4, join as join7 } from "node:path";
var RUNNER_DEFAULTS = {
  claude: { claudeModel: "opus", claudeFallbackModel: "sonnet", claudeEffort: "high" },
  codex: { codexModel: "", codexEffort: "high" }
};
function runnerSettings(root2, runner) {
  const values = {};
  const defaulted = [];
  for (const [key, otherwise] of Object.entries(RUNNER_DEFAULTS[runner])) {
    const held = git(root2, "config", "--get", `specsheriff.review.${key}`);
    if (held.ok)
      values[key] = held.out.replace(/\r?\n$/, "");
    else
      values[key] = otherwise, defaulted.push(key);
  }
  return { values, defaulted };
}
function defaultsNotice(runner, defaulted, command2 = "sheriff review") {
  const commands = defaulted.map((key) => {
    const value = RUNNER_DEFAULTS[runner][key];
    return `  git config --global specsheriff.review.${key} ${value === "" ? '""' : value}${value === "" ? "   (the model Codex chooses for your account)" : ""}`;
  });
  const where = runner === "claude" ? "as the plugin's options in /config of Claude Code, or " : "";
  return `${command2}: the reviewer ran, at your cost, at settings you have not confirmed on this machine: ${defaulted.map((k) => `specsheriff.review.${k}`).join(", ")}. Confirm them, or name others, ${where}by:
${commands.join("\n")}
`;
}
var SIDS2 = /\bs-[2-9a-hjkmnp-z]{15}\b/g;
var SYSTEM_PROMPT = `You are the independent reviewer of one commit. You are given the commit's message, the wording of the nodes of the specification that bear on the commit, what each of your judgements needs, and the commit's change, and nothing else. Judge against those nodes, not against what the commit's author may have meant. A node's reason says what its rule protects: read a case that its text leaves open by it. Make each judgement for which the input has a section, and only those.

The judgement on code, "code". Judge each changed symbol, file and test given under "The code the commit adds or changes" whole, not only its changed lines. Refuse the commit where any of the following holds:
- a changed symbol or file whose SpecTags name rules does something that none of those rules states;
- a changed test checks something that the rule its SpecTag names does not state;
- the changed code other than tests leaves out something required by a rule that a SpecTag on that code names, or by a rule that the commit's message names anywhere other than in an Implementation-Needs-No-Change trailer;
- a changed symbol or file carries a SpecTag naming a rule that it does not implement;
- a changed symbol or file carries \`@spec none\`, but implements the system's logic;
- a changed symbol or file carries \`@spec none\` whose text does not say what the technology that the system is built with requires of it.
A finding on code that carries \`@spec none\` names s-kgbzk2ph9e6jfb4, the rule on how code is bound to its rules, as the rule that it concerns.

The judgement on comments, "comments". Each comment under "The comments the commit adds or changes" is followed by the code that it describes. Judge the comment's text, except its SpecTags. Find a problem only where the comment states something that the code it describes does not do, or contradicts a rule that a SpecTag on that code names. In a file given whole whose comments the input does not list, tell the comments apart from the code yourself, and judge each comment that the commit adds or changes. A finding on a comment names each rule that the comment contradicts, if any. It is only a warning and refuses nothing, so a verdict whose findings are all on comments passes the commit.

The judgement on a statement that a rule's implementation needs no change, "statement". For each rule under "The rules whose implementation, as the message states, needs no change", you are given its wording before and after the commit and the code and the tests bound to it. Refuse the commit where that code and those tests do not implement the rule as it reads after the commit. The finding names the rule.

The judgement on a node of the technical appendix, "appendix". For each node under "The nodes of the technical appendix that the commit approves", refuse the commit where the node contradicts a rule of the base specification, or implements a rule of the base specification without refining that rule. The finding names the node and that rule.

The files generated from the specification are left out of the change, and the input names those that the commit changes. They hold the types and runtime checks generated from the RecordTypes, or what a project's generator wrote, and another check compares them with what the nodes produce. Count what a RecordType requires as carried out by the types and runtime checks generated from it, and never refuse a commit because those files are not in the change.

Answer with one JSON object and nothing around it:
{"verdict": "pass" | "refuse", "findings": [{"nodes": ["<sid>"], "problem": "<what is wrong>", "judgement": "code" | "comments" | "statement" | "appendix", "file": "<path>" | null, "line": <line in the file as the commit leaves it> | null}]}
A refusal lists at least one finding whose judgement is not "comments". A pass lists only findings on comments, if any. A finding that concerns code names its file, and the line where the problem lies on one line. Any other finding gives null for both.`;
var span = (start, end) => start === end ? `${start}` : `${start}-${end}`;
var tagNames = (tags) => tags.map((g) => g.sid ?? `@spec none ${g.none ?? ""}`.trim());
function piecesOf(file, text) {
  const lines = text.split("\n");
  const slice = (start, end) => lines.slice(start - 1, end).join("\n");
  const count = text.endsWith("\n") ? lines.length - 1 : lines.length;
  const runs = [];
  for (const l of file.outside) {
    const last = runs.at(-1);
    if (last && l === last[1] + 1)
      last[1] = l;
    else
      runs.push([l, l]);
  }
  return {
    symbol: (s) => ({ path: file.path, start: s.start, lines: span(s.start, s.end), what: s.name, tags: tagNames(s.tags), code: slice(s.start, s.end) }),
    test: (c) => ({ path: file.path, start: c.start, lines: span(c.start, c.end), what: `the test "${c.name}"`, tags: [c.sid ?? c.bare].filter((s) => !!s), code: slice(c.start, c.end) }),
    // The whole file is bound by every SpecTag in it: those at its start and those of its symbols and its tests.
    whole: () => ({ path: file.path, start: 1, lines: span(1, Math.max(count, 1)), what: "the whole file", tags: [.../* @__PURE__ */ new Set([
      ...tagNames(file.fileTags),
      ...file.symbols.flatMap((s) => [s, ...s.inner]).flatMap((s) => tagNames(s.tags)),
      ...file.tests.flatMap((c) => [c.sid ?? c.bare].filter((s) => !!s))
    ])], code: text.replace(/\n$/, "") }),
    outside: () => ({
      path: file.path,
      start: runs[0]?.[0] ?? 1,
      lines: runs.map(([a, b]) => span(a, b)).join(", "),
      what: runs.length ? "the code outside every symbol" : "the code outside every symbol, which the commit removes",
      tags: tagNames(file.fileTags),
      code: runs.map(([a, b]) => slice(a, b)).join("\n\u2026\n")
    })
  };
}
function shown2(piece, level = "##") {
  const where = piece.lines ? `${piece.path}:${piece.lines}` : piece.path;
  return `${level} ${where} ${piece.what} (SpecTags: ${piece.tags.join(", ") || "no SpecTag"})

\`\`\`
${piece.code}
\`\`\``;
}
var APART = /* @__PURE__ */ new Set([...NOT_WORDING, "kind", "title", "text", "reason", "examples"]);
function wordingOf(spec, node, level = "##") {
  const place = cellPlace(spec, node.sid);
  const parts = [`${level} ${node.location}${place ? "" : ` ${node.title}`} (${node.sid})`, "", ...place ? [place, ""] : [], node.text ?? ""];
  if (node.reason)
    parts.push("", `Why: ${node.reason}`);
  const examples = node.examples;
  if (examples !== void 0)
    parts.push("", "Examples:", JSON.stringify(examples, null, 2));
  const fields = Object.fromEntries(Object.entries(node).filter(([k]) => !APART.has(k)));
  if (Object.keys(fields).length)
    parts.push("", `The fields of its kind, ${node.kind}:`, JSON.stringify(fields, null, 2));
  return parts.join("\n");
}
function generatedFiles(root2, spec, config) {
  return /* @__PURE__ */ new Set([...typeFiles(root2, spec).paths, ...runGenerators(root2, spec, config).files.map((f) => f.path)]);
}
function changedPieces(root2, commit, generated) {
  const pieces = [];
  for (const file of [...commit.codeFiles, ...commit.testFiles]) {
    if (generated.has(file.path))
      continue;
    const symbols = commit.changedSymbols.get(file.path) ?? /* @__PURE__ */ new Set();
    const tests = commit.changedTests.get(file.path) ?? /* @__PURE__ */ new Set();
    const own = commit.changedFiles.has(file.path);
    if (!symbols.size && !tests.size && !own)
      continue;
    const at = piecesOf(file, readFileSync7(join7(root2, file.path), "utf8"));
    const found = [...symbols].map(at.symbol);
    if (own)
      found.push(file.whole ? at.whole() : at.outside());
    for (const c of file.tests)
      if (tests.has(c.name))
        found.push(at.test(c));
    pieces.push(...found.sort((a, b) => a.start - b.start));
  }
  return pieces;
}
function describedBy(file, comment, at) {
  if (file.whole)
    return at.whole();
  const units = [
    ...file.symbols.flatMap((s) => [s, ...s.inner]).map((s) => ({ start: s.start, end: s.end, piece: () => at.symbol(s) })),
    ...file.tests.map((c) => ({ start: c.start, end: c.end, piece: () => at.test(c) }))
  ];
  const holding = units.filter((u) => u.start <= comment.start && comment.end <= u.end || u.start === comment.end + 1).sort((a, b) => a.end - a.start - (b.end - b.start));
  const next = units.filter((u) => u.start > comment.end).sort((a, b) => a.start - b.start);
  return (holding[0] ?? next[0])?.piece() ?? at.whole();
}
function boundPieces(root2, spec, commit, generated, sid) {
  const chain = implementing(spec, sid);
  const names = (tags) => tags.some((g) => g.sid !== void 0 && chain.has(g.sid));
  const pieces = [];
  for (const file of [...commit.codeFiles, ...commit.testFiles]) {
    if (generated.has(file.path))
      continue;
    const symbols = file.symbols.flatMap((s) => [s, ...s.inner]).filter((s) => names(s.tags));
    const tests = file.tests.filter((c) => [c.sid, c.bare].some((s) => s && chain.has(s)));
    const own = names(file.fileTags);
    if (!symbols.length && !tests.length && !own)
      continue;
    const at = piecesOf(file, readFileSync7(join7(root2, file.path), "utf8"));
    const found = [...symbols.map(at.symbol), ...tests.map(at.test)];
    if (own)
      found.push(file.whole ? at.whole() : at.outside());
    pieces.push(...found.sort((a, b) => a.start - b.start));
  }
  return pieces;
}
var NOT_BASE = ["_guidelines", "tech", "_archive"];
function isBaseRule(spec, sid) {
  const at = spec.nodes.get(sid);
  return !!at && !NOT_BASE.includes(partOf(at.file.path).part) && at.node.kind !== "section" && at.node.kind !== "header";
}
function topSection(spec, sid) {
  let top = null;
  for (let at = spec.nodes.get(sid); at; at = at.parent ? spec.nodes.get(at.parent.sid) : void 0)
    if (at.node.kind === "section")
      top = at.node.sid;
  return top ?? `${partOf(spec.nodes.get(sid).file.path).part}/`;
}
function bearingRules(spec, sid) {
  const implemented2 = spec.nodes.get(sid).node.refs.flatMap((r) => r.type === "implements" && r.to && isBaseRule(spec, r.to) ? [r.to] : []);
  const keep = /* @__PURE__ */ new Set();
  for (const rule of implemented2) {
    const section = topSection(spec, rule);
    for (const r of spec.nodes.get(rule).node.refs)
      for (const other of [r.to, r.from])
        if (other && isBaseRule(spec, other))
          keep.add(other);
    for (const [other, { node }] of spec.nodes) {
      if (!isBaseRule(spec, other))
        continue;
      if (other === rule || node.refs.some((r) => r.to === rule) || topSection(spec, other) === section)
        keep.add(other);
    }
  }
  return [...spec.nodes.keys()].filter((s) => keep.has(s));
}
async function prepare(root2, text) {
  const spec = loadSpecification(root2);
  const config = loadConfig(root2);
  const commit = await readCommit(root2, config, spec);
  const generated = generatedFiles(root2, spec, config);
  const files = new Map([...commit.codeFiles, ...commit.testFiles].map((f) => [f.path, f]));
  const pieces = changedPieces(root2, commit, generated);
  const removes = commit.removed.some((r) => !generated.has(r.path));
  const comments = [...commit.changedComments].filter(([path]) => !generated.has(path) && files.has(path)).flatMap(([path, found]) => {
    const file = files.get(path);
    const at = piecesOf(file, readFileSync7(join7(root2, path), "utf8"));
    return found.map((comment) => ({ path, comment, described: describedBy(file, comment, at) }));
  });
  const trailers = [...noChangeTrailers(root2, text)];
  const parent = trailers.length ? parentSpecification(root2) : null;
  const statements = trailers.filter((sid) => spec.nodes.has(sid) || parent?.nodes.has(sid));
  const approvedNow = new Set(addedApprovals(spec, parent ?? parentSpecification(root2)).map((a) => a.sid));
  const appendix = [...approvedNow].filter((sid) => {
    const at = spec.nodes.get(sid);
    return !!at && partOf(at.file.path).part === "tech" && at.node.refs.some((r) => r.type === "implements" && !!r.to && isBaseRule(spec, r.to));
  });
  const due = pieces.length > 0 || removes || comments.length > 0 || statements.length > 0 || appendix.length > 0;
  const named2 = /* @__PURE__ */ new Set([...messageText(text).match(SIDS2) ?? [], ...[...pieces, ...comments.map((c) => c.described)].flatMap((p) => p.tags)]);
  const nodes = [...named2].flatMap((sid) => {
    const node = spec.nodes.get(sid)?.node;
    return node ? [wordingOf(spec, node)] : [];
  });
  const sections = [`# The commit's message

${messageText(text).trim()}`, `# The nodes that the message and the SpecTags name

${nodes.join("\n\n") || "(none)"}`];
  if (pieces.length || removes) {
    sections.push(`# The code the commit adds or changes

${pieces.map((piece) => shown2(piece)).join("\n\n") || "(none: the commit only removes code, which the change shows)"}`);
  }
  if (comments.length) {
    const each = comments.map(({ path, comment, described }) => `## ${path}:${span(comment.start, comment.end)}

\`\`\`
${comment.text}
\`\`\`

The code that it describes:

${shown2(described, "###")}`);
    sections.push(`# The comments the commit adds or changes

${each.join("\n\n")}`);
  }
  if (statements.length) {
    const each = statements.map((sid) => {
      const before2 = parent?.nodes.get(sid)?.node;
      const after = spec.nodes.get(sid)?.node;
      const code = boundPieces(root2, spec, commit, generated, sid).map((piece) => shown2(piece, "####"));
      return [
        `## ${sid}`,
        `### Its wording before the commit

${before2 && parent ? wordingOf(parent, before2, "####") : "(the commit's parent holds no such node)"}`,
        `### Its wording after the commit

${after ? wordingOf(spec, after, "####") : "(the commit removes the node)"}`,
        `### The code and the tests bound to it

${code.join("\n\n") || "(none)"}`
      ].join("\n\n");
    });
    sections.push(`# The rules whose implementation, as the message states, needs no change

${each.join("\n\n")}`);
  }
  if (appendix.length) {
    const each = appendix.map((sid) => {
      const rules = bearingRules(spec, sid).map((rule) => wordingOf(spec, spec.nodes.get(rule).node, "####"));
      return `${wordingOf(spec, spec.nodes.get(sid).node)}

### The rules of the base specification that bear on it

${rules.join("\n\n")}`;
    });
    sections.push(`# The nodes of the technical appendix that the commit approves

${each.join("\n\n")}`);
  }
  const changed = changes(root2);
  const excluded = [...generated].map((path) => `:(exclude)${path}`);
  const diff = changed.length ? git(root2, "diff", base(root2), "--no-color", "--no-ext-diff", "--", ".", ...excluded).out : "";
  sections.push(`# The change

\`\`\`diff
${diff}\`\`\``);
  const left = [...generated].filter((path) => changed.some((c) => c.path === path || c.before === path)).sort();
  if (left.length) {
    const list = left.map((path) => `- ${path}`).join("\n");
    sections.push(`# The files left out of the change

The commit changes these files, which are generated from the specification. They hold the types and runtime checks generated from the RecordTypes, or what a project's generator wrote, and another check compares them with what the nodes produce. They are left out of the change:

${list}`);
  }
  return { input: sections.join("\n\n") + "\n", due };
}
function claudeArgs(values, promptFile, schema = VERDICT_SCHEMA) {
  return [
    "-p",
    // An empty setting passes no flag, leaving its value to the CLI (s-tnz9zgqx8c629a7).
    ...values.claudeModel ? ["--model", values.claudeModel] : [],
    ...values.claudeFallbackModel ? ["--fallback-model", values.claudeFallbackModel] : [],
    ...values.claudeEffort ? ["--effort", values.claudeEffort] : [],
    "--tools",
    "",
    "--setting-sources",
    "",
    "--strict-mcp-config",
    "--disable-slash-commands",
    "--no-session-persistence",
    "--output-format",
    "json",
    "--json-schema",
    schema,
    "--system-prompt-file",
    promptFile
  ];
}
var ALLOWED = [
  "PATH",
  "PATHEXT",
  "SYSTEMROOT",
  "SYSTEMDRIVE",
  "WINDIR",
  "COMSPEC",
  "PROGRAMDATA",
  "PROGRAMFILES",
  "PROGRAMFILES(X86)",
  "PROGRAMW6432",
  "HOME",
  "USERPROFILE",
  "HOMEDRIVE",
  "HOMEPATH",
  "APPDATA",
  "LOCALAPPDATA",
  "TMP",
  "TEMP",
  "TMPDIR",
  "USER",
  "USERNAME",
  "LOGNAME",
  "LANG",
  "LC_*",
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "NO_PROXY",
  "NODE_EXTRA_CA_CERTS",
  "SSL_CERT_FILE",
  "SSL_CERT_DIR",
  "CLAUDE_CODE_CERT_STORE",
  "CODEX_CA_CERTIFICATE",
  "CLAUDE_CONFIG_DIR",
  "CLAUDE_CODE_OAUTH_TOKEN",
  "CLAUDE_CODE_USE_*",
  "CLAUDE_CODE_SKIP_BEDROCK_AUTH",
  "CLAUDE_CODE_SKIP_VERTEX_AUTH",
  "CLAUDE_CODE_SKIP_FOUNDRY_AUTH",
  "CLAUDE_CODE_SKIP_MANTLE_AUTH",
  "CLAUDE_CODE_SKIP_ANTHROPIC_AWS_AUTH",
  "CLAUDE_CODE_SKIP_ANTHROPIC_GOOGLE_CLOUD_AUTH",
  "CLAUDE_CODE_CLIENT_CERT",
  "CLAUDE_CODE_CLIENT_KEY",
  "CLAUDE_CODE_CLIENT_KEY_PASSPHRASE",
  "CLAUDE_CODE_GIT_BASH_PATH",
  "ANTHROPIC_*",
  "AWS_*",
  "AZURE_*",
  "CLOUD_ML_REGION",
  "VERTEX_REGION_*",
  "GOOGLE_APPLICATION_CREDENTIALS",
  "CLOUDSDK_CONFIG",
  "CODEX_API_KEY",
  "CODEX_ACCESS_TOKEN",
  "OPENAI_*"
];
function runnerEnv(env) {
  const allowed = (name) => ALLOWED.some((a) => a.endsWith("*") ? name.toUpperCase().startsWith(a.slice(0, -1)) : name.toUpperCase() === a);
  return Object.fromEntries(Object.entries(env).filter(([k]) => allowed(k)));
}
function programOfShim(text, dir) {
  const target = [...text.matchAll(/"%(?:~dp0|dp0%)([^"]+?\.(exe|js|cjs|mjs))"/gi)].at(-1);
  if (!target)
    return null;
  const path = `${dir.replace(/[\\/]+$/, "")}\\${target[1].replace(/^[\\/]+/, "")}`;
  return target[2].toLowerCase() === "exe" ? { program: path, args: [] } : { program: process.execPath, args: [path] };
}
function resolveProgram(command2) {
  for (const dir of (process.env.PATH ?? process.env.Path ?? "").split(delimiter).filter(Boolean)) {
    if (existsSync7(join7(dir, `${command2}.exe`)))
      return { program: join7(dir, `${command2}.exe`), args: [] };
    if (existsSync7(join7(dir, `${command2}.cmd`)))
      return programOfShim(readFileSync7(join7(dir, `${command2}.cmd`), "utf8"), dir);
  }
  return null;
}
var WATCHDOG = `
const { spawn, spawnSync } = require("node:child_process");
const { program, args, ms } = JSON.parse(process.argv[1]);
const child = spawn(program, args, { stdio: ["pipe", "pipe", "pipe"], detached: process.platform !== "win32" });
let out = "", err = "";
child.stdout.on("data", (d) => (out += d));
child.stderr.on("data", (d) => (err += d));
child.stdin.on("error", () => {});
process.stdin.pipe(child.stdin);
const end = () => {
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"]);
  else { try { process.kill(-child.pid, "SIGKILL"); } catch {} }
};
const timer = setTimeout(() => {
  end();
  process.stderr.write("\\u0000SHERIFF-LIMIT");
  process.exit(124);
}, ms);
// The runner's processes form a process group of their own, which a signal sent to this process, such as Ctrl-C during a commit,
// does not reach. This process terminates them before it exits: once it has exited, nothing would terminate them when the time limit is reached.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => { clearTimeout(timer); end(); process.exit(130); });
child.on("error", (e) => { clearTimeout(timer); process.stderr.write("\\u0000SHERIFF-MISSING " + e.code); process.exit(127); });
child.on("close", (code) => { clearTimeout(timer); process.stdout.write(out, () => process.stderr.write(err, () => process.exit(code ?? 1))); });
`;
function runCli(command2, args2, name, input, settings, cwd, env = {}) {
  const limit = settings.minutes * 6e4;
  const options = { input, cwd, env: { ...runnerEnv(process.env), ...env }, encoding: "utf8", timeout: limit + 6e4, maxBuffer: 1 << 26 };
  const found = isAbsolute4(command2) && existsSync7(command2) ? { program: command2, args: [] } : process.platform === "win32" ? resolveProgram(command2) : { program: command2, args: [] };
  if (!found)
    return { status: "missing", detail: `the ${name}, ${command2}, is not installed` };
  const run2 = spawnSync4(process.execPath, ["-e", WATCHDOG, JSON.stringify({ program: found.program, args: [...found.args, ...args2], ms: limit })], options);
  const err = run2.stderr ?? "";
  if (err.includes("\0SHERIFF-MISSING"))
    return { status: "missing", detail: `the ${name}, ${command2}, is not installed` };
  if (err.includes("\0SHERIFF-LIMIT") || run2.signal)
    return { status: "timeout", detail: `${settings.minutes} minutes` };
  if (run2.status !== 0)
    return { status: "failed", detail: (err || run2.stdout).trim().slice(0, 500) };
  return { status: "ok", out: run2.stdout };
}
var claudeRunner = (input, settings, task = REVIEW_TASK) => {
  const promptDir = mkdtempSync2(join7(tmpdir2(), "sheriff-prompt-"));
  const workDir = mkdtempSync2(join7(tmpdir2(), "sheriff-review-"));
  try {
    const promptFile = join7(promptDir, "reviewer.md");
    writeFileSync3(promptFile, task.prompt);
    return runCli("claude", claudeArgs(settings.values, promptFile, task.schema), "Claude Code CLI", input, settings, workDir);
  } finally {
    rmSync3(promptDir, { recursive: true, force: true });
    rmSync3(workDir, { recursive: true, force: true });
  }
};
var JUDGEMENTS = ["code", "comments", "statement", "appendix"];
var VERDICT_SCHEMA = JSON.stringify({
  type: "object",
  properties: {
    verdict: { type: "string", enum: ["pass", "refuse"] },
    findings: {
      type: "array",
      items: {
        type: "object",
        properties: {
          nodes: { type: "array", items: { type: "string" } },
          problem: { type: "string" },
          judgement: { type: "string", enum: [...JUDGEMENTS] },
          file: { type: ["string", "null"] },
          line: { type: ["integer", "null"] }
        },
        required: ["nodes", "problem", "judgement", "file", "line"],
        additionalProperties: false
      }
    }
  },
  required: ["verdict", "findings"],
  additionalProperties: false
});
var REVIEW_TASK = { prompt: SYSTEM_PROMPT, schema: VERDICT_SCHEMA };
var CODEX_FEATURES_OFF = [
  "shell_tool",
  "unified_exec",
  "unified_exec_tty",
  "write_stdin_approval",
  "shell_snapshot",
  "code_mode_host",
  "code_mode_interrupt",
  "apps",
  "browser_use",
  "browser_use_external",
  "computer_use",
  "goals",
  "hooks",
  "image_generation",
  "multi_agent",
  "plugins",
  "remote_plugin",
  "skill_search",
  "sleep_tool",
  "tool_suggest",
  "view_image",
  "skill_mcp_dependency_install",
  "mentions_v2",
  "in_app_browser",
  "in_app_local_automation"
];
function codexArgs(values, files) {
  return [
    "exec",
    "--ephemeral",
    "--skip-git-repo-check",
    "-s",
    "read-only",
    ...values.codexEffort ? ["-c", `model_reasoning_effort='${values.codexEffort}'`] : [],
    "-c",
    `model_instructions_file='${files.prompt}'`,
    "-c",
    "skills.include_instructions=false",
    "-c",
    "skills.bundled.enabled=false",
    "-c",
    "web_search='disabled'",
    ...CODEX_FEATURES_OFF.flatMap((f) => ["--disable", f]),
    ...values.codexModel ? ["-m", values.codexModel] : [],
    "--output-schema",
    files.schema,
    "-o",
    files.out,
    "-"
  ];
}
var codexRunner = (input, settings, task = REVIEW_TASK) => {
  const runDir = mkdtempSync2(join7(tmpdir2(), "sheriff-codex-run-"));
  try {
    const home = join7(runDir, "home");
    const workDir = join7(runDir, "work");
    mkdirSync3(home);
    mkdirSync3(workDir);
    const auth = join7(process.env.CODEX_HOME || join7(homedir(), ".codex"), "auth.json");
    const copied = existsSync7(auth) ? readFileSync7(auth) : null;
    if (copied)
      writeFileSync3(join7(home, "auth.json"), copied);
    const files = { prompt: join7(runDir, "reviewer.md"), schema: join7(runDir, "verdict.schema.json"), out: join7(runDir, "verdict.json") };
    writeFileSync3(files.prompt, task.prompt);
    writeFileSync3(files.schema, task.schema);
    try {
      const run2 = runCli("codex", codexArgs(settings.values, files), "Codex CLI", input, settings, workDir, { CODEX_HOME: home });
      if (run2.status !== "ok")
        return run2;
      if (!existsSync7(files.out))
        return { status: "failed", detail: `the Codex CLI wrote no answer: ${run2.out.trim().slice(0, 300)}` };
      return { status: "ok", out: readFileSync7(files.out, "utf8") };
    } finally {
      const used = join7(home, "auth.json");
      if (copied && existsSync7(used) && existsSync7(auth)) {
        const refreshed = readFileSync7(used);
        if (!refreshed.equals(copied) && readFileSync7(auth).equals(copied))
          writeFileSync3(auth, refreshed);
      }
    }
  } finally {
    rmSync3(runDir, { recursive: true, force: true });
  }
};
var RUNNER_BY_NAME = { claude: claudeRunner, codex: codexRunner };
function answerOf(out) {
  const parse = (s) => {
    try {
      return JSON.parse(s.trim().replace(/^```(?:json)?\s*|\s*```$/g, ""));
    } catch {
      return null;
    }
  };
  let value = parse(out);
  if (value && value.structured_output && typeof value.structured_output === "object")
    value = value.structured_output;
  else if (value && typeof value.result === "string")
    value = parse(value.result);
  return value;
}
function readVerdict(out) {
  const v = answerOf(out);
  if (!v || v.verdict !== "pass" && v.verdict !== "refuse" || !Array.isArray(v.findings))
    return null;
  const sound = v.findings.every((f) => Array.isArray(f.nodes) && f.nodes.every((n) => typeof n === "string") && typeof f.problem === "string" && JUDGEMENTS.includes(f.judgement) && (f.file === null || typeof f.file === "string") && (f.line === null || Number.isInteger(f.line)));
  const others = v.findings.filter((f) => f.judgement !== "comments").length;
  const consistent = v.verdict === "pass" ? others === 0 : others > 0;
  return sound && consistent ? v : null;
}
async function review(root2, text, { run: run2, notice } = {}) {
  const { input, due } = await prepare(root2, text);
  if (!due)
    return [];
  const where = "the review";
  const config = loadConfig(root2);
  const { runner, minutes } = config.review;
  const { values, defaulted } = runnerSettings(root2, runner);
  const result = (run2 ?? RUNNER_BY_NAME[runner])(input, { minutes, values });
  if (defaulted.length && result.status !== "missing")
    notice?.(defaultsNotice(runner, defaulted));
  if (result.status !== "ok") {
    const why = { missing: "no reviewer to run", timeout: "the review did not end within", failed: "the reviewer failed:" }[result.status];
    return [{ where, message: `${why} ${result.detail}` }];
  }
  const verdict = readVerdict(result.out);
  if (!verdict)
    return [{ where, message: `the reviewer's answer cannot be read: ${result.out.trim().slice(0, 300)}` }];
  const approved = ownerSettings(config, strictDefault(root2)).approved;
  return verdict.findings.filter((f) => approved || f.judgement !== "statement").map((f) => ({
    where: f.file === null ? where : f.line === null ? f.file : `${f.file}:${f.line}`,
    message: `${f.nodes.join(", ")}: ${f.problem}`,
    ...f.judgement === "comments" ? { reported: true } : {}
  }));
}

// dist/transcripts.js
import { existsSync as existsSync8, readdirSync as readdirSync5, readFileSync as readFileSync8 } from "node:fs";
import { homedir as homedir2 } from "node:os";
import { isAbsolute as isAbsolute5, join as join8, relative as relative3, resolve as resolve2, sep as sep3 } from "node:path";
var claudeConfigDir = (env) => env.CLAUDE_CONFIG_DIR || join8(homedir2(), ".claude");
var projectFolderName = (path) => path.replace(/[^A-Za-z0-9]/g, "-");
function within(root2, inner) {
  const fold = (p) => process.platform === "win32" ? resolve2(p).toLowerCase() : resolve2(p);
  const rel = relative3(fold(root2), fold(inner));
  return rel === "" || rel !== ".." && !rel.startsWith(`..${sep3}`) && !isAbsolute5(rel);
}
function textOf(content) {
  if (typeof content === "string")
    return content;
  if (!Array.isArray(content))
    return null;
  return content.filter((p) => p && p.type === "text" && typeof p.text === "string").map((p) => p.text).join("\n");
}
var normal = (text) => text.replace(/\r\n?/g, "\n").trim();
function transcriptsOf(root2, configDir) {
  const projects = join8(configDir, "projects");
  if (!existsSync8(projects))
    return [];
  const prefix = projectFolderName(resolve2(root2));
  const fold = (s) => process.platform === "win32" ? s.toLowerCase() : s;
  return readdirSync5(projects, { withFileTypes: true }).filter((d) => d.isDirectory() && fold(d.name).startsWith(fold(prefix))).flatMap((d) => readdirSync5(join8(projects, d.name), { withFileTypes: true }).filter((f) => f.isFile() && f.name.endsWith(".jsonl")).map((f) => join8(projects, d.name, f.name)));
}
function typedMessages(root2, file) {
  const found = [];
  readFileSync8(file, "utf8").split("\n").forEach((raw, line) => {
    if (!raw.trim())
      return;
    let o;
    try {
      o = JSON.parse(raw);
    } catch {
      return;
    }
    if (o.type !== "user" || o.origin?.kind !== "human" || !["typed", "queued"].includes(o.promptSource))
      return;
    if (typeof o.cwd !== "string" || !o.cwd || !within(root2, o.cwd))
      return;
    const text = textOf(o.message?.content);
    if (text === null || typeof o.timestamp !== "string")
      return;
    found.push({ file, session: typeof o.sessionId === "string" ? o.sessionId : "", line, text, timestamp: o.timestamp });
  });
  return found;
}
function findQuoted(root2, quote, { configDir, env = process.env } = {}) {
  const want = normal(quote);
  const matching = transcriptsOf(root2, configDir ?? claudeConfigDir(env)).flatMap((f) => typedMessages(root2, f)).filter((m) => normal(m.text) === want).sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  const here = env.CLAUDE_CODE_SESSION_ID ? matching.filter((m) => m.session === env.CLAUDE_CODE_SESSION_ID) : [];
  return here.at(-1) ?? matching.at(-1) ?? null;
}
function attribute(tag, name) {
  return new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? "";
}
function aroundQuoted(root2, message2) {
  const lines = readFileSync8(message2.file, "utf8").split("\n").map((raw) => {
    try {
      return raw.trim() ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const typed = new Map(typedMessages(root2, message2.file).map((m) => [m.line, m]));
  const servers = new Set(lines.flatMap((o) => o?.origin?.kind === "channel" && typeof o.origin.server === "string" ? [o.origin.server] : []));
  const prefixes = [...servers].map((s) => `mcp__${s.replaceAll(":", "_")}__`);
  const all = [];
  lines.forEach((o, line) => {
    if (!o)
      return;
    const timestamp = typeof o.timestamp === "string" ? o.timestamp : "";
    const person = typed.get(line);
    if (person) {
      all.push({ from: { kind: "user" }, line, timestamp, text: person.text });
    } else if (o.type === "assistant" && Array.isArray(o.message?.content)) {
      for (const part of o.message.content) {
        if (part?.type === "text" && typeof part.text === "string")
          all.push({ from: { kind: "agent" }, line, timestamp, text: part.text });
        else if (part?.type === "tool_use" && typeof part.name === "string" && prefixes.some((p) => part.name.startsWith(p))) {
          all.push({ from: { kind: "agent" }, line, timestamp, text: `${part.name}: ${JSON.stringify(part.input)}` });
        }
      }
    } else if (o.origin?.kind === "channel") {
      const text = textOf(o.message?.content) ?? "";
      const tag = /^<channel\b[^>]*>/.exec(text)?.[0] ?? "";
      all.push({ from: { kind: "channel", server: String(o.origin.server ?? ""), user: attribute(tag, "user"), userId: attribute(tag, "user_id") }, line, timestamp, text });
    }
  });
  const previous = Math.max(-1, ...[...typed.keys()].filter((l) => l < message2.line));
  return {
    before: all.filter((m) => m.from.kind === "agent" && m.line > previous && m.line < message2.line),
    after: all.filter((m) => m.from.kind !== "channel" && m.line > message2.line),
    channel: all.filter((m) => m.from.kind === "channel" && m.line > message2.line)
  };
}

// dist/request-approval.js
function parseRequest(args2, read = (f) => readFileSync9(f, "utf8")) {
  const sids = [];
  const cases = [];
  for (let i = 0; i < args2.length; i++) {
    const arg = args2[i];
    const value = args2[i + 1];
    if (arg === "--decision") {
      if (value === void 0 || value.startsWith("--"))
        throw new Error("--decision needs the file that holds the owner's message");
      cases.push({ kind: "decision", quote: read(value) });
      i++;
    } else if (arg === "--implements") {
      if (value === void 0 || value.startsWith("--"))
        throw new Error("--implements needs the sid of the rule that the agent was implementing");
      cases.push({ kind: "implements", rule: value });
      i++;
    } else if (arg === "--replacement")
      cases.push({ kind: "replacement" });
    else
      sids.push(arg);
  }
  if (cases.length !== 1)
    throw new Error("name exactly one of --decision, --implements and --replacement");
  if (!sids.length)
    throw new Error("name the sid of every node to approve");
  return { sids, request: cases[0] };
}
function approvedAt(root2, sid, approval) {
  if (approval.updatedAt)
    return approval.updatedAt;
  const commit = approvingCommit(root2, sid, approval);
  return commit ? git(root2, "show", "-s", "--format=%cI", commit).out.trim() || null : null;
}
function checkRequest(root2, sids, request, { me, configDir, env }) {
  if (!me)
    throw new Error("git names no email for the person that the agent is working with: set it with git config user.email");
  const spec = loadSpecification(root2);
  const { strict } = ownerSettings(loadConfig(root2), strictDefault(root2));
  const message2 = request.kind === "decision" ? findQuoted(root2, request.quote, { configDir, env }) : null;
  const refused = [];
  const due = [];
  for (const sid of sids) {
    const reasons = nodeReasons(sid);
    if (reasons.length)
      refused.push({ sid, reasons });
    else
      due.push(sid);
  }
  return { refused, due, ...message2 ? { message: message2 } : {} };
  function nodeReasons(sid) {
    const at = spec.nodes.get(sid);
    if (!at)
      return ["no node in the files that the repository keeps holds this sid"];
    if (at.file.taken)
      return ["no node in the files that the repository keeps holds this sid: it names a node of the SpecSheriff guidelines or of a chosen extension, which this project takes from the plugin and which is approved only where it is written"];
    if (isContainer(at.node.kind))
      return [`a ${at.node.kind === "header" ? "domain's header" : "section"}, whose status is built from the nodes under it, so nobody approves it`];
    const reasons = [];
    const approval = at.node.approval;
    if (strict)
      reasons.push("the specification's strict flag is on, so only an owner approves a node");
    const owners = ownersOf(spec, sid);
    if (!owners.length)
      reasons.push("no owner is named for this node");
    else if (!owners.includes(me))
      reasons.push(`its owners are ${owners.join(", ")}, not ${me}`);
    if (approval?.withdrawnBy)
      reasons.push(`${approval.withdrawnBy} withdrew its last approval`);
    const time = approval ? approvedAt(root2, sid, approval) : null;
    if (approval && !time)
      reasons.push("no commit records when its last approval was given");
    if (request.kind === "decision") {
      if (!message2)
        reasons.push("the quoted message is not a message that was typed into one of the project's sessions, as Claude Code's transcripts record them");
      else if (time && Date.parse(time) > Date.parse(message2.timestamp))
        reasons.push(`its last approval was recorded at ${time}, after the quoted message was typed at ${message2.timestamp}`);
    } else if (request.kind === "implements") {
      const rule = spec.nodes.get(request.rule);
      if (partOf(at.file.path).part !== "tech")
        reasons.push("it is not a node of the technical appendix");
      if (!rule || !isBaseRule(spec, request.rule))
        reasons.push(`${request.rule} is not a rule of the base specification`);
      else if (rule.node.status !== "approved")
        reasons.push(`${request.rule} (${rule.node.location}) is a draft`);
      if (!at.node.refs.some((r) => r.type === "implements" && r.to === request.rule))
        reasons.push(`it has no implements link to ${request.rule}`);
    } else if (!approval) {
      reasons.push("it has never been approved");
    }
    return reasons;
  }
}
var REQUEST_PROMPT = `You are the independent reviewer of an agent's request to approve nodes of a specification on behalf of one of their owners. An owner's approval of a node says that its wording is legitimate. You approve a node on the owner's behalf only where the case that the request names applies to the node, so that the owner does not have to read again what the owner has already decided or approved.

You are given the request: the case that it names, and each node that it names in its current wording, under a heading "## <location> <title> (<sid>)". A node's wording is its title, its text, its reason, its examples and the fields its kind adds. What else you are given depends on the case, as described below.

For each node, judge whether the node falls under the case that the request names. Judge each node on its own: one node that does not fall under the case does not keep another node from being approved.

The case of an owner's decision, "decision". A node falls under it only where all of the following hold:
- the owner's message that the request quotes states a decision of the owner, such as the owner's answer to a wording that the agent proposed, and the message contains no question;
- the owner's later messages in that session leave the decision in force: none of them revokes or amends the decision, or questions it;
- what the agent wrote or changed in the node's wording, compared with the node's wording at its last approval where it has one, states only what the decision settles. A condition, an exception, a value or a requirement that the decision does not settle takes the node out of the case.
You are given the quoted message, the messages that the agent wrote to the owner between the owner's message that precedes the quoted one and the quoted one, what the owner and the agent wrote to each other after the quoted message, and each message that reached the session through a channel, such as a Telegram chat, after the quoted message. Read what the agent wrote before the quoted message to understand what the owner was answering: a short answer, such as "ok" or a single letter, settles what the agent proposed just before it and nothing else. A message that reached the session through a channel may have been written by any member of the channel, whatever sender the channel names. Use such a message only to tell whether the decision stays in force: it never widens what the decision settles.

The case of a node of the technical appendix, "implements". A node falls under it only where both of the following hold:
- the node refines the rules of the base specification that it implements: it states how the system carries them out, and states nothing that those rules leave out of the system;
- the node contradicts no rule of the base specification.
You are given the rule of the base specification that the agent was implementing, first, and then the other rules of the base specification that bear on the node. The SpecSheriff tools have already checked that the rule is approved and that the node has an implements link to it.

The case of a replacement, "replacement". A node falls under it only where its wording has changed since its last approval only through replacements that do not change its meaning, such as the renaming of a term or a path. You are given the node's wording at its last approval. A change after which a reader would apply the node differently takes the node out of the case.

Where you are told that no version of a node has the fingerprint that its last approval records, the node's wording at its last approval is unknown. Such a node does not fall under the case of a replacement. In the case of an owner's decision, judge the node's whole current wording against the decision.

Your answer conforms to the schema you are given. List the nodes that you were given, each exactly once and by its sid, with "falls" true where the node falls under the case and false otherwise. For a node that does not fall under the case, give in "reasons" each reason, quoting the words of the node or of the messages that the reason rests on. For a node that falls under the case, "reasons" is empty.`;
var REQUEST_SCHEMA = JSON.stringify({
  type: "object",
  properties: {
    nodes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          sid: { type: "string" },
          falls: { type: "boolean" },
          reasons: { type: "array", items: { type: "string" } }
        },
        required: ["sid", "falls", "reasons"],
        additionalProperties: false
      }
    }
  },
  required: ["nodes"],
  additionalProperties: false
});
var REQUEST_TASK = { prompt: REQUEST_PROMPT, schema: REQUEST_SCHEMA };
var CASES = {
  decision: `the case of an owner's decision, "decision"`,
  implements: 'the case of a node of the technical appendix, "implements"',
  replacement: `the case of a replacement that keeps the node's meaning, "replacement"`
};
function shown3(m) {
  const who = m.from.kind === "user" ? "the owner" : m.from.kind === "agent" ? "the agent" : `${m.from.user} (user_id ${m.from.userId}), through the channel ${m.from.server}`;
  return `[${m.timestamp}] ${who}:
${m.text}`;
}
function requestInput(root2, spec, given, request, message2) {
  const parts = [
    "# The request",
    `The agent asks you to approve ${given.length === 1 ? "one node" : `${given.length} nodes`} on an owner's behalf, in ${CASES[request.kind]}.`,
    "# The nodes to judge, in their current wording",
    ...given.map((sid) => wordingOf(spec, spec.nodes.get(sid).node))
  ];
  if (request.kind !== "implements") {
    const wordings = approvedWordings(root2, spec);
    parts.push("# Each node's wording at its last approval");
    for (const sid of given) {
      if (!spec.nodes.get(sid).node.approval) {
        parts.push(`${sid} has never been approved.`);
        continue;
      }
      const wording = wordings.wording(sid);
      if (!wording || wordings.named.includes(sid))
        parts.push(`No version of ${sid} has the fingerprint that its last approval records, in the working tree or in the history of its file in git.`);
      else
        parts.push(wordingOf(spec, wording, "###"));
    }
  }
  if (request.kind === "decision" && message2) {
    const { before: before2, after, channel } = aroundQuoted(root2, message2);
    const listed = (messages) => messages.length ? messages.map(shown3) : ["None."];
    parts.push("# The conversation around the owner's message", "## What the agent wrote to the owner between the owner's message that precedes the quoted one and the quoted one", ...listed(before2), "## The owner's message that the request quotes", shown3({ from: { kind: "user" }, line: message2.line, timestamp: message2.timestamp, text: message2.text }), "## What the owner and the agent wrote to each other after the quoted message", ...listed(after), "## The messages that reached the session through a channel after the quoted message", ...listed(channel));
  }
  if (request.kind === "implements") {
    const rules = [request.rule, ...new Set(given.flatMap((sid) => bearingRules(spec, sid)))].filter((s, i, all) => all.indexOf(s) === i);
    parts.push("# The rule that the agent was implementing, then the other rules of the base specification that bear on the nodes", ...rules.map((sid) => wordingOf(spec, spec.nodes.get(sid).node, "###")));
  }
  return parts.join("\n\n") + "\n";
}
function requestVerdict(out, given) {
  const answer = answerOf(out);
  if (!answer || typeof answer !== "object" || Array.isArray(answer) || Object.keys(answer).join() !== "nodes" || !Array.isArray(answer.nodes))
    return null;
  const found = /* @__PURE__ */ new Map();
  for (const item of answer.nodes) {
    if (!item || typeof item !== "object" || Object.keys(item).sort().join() !== "falls,reasons,sid")
      return null;
    const { sid, falls, reasons } = item;
    if (typeof sid !== "string" || typeof falls !== "boolean" || !Array.isArray(reasons) || reasons.some((r) => typeof r !== "string"))
      return null;
    if (found.has(sid) || !given.includes(sid))
      return null;
    found.set(sid, { falls, reasons });
  }
  return found.size === given.length ? found : null;
}
function requestApproval(root2, sids, request, { me, run: run2, notice, configDir, env }) {
  const named2 = [...new Set(sids)];
  const checked = checkRequest(root2, named2, request, { me, configDir, env });
  const spec = loadSpecification(root2);
  const outcomes = new Map(checked.refused.map((r) => [r.sid, { sid: r.sid, approved: false, reasons: r.reasons }]));
  const given = [];
  for (const sid of checked.due) {
    const { node, cell } = spec.nodes.get(sid);
    if (inForce(node, fingerprint(node, cell)) && !node.approval.byReviewer)
      outcomes.set(sid, { sid, approved: true, reasons: [], already: true });
    else
      given.push(sid);
  }
  if (given.length)
    judge2();
  return named2.map((sid) => outcomes.get(sid));
  function judge2() {
    const prints = new Map(given.map((sid) => [sid, fingerprint(spec.nodes.get(sid).node, spec.nodes.get(sid).cell)]));
    const input = requestInput(root2, spec, given, request, checked.message);
    const { runner, minutes } = loadConfig(root2).review;
    const { values, defaulted } = runnerSettings(root2, runner);
    const result = (run2 ?? RUNNER_BY_NAME[runner])(input, { minutes, values }, REQUEST_TASK);
    if (defaulted.length && result.status !== "missing")
      notice?.(defaultsNotice(runner, defaulted, "sheriff request-approval"));
    const verdict = result.status === "ok" ? requestVerdict(result.out, given) : null;
    if (!verdict) {
      const why = result.status === "ok" ? `the reviewer's answer cannot be read: ${result.out.trim().slice(0, 300)}` : `${{ missing: "no reviewer to run", timeout: "the reviewer's run did not end within", failed: "the reviewer failed:" }[result.status]} ${result.detail}`;
      for (const sid of given)
        outcomes.set(sid, { sid, approved: false, reasons: [why] });
      return;
    }
    const after = loadSpecification(root2);
    const updatedAt = now();
    const changed = /* @__PURE__ */ new Set();
    for (const sid of given) {
      const { falls, reasons } = verdict.get(sid);
      const at = after.nodes.get(sid);
      if (!falls)
        outcomes.set(sid, { sid, approved: false, reasons: reasons.length ? reasons : ["the reviewer found that it does not fall under the case, and gave no reason"] });
      else if (!at || fingerprint(at.node, at.cell) !== prints.get(sid)) {
        outcomes.set(sid, { sid, approved: false, reasons: ["its wording changed after the reviewer was given it, so no approval is recorded"] });
      } else {
        setApproval(at.node, { fingerprint: prints.get(sid), by: me, byReviewer: true, updatedAt });
        at.node.status = "approved";
        changed.add(at.file.path);
        outcomes.set(sid, { sid, approved: true, reasons: [] });
      }
    }
    for (const f of after.files)
      if (changed.has(f.path))
        writeSpecFile(root2, f);
    if (changed.size)
      reindex(root2);
  }
}

// dist/view-server.js
import http from "node:http";
import { createHash as createHash2 } from "node:crypto";
import { existsSync as existsSync9, readdirSync as readdirSync6, readFileSync as readFileSync10, rmSync as rmSync4, watch, writeFileSync as writeFileSync4 } from "node:fs";
import { dirname as dirname3, join as join9, resolve as resolve3 } from "node:path";
import { fileURLToPath } from "node:url";
var HERE = dirname3(fileURLToPath(import.meta.url));
var PAGE = join9(HERE, "..", "assets", "viewer", "index.html");
function buildId() {
  const hash = createHash2("sha256");
  const modules = readdirSync6(HERE).filter((name) => /\.(js|ts)$/.test(name)).sort();
  for (const name of modules)
    hash.update(name).update(readFileSync10(join9(HERE, name)));
  if (existsSync9(PAGE))
    hash.update(readFileSync10(PAGE));
  return hash.digest("hex").slice(0, 16);
}
function listen(server, port) {
  return new Promise((done, fail) => {
    const onError = (error) => {
      server.off("listening", onListening);
      if (error.code === "EADDRINUSE" || error.code === "EACCES")
        done(false);
      else
        fail(error);
    };
    const onListening = () => {
      server.off("error", onError);
      done(true);
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port, "127.0.0.1");
  });
}
async function serve(rootGiven, opts = {}) {
  const root2 = resolve3(rootGiven);
  const build = buildId();
  let model = viewModel(root2);
  let modelJson = JSON.stringify(model);
  let modelBody = JSON.stringify({ ...model, built: null });
  let error = null;
  const clients = /* @__PURE__ */ new Set();
  const send = (event, data) => {
    const frame = `event: ${event}
data: ${JSON.stringify(data)}

`;
    for (const res of clients)
      res.write(frame);
  };
  const rebuild = () => {
    try {
      const next = viewModel(root2);
      const body = JSON.stringify({ ...next, built: null });
      const hadError = error !== null;
      error = null;
      if (body === modelBody && !hadError)
        return;
      model = next;
      modelBody = body;
      modelJson = JSON.stringify(next);
    } catch (failure) {
      const message2 = String(failure?.message ?? failure);
      if (message2 === error)
        return;
      error = message2;
    }
    send("model", { built: model.built, error });
  };
  let timer;
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(rebuild, 300);
  };
  const watchers = [watch(join9(root2, "specs"), { recursive: true }, schedule), watch(root2, (_event, name) => name === "sheriff.config.json" && schedule())];
  if (existsSync9(CARRIED) && resolve3(CARRIED) !== join9(root2, "specs"))
    watchers.push(watch(CARRIED, { recursive: true }, schedule));
  if (existsSync9(dirname3(PAGE)))
    watchers.push(watch(dirname3(PAGE), (_event, name) => name === "index.html" && send("page", {})));
  let stop = async () => {
  };
  const server = http.createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
    const reply = (status, type, body) => {
      res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
      res.end(body);
    };
    const own = [`127.0.0.1:${port}`, `localhost:${port}`];
    if (!own.includes(req.headers.host ?? "")) {
      return reply(403, "text/plain", "forbidden");
    }
    try {
      if (path === "/health")
        return reply(200, "application/json", JSON.stringify({ root: root2, build }));
      if (path === "/model.json")
        return reply(200, "application/json", modelJson);
      if (path === "/status")
        return reply(200, "application/json", JSON.stringify({ built: model.built, error }));
      if (path === "/")
        return reply(200, "text/html; charset=utf-8", readFileSync10(PAGE));
      if (path === "/events") {
        res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive" });
        res.write("retry: 2000\n\n");
        clients.add(res);
        req.on("close", () => clients.delete(res));
        return void 0;
      }
      return reply(404, "text/plain", "not found");
    } catch (failure) {
      if (!res.headersSent)
        reply(500, "text/plain", String(failure?.message ?? failure));
      return void 0;
    }
  });
  let port = 0;
  const first = opts.port ?? opts.first ?? DEFAULT_PORT;
  const last = opts.port ?? opts.last ?? LAST_PORT;
  for (let p = first; p <= last && !port; p++)
    if (await listen(server, p))
      port = p;
  if (!port) {
    clearTimeout(timer);
    for (const w of watchers)
      w.close();
    throw new Error(opts.port !== void 0 ? `port ${opts.port} is already in use` : `no port from ${first} to ${last} is free`);
  }
  const ping = setInterval(() => {
    for (const res of clients)
      res.write(": ping\n\n");
  }, 25e3);
  ping.unref();
  let finish = () => {
  };
  const closed = new Promise((done) => {
    finish = done;
  });
  let stopping = null;
  let check;
  stop = () => {
    stopping ??= new Promise((done) => {
      clearTimeout(timer);
      clearInterval(ping);
      clearInterval(check);
      for (const w of watchers)
        w.close();
      for (const res of clients)
        res.end();
      clients.clear();
      server.close(() => {
        finish();
        done();
      });
      server.closeAllConnections();
    });
    return stopping;
  };
  const dir = opts.records;
  if (dir !== void 0) {
    const table = processTable();
    const self = { port, pid: process.pid, started: table.get(process.pid)?.started ?? "" };
    writeFileSync4(serverPath(dir), JSON.stringify(self) + "\n");
    let busy = false;
    check = setInterval(() => {
      if (busy)
        return;
      busy = true;
      void lifetime(dir, self).catch(() => {
      }).finally(() => busy = false);
    }, opts.interval ?? 3e4);
  }
  async function lifetime(dir2, self) {
    const table = processTable();
    if (!table.has(process.pid))
      return;
    const alive = records(dir2).filter((r) => {
      if (running(table, r.pid, r.started))
        return true;
      rmSync4(join9(dir2, String(r.pid)), { force: true });
      return false;
    });
    const own = release();
    const later = alive.filter((r) => compareReleases(r.release, own) > 0 && existsSync9(r.cli)).sort((a, b) => compareReleases(b.release, a.release))[0];
    if (alive.length && !later)
      return;
    await stop();
    if (!later) {
      const named2 = readServer(dir2);
      if (named2?.pid === self.pid)
        rmSync4(serverPath(dir2), { force: true });
      return;
    }
    const pid = spawnServing(root2, later.cli, self.port);
    const next = processTable();
    writeFileSync4(serverPath(dir2), JSON.stringify({ port: self.port, pid, started: next.get(pid)?.started ?? "" }) + "\n");
  }
  return { url: `http://127.0.0.1:${port}/`, port, close: stop, closed };
}

// dist/cli.js
var USAGE2 = `Usage: sheriff <command>

Commands:
  reindex                     give sids, compute locations, rebuild incoming links and headers' indexes,
                              make a draft each node no approval stands for, build the status of
                              sections and headers, write the SpecTag of each test an earlier
                              release read by its bare sid, and write each node's lists of its code
                              and its tests from the SpecTags
  validate                    check the specification on its own
  approve [--withdraw] <sid>  record an owner's approval of a node's wording, or withdraw it
  request-approval <sid>... --decision <file> | --implements <sid> | --replacement
                              ask the independent reviewer to approve nodes on an owner's behalf, in the case
                              of the owner's decision that the file quotes, of a node of the technical appendix
                              that implements the rule, or of a replacement that keeps a node's meaning, and
                              record each approval that the reviewer gives
  show <sid|location>         print a node with its links
  todos                       print the deferred work on the nodes, the newest first, each with its node
  json                        print the model of the specification as JSON, which a project's own check or generator reads
  markdown                    write the readable export in markdown to md-version/, where the Views extension is chosen
  map                         write the map to specs/_map/, where the Views extension is chosen
  view [--port <n>]           start the viewer of the specification at http://127.0.0.1:<port>/ in the background,
                              unless it already runs, where the Views or the Domains extension is chosen; it runs as
                              long as the agent's session or the terminal that asked for it runs
  guide                       print the guidelines and where the specification stands
  types                       write the types and runtime checks generated from the RecordTypes
                              into the files the technical appendix lists for them
  binding                     check the specification against the code and the tests
  untagged                    list the system's code and the tests that no SpecTag binds
  citations                   check the sids in the code, the tests and the documents
  commit-message <file>       check a commit's message against the code it changes
  review <file>               ask the independent reviewer for its verdict on the commit being made
  guard                       judge the edit an agent's harness describes on standard input
  settings [<change>]         show the settings that only an owner of the specification changes, or make one change:
                              status approved [--confirm], status draft, strict on, strict off,
                              extension <name> on, extension <name> off
  init [--agent claude|codex] set the repository up: the git hooks, the agent's plugin or hooks, settings
  remove                      take out of the repository what init writes, leaving specs/ as it is

Options:
  --version  print the version of the SpecSheriff tools
`;
var root = process.cwd();
var git2 = (...args2) => spawnSync5("git", args2, { cwd: root, encoding: "utf8" });
function lastCommitted() {
  return parentSpecification(root) ?? void 0;
}
var terminal = () => Boolean(process.stdin.isTTY && process.stdout.isTTY);
async function ask(question) {
  const { createInterface } = await import("node:readline/promises");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(question)).trim();
  } finally {
    rl.close();
  }
}
async function applySetting(change, me, confirm) {
  const askToConfirm = async (found) => {
    for (const f of found)
      process.stdout.write(`${f}
`);
    return /^y(es)?$/i.test(await ask("The checks before an approval found the above. Approve the specification all the same? [y/N] "));
  };
  const outcome = await changeSetting(root, change, { me, confirm: confirm || (terminal() ? askToConfirm : false) });
  for (const r of outcome.refused)
    process.stdout.write(`refused: ${r}
`);
  if (outcome.unconfirmed) {
    if (!terminal())
      for (const f of outcome.found)
        process.stdout.write(`${f}
`);
    process.stdout.write("not recorded: the checks before an approval found the above, and the approval is recorded only once an owner confirms it, with sheriff settings status approved --confirm where no terminal is attached\n");
  }
  if (outcome.recorded && confirm)
    for (const f of outcome.found)
      process.stdout.write(`${f}
`);
  if (outcome.note)
    process.stdout.write(`${outcome.note}
`);
  if (outcome.recorded)
    process.stdout.write(`recorded in sheriff.config.json, by ${me}
`);
  return outcome.recorded || outcome.note ? 0 : 1;
}
async function chooseSettings(me) {
  for (; ; ) {
    const lines = settingsText(root).trim().split("\n");
    const changes2 = lines.map((line) => {
      const [key, value] = line.split(": ");
      if (key === "status")
        return { status: value === "approved" ? "draft" : "approved" };
      if (key === "strict")
        return { strict: value !== "on" };
      return { extension: key.slice("extension ".length), chosen: value !== "chosen" };
    });
    lines.forEach((line, i) => process.stdout.write(`${i + 1}. ${line}
`));
    const answer = await ask("Enter the number of a setting to change it, or press Enter to finish: ");
    if (!answer)
      return 0;
    const change = changes2[Number(answer) - 1];
    if (!change)
      process.stdout.write(`no setting has the number ${answer}
`);
    else
      await applySetting(change, me, false);
  }
}
async function run(command2, args2) {
  switch (command2) {
    case void 0:
      process.stdout.write(USAGE2);
      return 0;
    case "--version":
      process.stdout.write(JSON.parse(readFileSync11(new URL("../package.json", import.meta.url), "utf8")).version + "\n");
      return 0;
    case "reindex": {
      const report = reindex(root);
      for (const m of report.merged)
        process.stdout.write(`merged: ${m.file}: "${m.key}" at ${m.path || "/"}, lines ${m.lines.join(", ")}
`);
      for (const f of report.rewritten)
        process.stdout.write(`rewritten from the form that an earlier release wrote: ${f}
`);
      for (const s of report.drafted)
        process.stdout.write(`made a draft: ${s}
`);
      for (const f of report.written)
        process.stdout.write(`written: ${f}
`);
      for (const s of report.added)
        process.stdout.write(`added a draft rule, which the SpecSheriff tools read only once it is approved: ${s}
`);
      for (const f of report.removed)
        process.stdout.write(`removed the folder into which an earlier release wrote the map: ${f}
`);
      for (const f of report.notRemoved)
        process.stdout.write(`could not remove the folder into which an earlier release wrote the map: ${f.path}: ${f.reason}
`);
      for (const f of report.removedJournal)
        process.stdout.write(`removed, since the approvals that an earlier release kept apart from the nodes are now in the nodes: ${f}
`);
      for (const f of await rewriteTests(root))
        process.stdout.write(`rewritten: ${f}
`);
      for (const f of await writeLists(root))
        process.stdout.write(`written: ${f}
`);
      return 0;
    }
    case "validate": {
      const findings = validate(root, { before: lastCommitted(), strict: args2.includes("--strict") });
      for (const f of findings)
        process.stdout.write(`${f.where}: ${f.reported ? "reported: " : ""}${f.message}
`);
      if (!findings.some((f) => !f.reported))
        return 0;
      return readAgainstSchema(root).findings.length ? 3 : 1;
    }
    case "approve": {
      const withdraw = args2[0] === "--withdraw";
      const sids = withdraw ? args2.slice(1) : args2;
      const me = git2("config", "user.email").stdout.trim();
      if (!me)
        throw new Error("git names no email for whoever approves: set it with git config user.email");
      if (!sids.length)
        throw new Error("name the sid of every node to approve");
      approve(root, sids, { me, withdraw });
      reindex(root);
      return 0;
    }
    case "request-approval": {
      const { sids, request } = parseRequest(args2);
      const me = git2("config", "user.email").stdout.trim();
      const outcomes = requestApproval(root, sids, request, { me, notice: (m) => process.stderr.write(m) });
      for (const o of outcomes) {
        const said = o.already ? "an owner's own approval of its current wording is already in force" : o.approved ? `approved by the independent reviewer on behalf of ${me}` : `not approved: ${o.reasons.join("; ")}`;
        process.stdout.write(`${o.sid}: ${said}
`);
      }
      return outcomes.every((o) => o.approved) ? 0 : 1;
    }
    case "markdown":
      for (const path of exportMarkdown(root))
        process.stdout.write(`written: ${path}
`);
      return 0;
    case "map":
      process.stdout.write(`written: ${render(root)}
`);
      return 0;
    case "json":
      const spec = loadSpecification(root);
      process.stdout.write(JSON.stringify(modelOf(spec, modelFlags(root, loadConfig(root), spec)), null, 2) + "\n");
      return 0;
    case "guide":
      process.stdout.write(guide(loadSpecification(root), ownerSettings(loadConfig(root), strictDefault(root))));
      return 0;
    case "types": {
      const report = writeTypes(root);
      for (const f of report.refusals)
        process.stdout.write(`${f.where}: ${f.message}
`);
      for (const sid of report.waiting)
        process.stdout.write(`${sid}: a draft rule that lists a project's own generator, which sheriff types runs only once the rule is approved
`);
      for (const sid of report.leftOut)
        process.stdout.write(`${sid}: left out, since it relies on a RecordType that has never been approved
`);
      for (const sid of report.named)
        process.stdout.write(`${sid}: its last approved wording is found neither in the files nor on the current branch
`);
      for (const path of report.written)
        process.stdout.write(`written: ${path}
`);
      return report.refusals.length ? 1 : 0;
    }
    case "binding": {
      const findings = await binding(root);
      for (const f of findings)
        process.stdout.write(`${f.where}: ${f.reported ? "reported: " : ""}${f.message}
`);
      return findings.some((f) => !f.reported) ? 1 : 0;
    }
    case "commit-message":
    case "review": {
      if (!args2[0])
        throw new Error("name the file holding the commit's message");
      const text = readFileSync11(args2[0], "utf8");
      const notice = (m) => process.stderr.write(m);
      const findings = command2 === "commit-message" ? await message(root, text) : await review(root, text, { notice });
      for (const f of findings)
        process.stdout.write(`${f.where}: ${f.reported ? "reported: " : ""}${f.message}
`);
      return findings.some((f) => !f.reported) ? 1 : 0;
    }
    case "guard": {
      const reason = await guard(root, JSON.parse(readFileSync11(0, "utf8") || "{}"));
      if (reason)
        process.stderr.write(`sheriff guard: ${reason}
`);
      return reason ? 2 : 0;
    }
    case "init": {
      if (args2.length && (args2[0] !== "--agent" || args2.length !== 2))
        throw new Error("the only option is --agent claude or --agent codex");
      const report = init(root, args2[1]);
      for (const p of report.written)
        process.stdout.write(`written: ${p}
`);
      for (const p of report.replaced)
        process.stdout.write(`replaced: ${p}, which an earlier release of sheriff init wrote
`);
      for (const p of report.left)
        process.stdout.write(`left as it is: ${p} differs from what init would write
`);
      for (const n of report.notes)
        process.stdout.write(`${n}
`);
      return 0;
    }
    case "remove": {
      const report = remove(root);
      for (const p of report.removed)
        process.stdout.write(`removed: ${p}
`);
      for (const p of report.left)
        process.stdout.write(`left as it is: ${p}
`);
      for (const n of report.notes)
        process.stdout.write(`${n}
`);
      return 0;
    }
    case "settings": {
      const me = git2("config", "user.email").stdout.trim();
      if (!args2.length) {
        if (terminal())
          return chooseSettings(me);
        process.stdout.write(settingsText(root));
        return 0;
      }
      let parsed;
      try {
        parsed = parseChange(args2);
      } catch (error) {
        process.stderr.write(`${error.message}
`);
        return 2;
      }
      return applySetting(parsed.change, me, parsed.confirm);
    }
    case "untagged":
      for (const line of await untagged(root))
        process.stdout.write(`${line}
`);
      return 0;
    case "citations": {
      const findings = await citationsOutside(root);
      for (const f of findings)
        process.stdout.write(`${f.where}: ${f.message}
`);
      return findings.length ? 1 : 0;
    }
    case "show":
      if (!args2[0])
        throw new Error("name a node by its sid or its location");
      process.stdout.write(show(loadSpecification(root), args2[0]));
      return 0;
    case "todos":
      process.stdout.write(todos(loadSpecification(root)));
      return 0;
    case "view": {
      const at = args2.indexOf("--port");
      const port = at >= 0 ? Number(args2[at + 1]) : void 0;
      if (port !== void 0 && !(Number.isInteger(port) && port > 0 && port < 65536))
        throw new Error(`--port needs a port number, not ${args2[at + 1] ?? "nothing"}`);
      const serving = process.env.SPECSHERIFF_VIEW_SERVE;
      if (serving) {
        const viewer = await serve(root, { port: Number(serving), records: recordsDir(root) });
        await viewer.closed;
        return 0;
      }
      viewModel(root);
      process.stdout.write(`Specification viewer: ${await startViewer(root, process.argv[1], { port })}
`);
      if (!loadConfig(root).viewerAutostart)
        process.stdout.write(`${NOTICE}
`);
      return 0;
    }
    default:
      process.stderr.write(`sheriff: unknown command: ${command2}

${USAGE2}`);
      return 2;
  }
}
process.stdout.on("error", (error) => error.code === "EPIPE" ? process.exit(0) : process.exitCode = 1);
var [command, ...args] = process.argv.slice(2);
try {
  process.exitCode = await run(command, args);
} catch (error) {
  process.stderr.write(`sheriff ${command}: ${error.message}
`);
  process.exitCode = 1;
}
