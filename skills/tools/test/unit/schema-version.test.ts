import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { binding } from "../../src/binding.ts";
import { guard } from "../../src/guard.ts";
import { reindex } from "../../src/reindex.ts";
import { validate } from "../../src/validate.ts";
import { viewModel } from "../../src/view.ts";
import { REPO } from "../repo.ts";
import { BASE, file, node, repo, taking } from "../fixture.ts";

const TOOLS = JSON.parse(readFileSync(join(REPO, "skills", "tools", "package.json"), "utf8")).version as string;
/** The version of the structure that this release writes: the one that the release's schema accepts. */
const WRITES = JSON.parse(readFileSync(join(REPO, "specs", "_schema", "section-file.schema.json"), "utf8")).properties.schemaVersion.const as number;
const OWN = "specs/_guidelines/project.json";
const CONTRACTS = "specs/contracts/c.json";
const ARCHIVE = "specs/_archive/x.json";

function project(): string {
  return taking({ [CONTRACTS]: file("contracts", "c", node("shared", { kind: "section", text: "Shared.", children: [node("term", { kind: "term", title: "user" })] })) });
}

function setVersion(root: string, path: string, version: number): void {
  const data = JSON.parse(readFileSync(join(root, path), "utf8"));
  data.schemaVersion = version;
  writeFileSync(join(root, path), JSON.stringify(data, null, 2) + "\n");
}

/** Each file under the test project's root whose path does not start with ".git", paired with its content. A test compares two such lists to tell whether a command wrote anything. */
function contents(root: string): Array<readonly [string, string]> {
  return readdirSync(root, { recursive: true })
    .map(String)
    .filter((p) => !p.startsWith(".git") && statSync(join(root, p)).isFile())
    .sort()
    .map((p) => [p, readFileSync(join(root, p), "utf8")] as const);
}

/** Whether a refusal names the file, the key `schemaVersion`, the version that the file states, the version that this release writes and the version of the SpecSheriff tools. */
function names(text: string, path: string, version: number): boolean {
  return text.includes(path) && text.includes(`schemaVersion gives version ${version} of the structure`) && text.includes(`writes version ${WRITES}`) && text.includes(TOOLS);
}

const later = (text: string, path: string) => names(text, path, WRITES + 1) && /a later release of the SpecSheriff plugin wrote/.test(text);
const earlier = (text: string, path: string) => names(text, path, WRITES - 1) && text.includes("sheriff reindex");

test("@spec s-w4dgedsxjrq9fdh sheriff validate, sheriff binding and sheriff hook before-edit refuse to run on a file that states a later version of the structure, naming the file, the version it states, the version that the release writes and the version of the SpecSheriff tools, and saying that a later release wrote it", async () => {
  const root = project();
  setVersion(root, CONTRACTS, WRITES + 1);
  const found = validate(root);
  assert.ok(found.some((f) => later(`${f.where}: ${f.message}`, CONTRACTS)), JSON.stringify(found));
  const bound = await binding(root);
  assert.ok(bound.some((f) => later(`${f.where}: ${f.message}`, CONTRACTS)), JSON.stringify(bound));
  const refused = await guard(root, { tool_name: "Write", tool_input: { file_path: join(root, "notes.md"), content: "x\n" } });
  assert.ok(refused && later(refused, CONTRACTS), String(refused));
  // A file that states the version that the release writes is not reported.
  assert.ok(!found.some((f) => f.where.includes(OWN) || f.message.includes(OWN)), JSON.stringify(found));
});

