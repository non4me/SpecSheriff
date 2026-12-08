// Computes a release's versions, as internal/release.md describes. The project and each of its parts (the guidelines,
// the tools and the plugins) get a version of their own. A part whose approved rules were added, changed or removed
// since the previous release gets a minor version bump. A part whose files changed while none of its rules did gets a
// patch version bump.
import { execFileSync, spawnSync } from "node:child_process";
import { fingerprint, isContainer, statusNow } from "../skills/tools/src/model.ts";
import { nodesOf } from "../skills/tools/src/spec-files.ts";

export const PARTS = ["guidelines", "tools", "plugin"];

/**
 * The files of each part, as path prefixes. A path that matches none of them belongs only to the project. The root
 * package-lock.json belongs to the tools: it pins the versions of the packages that the build copies into the plugins.
 */
const PART_PATHS = {
  guidelines: ["specs/_guidelines/spec.json", "specs/_guidelines/tools.json", "specs/_guidelines/extensions/", "specs/_schema/"],
  tools: ["skills/tools/", "skills/pytest-specsheriff/", "package-lock.json"],
  plugin: ["skills/claude-code/", "skills/codex/", ".claude-plugin/", ".agents/plugins/"],
};
const APPENDIX = "specs/_guidelines/tools.json";

export function partOf(path) {
  return PARTS.find((part) => PART_PATHS[part].some((start) => path === start || (start.endsWith("/") && path.startsWith(start)))) ?? null;
}

/** A file that belongs to the guidelines and contains rules: the base, the appendix of the tools, or an extension. */
const holdsRules = (path) => partOf(path) === "guidelines" && !path.startsWith("specs/_schema/");

const firstSentence = (node) => (node.text ?? "").split(/(?<=\.)\s/)[0];

/**
 * The name of a rule that has no title. A rule in a table's cell is named by the table's title followed by the text of
 * the row's first cell. Where the first column holds rules, the first sentence of the rule itself is used in place of
 * that text. Any other rule is named by its first sentence. No name contains a sid.
 */
function untitledRuleName(node, parent, cell) {
  if (!cell) return withoutSids(firstSentence(node));
  const first = parent.columns?.[0];
  const label = first && first.holds !== "node" && cell.row[first.key] ? cell.row[first.key] : firstSentence(node);
  return withoutSids(`${parent.title}: ${label}`);
}

/** Every rule in the guidelines' files, keyed by its sid: each node that is neither a section nor a header, including the nodes in the cells of a table. */
export function rulesOf(files) {
  const rules = new Map();
  for (const file of files.filter((f) => holdsRules(f.path))) {
    for (const { node, cell, parent } of nodesOf(file)) {
      if (isContainer(node.kind)) continue;
      const title = node.title ?? untitledRuleName(node, parent, cell);
      rules.set(node.sid, { sid: node.sid, title, appendix: file.path === APPENDIX, fingerprint: fingerprint(node, cell) });
    }
  }
  return rules;
}

const brief = ({ sid, title, appendix }) => ({ sid, title, appendix });

/** The rules added, changed and removed between the base commit's files and HEAD's files. A rule's wording is compared by its fingerprint. */
export function ruleChanges(base, head) {
  const was = rulesOf(base);
  const now = rulesOf(head);
  return {
    added: [...now.values()].filter((r) => !was.has(r.sid)).map(brief),
    changed: [...now.values()].filter((r) => was.has(r.sid) && was.get(r.sid).fingerprint !== r.fingerprint).map(brief),
    removed: [...was.values()].filter((r) => !now.has(r.sid)).map(brief),
  };
}

/** The sids of the rules that are not approved. */
export function drafts(files) {
  return files.filter((f) => holdsRules(f.path)).flatMap((f) => nodesOf(f)).filter(({ node }) => !isContainer(node.kind) && statusNow(node.status) !== "approved").map(({ node }) => node.sid);
}

const ORDER = [null, "patch", "minor", "major"];
const higher = (...levels) => ORDER[Math.max(...levels.map((l) => ORDER.indexOf(l)))];

