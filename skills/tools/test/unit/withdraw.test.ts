import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { approve } from "../../src/approvals.ts";
import { reindex } from "../../src/reindex.ts";
import { answerAtTerminal, exitPlan, withdraw } from "../../src/withdraw.ts";
import { TESTS_PASS_RULE } from "../../src/model.ts";
import { file, node, OWNER, repo, sid } from "../fixture.ts";
import { git } from "../code-project.ts";

/** The rules of the SpecSheriff guidelines that the procedure links a project's rules to. */
const OWN_GUIDELINES = "s-u7tw6m8npxmv5tu";
const OWN_KINDS = "s-vsh384ybt4w25a2";
const OWN_GENERATORS = "s-km4x4s26kv7pjze";

const read = (root: string, path: string) => JSON.parse(readFileSync(join(root, path), "utf8"));
const write = (root: string, path: string, data: unknown) => {
  mkdirSync(join(root, path, ".."), { recursive: true });
  writeFileSync(join(root, path), JSON.stringify(data, null, 2) + "\n");
};
const find = (data: any, s: string): any => {
  const walk = (nodes: any[]): any => {
    for (const n of nodes ?? []) {
      if (n.sid === s) return n;
      const inner = walk(n.children) ?? walk((n.groups ?? []).flatMap((g: any) => g.rows.flatMap((r: any) => Object.values(r.cells).map((c: any) => c.node).filter(Boolean))));
      if (inner) return inner;
    }
    return undefined;
  };
  return walk(data.nodes);
};

/** The schema of the extension `audit`. It adds a kind, a field, a property of a file, a type of link, a property of a link and a definition. */
const AUDIT_SCHEMA = {
  kinds: { finding: { needsCode: true, schema: { properties: { severity: { type: "string" } }, required: ["severity"] } } },
  fields: { TextRule: { properties: { auditedBy: { $ref: "#/$defs/auditor" } } } },
  file: { properties: { auditor: { type: "string" } } },
  linkTypes: ["audits"],
  link: { properties: { weight: { type: "number" } } },
  $defs: { auditor: { type: "string", minLength: 1 } },
};
const AUDIT_THINGS = ["kind:finding", "property:TextRule.auditedBy", "file-property:auditor", "link-type:audits", "link-property:weight"];

/**
 * A folder holding the removal manifest of the extension `audit` and its generator. The SpecSheriff tools would keep both once
 * the extension is removed from the guidelines.
 */
function removedAudit(): string {
  const dir = mkdtempSync(join(tmpdir(), "sheriff-removed-"));
  write(dir, "audit.json", {
    name: "audit",
    file: file("_guidelines/extensions", "audit", node("audit", { kind: "section", text: "Audits.", children: [node("audit rule"), node("audit listing")] })),
    schema: AUDIT_SCHEMA,
    things: AUDIT_THINGS.map((thing) => ({ thing, states: "ask" })),
    generated: ["specs/_audit/"],
    listingRule: sid("audit listing"),
    generatorRule: { text: "The generator writes the audit's trail.", reason: "The system's code relies on the trail." },
  });
  writeFileSync(join(dir, "audit.mjs"), 'process.stdin.resume(); process.stdin.on("end", () => console.log("[]"));\n');
  return dir;
}

/** The base of the guidelines with the rules that the procedure links a project's rules to. */
const BASE = file("_guidelines", "spec", node("base", { kind: "section", text: "The base.", children: [
  node("when the tests must pass", { sid: TESTS_PASS_RULE }),
  node("own guidelines", { sid: OWN_GUIDELINES }),
  node("own kinds", { sid: OWN_KINDS }),
  node("own generators", { sid: OWN_GENERATORS }),
] }));

