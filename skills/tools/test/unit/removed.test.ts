import { before, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { approve } from "../../src/approvals.ts";
import { approvedWordings } from "../../src/approved-wording.ts";
import { loadConfig, modelFlags } from "../../src/config.ts";
import { runGenerators } from "../../src/generators.ts";
import { modelOf } from "../../src/model.ts";
import { loadSchema } from "../../src/schema.ts";
import { loadSpecification } from "../../src/spec-files.ts";
import { file, OWNER, repo, SCHEMA_VERSION } from "../fixture.ts";
import { git } from "../code-project.ts";
import { APPROVED, expected as expectedFiles, PATHS, sidFor, writeProject } from "../recordtype-1.2.0.ts";

const TOOLS = fileURLToPath(new URL("../../", import.meta.url));
/** The rule on a project's own code generators, which the rule that lists a generator taken over from an extension refines. */
const OWN_GENERATORS = "s-km4x4s26kv7pjze";
/** Where a project keeps the generator that it takes over from the RecordType extension. */
const TAKEN_OVER = "tools/specsheriff-recordtype.mjs";
/** The files that `sheriff types` of release 1.2.0 wrote for the fixture, keyed by path. */
const expected = () => expectedFiles(dataStructures());

/** The folder into which the tests build what the folder of the SpecSheriff tools keeps for each removed extension. */
let removed = "";
before(() => {
  removed = mkdtempSync(join(tmpdir(), "sheriff-removed-"));
  const run = spawnSync(process.execPath, [join(TOOLS, "scripts", "build-removed.mjs"), removed], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
});
const manifest = () => JSON.parse(readFileSync(join(removed, "recordtype.json"), "utf8"));
/** The sid of the RecordType extension's rule that the fixture's own rule implements. The fixture's own rule lists the paths of the generated files. */
const dataStructures = (): string => manifest().listingRule;

const filesUnder = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? filesUnder(join(dir, n)) : [join(dir, n)]));
const readJson = (path: string) => JSON.parse(readFileSync(path, "utf8"));
const writeJson = (path: string, data: unknown) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
};

/**
 * The fixture's project, after it has left the RecordType extension and taken over the extension's generator, has these properties:
 * - every file states the version of the structure of a file that this release writes;
 * - the RecordType kind is the project's own, and no link points to a node of the extension;
 * - the generator is kept at `tools/specsheriff-recordtype.mjs`, and a rule of the project's own guidelines lists it.
 *
 * An owner has approved the rule that lists the generator, and has also re-approved each RecordType that was approved under release
 * 1.2.0. This release computes the fingerprint of a RecordType node with its kind written as RecordType, whereas release 1.2.0 wrote
 * the kind as recordType.
 */
function takenOver(): string {
  const root = mkdtempSync(join(tmpdir(), "sheriff-recordtype-"));
  writeProject(root, dataStructures());
  const unlinked = (nodes: Array<{ refs?: Array<{ to?: string }>; children?: unknown[] }>) =>
    nodes.forEach((n) => ((n.refs = n.refs?.filter((r) => r.to !== dataStructures())), unlinked((n.children ?? []) as typeof nodes)));
  for (const path of filesUnder(join(root, "specs"))) {
    const data = readJson(path);
    unlinked(data.nodes);
    writeJson(path, { ...data, schemaVersion: SCHEMA_VERSION });
  }
  const { schema, generatorRule } = manifest();
  writeJson(join(root, "specs", "_schema", "project.schema.json"), { kinds: { RecordType: schema.kinds.RecordType }, $defs: schema.$defs });
  const own = readJson(join(root, "specs", "_guidelines", "project.json"));
  own.nodes[0].children.push({
    location: "", sid: sidFor("generator rule"), kind: "TextRule", title: "The generator kept from the recordtype extension", status: "draft",
    text: generatorRule.text, refs: [{ type: "refines", to: OWN_GENERATORS }], reason: generatorRule.reason,
    list: { of: "the generators kept from the recordtype extension", property: "name", members: [{ name: "recordtype" }] },
  });
  writeJson(join(root, "specs", "_guidelines", "project.json"), own);
  const config = readJson(join(root, "sheriff.config.json"));
  config.extensions.push({ name: "recordtype", chosen: false, by: OWNER });
  config.generators = [{ rule: sidFor("generator rule"), name: "recordtype", command: `node ${TAKEN_OVER} ${PATHS.join(" ")}`, code: [TAKEN_OVER] }];
  writeJson(join(root, "sheriff.config.json"), config);
  mkdirSync(join(root, "tools"));
  copyFileSync(join(removed, "recordtype.mjs"), join(root, TAKEN_OVER));
  git(root, "init", "-q");
  git(root, "config", "user.email", OWNER);
  git(root, "config", "user.name", "Owner");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "the project leaves the RecordType extension");
  approve(root, [...APPROVED, "generator rule"].map(sidFor), { me: OWNER });
  git(root, "add", "-A");
  git(root, "commit", "-qm", "approved");
  return root;
}

