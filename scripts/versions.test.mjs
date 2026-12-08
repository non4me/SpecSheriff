// Unit tests of scripts/versions.mjs. They check which part a path belongs to and which rules changed between two
// releases. They also check how the version of each part and of the project is raised, and what the changelog entry
// contains.
import { test } from "node:test";
import assert from "node:assert/strict";
import { bump, drafts, entry, levels, nextVersions, partOf, ruleChanges, structureOf, unraisedStructure, withEntry, withoutSids } from "./versions.mjs";

/** A sid built by repeating one character of the sid alphabet, so that this file contains no literal sid. */
const sid = (c) => `s-${c.repeat(15)}`;
const rule = (c, title, text = `${title}.`, extra = {}) => ({ sid: sid(c), location: "", kind: "TextRule", title, status: "approved", text, refs: [], ...extra });
const section = (c, title, children, text = "") => ({ sid: sid(c), location: "", kind: "section", title, status: "approved", text, refs: [], children });
const file = (path, nodes) => ({ path, data: { schemaVersion: 1, scope: "", section: "", nodes } });
const spec = (...nodes) => file("specs/_guidelines/spec.json", nodes);
const appendix = (...nodes) => file("specs/_guidelines/tools.json", nodes);
const table = (c, cellNode) => ({
  sid: sid(c), location: "", kind: "TableRule", title: "A table", status: "approved", text: "A table.", refs: [],
  columns: [{ key: "name", heading: "Name", holds: "text" }, { key: "rule", heading: "Rule", holds: "node" }],
  groups: [{ heading: null, rows: [{ cells: { name: { text: "one" }, rule: { node: cellNode } } }] }],
});
const NONE = { added: [], changed: [], removed: [] };
const titles = (rules) => rules.map((r) => [r.title, r.appendix]);

test("partOf names the part a path belongs to, or null for a path under no part", () => {
  for (const p of ["specs/_guidelines/spec.json", "specs/_guidelines/tools.json", "specs/_guidelines/extensions/views.json", "specs/_schema/node.schema.json"]) assert.equal(partOf(p), "guidelines", p);
  for (const p of ["skills/tools/src/cli.ts", "skills/pytest-specsheriff/pyproject.toml", "package-lock.json"]) assert.equal(partOf(p), "tools", p);
  for (const p of ["skills/codex/README.md", "skills/claude-code/hooks/guard.sh", ".claude-plugin/marketplace.json", ".agents/plugins/marketplace.json"]) assert.equal(partOf(p), "plugin", p);
  for (const p of ["specs/_guidelines/project.json", "specs/_archive/x.json", "docs/README.md", "README.md", "scripts/release.mjs"]) assert.equal(partOf(p), null, p);
});

test("ruleChanges finds a rule added, one changed and one removed, with the titles and the appendix flag", () => {
  const base = [spec(section("2", "Part", [rule("3", "Kept"), rule("4", "Edited"), rule("5", "Dropped")])), appendix()];
  const head = [spec(section("2", "Part", [rule("3", "Kept"), rule("4", "Edited now", "Edited now, with more.")])), appendix(rule("6", "New in the appendix"))];
  const c = ruleChanges(base, head);
  assert.deepEqual(titles(c.added), [["New in the appendix", true]]);
  assert.deepEqual(titles(c.changed), [["Edited now", false]]);
  assert.deepEqual(titles(c.removed), [["Dropped", false]]);
});

test("a moved node is no change", () => {
  assert.deepEqual(ruleChanges([spec(rule("3", "Moves")), appendix()], [spec(), appendix(rule("3", "Moves"))]), NONE);
});

test("a cell node is a rule", () => {
  const c = ruleChanges([spec(table("2", rule("3", "In a cell", "Holds.")))], [spec(table("2", rule("3", "In a cell", "Holds otherwise.")))]);
  assert.deepEqual(titles(c.changed), [["In a cell", false]]);
});

test("a section is no rule", () => {
  const c = ruleChanges([spec(section("2", "Part", [rule("3", "Kept")], "What the part is for."))], [spec(section("2", "Part", [rule("3", "Kept")], "What the part is for, said again."))]);
  assert.deepEqual(c, NONE);
  assert.equal(levels({ rules: c, paths: ["specs/_guidelines/spec.json"], major: false }).guidelines, "patch");
});

test("links and metadata are no change", () => {
  const c = ruleChanges([spec(rule("3", "Linked"))], [spec(rule("3", "Linked", "Linked.", { refs: [{ type: "cites", to: sid("4") }], meta: { todos: ["later"] } }))]);
  assert.deepEqual(c, NONE);
});