/** A project that chose `audit` and uses everything that it added; the plugin no longer delivers the extension. */
function auditProject(): { root: string; removed: string } {
  const removed = removedAudit();
  const root = repo({
    "sheriff.config.json": { code: ["src/**"], tests: ["test/**"], extensions: [{ name: "audit", chosen: true, by: OWNER }] },
    "specs/_guidelines/spec.json": BASE,
    "specs/_guidelines/project.json": file("_guidelines", "project", node("project", { kind: "section", owners: [OWNER], text: "Ours.", children: [
      node("our audits", { text: `Audited as §${sid("audit rule")} says.`, refs: [{ type: "refines", to: sid("audit rule") }, { type: "cites", to: sid("audit rule") }] }),
    ] })),
    "specs/_schema/project.schema.json": { fields: { finding: { properties: { area: { type: "string" } } }, TextRule: { properties: { reviewer: { $ref: "#/$defs/auditor" } } } } },
    "specs/contracts/c.json": { ...file("contracts", "c", node("accounts", { kind: "section", text: "Accounts.", children: [
      node("found", { kind: "finding", severity: "high", area: "money", children: [node("first under found"), node("second under found")] }),
      node("audited", { auditedBy: "Ann", refs: [{ type: "audits", to: sid("found"), weight: 2 }] }),
      node("cites alone", { text: `Kept (§${sid("audit rule")}).`, refs: [{ type: "cites", to: sid("audit rule") }] }),
      node("cites among", { text: `Kept (§${sid("audit rule")}, §${sid("audited")}).`, refs: [{ type: "cites", to: sid("audit rule") }, { type: "cites", to: sid("audited") }] }),
      node("cites last", { text: `Kept (§${sid("audited")}, §${sid("audit rule")}).`, refs: [{ type: "cites", to: sid("audited") }, { type: "cites", to: sid("audit rule") }] }),
      node("cites in text", { text: `As §${sid("audit rule")} says.`, refs: [{ type: "cites", to: sid("audit rule") }] }),
    ] })), auditor: "Bob" },
    "specs/tech/stack.json": file("tech", "stack", node("stack", { kind: "section", text: "The stack.", children: [
      node("trail files", { refs: [{ type: "implements", to: sid("audit listing") }], list: { of: "the files of the trail", members: ["src/trail.ts"] } }),
    ] })),
    "src/trail.ts": "// generated\n",
    "specs/_audit/trail.txt": "generated\n",
  });
  rmSync(join(root, "specs", "_guidelines", "extensions", "audit.json"), { force: true });
  git(root, "init", "-q");
  git(root, "config", "user.email", OWNER);
  git(root, "config", "user.name", "Owner");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "first");
  return { root, removed };
}

const DEFAULTS = { defaults: true };

test("@spec s-tp6yqmw7mzcp6dd finds each node of a kind that the extension adds, each property that it adds to a kind, to a file or to a link, each link of a type that it adds, each link to and each citation of its nodes, and each use of it in the project's extension of the schema", () => {
  const { root, removed } = auditProject();
  const plan = exitPlan(root, "audit", { removed })!;
  const uses = plan.uses.map((u) => `${u.thing ?? "-"} @ ${u.where}`);
  const has = (thing: string, where: string | RegExp) => assert.ok(uses.some((u) => u.startsWith(thing + " @ ") && (typeof where === "string" ? u.includes(where) : where.test(u))), `${thing} at ${where}: ${uses.join("\n")}`);
  has("kind:finding", sid("found"));
  has("kind:finding", /severity/);
  has("property:TextRule.auditedBy", sid("audited"));
  has("file-property:auditor", "specs/contracts/c.json");
  has("link-type:audits", sid("audited"));
  has("link-property:weight", sid("audited"));
  has("-", sid("cites alone"));
  has("-", sid("our audits"));
  has("-", "specs/_schema/project.schema.json: /fields/TextRule/properties/reviewer/$ref");
  has("kind:finding", "specs/_schema/project.schema.json: /fields/finding");
});

