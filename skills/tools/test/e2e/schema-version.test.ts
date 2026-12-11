import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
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
  { args: ["markdown"] },
  { args: ["map"] },
  { args: ["view"] },
  { args: ["types"] },
  { args: ["untagged"] },
  { args: ["settings"] },
  { args: ["commit-message", "message.txt"] },
  { args: ["review", "message.txt"] },
  { args: ["guard"], input: JSON.stringify({ tool_name: "Write", tool_input: { file_path: "notes.md", content: "x\n" } }) },
];

test("@spec s-w4dgedsxjrq9fdh every command of the SpecSheriff tools that reads the specification refuses to run where a file states a later version of the structure, says that a later release wrote it, and writes nothing", () => {
  const root = project(WRITES + 1);
  for (const { args, input } of COMMANDS) {
    const before = contents(root);
    const run = sheriff(root, args, input);
    const said = run.stdout + run.stderr;
    assert.notEqual(run.status, 0, `sheriff ${args[0]} ran: ${said}`);
    assert.ok(said.includes(CONTRACTS) && said.includes(`schemaVersion gives version ${WRITES + 1} of the structure`) && /a later release of the SpecSheriff plugin wrote/.test(said), `sheriff ${args[0]}: ${said}`);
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
  // No release after 1.2.0 delivers the RecordType extension, and the SpecSheriff tools keep its removal manifest.
  const choosing = (root: string) => {
    const config = JSON.parse(readFileSync(join(root, "sheriff.config.json"), "utf8"));
    config.extensions.push({ name: "recordtype", chosen: true, by: OWNER });
    writeFileSync(join(root, "sheriff.config.json"), JSON.stringify(config, null, 2) + "\n");
  };
  const later = project(WRITES + 1);
  choosing(later);
  const before = contents(later);
  const refused = sheriff(later, ["settings", "extension", "recordtype", "off"]);
  assert.notEqual(refused.status, 0, refused.stdout + refused.stderr);
  assert.match(refused.stdout + refused.stderr, /a later release of the SpecSheriff plugin wrote/);
  assert.deepEqual(contents(later), before, "sheriff settings wrote something where a file states a later version");

  const root = project(WRITES - 1);
  choosing(root);
  const blocked = sheriff(root, ["reindex"]);
  assert.notEqual(blocked.status, 0, blocked.stdout + blocked.stderr);
  assert.match(blocked.stdout + blocked.stderr, /"recordtype"/);
  const strict = sheriff(root, ["settings", "strict", "on"]);
  assert.notEqual(strict.status, 0, strict.stdout + strict.stderr);
  assert.ok((strict.stdout + strict.stderr).includes("sheriff reindex"), strict.stdout + strict.stderr);
  const withdrawn = sheriff(root, ["settings", "extension", "recordtype", "off"]);
  assert.equal(withdrawn.status, 0, withdrawn.stdout + withdrawn.stderr);
  const entries = JSON.parse(readFileSync(join(root, "sheriff.config.json"), "utf8")).extensions;
  assert.deepEqual(entries.at(-1), { name: "recordtype", chosen: false, by: OWNER });
  assert.equal(JSON.parse(readFileSync(join(root, CONTRACTS), "utf8")).schemaVersion, WRITES);
  const run = sheriff(root, ["reindex"]);
  assert.equal(run.status, 0, run.stdout + run.stderr);
});

test("@spec s-w4dgedsxjrq9fdh sheriff --version and sheriff remove run regardless of the version of the structure that a file states", () => {
  const root = project(WRITES + 1);
  const version = sheriff(root, ["--version"]);
  assert.equal(version.status, 0, version.stderr);
  const removed = sheriff(root, ["remove"]);
  assert.equal(removed.status, 0, removed.stdout + removed.stderr);
});