/** The model of the specification that `sheriff types` passes to a project's generator on standard input (s-y5yk7eu6h4zrjpr). */
function handed(root: string): string {
  const spec = loadSpecification(root);
  return JSON.stringify(modelOf(spec, modelFlags(root, loadConfig(root), spec), approvedWordings(root, spec)));
}

/** Runs the generator alone, from a folder that holds no other files, with the given paths as its arguments. */
function runAlone(model: string, paths: string[]) {
  const alone = mkdtempSync(join(tmpdir(), "sheriff-alone-"));
  copyFileSync(join(removed, "recordtype.mjs"), join(alone, "recordtype.mjs"));
  assert.deepEqual(readdirSync(alone), ["recordtype.mjs"]);
  return spawnSync(process.execPath, ["recordtype.mjs", ...paths], { cwd: alone, input: model, encoding: "utf8", maxBuffer: 1 << 26 });
}

test("@spec s-se34aku98z34rcw the RecordType extension's generator, run by sheriff types as the project's own, generates from the RecordTypes the files that release 1.2.0 of sheriff types wrote, byte for byte", () => {
  const root = takenOver();
  const run = runGenerators(root, loadSpecification(root), loadConfig(root));
  assert.deepEqual(run.refusals, []);
  assert.deepEqual(run.files.map((f) => f.path), PATHS);
  assert.deepEqual(Object.fromEntries(run.files.map((f) => [f.path, f.text])), expected());
});

test("@spec s-se34aku98z34rcw the RecordType extension's generator is a single JavaScript file that Node runs with no other file", () => {
  const run = runAlone(handed(takenOver()), PATHS);
  assert.equal(run.status, 0, run.stderr);
  const printed = JSON.parse(run.stdout) as Array<{ path: string; content: string }>;
  assert.deepEqual(Object.fromEntries(printed.map((f) => [f.path, f.content])), expected());
});

test("@spec s-y5yk7eu6h4zrjpr the RecordType extension's generator gives each file the sids of the RecordTypes it is generated from, and writes to standard error the sid of the RecordType it leaves out because that RecordType relies on one that was never approved", () => {
  const root = takenOver();
  const run = runGenerators(root, loadSpecification(root), loadConfig(root));
  const ledger = sidFor("ledger");
  const generatedFrom = APPROVED.filter((name) => name !== "ledger").map(sidFor);
  for (const f of run.files) assert.deepEqual(f.sids, generatedFrom, f.path);
  assert.deepEqual(run.said.filter((line) => line.includes(ledger)), [`recordtype: ${ledger}: left out, since it relies on a RecordType that has never been approved`]);
});