test("@spec s-tp6yqmw7mzcp6dd searches a node in a cell of a TableRule as it searches any other node, finds the generated files of an extension removed from the guidelines through its removal manifest, reads the paths of the generated files of the system's code from the project's rule that lists them, and leaves the archive as it is", () => {
  const { root, removed } = auditProject();
  const data = read(root, "specs/contracts/c.json");
  data.nodes[0].children.push(node("a table", { kind: "TableRule", columns: [{ key: "a", heading: "A", holds: "node" }], groups: [{ heading: null, rows: [{ cells: { a: { node: { location: "", sid: sid("in a cell"), kind: "finding", severity: "low", status: "draft", text: "A cell.", refs: [] } } } }] }] }));
  write(root, "specs/contracts/c.json", data);
  write(root, "specs/_archive/contracts.json", { schemaVersion: data.schemaVersion, archive: [{ location: "1", kind: "finding", severity: "low", title: "old", text: "Old.", archived: { date: "2026-01-01", reason: "gone" } }] });
  const plan = exitPlan(root, "audit", { removed })!;
  const uses = plan.uses.map((u) => `${u.thing ?? "-"} @ ${u.where}`).join("\n");
  assert.match(uses, new RegExp(`kind:finding @ .*${sid("in a cell")}`));
  assert.match(uses, /specs\/_audit\//);
  assert.match(uses, /generator @ src\/trail\.ts/);
  assert.doesNotMatch(uses, /_archive/);
});

test("@spec s-u5z2bkz75s42eqs asks one question about each thing that the extension's table or its removal manifest marks as asked about and that the project uses, and one about all the generated files of the system's code, keep and take-over being the default answers", () => {
  const { root, removed } = auditProject();
  const plan = exitPlan(root, "audit", { removed })!;
  assert.deepEqual(plan.questions.map((q) => q.name).sort(), [...AUDIT_THINGS, "generator"].sort());
  for (const q of plan.questions) {
    assert.deepEqual(q.answers, q.name === "generator" ? ["take-over", "keep-files"] : ["keep", "delete"], q.name);
    assert.equal(q.byDefault, q.answers[0]);
  }
  // A thing that the project does not use raises no question.
  const data = read(root, "specs/contracts/c.json");
  delete data.auditor;
  write(root, "specs/contracts/c.json", data);
  assert.ok(!exitPlan(root, "audit", { removed })!.questions.some((q) => q.name === "file-property:auditor"));
});

test("@spec s-u5z2bkz75s42eqs where the answer is 'delete', deletes each link of the type with each citation of the linked node, deletes the links to each node of the kind, puts the node's children in the node's place in the order they had under it, and moves the node to the archive if it was ever approved", async () => {
  const { root, removed } = auditProject();
  approve(root, [sid("found")], { me: OWNER });
  git(root, "commit", "-qam", "approved");
  const answers = { "kind:finding": "delete", "link-type:audits": "delete", "property:TextRule.auditedBy": "delete", "file-property:auditor": "delete", "link-property:weight": "delete", generator: "keep-files" };
  const out = await withdraw(root, "audit", { me: OWNER, answers, removed });
  assert.equal(out.recorded, true, JSON.stringify(out));
  const data = read(root, "specs/contracts/c.json");
  assert.equal(find(data, sid("found")), undefined);
  assert.deepEqual(data.nodes[0].children.slice(0, 2).map((n: any) => n.sid), [sid("first under found"), sid("second under found")]);
  assert.equal(find(data, sid("audited")).refs.some((r: any) => r.type === "audits"), false);
  assert.equal(find(data, sid("audited")).auditedBy, undefined);
  assert.equal(data.auditor, undefined);
  const archived = JSON.stringify(read(root, "specs/_archive/contracts.json"));
  assert.ok(archived.includes('"found"') || archived.includes("What found requires."), archived);
});

test("@spec s-ffx7sr4aqdjszwp deletes each link from a node of the project to a node of the extension and each citation of the linked node in that node, with its parentheses, with the comma that joins it to the next citation, or alone", async () => {
  const { root, removed } = auditProject();
  const out = await withdraw(root, "audit", { me: OWNER, ...DEFAULTS, removed });
  assert.equal(out.recorded, true, JSON.stringify(out));
  const data = read(root, "specs/contracts/c.json");
  assert.equal(find(data, sid("cites alone")).text, "Kept.");
  assert.equal(find(data, sid("cites among")).text, `Kept (§${sid("audited")}).`);
  assert.equal(find(data, sid("cites last")).text, `Kept (§${sid("audited")}).`);
  assert.equal(find(data, sid("cites in text")).text, "As  says.");
  for (const name of ["cites alone", "cites among", "cites last", "cites in text"]) {
    assert.ok(!(find(data, sid(name)).refs ?? []).some((r: any) => r.to === sid("audit rule")), name);
  }
});

test("@spec s-ffx7sr4aqdjszwp adds a refines link to the rule on a project's own guidelines from a rule of the project's own guidelines that is left without the refines link it needs", async () => {
  const { root, removed } = auditProject();
  await withdraw(root, "audit", { me: OWNER, ...DEFAULTS, removed });
  const ours = find(read(root, "specs/_guidelines/project.json"), sid("our audits"));
  assert.deepEqual(ours.refs.filter((r: any) => r.type === "refines").map((r: any) => r.to), [OWN_GUIDELINES]);
  assert.equal(ours.text, "Audited as  says.");
});

test("@spec s-mrhytjapdgd9esz where the answer is 'keep', declares each kept thing in the project's extension of the schema under its name and with its definition, declares each definition that the project's extension of the schema refers to, and keeps the project's fields of a kept kind", async () => {
  const { root, removed } = auditProject();
  const out = await withdraw(root, "audit", { me: OWNER, ...DEFAULTS, removed });
  assert.equal(out.recorded, true, JSON.stringify(out));
  const ext = read(root, "specs/_schema/project.schema.json");
  assert.deepEqual(ext.kinds.finding, AUDIT_SCHEMA.kinds.finding);
  assert.deepEqual(ext.fields.TextRule.properties.auditedBy, AUDIT_SCHEMA.fields.TextRule.properties.auditedBy);
  assert.deepEqual(ext.fields.TextRule.properties.reviewer, { $ref: "#/$defs/auditor" });
  assert.deepEqual(ext.fields.finding, { properties: { area: { type: "string" } } });
  assert.deepEqual(ext.file.properties.auditor, AUDIT_SCHEMA.file.properties.auditor);
  assert.deepEqual(ext.linkTypes, ["audits"]);
  assert.deepEqual(ext.link.properties.weight, AUDIT_SCHEMA.link.properties.weight);
  assert.deepEqual(ext.$defs.auditor, AUDIT_SCHEMA.$defs.auditor);
});

test("@spec s-mrhytjapdgd9esz where it keeps a kind of node, adds one rule at the end of the project's own guidelines that refines the rule on a project's own kinds and lists each kept kind with its needsCode", async () => {
  const { root, removed } = auditProject();
  await withdraw(root, "audit", { me: OWNER, ...DEFAULTS, removed });
  const rules = read(root, "specs/_guidelines/project.json").nodes[0].children;
  const added = rules.find((n: any) => n.title === "The kinds of node kept from the audit extension");
  assert.ok(added, JSON.stringify(rules.map((n: any) => n.title)));
  assert.equal(added.text, "The project keeps these kinds of node, which the audit extension added, as its own.");
  assert.equal(added.reason, "The project's nodes of these kinds keep their meaning after the project stops using the audit extension.");
  assert.deepEqual(added.list, { of: "the kinds of node kept from the audit extension", property: "name", members: [{ name: "finding", needsCode: true }] });
  assert.ok(added.refs.some((r: any) => r.type === "refines" && r.to === OWN_KINDS));
  assert.equal(added.status, "draft");
});

test("@spec s-mrhytjapdgd9esz deletes the project's fields of a kind that it deletes", async () => {
  const { root, removed } = auditProject();
  await withdraw(root, "audit", { me: OWNER, answers: { "kind:finding": "delete" }, defaults: true, removed });
  const ext = read(root, "specs/_schema/project.schema.json");
  assert.equal(ext.fields.finding, undefined);
  assert.equal(ext.kinds?.finding, undefined);
});

test("@spec s-6v94ked34hvkb7n where the answer is 'take-over', writes the extension's generator to tools/specsheriff-<name>.mjs, adds the rule that lists it to the project's own guidelines, and adds the generator to sheriff.config.json with that rule's sid, its command and its code", async () => {
  const { root, removed } = auditProject();
  const out = await withdraw(root, "audit", { me: OWNER, ...DEFAULTS, removed });
  assert.equal(out.recorded, true, JSON.stringify(out));
  assert.equal(readFileSync(join(root, "tools/specsheriff-audit.mjs"), "utf8"), readFileSync(join(removed, "audit.mjs"), "utf8"));
  const rules = read(root, "specs/_guidelines/project.json").nodes[0].children;
  const added = rules.at(-1);
  assert.equal(added.title, "The generator kept from the audit extension");
  assert.equal(added.text, "The generator writes the audit's trail.");
  assert.equal(added.reason, "The system's code relies on the trail.");
  assert.deepEqual(added.list, { of: "the generators kept from the audit extension", property: "name", members: [{ name: "audit" }] });
  assert.ok(added.refs.some((r: any) => r.type === "refines" && r.to === OWN_GENERATORS));
  assert.match(added.sid, /^s-[23456789abcdefghjkmnpqrstuvwxyz]{15}$/);
  const config = read(root, "sheriff.config.json");
  assert.deepEqual(config.generators, [{ rule: added.sid, name: "audit", command: "node tools/specsheriff-audit.mjs src/trail.ts", code: ["tools/specsheriff-audit.mjs"] }]);
});

test("@spec s-6v94ked34hvkb7n refuses to withdraw the choice where tools/specsheriff-<name>.mjs already exists or a pattern of the system's code or of its tests matches that path, naming the path, and changes nothing", async () => {
  const { root, removed } = auditProject();
  mkdirSync(join(root, "tools"), { recursive: true });
  writeFileSync(join(root, "tools/specsheriff-audit.mjs"), "// ours\n");
  const before = readFileSync(join(root, "specs/contracts/c.json"), "utf8");
  const exists = await withdraw(root, "audit", { me: OWNER, ...DEFAULTS, removed });
  assert.equal(exists.recorded, false);
  assert.match(exists.refused.join("\n"), /tools\/specsheriff-audit\.mjs/);
  assert.equal(readFileSync(join(root, "specs/contracts/c.json"), "utf8"), before);
  rmSync(join(root, "tools"), { recursive: true });
  const config = read(root, "sheriff.config.json");
  write(root, "sheriff.config.json", { ...config, code: ["src/**", "tools/**"] });
  const taken = await withdraw(root, "audit", { me: OWNER, ...DEFAULTS, removed });
  assert.equal(taken.recorded, false);
  assert.match(taken.refused.join("\n"), /tools\/specsheriff-audit\.mjs/);
});

test("@spec s-n4ny597qdv9c9bu deletes what the SpecSheriff tools generated for the extension, records the entry that withdraws the choice, rewrites the files as sheriff reindex writes them, reports what it changed, listing first the nodes that an owner must approve, and stages nothing", async () => {
  const { root, removed } = auditProject();
  const out = await withdraw(root, "audit", { me: OWNER, ...DEFAULTS, removed });
  assert.equal(out.recorded, true, JSON.stringify(out));
  assert.equal(existsSync(join(root, "specs/_audit")), false);
  assert.deepEqual(read(root, "sheriff.config.json").extensions.at(-1), { name: "audit", chosen: false, by: OWNER });
  const before = readFileSync(join(root, "specs/contracts/c.json"), "utf8");
  reindex(root);
  assert.equal(readFileSync(join(root, "specs/contracts/c.json"), "utf8"), before, "sheriff reindex would rewrite a file that the procedure wrote");
  assert.ok(out.report.deleted.includes("specs/_audit/"), JSON.stringify(out.report));
  assert.ok(out.report.created.includes("tools/specsheriff-audit.mjs"), JSON.stringify(out.report));
  assert.ok(out.report.rewritten.includes("specs/contracts/c.json"), JSON.stringify(out.report));
  const reworded = [sid("cites alone"), sid("cites among"), sid("cites last"), sid("cites in text"), sid("our audits")];
  for (const s of reworded) assert.ok(out.report.nodes.some((n) => n.includes(s)), `${s}: ${JSON.stringify(out.report.nodes)}`);
  assert.ok(out.report.nodes.findIndex((n) => n.includes(sid("our audits"))) < out.report.nodes.findIndex((n) => n.includes(sid("cites alone"))), "a rule of the project's own guidelines needs an owner's approval before a commit is accepted, so it comes first");
  assert.equal(git(root, "diff", "--cached", "--name-only").stdout, "", "the procedure stages nothing");
  assert.equal(git(root, "log", "--oneline").stdout.trim().split("\n").length, 1, "the procedure commits nothing");
});

test("@spec s-n4ny597qdv9c9bu leaves every file as it was where it cannot complete every step", async () => {
  const { root, removed } = auditProject();
  // A property that no schema declares makes sheriff reindex refuse once the procedure has written the files.
  const data = read(root, "specs/contracts/c.json");
  find(data, sid("audited")).colour = "red";
  write(root, "specs/contracts/c.json", data);
  git(root, "commit", "-qam", "a property that no schema declares");
  const out = await withdraw(root, "audit", { me: OWNER, ...DEFAULTS, removed });
  assert.equal(out.recorded, false, JSON.stringify(out));
  assert.equal(git(root, "status", "--porcelain").stdout, "", "a file changed");
});

test("@spec s-n4ny597qdv9c9bu refuses to withdraw the choice of an extension for which the installed plugin delivers neither the extension's file nor its removal manifest, naming the extension", async () => {
  const { root } = auditProject();
  const empty = mkdtempSync(join(tmpdir(), "sheriff-removed-"));
  assert.equal(exitPlan(root, "audit", { removed: empty }), null);
  const out = await withdraw(root, "audit", { me: OWNER, ...DEFAULTS, removed: empty });
  assert.equal(out.recorded, false);
  assert.match(out.refused.join("\n"), /"audit"/);
});

test("@spec s-uaxjwt95syhebmw at a terminal, asks each question that no argument answers, one at a time, showing the uses that it covers and what each answer does, and takes the default answer where Enter is pressed", async () => {
  const { root, removed } = auditProject();
  const plan = exitPlan(root, "audit", { removed })!;
  const asked: string[] = [];
  const answers = await answerAtTerminal(plan.questions, { "kind:finding": "delete" }, async (prompt) => {
    asked.push(prompt);
    return prompt.includes("link-type:audits") ? "delete" : "";
  });
  assert.equal(asked.length, plan.questions.length - 1);
  assert.ok(!asked.some((p) => p.includes("kind:finding")));
  assert.ok(asked.every((p) => /keep|take-over/.test(p) && /delete|keep-files/.test(p)), asked.join("\n---\n"));
  assert.ok(asked.some((p) => p.includes(sid("audited"))), "a question shows the uses that it covers");
  assert.equal(answers["kind:finding"], "delete");
  assert.equal(answers["link-type:audits"], "delete");
  assert.equal(answers["file-property:auditor"], "keep");
  assert.equal(answers.generator, "take-over");
});

/**
 * A project that chose the Domains extension. One of its two domains uses the other, and one defines a term. One domain has a
 * part of the technical appendix named after it.
 */
function domainsProject({ contracts = true } = {}): string {
  const root = repo({
    "sheriff.config.json": { code: ["src/**"], tests: ["test/**"], extensions: [{ name: "domains", chosen: true, by: OWNER }] },
    "specs/_guidelines/spec.json": BASE,
    "specs/_guidelines/project.json": file("_guidelines", "project", node("project", { kind: "section", owners: [OWNER], text: "Ours." })),
    "specs/orders/00-orders.json": file("orders", "00-orders", node("orders", { kind: "header", owners: ["orders@example.org"], level: "core", sections: [], text: "Takes orders.", children: [
      node("intake", { kind: "section", text: "Intake.", children: [node("take")] }),
      node("glossary", { kind: "section", text: "Words.", children: [node("Order", { kind: "term", title: "Order", text: "A request to buy." })] }),
    ] })),
    "specs/orders/10-shipping.json": file("orders", "10-shipping", node("shipping", { kind: "section", text: "Shipping.", children: [node("ship")] })),
    "specs/billing/00-billing.json": file("billing", "00-billing", node("billing", { kind: "header", level: "core", sections: [], text: "Bills.", refs: [{ type: "consumes", to: sid("intake") }], children: [
      node("charging", { kind: "section", text: "Charging.", children: [node("charge")] }),
    ] })),
    ...(contracts ? {
      "specs/contracts/b.json": file("contracts", "b", node("contracts b", { kind: "section", text: "Second.", children: [node("in b")] })),
      "specs/contracts/a.json": file("contracts", "a", node("contracts a", { kind: "section", text: "First.", children: [node("in a")] }), node("contracts a2", { kind: "section", text: "Also first." })),
    } : {}),
    "specs/tech/orders.json": file("tech", "orders",
      node("orders tech", { kind: "section", title: "orders", text: "How orders are built.", children: [node("intake tech", { kind: "section", title: "intake", text: "Intake.", children: [node("take built", { refs: [{ type: "implements", to: sid("take") }] })] })] }),
      node("shipping tech", { kind: "section", title: "shipping", text: "Shipping.", children: [node("ship built", { refs: [{ type: "implements", to: sid("ship") }] })] })),
  });
  reindex(root);
  git(root, "init", "-q");
  git(root, "config", "user.email", OWNER);
  git(root, "config", "user.name", "Owner");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "first");
  return root;
}

