// Computes a release's versions, as internal/release.md describes. The project and each of its parts (the guidelines,
// the tools and the plugin) get a version of their own. A part whose approved rules changed since the previous release
// gets a minor version. A part whose files changed while none of its rules did gets a patch version.
import { fingerprint, isContainer, statusNow } from "../skills/tools/src/model.ts";
import { nodesOf } from "../skills/tools/src/spec-files.ts";

export const PARTS = ["guidelines", "tools", "plugin"];

/** The files of each part, by the start of their paths; a path under none of them belongs to the project only. */
const PART_PATHS = {
  guidelines: ["specs/_guidelines/spec.json", "specs/_guidelines/tools.json", "specs/_guidelines/extensions/", "specs/_schema/"],
  tools: ["skills/tools/", "skills/pytest-specsheriff/"],
  plugin: ["skills/claude-code/", "skills/codex/", ".claude-plugin/", ".agents/plugins/"],
};
const APPENDIX = "specs/_guidelines/tools.json";

export function partOf(path) {
  return PARTS.find((part) => PART_PATHS[part].some((start) => path === start || (start.endsWith("/") && path.startsWith(start)))) ?? null;
}

/** A file of the guidelines that contains rules: the base, the appendix of the tools, or an extension. */
const holdsRules = (path) => partOf(path) === "guidelines" && !path.startsWith("specs/_schema/");

/** Every rule in the guidelines' files, by its sid: each node that is neither a section nor a header, including the nodes in the cells of a table. */
export function rulesOf(files) {
  const rules = new Map();
  for (const file of files.filter((f) => holdsRules(f.path))) {
    for (const { node, cell } of nodesOf(file)) {
      if (isContainer(node.kind)) continue;
      rules.set(node.sid, { sid: node.sid, title: node.title, appendix: file.path === APPENDIX, fingerprint: fingerprint(node, cell) });
    }
  }
  return rules;
}

const brief = ({ sid, title, appendix }) => ({ sid, title, appendix });

/** The rules added, changed and removed between the base's files and HEAD's, a rule's wording compared by its fingerprint. */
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
 * How far each version rises. The tools carry the guidelines and the plugin carries the tools, so each rises at least as far
 * as what it carries. The project rises as far as its highest part, or by a patch where only files under no part changed.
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