test("@spec s-se34aku98z34rcw the RecordType extension's generator writes no file where release 1.2.0 of sheriff types wrote none, and reports to standard error what release 1.2.0 refused", () => {
  const model = handed(takenOver());
  const run = runAlone(model, [...PATHS, "docs/types.md", "../outside.ts"]);
  assert.notEqual(run.status, 0);
  assert.equal(run.stdout, "");
  assert.match(run.stderr, /docs\/types\.md, a file of neither \.ts, \.py nor \.json/);
  assert.match(run.stderr, /\.\.\/outside\.ts, which is no path inside the repository/);
  // A type name that the file already uses: the type of a RecordType titled `Record` in a file of TypeScript types that uses `Record`.
  const renamed = JSON.parse(model);
  renamed.nodes.find((n: { sid: string }) => n.sid === sidFor("money")).title = "Record";
  const clash = runAlone(JSON.stringify(renamed), PATHS);
  assert.notEqual(clash.status, 0);
  assert.equal(clash.stdout, "");
  assert.match(clash.stderr, /its type Record cannot be generated in src\/generated\/types\.ts: a name the file already uses/);
});

/** A RecordType "Order" as release 1.2.0 accepted it, with sids generated when the tests run. */
const anOrder = () => ({
  location: "orders/1.10",
  sid: sidFor("order"),
  kind: "RecordType",
  title: "Order",
  status: "approved",
  approval: { fingerprint: "9dbab01e8e25d99bfcd65766d5134273e9de64cd86ae8009ce60b48b80234a66", by: OWNER },
  text: "A customer's order as it comes to the accounts.",
  schema: {
    type: "object",
    properties: {
      customer: { identifierOf: sidFor("account"), description: "The customer whose account the order is charged to." },
      lines: { type: "array", items: { $ref: `#${sidFor("order line")}` }, minItems: 1, description: "What the order asks for, one item on each line." },
    },
    required: ["customer", "lines"],
    unevaluatedProperties: false,
  },
  refs: [{ type: "constrains", from: sidFor("order rule") }],
  meta: { code: [{ file: "src/generated/checks.json" }, { file: "src/generated/types.ts" }] },
});

test("@spec s-se34aku98z34rcw the removal manifest holds the RecordType extension's schema, which needs no other file when declared as a project's own kind, accepts a well-formed RecordType and refuses a malformed one, as release 1.2.0 did", () => {
  const { schema } = manifest();
  const root = repo({
    "sheriff.config.json": { code: [], tests: [], extensions: [] },
    "specs/_schema/project.schema.json": { kinds: { RecordType: schema.kinds.RecordType }, $defs: schema.$defs },
  });
  const composed = loadSchema(root);
  assert.deepEqual(composed.extension, []);
  const checked = (record: object) =>
    composed.check(file("orders", "orders", { location: "orders/1", sid: sidFor("orders"), kind: "section", title: "Orders", status: "draft", text: "Orders.", refs: [], children: [record] }));
  assert.deepEqual(checked(anOrder()), []);

  // Each malformed RecordType, with the place in the file at which release 1.2.0 refused it.
  const at = "/nodes/0/children/0";
  const malformed: Array<[string, string, (order: ReturnType<typeof anOrder>) => void]> = [
    ["a source of values that the meta-schema does not name, below the top level", `${at}/schema/properties/note/properties/said/enumSource/from:`, (o) => {
      (o.schema.properties as Record<string, unknown>).note = { type: "object", properties: { said: { enumSource: { from: "elsewhere" } } } };
    }],
    ["an identifierOf that is no sid, below the top level", `${at}/schema/properties/customer/identifierOf:`, (o) => {
      (o.schema.properties as Record<string, unknown>).customer = { identifierOf: "the customer's account" };
    }],
    ["both enum and enumSource on one field", `${at}/schema/properties/customer:`, (o) => {
      (o.schema.properties as Record<string, unknown>).customer = { enum: ["Ann"], enumSource: { from: "parts" } };
    }],
    ["a top level without the type object", `${at}/schema:`, (o) => {
      delete (o.schema as Record<string, unknown>).type;
    }],
    ["no schema", `${at}:`, (o) => {
      delete (o as Record<string, unknown>).schema;
    }],
  ];
  for (const [what, where, spoil] of malformed) {
    const order = anOrder();
    spoil(order);
    const errors = checked(order);
    assert.ok(errors.some((e) => e.startsWith(where)), `${what}: ${errors.join("; ")}`);
  }
});