test("@spec s-3vae4cvszzyq6xt converts each domain into a section of the base specification in specs/base/<domain>.json, which keeps the header's properties except its kind and its index of sections, and holds the header's children and the top-level nodes of the domain's other files in the order of their locations", async () => {
  const root = domainsProject();
  const out = await withdraw(root, "domains", { me: OWNER, ...DEFAULTS });
  assert.equal(out.recorded, true, JSON.stringify(out));
  const orders = read(root, "specs/base/orders.json");
  assert.equal(orders.scope, "base");
  assert.equal(orders.nodes.length, 1);
  const [section] = orders.nodes;
  assert.equal(section.sid, sid("orders"));
  assert.equal(section.kind, "section");
  assert.equal(section.title, "orders");
  assert.equal(section.text, "Takes orders.");
  assert.deepEqual(section.owners, ["orders@example.org"]);
  assert.equal(section.level, "core");
  assert.equal(section.sections, undefined);
  assert.deepEqual(section.children.map((n: any) => n.sid), [sid("intake"), sid("shipping")]);
  assert.equal(existsSync(join(root, "specs/orders")), false);
  assert.equal(existsSync(join(root, "specs/billing")), false);
  assert.ok(existsSync(join(root, "specs/base/billing.json")));
});

test("@spec s-3vae4cvszzyq6xt moves each term of a domain to the end of the first top-level node of the first file of specs/contracts/, and deletes each section that the move leaves with no nodes", async () => {
  const root = domainsProject();
  await withdraw(root, "domains", { me: OWNER, ...DEFAULTS });
  const a = read(root, "specs/contracts/a.json");
  assert.deepEqual(a.nodes[0].children.map((n: any) => n.sid), [sid("in a"), sid("Order")]);
  assert.equal(find(read(root, "specs/base/orders.json"), sid("glossary")), undefined);
});

