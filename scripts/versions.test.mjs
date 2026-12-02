// Unit tests of scripts/versions.mjs. They check which part a path belongs to and which rules changed between two
// releases. They also check how the version of each part and of the project rises.
import { test } from "node:test";
import assert from "node:assert/strict";
import { bump, drafts, levels, nextVersions, partOf, ruleChanges } from "./versions.mjs";

/** A sid built from one character of the sid alphabet, so that this file contains no literal sid. */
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
  for (const p of ["skills/tools/src/cli.ts", "skills/pytest-specsheriff/pyproject.toml"]) assert.equal(partOf(p), "tools", p);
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

test("a file of the tools gives the tools, the plugin and the project a patch", () => {
  assert.deepEqual(levels({ rules: NONE, paths: ["skills/tools/src/x.ts"], major: false }), { guidelines: null, tools: "patch", plugin: "patch", project: "patch" });
});

test("a file of the plugin gives the plugin and the project a patch", () => {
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
