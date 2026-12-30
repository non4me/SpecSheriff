import { test } from "node:test";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { approve } from "../../src/approvals.ts";
import { approvedWordings } from "../../src/approved-wording.ts";
import { binding } from "../../src/binding.ts";
import { loadConfig } from "../../src/config.ts";
import { runGenerators } from "../../src/generators.ts";
import { CODE_BINDING_RULE, FIXTURES_RULE, fixtureGlobs, LEVELS_RULE, levelsOf, noCommentGlobs, ORDER_RULE, ownersOf, rewritingTools, TESTS_PASS_RULE, type Wordings } from "../../src/model.ts";
import { reindex } from "../../src/reindex.ts";
import { loadSpecification, type Specification, type SpecNode } from "../../src/spec-files.ts";
import { validate } from "../../src/validate.ts";
import { viewModel } from "../../src/view.ts";
import { approveSpecification, git, OWN_GENERATORS } from "../code-project.ts";
import { ALL_EXTENSIONS, BASE, file, node, OWNER, repo, sid } from "../fixture.ts";

const OWN = "specs/_guidelines/project.json";
const OWN_CHECKS = "s-2fau85dfyyeq66m";
const OWN_KINDS = "s-vsh384ybt4w25a2";

/** A rule that refines the given rule and lists the given members. Where the members are objects, the tools read the property `name` of each. */
const listing = (name: string, to: string, members: unknown[]) =>
  node(name, { refs: [{ type: "refines", to }], list: { of: "the values", ...(typeof members[0] === "object" ? { property: "name" } : {}), members } });

const commit = (root: string) => (git(root, "add", "-A"), git(root, "commit", "-qm", "A commit"), git(root, "rev-parse", "HEAD").stdout.trim());

/** A git repository whose own guidelines contain the given nodes. The rules with the given names are approved, and everything is committed. */
function project(nodes: SpecNode[], approved: string[], files: Record<string, unknown> = {}): string {
  const root = repo({
    "specs/_guidelines/spec.json": BASE,
    [OWN]: file("_guidelines", "project", node("project", { kind: "section", owners: [OWNER], text: "Ours.", children: nodes })),
    "specs/contracts/c.json": file("contracts", "c", node("accounts", { kind: "section", text: "Accounts.", children: [node("open")] })),
    ...files,
  });
  git(root, "init", "-q");
  git(root, "config", "user.email", OWNER);
  git(root, "config", "user.name", "Owner");
  reindex(root);
  if (approved.length) approve(root, approved.map(sid), { me: OWNER });
  reindex(root);
  commit(root);
  return root;
}

/** Changes the members that a rule directly under the top node of the project's own guidelines lists. The rule becomes a draft. */
function setMembers(root: string, name: string, members: unknown[]): void {
  const data = JSON.parse(readFileSync(join(root, OWN), "utf8"));
  const rule = data.nodes[0].children.find((n: SpecNode) => n.sid === sid(name));
  Object.assign(rule, { status: "draft", list: { ...rule.list, members } });
  writeFileSync(join(root, OWN), JSON.stringify(data, null, 2) + "\n");
  reindex(root);
}

test("@spec s-t9j29hppag2nren reads as the specification's owners those whom the top node of project.json names", () => {
  const inner = node("inner", { kind: "section", owners: ["other@example.org"], text: "Inside.", children: [node("inner rule")] });
  assert.deepEqual(ownersOf(loadSpecification(project([inner], [])), sid("open")), [OWNER]);
});