test("@spec s-3vae4cvszzyq6xt where the project has no file in specs/contracts/, first writes specs/contracts/terms.json with one top-level section titled Terms", async () => {
  const root = domainsProject({ contracts: false });
  await withdraw(root, "domains", { me: OWNER, ...DEFAULTS });
  const terms = read(root, "specs/contracts/terms.json");
  assert.equal(terms.nodes.length, 1);
  assert.equal(terms.nodes[0].kind, "section");
  assert.equal(terms.nodes[0].title, "Terms");
  assert.equal(terms.nodes[0].text, "The terms that the specification defines.");
  assert.deepEqual(terms.nodes[0].children.map((n: any) => n.sid), [sid("Order")]);
});

test("@spec s-3vae4cvszzyq6xt moves specs/tech/<domain>.json into specs/tech/base.json, writing that file where the project has none, as a section with the title of the domain's header that holds the children of the file's first top-level node and then its other top-level nodes", async () => {
  const root = domainsProject();
  await withdraw(root, "domains", { me: OWNER, ...DEFAULTS });
  assert.equal(existsSync(join(root, "specs/tech/orders.json")), false);
  const base = read(root, "specs/tech/base.json");
  assert.equal(base.nodes.length, 1);
  assert.equal(base.nodes[0].title, "base");
  assert.equal(base.nodes[0].text, "How the base specification is built.");
  const moved = base.nodes[0].children.at(-1);
  assert.equal(moved.sid, sid("orders tech"));
  assert.equal(moved.kind, "section");
  assert.equal(moved.title, "orders");
  assert.deepEqual(moved.children.map((n: any) => n.sid), [sid("intake tech"), sid("shipping tech")]);
});