export function bump(version, level) {
  const [major, minor, patch] = version.split(".").map(Number);
  if (level === "major") return `${major + 1}.0.0`;
  if (level === "minor") return `${major}.${minor + 1}.0`;
  if (level === "patch") return `${major}.${minor}.${patch + 1}`;
  return version;
}

/**
 * The version bump that each part gets. The tools contain a copy of the guidelines and the plugins contain the tools,
 * so each of these two parts gets at least the bump of the part it contains. The project gets the bump of the part
 * whose version is raised the most, and at least a patch version bump if a file that belongs to no part changed.
 */
export function levels({ rules, paths, major }) {
  const changed = (part) => paths.some((p) => partOf(p) === part);
  const anyRule = rules.added.length + rules.changed.length + rules.removed.length > 0;
  const guidelines = major ? "major" : anyRule ? "minor" : changed("guidelines") ? "patch" : null;
  const tools = higher(guidelines, changed("tools") ? "patch" : null);
  const plugin = higher(tools, changed("plugin") ? "patch" : null);
  const project = higher(plugin, paths.some((p) => partOf(p) === null) ? "patch" : null);
  return { guidelines, tools, plugin, project };
}

export function nextVersions(previous, raised) {
  return Object.fromEntries(Object.entries(previous).map(([part, version]) => [part, bump(version, raised[part])]));
}

/**
 * The first line of a commit message with its sids removed, along with the section sign before each sid and the
 * parentheses around the sids.
 */