test("@spec s-t9j29hppag2nren reads the lists of every rule of project.json that refines the rule on the levels of the domains, on test fixtures, on the project's own tools that rewrite files or on the files whose format allows no comments, in the order in which those rules appear, each list in the rule's last approved wording", () => {
  const readers: Array<[string, (spec: Specification, wordings: Wordings) => string[]]> = [
    [LEVELS_RULE, levelsOf],
    [FIXTURES_RULE, fixtureGlobs],
    [ORDER_RULE, (spec, wordings) => rewritingTools(spec, wordings, "pre-commit")],
    [CODE_BINDING_RULE, noCommentGlobs],
  ];
  const member = (i: number, name: string) => `pre-commit.d/${i}-${name}`;
  const read = (root: string) => {
    const spec = loadSpecification(root);
    return readers.map(([, values]) => values(spec, approvedWordings(root, spec)));
  };
  const each = (make: (to: string, i: number) => SpecNode) => readers.map(([to], i) => make(to, i));
  const root = project(
    [
      ...each((to, i) => listing(`first ${i}`, to, [member(i, "z"), member(i, "y")])),
      node("later rules", { kind: "section", text: "Later.", children: each((to, i) => listing(`second ${i}`, to, [member(i, "a")])) }),
      ...each((to, i) => listing(`never approved ${i}`, to, [member(i, "never")])),
    ],
    readers.flatMap((_, i) => [`first ${i}`, `second ${i}`, `outside ${i}`]),
    { "specs/contracts/c.json": file("contracts", "c", node("accounts", { kind: "section", text: "Accounts.", children: each((to, i) => listing(`outside ${i}`, to, [member(i, "outside")])) })) },
  );
  const expected = readers.map((_, i) => [member(i, "z"), member(i, "y"), member(i, "a")]);
  assert.deepEqual(read(root), expected);
  readers.forEach((_, i) => setMembers(root, `first ${i}`, [member(i, "draft")]));
  assert.deepEqual(read(root), expected);
  assert.deepEqual(read(project([], [])), readers.map(() => []));
});

test("@spec s-t9j29hppag2nren reads the levels of the domains only where the project has chosen the Domains extension", () => {
  const header = (name: string, level: string) => ({ [`specs/${name}/00-${name}.json`]: file(name, `00-${name}`, node(name, { kind: "header", level, sections: [] })) });
  const root = project([listing("levels", LEVELS_RULE, ["core"])], ["levels"], { ...header("bank", "core"), ...header("shop", "unlisted") });
  const read = () => ({
    refused: validate(root).flatMap((f) => f.message.match(/^level "(.+)" is not listed/)?.[1] ?? []),
    rows: viewModel(root).diagram?.rows.map((r) => r.label),
  });
  assert.deepEqual(read(), { refused: ["unlisted"], rows: ["1 core", "No level"] });
  writeFileSync(join(root, "sheriff.config.json"), JSON.stringify({ code: [], tests: [], extensions: ALL_EXTENSIONS.filter(({ name }) => name !== "domains") }));
  assert.deepEqual(read(), { refused: [], rows: undefined });
});

test("@spec s-t9j29hppag2nren reads the project's own kinds of node in the lists of every approved rule of project.json that refines the rule on such kinds", async () => {
  const kinds = { "specs/_schema/project.schema.json": { kinds: { job: { needsCode: true, schema: {} }, note: { needsCode: false, schema: {} } } } };
  const rules = [listing("jobs", OWN_KINDS, [{ name: "job", needsCode: true }]), listing("notes", OWN_KINDS, [{ name: "note", needsCode: false }])];
  const unlisted = async (approved: string[]) =>
    (await binding(project(rules, approved, kinds))).flatMap((f) => f.message.match(/^the kind (\w+), .* is listed by no rule/)?.[1] ?? []);
  assert.deepEqual(await unlisted(["jobs", "notes"]), []);
  assert.deepEqual(await unlisted(["jobs"]), ["note"]);
});