test("@spec s-xsuc8k8sj358z8f asks only about a domain's level and the consumes links, and with the default answers keeps the level as a property of the section and consumes as the project's own type of link", async () => {
  const root = domainsProject();
  assert.deepEqual(exitPlan(root, "domains")!.questions.map((q) => q.name).sort(), ["link-type:consumes", "property:header.level"]);
  await withdraw(root, "domains", { me: OWNER, ...DEFAULTS });
  const ext = read(root, "specs/_schema/project.schema.json");
  assert.deepEqual(ext.linkTypes, ["consumes"]);
  assert.equal(ext.fields.section.properties.level.type, "string");
  assert.ok(read(root, "specs/base/billing.json").nodes[0].refs.some((r: any) => r.type === "consumes" && r.to === sid("intake")));
});

test("@spec s-xsuc8k8sj358z8f where the answer is 'delete', deletes each domain's level and each consumes link", async () => {
  const root = domainsProject();
  const out = await withdraw(root, "domains", { me: OWNER, answers: { "property:header.level": "delete", "link-type:consumes": "delete" } });
  assert.equal(out.recorded, true, JSON.stringify(out));
  const billing = read(root, "specs/base/billing.json").nodes[0];
  assert.equal(billing.level, undefined);
  assert.ok(!billing.refs.some((r: any) => r.type === "consumes"));
  assert.equal(existsSync(join(root, "specs/_schema/project.schema.json")), false);
});