export function withoutSids(line) {
  const sid = String.raw`§?s-[2-9a-hjkmnp-z]{15}`;
  return line
    .replace(new RegExp(String.raw`\s*\((?:\s*${sid}\s*,?)+\)`, "g"), "")
    .replace(new RegExp(String.raw`\s*${sid}`, "g"), "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * The changelog entry for a release, in the format of Keep a Changelog 1.1.0. Rules are named by their titles: those
 * of the base and of the extensions under Guidelines, those of the appendix of the tools under Tools. Each commit that
 * changed no rule is listed once, under Fixed in the section for the first part it touched, or under Other files if it
 * touched no part. The parts are checked in this order: tools, plugins, guidelines. The tools and the plugins come
 * first because a commit that changes the tools also rewrites the lists of code and tests in the guidelines' files. A
 * part's section with nothing to list is left out.
 */
export function entry({ versions, levels, rules, commits, date }) {
  const kept = commits.filter((c) => !c.subject.startsWith("Release:") && !c.changedRule);
  const home = (c) => ["tools", "plugin", "guidelines"].find((p) => c.parts.includes(p)) ?? null;
  const fixed = (part) => kept.filter((c) => home(c) === part).map((c) => withoutSids(c.subject));
  const list = (heading, items) => (items.length ? ["", `#### ${heading}`, ...items.map((i) => `- ${i}`)] : []);
  const ruleLists = (appendix) =>
    [["Added", rules.added], ["Changed", rules.changed], ["Removed", rules.removed]].flatMap(([heading, rs]) => list(heading, rs.filter((r) => r.appendix === appendix).map((r) => r.title)));
  const section = (part, name, carries, ruleLines) => {
    const body = [...(carries ? ["", carries] : []), ...ruleLines, ...list("Fixed", fixed(part))];
    return levels[part] && body.length ? ["", `### ${name} ${versions[part]}`, ...body] : [];
  };

  const baseRules = ruleLists(false);
  const appendixRules = ruleLists(true);
  const others = kept.filter((c) => home(c) === null).map((c) => `- ${withoutSids(c.subject)}`);
  return [
    `## [${versions.project}] - ${date}`,
    "",
    `Guidelines ${versions.guidelines} · Tools ${versions.tools} · Plugin ${versions.plugin}`,
    ...section("guidelines", "Guidelines", null, baseRules.length || !appendixRules.length ? baseRules : ["", "Rules of the appendix of the tools changed; they are listed under Tools."]),
    ...section("tools", "Tools", levels.guidelines ? `Carries Guidelines ${versions.guidelines}.` : null, appendixRules),
    ...section("plugin", "Plugin", levels.tools ? `Carries Tools ${versions.tools}.` : null, []),
    ...(others.length ? ["", "### Other files", "", ...others] : []),
  ].join("\n") + "\n";
}

const CHANGELOG_HEAD =
  "# Changelog\n\nThe versions of the project and of each of its parts follow [Semantic Versioning 2.0.0](https://semver.org/spec/v2.0.0.html), and this file follows [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/).\n\n";
const CHANGELOG_TAIL = "The releases before 1.0.0 are the tags v0.1.0 to v0.9.0 and have no entries in this file.\n";

/**
 * The full text of CHANGELOG.md with a new entry above the newest one. If there is no changelog yet, the file is
 * created. In a changelog with no entries, the new entry goes above the line about the releases before 1.0.0, or at the
 * end if that line is missing.
 */
export function withEntry(changelog, newEntry) {
  if (!changelog) return `${CHANGELOG_HEAD}${newEntry}\n${CHANGELOG_TAIL}`;
  const newest = changelog.search(/^## \[/m);
  const at = newest >= 0 ? newest : changelog.indexOf(CHANGELOG_TAIL);
  if (at < 0) return `${changelog.replace(/\n*$/, "\n\n")}${newEntry}`;
  return `${changelog.slice(0, at)}${newEntry}\n${changelog.slice(at)}`;
}

/** The schema files that define the structure of a file of the specification and of a file of its archive. */
const SECTION_FILE = "specs/_schema/section-file.schema.json";
const ARCHIVE_FILE = "specs/_schema/archive-file.schema.json";
const definesStructure = (path) => path.startsWith("specs/_schema/") && path.endsWith(".json") && !["specs/_schema/config.schema.json", "specs/_schema/extension.schema.json"].includes(path);

/** Keywords that annotate a schema without constraining a file, and keywords whose value is not a schema but either a map from names to schemas or a literal value. */
const ANNOTATIONS = new Set(["$comment", "title", "description", "examples"]);
const NAMED = new Set(["properties", "patternProperties", "$defs", "definitions", "dependentSchemas"]);
const VALUES = new Set(["const", "enum", "default"]);

/** A schema without its annotations, with the keys of every object sorted, so that two schemas compare equal where they define the same structure. */
export function structureOf(schema) {
  if (Array.isArray(schema)) return schema.map(structureOf);
  if (!schema || typeof schema !== "object") return schema;
  const out = {};
  for (const key of Object.keys(schema).sort()) {
    if (ANNOTATIONS.has(key)) continue;
    const value = schema[key];
    if (VALUES.has(key)) out[key] = value;
    else if (NAMED.has(key) && value && typeof value === "object" && !Array.isArray(value)) out[key] = Object.fromEntries(Object.keys(value).sort().map((name) => [name, structureOf(value[name])]));
    else out[key] = structureOf(value);
  }
  return out;
}

const versionOf = (files) => files.get(SECTION_FILE)?.properties?.schemaVersion?.const;

/**
 * Whether a release would change the structure of a file without raising the version of that structure (s-w4dgedsxjrq9fdh).
 * `was` and `now` map each path under specs/_schema/ to the schema at the previous release and at HEAD, respectively. The
 * result names the schema files that define a structure that has changed while the version has stayed the same, and is null
 * where no version needs to be raised. Where the version that the archive's schema declares differs from the version that the
 * schema of a file of the specification declares, the result names the archive's schema alone.
 */
export function unraisedStructure(was, now) {
  const paths = [...new Set([...was.keys(), ...now.keys()])].filter(definesStructure).sort();
  const changed = paths.filter((p) => JSON.stringify(structureOf(was.get(p) ?? null)) !== JSON.stringify(structureOf(now.get(p) ?? null)));
  const before = versionOf(was);
  const after = versionOf(now);
  const archive = now.get(ARCHIVE_FILE)?.properties?.schemaVersion?.const;
  if (archive !== undefined && archive !== after) return { changed: [ARCHIVE_FILE], version: after, archive };
  if (!changed.length || after > before) return null;
  return { changed, version: after };
}

const RELEASE_TAG = /^v(\d+)\.(\d+)\.(\d+)$/;
const byVersion = (a, b) => {
  const [x, y] = [a, b].map((t) => t.match(RELEASE_TAG).slice(1).map(Number));
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
};
const isEmpty = (c) => c.added.length + c.changed.length + c.removed.length === 0;

/**
 * What changed since the previous release, read from the git repository at `root`. The previous release is the tag
 * `v<major>.<minor>.<patch>` with the highest version. The base commit compared with HEAD is the first parent of the
 * commit that this tag points to. That parent is the commit `Release: <version>` on main. The versions in the base
 * commit are those that the previous release wrote. A version field that the base commit lacks is read as the version
 * in the tag's name.
 */
export function since(root) {
  // With core.quotePath=false, git prints a path with non-ASCII characters unchanged, without quotation marks.
  const git = (...args) => execFileSync("git", ["-c", "core.quotePath=false", ...args], { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 }).trim();
  const tags = git("tag", "--list", "v*").split("\n").filter((t) => RELEASE_TAG.test(t)).sort(byVersion);
  if (!tags.length) throw new Error("the repository has no release tag v<major>.<minor>.<patch>");
  const tag = tags.at(-1);
  const base = git("rev-parse", `${tag}^1`);
  // A release is made from main, so the history of main contains the commit `Release: <version>` of the newest release.
  if (spawnSync("git", ["merge-base", "--is-ancestor", base, "HEAD"], { cwd: root }).status !== 0) {
    throw new Error(`the newest release tag, ${tag}, is not on main: the history of main does not contain its commit "Release: ${tag.slice(1)}". If ${tag} was made by mistake, delete it with git tag -d ${tag}.`);
  }
  // A commit `Release: <version>` whose release was never tagged is left behind by a release that stopped partway.
  const last = git("log", "-1", "--format=%s");
  if (last.startsWith("Release:") && git("rev-parse", "HEAD") !== base) {
    throw new Error(`the last commit, ${last}, is left behind by a release that stopped before it made its tag. Undo the commit with git reset --hard HEAD^, then run the release again.`);
  }
  const json = (rev, path) => {
    const listed = git("ls-tree", "--name-only", rev, "--", path);
    return listed ? JSON.parse(git("show", `${rev}:${path}`)) : null;
  };
  const guidelinesAt = (rev) =>
    git("ls-tree", "-r", "--name-only", rev, "--", "specs/_guidelines").split("\n").filter((p) => holdsRules(p)).map((path) => ({ path, data: json(rev, path) }));
  // A moved file counts as a change at its old path and at its new one, so that the version of a part that lost a
  // file is raised.
  const changedPaths = (from, to) => git("diff", "--name-only", "--no-renames", from, to).split("\n").filter(Boolean);

  const tagged = tag.slice(1);
  const project = json(base, "package.json") ?? {};
  const previous = {
    project: project.version ?? tagged,
    guidelines: project.guidelinesVersion ?? tagged,
    tools: json(base, "skills/tools/package.json")?.version ?? tagged,
    plugin: json(base, "skills/claude-code/.claude-plugin/plugin.json")?.version ?? tagged,
  };
  const head = guidelinesAt("HEAD");
  // A merge commit is left out of the changelog, and the commits that it brings in are listed there.
  const commits = git("log", "--reverse", "--no-merges", "--format=%H%x09%s", `${base}..HEAD`).split("\n").filter(Boolean).map((line) => {
    const [sha, ...subject] = line.split("\t");
    const files = changedPaths(`${sha}^`, sha);
    const changedRule = files.some(holdsRules) && !isEmpty(ruleChanges(guidelinesAt(`${sha}^`), guidelinesAt(sha)));
    return { subject: subject.join("\t"), parts: PARTS.filter((part) => files.some((f) => partOf(f) === part)), changedRule };
  });
  const schemasAt = (rev) => new Map(git("ls-tree", "-r", "--name-only", rev, "--", "specs/_schema").split("\n").filter(definesStructure).map((path) => [path, json(rev, path)]));
  const structure = unraisedStructure(schemasAt(base), schemasAt("HEAD"));
  return { tag, base, previous, rules: ruleChanges(guidelinesAt(base), head), paths: changedPaths(base, "HEAD"), commits, drafts: drafts(head), structure };
}
