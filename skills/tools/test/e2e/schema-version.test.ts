import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";
import { REPO } from "../repo.ts";
import { file, node, OWNER, sid, taking } from "../fixture.ts";

const CLI = fileURLToPath(new URL("../../src/cli.ts", import.meta.url));
const sheriff = (root: string, args: string[], input = "") => spawnSync(process.execPath, [CLI, ...args], { cwd: root, encoding: "utf8", input });
const git = (root: string, ...args: string[]) => spawnSync("git", args, { cwd: root, encoding: "utf8" });
const WRITES = JSON.parse(readFileSync(join(REPO, "specs", "_schema", "section-file.schema.json"), "utf8")).properties.schemaVersion.const as number;
const CONTRACTS = "specs/contracts/c.json";

function project(version: number): string {
  const root = taking({ [CONTRACTS]: file("contracts", "c", node("shared", { kind: "section", text: "Shared.", children: [node("term", { kind: "term", title: "user" })] })) });
  git(root, "init", "-q");
  git(root, "config", "user.email", OWNER);
  git(root, "config", "user.name", "Owner");
  writeFileSync(join(root, "message.txt"), "contracts: a term\n");
  const data = JSON.parse(readFileSync(join(root, CONTRACTS), "utf8"));
  data.schemaVersion = version;
  writeFileSync(join(root, CONTRACTS), JSON.stringify(data, null, 2) + "\n");
  return root;
}

function contents(root: string): Array<readonly [string, string]> {
  return readdirSync(root, { recursive: true })
    .map(String)
    .filter((p) => !p.startsWith(".git") && statSync(join(root, p)).isFile())
    .sort()
    .map((p) => [p, readFileSync(join(root, p), "utf8")] as const);
}

/** Every command that reads the specification, with the arguments it needs. */
const COMMANDS: Array<{ args: string[]; input?: string }> = [
  { args: ["validate"] },
  { args: ["binding"] },
  { args: ["citations"] },
  { args: ["reindex"] },
  { args: ["approve", sid("term")] },
  { args: ["request-approval", sid("term"), "--replacement"] },
  { args: ["show", sid("term")] },
  { args: ["todos"] },
  { args: ["json"] },
  { args: ["guide"] },
  { args: ["guide", "--for", "code"] },
  { args: ["guide", sid("term")] },
  { args: ["step"] },
  { args: ["markdown"] },
  { args: ["map"] },
  { args: ["view"] },
  { args: ["types"] },
  { args: ["untagged"] },
  { args: ["settings"] },
  { args: ["commit-message", "message.txt"] },
  { args: ["review", "message.txt"] },
  { args: ["hook", "before-edit", "--agent", "claude"], input: JSON.stringify({ tool_name: "Write", tool_input: { file_path: "notes.md", content: "x\n" } }) },
];

test("@spec s-w4dgedsxjrq9fdh every command of the SpecSheriff tools that reads the specification refuses to run where a file states a later version of the structure, says that a later release wrote it, and writes nothing", () => {
  const root = project(WRITES + 1);
  for (const { args, input } of COMMANDS) {
    const before = contents(root);
    const run = sheriff(root, args, input);
    const said = run.stdout + run.stderr;
    // sheriff hook refuses the edit in the hook protocol of Claude Code, in which every answer has exit code 0.
    if (args[0] === "hook") assert.equal(JSON.parse(run.stdout).hookSpecificOutput.permissionDecision, "deny", said);
    else assert.notEqual(run.status, 0, `sheriff ${args[0]} ran: ${said}`);
    assert.ok(said.includes(CONTRACTS) && said.includes(`schemaVersion gives version ${WRITES + 1} of the structure`) && /a later release of the SpecSheriff tools wrote/.test(said), `sheriff ${args[0]}: ${said}`);
    assert.deepEqual(contents(root), before, `sheriff ${args[0]} wrote something`);
  }
});