test("@spec s-c63ufvy8z4ypkej asks nothing and deletes the map and the human-readable export", async () => {
  const root = repo({
    "sheriff.config.json": { code: [], tests: [], extensions: [{ name: "views", chosen: true, by: OWNER }] },
    "specs/_guidelines/spec.json": BASE,
    "specs/_guidelines/project.json": file("_guidelines", "project", node("project", { kind: "section", owners: [OWNER], text: "Ours." })),
    "specs/contracts/c.json": file("contracts", "c", node("c", { kind: "section", text: "C." })),
  });
  writeFileSync(join(root, ".gitignore"), "specs/_map/\nmd-version/\n");
  mkdirSync(join(root, "specs/_map"), { recursive: true });
  writeFileSync(join(root, "specs/_map/index.html"), "<html></html>\n");
  mkdirSync(join(root, "md-version"), { recursive: true });
  writeFileSync(join(root, "md-version/c.md"), "# C\n");
  reindex(root);
  git(root, "init", "-q");
  git(root, "config", "user.email", OWNER);
  git(root, "add", "-A");
  git(root, "commit", "-qm", "first");
  assert.deepEqual(exitPlan(root, "views")!.questions, []);
  const out = await withdraw(root, "views", { me: OWNER });
  assert.equal(out.recorded, true, JSON.stringify(out));
  assert.equal(existsSync(join(root, "specs/_map")), false);
  assert.equal(existsSync(join(root, "md-version")), false);
});