test("drafts names a draft rule and not a draft section", () => {
  const files = [spec(section("2", "Part", [rule("3", "Done"), rule("4", "Not yet", "Not yet.", { status: "draft" })]), { ...section("5", "Empty", []), status: "draft" })];
  assert.deepEqual(drafts(files), [sid("4")]);
});

test("bump raises one number and resets the lower ones", () => {
  assert.equal(bump("0.9.0", "major"), "1.0.0");
  assert.equal(bump("1.2.3", "minor"), "1.3.0");
  assert.equal(bump("1.2.3", "patch"), "1.2.4");
  assert.equal(bump("1.2.3", null), "1.2.3");
});

test("a changed rule of the base gives every part and the project a minor version", () => {
  const rules = { ...NONE, changed: [{ sid: sid("3"), title: "R", appendix: false }] };
  assert.deepEqual(levels({ rules, paths: ["specs/_guidelines/spec.json"], major: false }), { guidelines: "minor", tools: "minor", plugin: "minor", project: "minor" });
});

test("a file that belongs to the tools gives the tools, the plugin and the project a patch", () => {
  assert.deepEqual(levels({ rules: NONE, paths: ["skills/tools/src/x.ts"], major: false }), { guidelines: null, tools: "patch", plugin: "patch", project: "patch" });
});

test("a file that belongs to the plugin gives the plugin and the project a patch", () => {
  assert.deepEqual(levels({ rules: NONE, paths: ["skills/codex/README.md"], major: false }), { guidelines: null, tools: null, plugin: "patch", project: "patch" });
});

test("a file under no part gives only the project a patch", () => {
  assert.deepEqual(levels({ rules: NONE, paths: ["docs/README.md"], major: false }), { guidelines: null, tools: null, plugin: null, project: "patch" });
});

test("a changed rule of the appendix gives every part a minor version, whatever else changed", () => {
  const rules = { ...NONE, added: [{ sid: sid("3"), title: "R", appendix: true }] };
  assert.deepEqual(levels({ rules, paths: ["specs/_guidelines/tools.json", "skills/codex/x"], major: false }), { guidelines: "minor", tools: "minor", plugin: "minor", project: "minor" });
});

test("--major gives every part and the project a major version", () => {
  assert.deepEqual(levels({ rules: NONE, paths: ["docs/README.md"], major: true }), { guidelines: "major", tools: "major", plugin: "major", project: "major" });
});

test("nextVersions raises each version by its own level", () => {
  const all = (v) => ({ project: v, guidelines: v, tools: v, plugin: v });
  assert.deepEqual(nextVersions(all("0.9.0"), { project: "major", guidelines: "major", tools: "major", plugin: "major" }), all("1.0.0"));
  assert.deepEqual(nextVersions(all("1.2.3"), { project: "patch", guidelines: null, tools: null, plugin: "patch" }), { project: "1.2.4", guidelines: "1.2.3", tools: "1.2.3", plugin: "1.2.4" });
});

const all = (v) => ({ project: v, guidelines: v, tools: v, plugin: v });
const MINOR = { project: "minor", guidelines: "minor", tools: "minor", plugin: "minor" };
const commit = (subject, parts, changedRule = false) => ({ subject, parts, changedRule });
const SID_FORM = /s-[2-9a-hjkmnp-z]{15}/;

test("withoutSids cuts a sid in parentheses from a first line", () => {
  assert.equal(withoutSids(`Guard: a path is read (${sid("2")})`), "Guard: a path is read");
});

test("withoutSids cuts a sid after a section sign and a bare sid", () => {
  assert.equal(withoutSids(`Docs: cite §${sid("2")} and ${sid("3")} now`), "Docs: cite and now");
});

test("withoutSids cuts parentheses that contain only sids", () => {
  assert.equal(withoutSids(`Rules (${sid("2")}, ${sid("3")}) moved`), "Rules moved");
});

test("entry writes the design's example entry", () => {
  const rules = {
    added: [{ sid: sid("2"), title: "The archive", appendix: false }],
    changed: [
      { sid: sid("3"), title: "How a project uses the SpecSheriff guidelines and their extensions", appendix: false },
      { sid: sid("4"), title: "A git hook runs the SpecSheriff tools that a plugin keeps on the machine", appendix: true },
    ],
    removed: [],
  };
  const commits = [
    commit("SpecSheriff guidelines: the archive", ["guidelines"], true),
    commit(`Guard: a path in the file system's letter case is read on Windows and macOS (${sid("5")})`, ["tools"]),
    commit("Guides: phrases in the plugin guides that read two ways are rewritten", ["plugin"]),
    commit("README: the Status section names no release number", []),
    commit("Release: 1.0.0", ["tools", "plugin"]),
  ];
  assert.equal(entry({ versions: all("1.1.0"), levels: MINOR, rules, commits, date: "2026-12-20" }), `## [1.1.0] - 2026-12-20

Guidelines 1.1.0 · Tools 1.1.0 · Plugin 1.1.0

### Guidelines 1.1.0

#### Added
- The archive

#### Changed
- How a project uses the SpecSheriff guidelines and their extensions

### Tools 1.1.0

Carries Guidelines 1.1.0.

#### Changed
- A git hook runs the SpecSheriff tools that a plugin keeps on the machine

#### Fixed
- Guard: a path in the file system's letter case is read on Windows and macOS

### Plugin 1.1.0

Carries Tools 1.1.0.

#### Fixed
- Guides: phrases in the plugin guides that read two ways are rewritten

### Other files

- README: the Status section names no release number
`);
});