test("@spec s-w4dgedsxjrq9fdh where a file states an earlier version of the structure, every command that reads the specification, other than sheriff reindex and sheriff settings extension <name> off, refuses to run, names sheriff reindex, and writes nothing", () => {
  const root = project(WRITES - 1);
  const tools = JSON.parse(readFileSync(join(REPO, "skills", "tools", "package.json"), "utf8")).version as string;
  for (const { args, input } of COMMANDS.filter((c) => c.args[0] !== "reindex")) {
    const before = contents(root);
    const run = sheriff(root, args, input);
    const said = run.stdout + run.stderr;
    if (args[0] === "hook") assert.equal(JSON.parse(run.stdout).hookSpecificOutput.permissionDecision, "deny", said);
    else assert.notEqual(run.status, 0, `sheriff ${args[0]} ran: ${said}`);
    // The refusal names the file, the key, the version that the file states, the version that the release writes and the tools' version.
    for (const named of [CONTRACTS, `schemaVersion gives version ${WRITES - 1} of the structure`, `version ${WRITES}`, tools, "sheriff reindex"]) {
      assert.ok(said.includes(named), `sheriff ${args[0]} does not name ${named}: ${said}`);
    }
    assert.deepEqual(contents(root), before, `sheriff ${args[0]} wrote something`);
  }
});

test("@spec s-w4dgedsxjrq9fdh a command other than sheriff reindex refuses to run on a file that states an earlier version of the structure, and its refusal names sheriff reindex, which converts the file to the version that the release writes", () => {
  const root = project(WRITES - 1);
  const shown = sheriff(root, ["show", sid("term")]);
  assert.notEqual(shown.status, 0, shown.stdout);
  assert.ok((shown.stdout + shown.stderr).includes("sheriff reindex"), shown.stdout + shown.stderr);
  const run = sheriff(root, ["reindex"]);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /rewritten from the form that an earlier release wrote: specs\/contracts\/c\.json/);
  assert.equal(JSON.parse(readFileSync(join(root, CONTRACTS), "utf8")).schemaVersion, WRITES);
  const after = sheriff(root, ["show", sid("term")]);
  assert.equal(after.status, 0, after.stdout + after.stderr);
});

test("@spec s-w4dgedsxjrq9fdh where a file states an earlier version of the structure, sheriff settings extension <name> off converts the file while it withdraws the choice of an extension, and sheriff settings refuses every other change, naming sheriff reindex", () => {
  const choosing = (root: string) => {
    const config = JSON.parse(readFileSync(join(root, "sheriff.config.json"), "utf8"));
    config.extensions.push({ name: "views", chosen: true, by: OWNER });
    writeFileSync(join(root, "sheriff.config.json"), JSON.stringify(config, null, 2) + "\n");
  };
  const later = project(WRITES + 1);
  choosing(later);
  const before = contents(later);
  const refused = sheriff(later, ["settings", "extension", "views", "off"]);
  assert.notEqual(refused.status, 0, refused.stdout + refused.stderr);
  assert.match(refused.stdout + refused.stderr, /a later release of the SpecSheriff tools wrote/);
  assert.deepEqual(contents(later), before, "sheriff settings wrote something where a file states a later version");

  const root = project(WRITES - 1);
  choosing(root);
  const strict = sheriff(root, ["settings", "strict", "on"]);
  assert.notEqual(strict.status, 0, strict.stdout + strict.stderr);
  assert.ok((strict.stdout + strict.stderr).includes("sheriff reindex"), strict.stdout + strict.stderr);
  const withdrawn = sheriff(root, ["settings", "extension", "views", "off"]);
  assert.equal(withdrawn.status, 0, withdrawn.stdout + withdrawn.stderr);
  const entries = JSON.parse(readFileSync(join(root, "sheriff.config.json"), "utf8")).extensions;
  assert.deepEqual(entries.at(-1), { name: "views", chosen: false, by: OWNER });
  assert.equal(JSON.parse(readFileSync(join(root, CONTRACTS), "utf8")).schemaVersion, WRITES);
  const run = sheriff(root, ["reindex"]);
  assert.equal(run.status, 0, run.stdout + run.stderr);
});

test("@spec s-w4dgedsxjrq9fdh sheriff reindex and sheriff settings extension <name> off each convert a file of the archive that states an earlier version of the structure", () => {
  const archive = "specs/_archive/old.json";
  for (const args of [["reindex"], ["settings", "extension", "views", "off"]]) {
    const root = project(WRITES);
    const config = JSON.parse(readFileSync(join(root, "sheriff.config.json"), "utf8"));
    config.extensions.push({ name: "views", chosen: true, by: OWNER });
    writeFileSync(join(root, "sheriff.config.json"), JSON.stringify(config, null, 2) + "\n");
    mkdirSync(join(root, "specs", "_archive"), { recursive: true });
    writeFileSync(join(root, archive), JSON.stringify({ schemaVersion: WRITES - 1, scope: "_archive", section: "old", nodes: [] }, null, 2) + "\n");
    const run = sheriff(root, args);
    assert.equal(run.status, 0, `${args.join(" ")}: ${run.stdout}${run.stderr}`);
    assert.equal(JSON.parse(readFileSync(join(root, archive), "utf8")).schemaVersion, WRITES, args.join(" "));
  }
});