test("@spec s-uaxjwt95syhebmw with no terminal attached, changes nothing where a question is left unanswered, and lists every question with its name, the uses that it covers, its answers, what each does and the default", async () => {
  const { root, removed } = auditProject();
  const out = await withdraw(root, "audit", { me: OWNER, answers: { "kind:finding": "keep" }, removed });
  assert.equal(out.recorded, false);
  assert.equal(git(root, "status", "--porcelain").stdout, "");
  const text = out.unanswered!.join("\n");
  for (const name of [...AUDIT_THINGS, "generator"]) assert.ok(text.includes(name), `${name}: ${text}`);
  assert.match(text, /kind:finding.*answered: keep/);
  assert.match(text, /default: keep/);
  assert.match(text, /default: take-over/);
  assert.ok(text.includes(sid("audited")), text);
});

test("@spec s-uaxjwt95syhebmw refuses an answer that names no question, and an answer that the question does not offer", async () => {
  const { root, removed } = auditProject();
  const bad = await withdraw(root, "audit", { me: OWNER, answers: { "kind:nosuch": "keep" }, defaults: true, removed });
  assert.equal(bad.recorded, false);
  assert.match(bad.refused.join("\n"), /kind:nosuch/);
  const wrong = await withdraw(root, "audit", { me: OWNER, answers: { generator: "keep" }, defaults: true, removed });
  assert.equal(wrong.recorded, false);
  assert.match(wrong.refused.join("\n"), /generator.*take-over.*keep-files/);
});