test("entry says under Guidelines that only rules of the appendix changed", () => {
  const rules = { added: [], changed: [{ sid: sid("4"), title: "An appendix rule", appendix: true }], removed: [] };
  const text = entry({ versions: all("1.1.0"), levels: MINOR, rules, commits: [], date: "2026-12-20" });
  assert.ok(text.includes("### Guidelines 1.1.0\n\nRules of the appendix of the tools changed; they are listed under Tools.\n"));
});

test("entry leaves out a part that did not rise", () => {
  const versions = { project: "1.0.1", guidelines: "1.0.0", tools: "1.0.0", plugin: "1.0.1" };
  const text = entry({ versions, levels: { project: "patch", guidelines: null, tools: null, plugin: "patch" }, rules: NONE, commits: [commit("Guides: a fix", ["plugin"])], date: "2026-12-20" });
  assert.ok(!text.includes("### Guidelines") && !text.includes("### Tools") && !text.includes("Carries"));
  assert.ok(text.includes("### Plugin 1.0.1\n\n#### Fixed\n- Guides: a fix\n"));
});

test("entry lists a commit once, under the first part it touched", () => {
  const text = entry({ versions: all("1.0.1"), levels: { project: "patch", guidelines: null, tools: "patch", plugin: "patch" }, rules: NONE, commits: [commit("Tools and guides: one change", ["tools", "plugin"])], date: "2026-12-20" });
  assert.equal(text.split("Tools and guides: one change").length - 1, 1);
  assert.ok(text.includes("### Tools 1.0.1\n\n#### Fixed\n- Tools and guides: one change\n"));
});

test("withEntry starts the changelog and puts a newer entry above an older one", () => {
  const first = withEntry(null, "## [1.0.0] - 2026-12-10\n\nFirst.\n");
  assert.equal(first, `# Changelog

The versions of the project and of each of its parts follow [Semantic Versioning 2.0.0](https://semver.org/spec/v2.0.0.html), and this file follows [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/).

## [1.0.0] - 2026-12-10

First.

The releases before 1.0.0 are the tags v0.1.0 to v0.9.0 and have no entries in this file.
`);
  const second = withEntry(first, "## [1.0.1] - 2026-12-11\n\nSecond.\n");
  assert.ok(second.indexOf("## [1.0.1]") < second.indexOf("## [1.0.0]"));
  assert.ok(second.endsWith("have no entries in this file.\n"));
});

test("no entry contains a sid", () => {
  const rules = { added: [{ sid: sid("2"), title: "Added", appendix: false }], changed: [], removed: [{ sid: sid("3"), title: "Removed", appendix: true }] };
  const commits = [commit(`Guard: fixed (${sid("4")})`, ["tools"]), commit(`Docs: §${sid("5")} cited`, [])];
  assert.doesNotMatch(entry({ versions: all("1.1.0"), levels: MINOR, rules, commits, date: "2026-12-20" }), SID_FORM);
});

test("a rule in a table cell, which has no title, is named by its table and the first cell of its row", () => {
  const untitled = { ...rule("3", "", "Holds."), title: undefined };
  const c = ruleChanges([spec(table("2", untitled))], [spec(table("2", { ...untitled, text: "Holds otherwise." }))]);
  assert.deepEqual(titles(c.changed), [["A table: one", false]]);
});

test("a rule in a table whose first column holds rules is named by its table and its first sentence, with no sid", () => {
  const checks = (text) => ({
    sid: sid("2"), location: "", kind: "TableRule", title: "The table of checks", status: "approved", text: "Checks.", refs: [],
    columns: [{ key: "checked", heading: "What is checked", holds: "node" }, { key: "cost", heading: "Cost", holds: "text" }],
    groups: [{ heading: null, rows: [{ cells: { checked: { node: { ...rule("3", "", text), title: undefined } }, cost: { text: "refused" } } }] }],
  });
  const c = ruleChanges([spec(checks(`Every domain has one header (§${sid("4")}). Its sid is kept.`))], [spec(checks(`Every domain has one header (§${sid("4")}). Its sid is never reused.`))]);
  assert.deepEqual(titles(c.changed), [["The table of checks: Every domain has one header.", false]]);
});