test("@spec s-st6td4mua9uqt9z sheriff hook before-edit refuses every edit, whatever file it changes, while a file of the specification or of its archive states a version of its structure other than the one that the installed release of the SpecSheriff plugin writes", async () => {
  const root = project();
  mkdirSync(join(root, "specs", "_archive"), { recursive: true });
  writeFileSync(join(root, ARCHIVE), JSON.stringify(file("archive", "x"), null, 2) + "\n");
  const edits = [
    { tool_name: "Write", tool_input: { file_path: join(root, "src", "app.ts"), content: "export const x = 1;\n" } },
    { tool_name: "Write", tool_input: { file_path: join(root, "notes.md"), content: "x\n" } },
  ];
  for (const edit of edits) assert.equal(await guard(root, edit), null, `${edit.tool_input.file_path} is refused while every file states version ${WRITES}`);
  for (const path of [CONTRACTS, ARCHIVE]) {
    for (const [version, refusal] of [[WRITES + 1, later], [WRITES - 1, earlier]] as const) {
      setVersion(root, path, version);
      for (const edit of edits) {
        const refused = await guard(root, edit);
        assert.ok(refused && refusal(refused, path), `${edit.tool_input.file_path}, ${path} at version ${version}: ${String(refused)}`);
      }
    }
    setVersion(root, path, WRITES);
  }
});

test("@spec s-w4dgedsxjrq9fdh a viewer that is already running refuses to read the specification again once a file states a later version of the structure", () => {
  const root = project();
  assert.ok(viewModel(root).views);
  setVersion(root, CONTRACTS, WRITES + 1);
  assert.throws(() => viewModel(root), (e: Error) => later(e.message, CONTRACTS));
});

test("@spec s-w4dgedsxjrq9fdh sheriff reindex refuses to run on a file that states a later version of the structure and writes nothing", () => {
  const root = project();
  setVersion(root, OWN, WRITES + 1);
  const before = contents(root);
  assert.throws(() => reindex(root), (e: Error) => later(e.message, OWN));
  assert.deepEqual(contents(root), before);
});

test("@spec s-w4dgedsxjrq9fdh a file that states an earlier version of the structure is refused by sheriff validate, which names sheriff reindex, and sheriff reindex converts it to the version that the release writes", () => {
  const root = project();
  setVersion(root, CONTRACTS, WRITES - 1);
  const found = validate(root);
  assert.ok(found.some((f) => earlier(`${f.where}: ${f.message}`, CONTRACTS)), JSON.stringify(found));
  const report = reindex(root);
  assert.ok(report.rewritten.includes(CONTRACTS), JSON.stringify(report.rewritten));
  assert.equal(JSON.parse(readFileSync(join(root, CONTRACTS), "utf8")).schemaVersion, WRITES);
  assert.deepEqual(validate(root), []);
});

test("@spec s-w4dgedsxjrq9fdh the version check skips a copy of a file that the SpecSheriff plugin delivers, which sheriff validate refuses as a copy", () => {
  const root = project();
  writeFileSync(join(root, "specs", "_guidelines", "spec.json"), JSON.stringify({ ...BASE, schemaVersion: WRITES + 1 }, null, 2) + "\n");
  const found = validate(root);
  assert.ok(found.some((f) => f.where === "specs/_guidelines/spec.json" && f.message.includes("a copy of a file that the SpecSheriff plugin delivers")), JSON.stringify(found));
  assert.ok(!found.some((f) => f.message.includes("of the structure")), JSON.stringify(found));
});

test("@spec s-w4dgedsxjrq9fdh in the repository where the guidelines are written, the version that a release writes is that of the schema the release carries, and sheriff reindex does not convert a file to the later version that the working tree's schema declares", () => {
  const root = repo({ "specs/_guidelines/spec.json": BASE, [CONTRACTS]: file("contracts", "c", node("shared", { kind: "section", text: "Shared.", children: [node("term", { kind: "term", title: "user" })] })) });
  const schemaPath = join(root, "specs", "_schema", "section-file.schema.json");
  const schema = JSON.parse(readFileSync(schemaPath, "utf8"));
  schema.properties.schemaVersion.const = WRITES + 1;
  writeFileSync(schemaPath, JSON.stringify(schema, null, 2) + "\n");
  try {
    reindex(root);
  } catch {
    // The working tree's schema refuses the files, so sheriff reindex might refuse to run. Here, rule s-w4dgedsxjrq9fdh requires only that each file keep the version that the release writes.
  }
  for (const path of ["specs/_guidelines/spec.json", CONTRACTS]) {
    assert.equal(JSON.parse(readFileSync(join(root, path), "utf8")).schemaVersion, WRITES, path);
  }
});
