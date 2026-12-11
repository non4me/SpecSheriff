import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { removalManifest } from "../../src/removed.ts";
import { file, node, OWNER, sid, taking } from "../fixture.ts";
import { APPROVED, expected, sidFor, writeProject } from "../recordtype-1.2.0.ts";

const CLI = fileURLToPath(new URL("../../src/cli.ts", import.meta.url));
const sheriff = (root: string, ...args: string[]) => spawnSync(process.execPath, [CLI, ...args], { cwd: root, encoding: "utf8" });
const git = (root: string, ...args: string[]) => spawnSync("git", args, { cwd: root, encoding: "utf8" });

/** The project as release 1.2.0 left it: its specification and the files that its `sheriff types` wrote, committed. */
function leftBy120(dataStructures: string): string {
  const root = mkdtempSync(join(tmpdir(), "sheriff-recordtype-upgrade-"));
  writeProject(root, dataStructures);
  for (const [path, text] of Object.entries(expected(dataStructures))) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  git(root, "init", "-q");
  git(root, "config", "user.email", OWNER);
  git(root, "config", "user.name", "Owner");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "the project as release 1.2.0 left it");
  return root;
}

test("@spec s-n4ny597qdv9c9bu in a project that release 1.2.0 left with the RecordType extension chosen, sheriff settings withdraws the choice with the default answers, and once an owner approves each node that the report names and again each RecordType approved under release 1.2.0, sheriff types writes the files that release 1.2.0 wrote and sheriff binding finds nothing", () => {
  const manifest = removalManifest("recordtype");
  assert.ok(manifest, "the SpecSheriff tools keep the removal manifest of the RecordType extension; npm run build writes it");
  const dataStructures = manifest.listingRule!;
  const root = leftBy120(dataStructures);

  const blocked = sheriff(root, "reindex");
  assert.notEqual(blocked.status, 0, blocked.stdout + blocked.stderr);
  assert.match(blocked.stdout + blocked.stderr, /sheriff settings extension recordtype off/);

  const asked = sheriff(root, "settings", "extension", "recordtype", "off");
  assert.equal(asked.status, 1, asked.stdout + asked.stderr);
  assert.match(asked.stdout, /^kind:RecordType$/m);
  assert.match(asked.stdout, /^generator$/m);
  assert.equal(git(root, "status", "--porcelain").stdout, "", "a question left unanswered changes nothing");

  const done = sheriff(root, "settings", "extension", "recordtype", "off", "--defaults");
  assert.equal(done.status, 0, done.stdout + done.stderr);
  assert.match(done.stdout, /^created: tools\/specsheriff-recordtype\.mjs$/m);
  const named = [...done.stdout.matchAll(/^node: [^:]+: (s-[2-9a-hjkmnp-z]{15}) /gm)].map((m) => m[1]!);
  assert.ok(named.length > 0, done.stdout);
  for (const command of ["reindex", "validate"]) {
    const run = sheriff(root, command);
    assert.equal(run.status, 0, `${command}: ${run.stdout}${run.stderr}`);
    if (command === "reindex") assert.equal(run.stdout, "", "sheriff settings writes the files as sheriff reindex writes them, so sheriff reindex writes nothing after it");
  }
  git(root, "add", "-A");
  git(root, "commit", "-qm", "the project leaves the RecordType extension");

  // This release computes the fingerprint of a RecordType node with its kind written as RecordType, whereas release 1.2.0 wrote the kind
  // as recordType, so the owner re-approves each RecordType that was approved under release 1.2.0.
  const approved = sheriff(root, "approve", ...new Set([...named, ...APPROVED.map(sidFor)]));
  assert.equal(approved.status, 0, approved.stdout + approved.stderr);
  const types = sheriff(root, "types");
  assert.equal(types.status, 0, types.stdout + types.stderr);
  for (const [path, text] of Object.entries(expected(dataStructures))) assert.equal(readFileSync(join(root, path), "utf8"), text, path);
  const binding = sheriff(root, "binding");
  assert.equal(binding.status, 0, binding.stdout + binding.stderr);
});

test("@spec s-3vae4cvszzyq6xt in a project that chose the Domains extension, sheriff settings withdraws the choice with the default answers, and the converted specification passes sheriff reindex, sheriff validate and sheriff binding", () => {
  const root = taking({
    "sheriff.config.json": { code: [], tests: [], extensions: [{ name: "domains", chosen: true, by: OWNER }] },
    "specs/orders/00-orders.json": file("orders", "00-orders", node("orders", { kind: "header", level: "core", sections: [], text: "Takes orders.", children: [
      node("intake", { kind: "section", text: "Intake.", children: [node("take")] }),
      node("glossary", { kind: "section", text: "Words.", children: [node("Order", { kind: "term", title: "Order", text: "A request to buy." })] }),
    ] })),
    "specs/billing/00-billing.json": file("billing", "00-billing", node("billing", { kind: "header", level: "core", sections: [], text: "Bills.", refs: [{ type: "consumes", to: sid("intake") }], children: [
      node("charging", { kind: "section", text: "Charging.", children: [node("charge", { text: `Charges each order that §${sid("take")} takes.`, refs: [{ type: "cites", to: sid("take") }] })] }),
    ] })),
    "specs/tech/orders.json": file("tech", "orders", node("orders tech", { kind: "section", title: "orders", text: "How orders are built.", children: [
      node("take built", { refs: [{ type: "implements", to: sid("take") }] }),
    ] })),
  });
  git(root, "init", "-q");
  git(root, "config", "user.email", OWNER);
  git(root, "config", "user.name", "Owner");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "a project that chose the Domains extension");

  const done = sheriff(root, "settings", "extension", "domains", "off", "--defaults");
  assert.equal(done.status, 0, done.stdout + done.stderr);
  const lines = done.stdout.split("\n");
  for (const line of [
    "moved: specs/orders/00-orders.json -> specs/base/orders.json",
    "moved: specs/billing/00-billing.json -> specs/base/billing.json",
    "moved: specs/tech/orders.json -> specs/tech/base.json",
    "created: specs/contracts/terms.json",
  ]) assert.ok(lines.includes(line), `${line}: ${done.stdout}`);
  for (const command of ["reindex", "validate", "binding"]) {
    const run = sheriff(root, command);
    assert.equal(run.status, 0, `${command}: ${run.stdout}${run.stderr}`);
  }
});