test("entry lists a commit that touched the guidelines' files and the tools or the plugins under the tools or the plugins", () => {
  const commits = [commit("Tools: a fix", ["guidelines", "tools"]), commit("Guides: a fix", ["guidelines", "plugin"]), commit("Guidelines: a section reworded", ["guidelines"])];
  const text = entry({ versions: all("1.0.1"), levels: { project: "patch", guidelines: "patch", tools: "patch", plugin: "patch" }, rules: NONE, commits, date: "2026-12-20" });
  assert.ok(text.includes("### Guidelines 1.0.1\n\n#### Fixed\n- Guidelines: a section reworded\n"));
  assert.ok(text.includes("### Tools 1.0.1\n\nCarries Guidelines 1.0.1.\n\n#### Fixed\n- Tools: a fix\n"));
  assert.ok(text.includes("### Plugin 1.0.1\n\nCarries Tools 1.0.1.\n\n#### Fixed\n- Guides: a fix\n"));
});

test("entry leaves out the section of a part that rose with nothing to list", () => {
  const text = entry({ versions: all("1.0.0"), levels: { project: "major", guidelines: "major", tools: "major", plugin: "major" }, rules: NONE, commits: [commit("Docs: a fix", [])], date: "2026-12-20" });
  assert.ok(!text.includes("### Guidelines"));
  assert.ok(text.includes("### Tools 1.0.0\n\nCarries Guidelines 1.0.0.\n"));
});

test("withEntry puts the entry at the end of a changelog that has neither an entry nor the closing line", () => {
  assert.equal(withEntry("# Changelog\n\nNotes kept by hand.\n", "## [1.0.1] - 2026-12-11\n\nSecond.\n"), "# Changelog\n\nNotes kept by hand.\n\n## [1.0.1] - 2026-12-11\n\nSecond.\n");
});

test("a rule with no title outside a table is named by its first sentence, with no sid", () => {
  const untitled = (text) => ({ ...rule("3", "", text), title: undefined });
  const c = ruleChanges([spec(untitled(`A rule (§${sid("4")}) holds. It holds now.`))], [spec(untitled(`A rule (§${sid("4")}) holds. It holds always.`))]);
  assert.deepEqual(titles(c.changed), [["A rule holds.", false]]);
});

/** The schemas of a release: those of a file of the specification and of a file of the archive, each with a given `schemaVersion`, and the schema of a node. */
const schemas = (version, node = { type: "object", required: ["sid"] }, archive = version) =>
  new Map([
    ["specs/_schema/section-file.schema.json", { $comment: "A file.", properties: { schemaVersion: { $comment: "The version.", const: version } } }],
    ["specs/_schema/archive-file.schema.json", { properties: { schemaVersion: { const: archive } } }],
    ["specs/_schema/node.schema.json", node],
    ["specs/_schema/config.schema.json", { type: "object" }],
  ]);

test("unraisedStructure names a schema whose structure changed while the version of the structure stayed the same", () => {
  const found = unraisedStructure(schemas(1), schemas(1, { type: "object", required: ["sid", "kind"] }));
  assert.deepEqual(found, { changed: ["specs/_schema/node.schema.json"], version: 1 });
});

test("unraisedStructure finds nothing to raise where the version of the structure was raised with the change", () => {
  assert.equal(unraisedStructure(schemas(1), schemas(2, { type: "object", required: ["sid", "kind"] })), null);
});

test("unraisedStructure leaves out a change to the annotations of a schema, to the order of its keys and to the schema of the settings", () => {
  const now = schemas(1, { required: ["sid"], type: "object", description: "A node." });
  now.set("specs/_schema/config.schema.json", { type: "object", required: ["code"] });
  now.get("specs/_schema/section-file.schema.json").$comment = "A file of the specification.";
  assert.equal(unraisedStructure(schemas(1), now), null);
});

test("unraisedStructure keeps a property that a schema names title or description", () => {
  const was = schemas(1, { type: "object", properties: { title: { type: "string" } } });
  const now = schemas(1, { type: "object", properties: { title: { type: "string" }, description: { type: "string" } } });
  assert.deepEqual(unraisedStructure(was, now), { changed: ["specs/_schema/node.schema.json"], version: 1 });
  assert.deepEqual(structureOf({ properties: { title: { type: "string", title: "A title." } } }), { properties: { title: { type: "string" } } });
});

test("unraisedStructure names the archive's schema where it states a version of the structure other than the one that the schema of a file of the specification states", () => {
  assert.deepEqual(unraisedStructure(schemas(1), schemas(2, undefined, 1)), { changed: ["specs/_schema/archive-file.schema.json"], version: 2, archive: 1 });
});