test("@spec s-w4dgedsxjrq9fdh a command reads the version of each file of the archive too, and its refusal names every file that states an earlier or a later version, with the version that each file states", () => {
  const archive = "specs/_archive/old.json";
  const archived = (root: string, version: number) => {
    mkdirSync(join(root, "specs", "_archive"), { recursive: true });
    writeFileSync(join(root, archive), JSON.stringify({ schemaVersion: version, scope: "_archive", section: "old", nodes: [] }, null, 2) + "\n");
  };
  const refusal = (root: string) => {
    const run = sheriff(root, ["show", sid("term")]);
    assert.notEqual(run.status, 0, run.stdout);
    return (run.stdout + run.stderr).split("\n");
  };
  const states = (lines: string[], path: string, version: number) =>
    assert.ok(lines.some((line) => line.includes(path) && line.includes(`schemaVersion gives version ${version} of the structure`)), `${path}: ${lines.join("\n")}`);

  const onlyArchive = project(WRITES);
  archived(onlyArchive, WRITES + 1);
  const lines = refusal(onlyArchive);
  states(lines, archive, WRITES + 1);
  assert.ok(!lines.some((line) => line.includes(CONTRACTS)), lines.join("\n"));

  for (const [contracts, old] of [[WRITES + 1, WRITES + 2], [WRITES - 1, WRITES + 1], [WRITES - 1, WRITES - 1]] as const) {
    const both = project(contracts);
    archived(both, old);
    const said = refusal(both);
    states(said, CONTRACTS, contracts);
    states(said, archive, old);
  }
});

test("@spec s-w4dgedsxjrq9fdh a file that lacks schemaVersion, or whose schemaVersion is not an integer, states no version: no command refuses to run on account of the version, and the schema refuses the file", () => {
  for (const version of [undefined, "one", WRITES + 0.5]) {
    const root = project(version as number);
    const shown = sheriff(root, ["show", sid("term")]);
    assert.equal(shown.status, 0, `${version}: ${shown.stdout}${shown.stderr}`);
    const checked = sheriff(root, ["validate"]);
    const said = checked.stdout + checked.stderr;
    assert.notEqual(checked.status, 0, `${version}: ${said}`);
    assert.ok(said.includes(CONTRACTS) && said.includes("schemaVersion"), `${version}: ${said}`);
    assert.doesNotMatch(said, /gives version|release of the SpecSheriff tools wrote/, String(version));
  }
});

test("@spec s-w4dgedsxjrq9fdh a release whose schemas define a structure other than that of the previous release has to write a higher version of the structure: the check that is run before a release names the changed schema where that version has not been raised", async () => {
  const { unraisedStructure } = await import(pathToFileURL(join(REPO, "scripts", "versions.mjs")).href);
  const NODE = "specs/_schema/node.schema.json";
  const FILES = ["specs/_schema/section-file.schema.json", "specs/_schema/archive-file.schema.json"];
  /** The schemas of this repository, with the version `version` and, where `changed` is true, one more property of a node. */
  const schemas = (version: number, changed: boolean) => {
    const read = new Map<string, any>([...FILES, NODE].map((path) => [path, JSON.parse(readFileSync(join(REPO, path), "utf8"))]));
    for (const path of FILES) read.get(path).properties.schemaVersion.const = version;
    if (changed) read.get(NODE).properties = { ...read.get(NODE).properties, added: { type: "string" } };
    return read;
  };
  const previous = schemas(WRITES, false);
  assert.deepEqual(unraisedStructure(previous, schemas(WRITES, true))?.changed, [NODE]);
  assert.equal(unraisedStructure(previous, schemas(WRITES + 1, true)), null);
  assert.equal(unraisedStructure(previous, schemas(WRITES, false)), null);
});

test("@spec s-w4dgedsxjrq9fdh sheriff --version and sheriff remove run regardless of the version of the structure that a file states", () => {
  const root = project(WRITES + 1);
  const version = sheriff(root, ["--version"]);
  assert.equal(version.status, 0, version.stderr);
  const removed = sheriff(root, ["remove"]);
  assert.equal(removed.status, 0, removed.stdout + removed.stderr);
});
