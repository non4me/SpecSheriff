import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);
import {
  matchesGlob
} from "./chunk-UTF2GJGU.js";

// dist/spec-files.js
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";
function cellNodes(table) {
  const columns = table.columns ?? [];
  const out = [];
  for (const group of table.groups ?? []) {
    for (const { cells } of group.rows) {
      const row = Object.fromEntries(Object.entries(cells).filter(([, c]) => !c.node).map(([key, c]) => [key, c.text ?? ""]));
      for (const column of columns) {
        const node = cells[column.key]?.node;
        if (node)
          out.push({ node, cell: { column: column.heading, group: group.heading, row } });
      }
    }
  }
  return out;
}
var NOT_PARTS = /* @__PURE__ */ new Set(["_schema", "_map", "_viewer"]);
function jsonFiles(root, dir) {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = posix.join(dir, entry.name);
    if (entry.isDirectory())
      return dir === "specs" && NOT_PARTS.has(entry.name) ? [] : jsonFiles(root, path);
    return entry.name.endsWith(".json") ? [path] : [];
  });
}
function readSpecFile(root, path) {
  try {
    return { path, data: JSON.parse(readFileSync(join(root, path), "utf8")) };
  } catch (error) {
    throw new Error(`${path}: ${error.message}`);
  }
}
function specPaths(root) {
  return jsonFiles(root, "specs").sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
}
function nodesOf(file) {
  const out = [];
  const walk = (node, parent, cell) => {
    out.push(cell ? { node, file, parent, cell } : { node, file, parent });
    for (const child of node.children ?? [])
      walk(child, node);
    for (const at of cellNodes(node))
      walk(at.node, node, at.cell);
  };
  for (const node of file.data.nodes ?? [])
    walk(node, null);
  return out;
}
function specificationOf(files) {
  const spec = { files: [], archive: [], nodes: /* @__PURE__ */ new Map() };
  for (const file of files) {
    if (file.path.startsWith("specs/_archive/")) {
      spec.archive.push(file);
      continue;
    }
    spec.files.push(file);
    for (const at of nodesOf(file))
      spec.nodes.set(at.node.sid, at);
  }
  return spec;
}
function loadSpecification(root, skipped = /* @__PURE__ */ new Set()) {
  return withTaken(root, specPaths(root).filter((path) => !skipped.has(path)).map((path) => readSpecFile(root, path)));
}
function readableSpecFile(root, path) {
  try {
    readSpecFile(root, path);
    return true;
  } catch {
    return false;
  }
}
var CARRIED = fileURLToPath(new URL("../guidelines/", import.meta.url));
function schemaDir(root) {
  return takesGuidelines(root) ? join(CARRIED, "_schema") : join(root, "specs", "_schema");
}
function writesGuidelines(root) {
  const named = process.env.SPECSHERIFF_GUIDELINES_REPO;
  if (!named)
    return false;
  const canonicalPath = (p) => {
    const full = resolve(p);
    return process.platform === "win32" ? full.toLowerCase() : full;
  };
  return canonicalPath(named) === canonicalPath(root);
}
function extensionDelivered(root, name) {
  const dir = writesGuidelines(root) ? join(root, "specs", "_guidelines", "extensions") : join(CARRIED, "extensions");
  return existsSync(join(dir, `${name}.json`));
}
function toolsVersion() {
  return JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
}
function takesGuidelines(root) {
  return existsSync(join(root, "sheriff.config.json")) && !writesGuidelines(root);
}
function withTaken(root, own) {
  if (!takesGuidelines(root))
    return specificationOf(own);
  const extensions = readdirSync(join(CARRIED, "extensions")).filter((n) => n.endsWith(".json")).sort().map((n) => `extensions/${n}`);
  const taken = ["spec.json", "tools.json", ...extensions].map((name) => ({ path: `specs/_guidelines/${name}`, data: JSON.parse(readFileSync(join(CARRIED, name), "utf8")), taken: true }));
  return specificationOf([...own.filter((f) => !taken.some((t) => t.path === f.path)), ...taken]);
}
function canonical(data) {
  return JSON.stringify(data, null, 2) + "\n";
}
function writeSpecFile(root, file) {
  writeFileSync(join(root, file.path), canonical(file.data));
}