test("@spec s-t9j29hppag2nren reads each of the project's own checks in the last approved list of the rule that sheriff.config.json names for the check", () => {
  const check = (rule: string, name: string) => ({ rule: sid(rule), name, command: "node check.mjs", code: ["check.mjs"], tests: [] });
  const root = project([listing("checks", OWN_CHECKS, ["spelling"]), listing("other checks", OWN_CHECKS, ["links"]), listing("draft checks", OWN_CHECKS, ["dates"])], ["checks", "other checks"], {
    "sheriff.config.json": { code: [], tests: [], checks: [check("checks", "spelling"), check("checks", "links"), check("draft checks", "dates")] },
    "check.mjs": 'console.log("the check ran");\nprocess.exit(1);\n',
  });
  const found = () => validate(root).filter((f) => f.where.startsWith("check ")).map((f) => `${f.where}: ${f.message}`);
  const unlisted = (rule: string, name: string) => `check "${name}": the last approved wording of the rule ${sid(rule)} does not list the check`;
  const expected = ['check "spelling": the check ran', unlisted("checks", "links"), unlisted("draft checks", "dates")];
  assert.deepEqual(found(), expected);
  setMembers(root, "checks", ["links"]);
  assert.deepEqual(found(), expected);
});

test("@spec s-t9j29hppag2nren reads each of the project's own generators in the list of the rule that sheriff.config.json names for the generator", () => {
  const generator = (rule: string, name: string) => ({ rule: sid(rule), name, command: "node gen.mjs", code: ["gen.mjs"], tests: [] });
  const root = project([listing("generators", OWN_GENERATORS, [{ name: "titles" }]), listing("draft generators", OWN_GENERATORS, [{ name: "names" }])], ["generators"], {
    "sheriff.config.json": { code: ["gen/**"], tests: [], generators: [generator("generators", "titles"), generator("generators", "names"), generator("draft generators", "names")] },
    "gen.mjs": 'console.log(JSON.stringify([{ path: "gen/titles.txt", content: "titles", sids: [] }]));\n',
  });
  const { files, refusals, waiting } = runGenerators(root, loadSpecification(root), loadConfig(root));
  assert.deepEqual(files.map((f) => [f.generator, f.rule]), [["titles", sid("generators")]]);
  assert.deepEqual(refusals.map((f) => `${f.where}: ${f.message}`), [`generator "names": the settings name a generator that the rule ${sid("generators")} does not list`]);
  assert.deepEqual(waiting, [sid("draft generators")]);
});

test("@spec s-t9j29hppag2nren reads when the tests are to run, in the lists of every approved rule of project.json that refines the rule on when the tests must pass", () => {
  const rules = [listing("tests on a commit", TESTS_PASS_RULE, ["commit"]), node("later", { kind: "section", text: "Later.", children: [listing("tests on a push", TESTS_PASS_RULE, ["push"])] })];
  const pushed = (approved: string[]) => {
    const root = project(rules, approved);
    approveSpecification(root);
    const { status, stdout } = spawnSync(process.execPath, ["--import", import.meta.resolve("tsx"), fileURLToPath(new URL("../../src/push-mode.ts", import.meta.url)), "refs/heads/main", commit(root)], { cwd: root, encoding: "utf8" });
    return [status, stdout.replace(/[0-9a-f]{40}/, "<commit>").trim()];
  };
  assert.deepEqual(pushed(["tests on a commit", "tests on a push"]), [0, "run <commit>"]);
  assert.deepEqual(pushed(["tests on a commit"]), [3, "refs/heads/main: the project's own guidelines do not name a push as the moment at which the tests run"]);
});

test("@spec s-t9j29hppag2nren reads the links of type exempts of the approved nodes of project.json", async () => {
  const root = project([node("by people", { text: "People do this.", refs: [{ type: "exempts", to: sid("open") }] })], []);
  approveSpecification(root);
  commit(root);
  approve(root, [sid("open")], { me: OWNER });
  const lacking = async () => (await binding(root)).filter((f) => f.message.includes("an approved rule that the commit includes lacks")).length;
  assert.equal(await lacking(), 1);
  approve(root, [sid("by people")], { me: OWNER });
  assert.equal(await lacking(), 0);
});