// dist/config.js
import { readFileSync as readFileSync2 } from "node:fs";
import { join as join2 } from "node:path";
var RUNNERS = ["claude", "codex"];
var AGENT = (() => {
  try {
    return readFileSync2(new URL("../agent", import.meta.url), "utf8").trim() || null;
  } catch {
    return null;
  }
})();
var FILE = "sheriff.config.json";
var KEYS = ["code", "tests"];
var ENTRIES = {
  approvalStatus: { status: (v) => v === "approved" || v === "draft" },
  strict: { on: (v) => typeof v === "boolean" },
  extensions: { name: (v) => typeof v === "string" && v.length > 0, chosen: (v) => typeof v === "boolean" }
};
function loadConfig(root, agent = AGENT) {
  let raw;
  try {
    raw = JSON.parse(readFileSync2(join2(root, FILE), "utf8"));
  } catch (error) {
    throw new Error(`${FILE}: ${error.message}`);
  }
  for (const key of Object.keys(raw)) {
    if (![...KEYS, "writesSpecSheriffGuidelines", "testCommand", "review", "checks", "generators", "viewerAutostart", "instructionFiles", ...Object.keys(ENTRIES)].includes(key))
      throw new Error(`${FILE}: ${key} is no setting of the SpecSheriff tools`);
  }
  for (const key of KEYS) {
    const value = raw[key];
    if (!Array.isArray(value) || !value.every((g) => typeof g === "string")) {
      throw new Error(`${FILE}: ${key} must be a list of glob patterns`);
    }
  }
  if (raw.testCommand !== void 0 && typeof raw.testCommand !== "string")
    throw new Error(`${FILE}: testCommand must be a command`);
  if (raw.viewerAutostart !== void 0 && typeof raw.viewerAutostart !== "boolean")
    throw new Error(`${FILE}: viewerAutostart must be true or false`);
  if (raw.instructionFiles !== void 0 && (!Array.isArray(raw.instructionFiles) || !raw.instructionFiles.every((g) => typeof g === "string"))) {
    throw new Error(`${FILE}: instructionFiles must be a list of glob patterns`);
  }
  const review = readReview(raw.review ?? {}, agent);
  return {
    code: raw.code,
    tests: raw.tests,
    testCommand: raw.testCommand ?? null,
    review,
    checks: readTools(raw.checks, "checks"),
    generators: readTools(raw.generators, "generators"),
    approvalStatus: readEntries(raw.approvalStatus, "approvalStatus"),
    strict: readEntries(raw.strict, "strict"),
    extensions: readEntries(raw.extensions, "extensions"),
    viewerAutostart: raw.viewerAutostart === true,
    instructionFiles: raw.instructionFiles ?? []
  };
}
function readEntries(value, key) {
  if (value === void 0)
    return [];
  if (!Array.isArray(value))
    throw new Error(`${FILE}: ${key} must be a list of entries`);
  const allowed = { ...ENTRIES[key], by: (v) => typeof v === "string" && v.length > 0 };
  return value.map((entry, i) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry))
      throw new Error(`${FILE}: ${key}[${i}] must be an entry`);
    for (const k of Object.keys(entry))
      if (!(k in allowed))
        throw new Error(`${FILE}: ${key}[${i}].${k} is no key of an entry of ${key}`);
    for (const [k, ok] of Object.entries(allowed))
      if (!ok(entry[k]))
        throw new Error(`${FILE}: ${key}[${i}].${k} is missing or holds a value that ${key} does not allow`);
    return entry;
  });
}
function ownerSettings(config, strictByDefault) {
  const chosen = /* @__PURE__ */ new Map();
  for (const e of config.extensions)
    chosen.set(e.name, e.chosen);
  return {
    approved: config.approvalStatus.at(-1)?.status === "approved",
    strict: config.strict.at(-1)?.on ?? strictByDefault,
    extensions: new Set([...chosen].filter(([, on]) => on).map(([name]) => name))
  };
}
function modelFlags(root, config, _spec) {
  const { approved, strict } = ownerSettings(config, strictDefault(root));
  return { approved, strict };
}
function strictDefault(root) {
  const schema = JSON.parse(readFileSync2(join2(schemaDir(root), "config.schema.json"), "utf8"));
  return schema.properties.strict.items.properties.on.default === true;
}
function readTools(value, key) {
  if (value === void 0)
    return [];
  if (!Array.isArray(value))
    throw new Error(`${FILE}: ${key} must be a list`);
  return value.map((t, i) => {
    const text = (k) => {
      if (typeof t?.[k] !== "string" || !t[k].length)
        throw new Error(`${FILE}: ${key}[${i}] must name its ${k}`);
      return t[k];
    };
    const globs = (k) => {
      const g = t?.[k] ?? [];
      if (!Array.isArray(g) || !g.every((x) => typeof x === "string"))
        throw new Error(`${FILE}: ${key}[${i}].${k} must be a list of glob patterns`);
      return g;
    };
    for (const k of Object.keys(t ?? {}))
      if (!["rule", "name", "command", "code", "tests"].includes(k))
        throw new Error(`${FILE}: ${key}[${i}].${k} is no setting of the SpecSheriff tools`);
    return { rule: text("rule"), name: text("name"), command: text("command"), code: globs("code"), tests: globs("tests") };
  });
}
var MOVED = {
  model: "specsheriff.review.claudeModel",
  fallbackModel: "specsheriff.review.claudeFallbackModel",
  claude: "specsheriff.review.claudeModel, claudeFallbackModel and claudeEffort",
  codex: "specsheriff.review.codexModel and codexEffort"
};
function readReview(raw, agent) {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw))
    throw new Error(`${FILE}: review must be an object`);
  const review = raw;
  for (const key of Object.keys(review)) {
    if (key in MOVED)
      throw new Error(`${FILE}: review.${key} is each user's to confirm, in their git configuration: ${MOVED[key]}`);
    if (key !== "runner" && key !== "minutes")
      throw new Error(`${FILE}: review.${key} is no setting of the reviewer`);
  }
  const runner = review.runner ?? (RUNNERS.includes(agent) ? agent : "claude");
  if (!RUNNERS.includes(runner))
    throw new Error(`${FILE}: review.runner names no runner the SpecSheriff tools describe: ${runner}`);
  const minutes = review.minutes ?? 20;
  if (typeof minutes !== "number" || minutes <= 0)
    throw new Error(`${FILE}: review.minutes must be a number of minutes`);
  return { runner, minutes };
}
function readsAs(config, path) {
  const matches = (globs) => globs.some((glob) => matchesGlob(path, glob));
  if (matches(config.tests))
    return "tests";
  if (matches(config.code))
    return "code";
  return null;
}

export {
  cellNodes,
  specPaths,
  nodesOf,
  specificationOf,
  loadSpecification,
  readableSpecFile,
  CARRIED,
  schemaDir,
  writesGuidelines,
  extensionDelivered,
  toolsVersion,
  withTaken,
  canonical,
  writeSpecFile,
  AGENT,
  loadConfig,
  ownerSettings,
  modelFlags,
  strictDefault,
  readsAs
};
