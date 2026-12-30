import { test } from "node:test";
import assert from "node:assert/strict";
import { reindex } from "../../src/reindex.ts";
import { loadSpecification, type SpecNode } from "../../src/spec-files.ts";
import { nodeMarkdown, show, todos, WITHOUT_LINKS } from "../../src/show.ts";
import { file, NONE, node, OWNER, repo, sid, table } from "../fixture.ts";
import { REPO } from "../repo.ts";

const spec = loadSpecification(REPO);

/** A section holding a node of a project's own kind, a term linked to it and a rule with a list and metadata. */
function fixture() {
  const root = repo({
    "specs/_schema/project.schema.json": { kinds: { bill: { needsCode: true, schema: { properties: { fields: { type: "array" } } } } } },
    "specs/contracts/c.json": file("contracts", "c", node("billing", { kind: "section", text: "Billing.", children: [
      node("Bill", { kind: "bill", text: "A bill.", fields: [{ name: "total", type: { is: "whole number" }, required: true, text: "The sum owed." }] }),
      node("payer", { kind: "term", text: "Whoever pays.", refs: [{ type: "term-relation", to: sid("Bill"), ratio: "1:0..*" }] }),
      node("billed rule", { reason: "Because.", list: { of: "the currencies", members: ["EUR"] }, meta: { todos: [{ date: "2026-11-02", by: "owner@example.org", text: "Add USD." }] } }),
    ] })),
  });
  reindex(root);
  return loadSpecification(root);
}

test("@spec s-k4nqjr96ux7a5m7 shows a node found by its sid with every value its file holds, each that is not text under its key as JSON", () => {
  const spec = fixture();
  for (const name of ["Bill", "payer", "billed rule"]) {
    const { location, sid: s, kind, title, status, text, reason, refs, children, ...rest } = spec.nodes.get(sid(name))!.node as SpecNode;
    const out = show(spec, s);
    assert.ok(out.startsWith(`# ${location} ${title}\n\n\`${s}\` · ${kind} · draft\n\n${text}\n`), name);
    if (reason) assert.ok(out.includes(reason), name);
    for (const [k, v] of Object.entries(rest)) assert.ok(out.includes(`**${k}:**`) && out.includes(typeof v === "string" ? v : JSON.stringify(v, null, 2)), `${name}: ${k}`);
  }
});

/**
 * A section that contains a TableRule and then a rule. The TableRule has two groups of one row each. The first cell of each
 * row contains a node, and the text cell of the first row contains a line break. The node in the first row has a todo, and
 * the rule after the TableRule cites that node.
 */
function tabled() {
  const cell = (n: string) => {
    const { title: _, ...rest } = node(n);
    return rest;
  };
  const root = repo({
    "specs/contracts/c.json": file("contracts", "c", node("checks", { kind: "section", text: "Checks.", children: [
      node("checks table", {
        kind: "TableRule",
        text: "What is checked, and what a failure costs.",
        columns: [{ key: "check", heading: "What is checked", holds: "node" }, { key: "cost", heading: "On failure", holds: "text" }],
        groups: [
          { heading: "On a commit", rows: [{ cells: { check: { node: { ...cell("first check"), meta: { todos: [{ date: "2026-11-29", by: "owner@example.org", text: "Name the file." }] } } }, cost: { text: "refused\nand named" } } }] },
          { heading: "On a push", rows: [{ cells: { check: { node: { ...cell("second check"), text: "Either | or.\nThen stop." } }, cost: { text: "reported | listed" } } }] },
        ],
      }),
      node("citing rule", { text: `Cites §${sid("first check")}.`, refs: [{ type: "cites", to: sid("first check") }] }),
    ] })),
  });
  reindex(root);
  return loadSpecification(root);
}

test("@spec s-2dhbqy43tcm6qj2 shows a node in a cell of a TableRule, found by its sid or by its location", () => {
  const spec = tabled();
  const at = spec.nodes.get(sid("first check"))!.node.location;
  assert.equal(show(spec, sid("first check")), show(spec, at));
  assert.ok(show(spec, at).includes("What first check requires."));
});

test("@spec s-k4nqjr96ux7a5m7 writes a node in a cell with its location alone as its heading, and its column, its group and the text cells of its row before its text", () => {
  const spec = tabled();
  const at = spec.nodes.get(sid("first check"))!.node.location;
  const out = show(spec, sid("first check"));
  assert.equal(out.split("\n")[0], `# ${at}`);
  const place = "- column: What is checked\n- group: On a commit\n- On failure: refused<br>and named";
  assert.ok(out.includes(place), out);
  assert.ok(out.indexOf(place) < out.indexOf("What first check requires."), out);
});

test("@spec s-k4nqjr96ux7a5m7 writes for sheriff guide a node and each node under it without their links, their approvals and their metadata", () => {
  const spec = fixture();
  const at = (name: string) => spec.nodes.get(sid(name))!.node;
  at("billed rule").approval = { fingerprint: "a fingerprint", by: OWNER };
  const forGuide = (name: string) => nodeMarkdown(spec, at(name), 1, WITHOUT_LINKS);
  const left = [` ← ${sid("payer")}`, ` → ${sid("Bill")}`, "**Links:**", "**meta:**", "Add USD.", "**approval:**", "a fingerprint"];
  const whole = nodeMarkdown(spec, at("billing"), 1);
  for (const each of left) assert.ok(whole.includes(each) && !forGuide("billing").includes(each), each);
  for (const name of ["Bill", "payer", "billed rule"]) assert.ok(forGuide("billing").includes(forGuide(name).slice(2)), name);
});

test("@spec s-k4nqjr96ux7a5m7 names a node at the other end of a link by its sid and location alone where that node is in a cell", () => {
  const spec = tabled();
  const at = spec.nodes.get(sid("first check"))!.node.location;
  const out = nodeMarkdown(spec, spec.nodes.get(sid("citing rule"))!.node, 1);
  assert.ok(out.split("\n").includes(`- cites → ${sid("first check")} ${at}`), out);
});

test("@spec s-fprt8xysafzjqv9 names the node that holds a todo by its sid and location alone where that node is in a cell and so has no title", () => {
  const spec = tabled();
  const at = spec.nodes.get(sid("first check"))!.node.location;
  assert.equal(todos(spec), `2026-11-29 · owner@example.org\nName the file.\n${sid("first check")} · ${at}\n`);
});

test("@spec s-k4nqjr96ux7a5m7 writes the columns and groups of a TableRule as a table for each group, each node's cell holding its location and its text, and the nodes in its cells after it", () => {
  const spec = tabled();
  const at = (name: string) => spec.nodes.get(sid(name))!.node.location;
  const table = spec.nodes.get(sid("checks table"))!.node;
  const out = nodeMarkdown(spec, table, 1);
  assert.ok(out.includes(`**On a commit**\n\n| What is checked | On failure |\n|---|---|\n| ${at("first check")} What first check requires. | refused<br>and named |`), out);
  assert.ok(out.includes(`**On a push**\n\n| What is checked | On failure |\n|---|---|\n| ${at("second check")} Either \\| or.<br>Then stop. | reported \\| listed |`), out);
  assert.ok(!out.includes('"groups"') && !out.includes('"columns"'), out);
  assert.ok(out.indexOf(`## ${at("first check")}\n`) > out.indexOf("**On a push**"), out);
  assert.ok(out.indexOf(`## ${at("first check")}\n`) < out.indexOf(`## ${at("second check")}\n`), out);
});

test("@spec s-k4nqjr96ux7a5m7 writes the table of a TableRule and a node in one of its cells without a group heading where the rows are not grouped", () => {
  const root = repo({ "specs/contracts/c.json": file("contracts", "c", node("plain checks", { kind: "section", text: "Checks.", children: [table("plain table", [["plain check", "refused"], ["other check", "reported"]], { children: [node("plain child"), node("other child")] })] })) });
  reindex(root);
  const spec = loadSpecification(root);
  const at = (name: string) => spec.nodes.get(sid(name))!.node.location;
  const out = nodeMarkdown(spec, spec.nodes.get(sid("plain table"))!.node, 1);
  const rows = `| ${at("plain check")} What plain check requires. | refused |\n| ${at("other check")} What other check requires. | reported |`;
  assert.ok(out.includes(`· TableRule · draft\n\nWhat plain table requires.\n\n| What is checked | On failure |\n|---|---|\n${rows}\n\n## `), out);
  const under = [`${at("plain child")} plain child`, `${at("other child")} other child`, at("plain check"), at("other check")];
  assert.deepEqual([...out.matchAll(/^## (.+)$/gm)].map((m) => m[1]), under, "the children of the TableRule come first, then the nodes in its cells");
  assert.ok(out.includes("\n\n- column: What is checked\n- On failure: refused\n\nWhat plain check requires."), out);
});

test("@spec s-2dhbqy43tcm6qj2 shows a node alone, without the nodes under it", () => {
  const spec = fixture();
  const out = show(spec, sid("billing"));
  assert.ok(out.includes("Billing.") && !out.includes("A bill.") && !out.includes("# "+ spec.nodes.get(sid("Bill"))!.node.location));
  assert.doesNotMatch(show(tabled(), sid("checks table")), /^## /m, "nor the nodes in the cells of a TableRule");
});

test("@spec s-2dhbqy43tcm6qj2 shows a node found by its location the same as by its sid", () => {
  const node = spec.nodes.get("s-kag2m9tzdnduxdx")!.node;
  assert.equal(show(spec, node.location), show(spec, "s-kag2m9tzdnduxdx"));
});

test("@spec s-k4nqjr96ux7a5m7 names every link a node makes or receives by its type, its direction, its ratio and the sid, location and title of the node at the other end", () => {
  const node = spec.nodes.get("s-kag2m9tzdnduxdx")!.node;
  const out = show(spec, "s-kag2m9tzdnduxdx");
  for (const r of node.refs) {
    const other = spec.nodes.get((r.to ?? r.from)!)!.node;
    const named = other.title ? `${other.sid} ${other.location} ${other.title}` : `${other.sid} ${other.location}`;
    assert.ok(out.split("\n").includes(`- ${r.type} ${r.to ? "→" : "←"} ${named}`), `${r.type} ${other.location}`);
  }
  const terms = fixture();
  assert.ok(show(terms, sid("Bill")).includes(`- term-relation 0..*:1 ← ${sid("payer")} ${terms.nodes.get(sid("payer"))!.node.location} payer\n`));
});

test("@spec s-2dhbqy43tcm6qj2 refuses an argument that is no node's sid or location, naming it", () => {
  for (const key of [NONE, "no/such/location"]) assert.throws(() => show(spec, key), new RegExp(`${key}: no node`));
});

/**
 * A specification in which the rule "middle" has links in both directions. It cites two rules and has no other link to them. It both
 * cites and implements a third rule. It refines a fourth rule, "refined", which has a child and metadata and cites "middle" in
 * turn. Two more rules link to "middle": one only cites it, and the other both cites and implements it.
 */
function linked() {
  const to = (type: string, name: string) => ({ type, to: sid(name) });
  const root = repo({
    "specs/contracts/c.json": file("contracts", "c", node("linked rules", { kind: "section", text: "Linked rules.", children: [
      node("citing middle", { refs: [to("cites", "middle")] }),
      node("implementing middle", { refs: [to("cites", "middle"), to("implements", "middle")] }),
      node("middle", { refs: [to("cites", "cited too"), to("refines", "refined"), to("cites", "implemented"), to("implements", "implemented"), to("cites", "only cited")], children: [node("under middle")] }),
      node("only cited"),
      node("implemented"),
      node("refined", {
        refs: [to("cites", "only cited"), to("cites", "middle")],
        meta: { todos: [{ date: "2026-12-23", by: "owner@example.org", text: "Refine it further." }] },
        children: [node("under refined")],
      }),
      node("cited too"),
      node("alone"),
    ] })),
  });
  reindex(root);
  return loadSpecification(root);
}

/** The names of the nodes that have a second-level heading in `text`, in the order in which they appear there. */
const second = (text: string) => [...text.matchAll(/^## \S+ (.+)$/gm)].map((m) => m[1]);

test("@spec s-38rzvkxyh2fmj9g prints a node as it does without --outgoing and then, once each, the nodes to which it has an outgoing link, with those that it only cites coming last", () => {
  const spec = linked();
  const alone = show(spec, sid("middle"));
  const out = show(spec, sid("middle"), "outgoing");
  assert.ok(out.startsWith(alone), out);
  assert.deepEqual(second(out), ["refined", "implemented", "cited too", "only cited"], "in the order of the links, not in that of the nodes in the file");
  assert.equal(show(spec, spec.nodes.get(sid("middle"))!.node.location, "outgoing"), out, "by its location");
});

test("@spec s-38rzvkxyh2fmj9g prints a node as it does without --incoming and then, once each, the nodes from which it has an incoming link, with those that only cite it coming last", () => {
  const spec = linked();
  const out = show(spec, sid("middle"), "incoming");
  assert.ok(out.startsWith(show(spec, sid("middle"))), out);
  assert.deepEqual(second(out), ["implementing middle", "citing middle", "refined"]);
  spec.nodes.get(sid("middle"))!.node.refs.reverse();
  assert.deepEqual(second(show(spec, sid("middle"), "incoming")), ["implementing middle", "refined", "citing middle"], "in the order of the links");
  const [first, last] = [out.indexOf("What implementing middle requires."), out.indexOf("What citing middle requires.")];
  assert.ok(first > 0 && last > first, out);
});

test("@spec s-38rzvkxyh2fmj9g prints a linked node without the nodes under it, with only its outgoing links and without its approval and its metadata", () => {
  const spec = linked();
  spec.nodes.get(sid("refined"))!.node.approval = { fingerprint: "a fingerprint", by: OWNER };
  assert.ok(show(spec, sid("refined")).includes("a fingerprint"));
  const out = show(spec, sid("middle"), "outgoing");
  const refined = out.split(/^## /m).find((s) => /^\S+ refined\n/.test(s)) ?? "";
  assert.ok(refined.includes("What refined requires.") && refined.includes(`- cites → ${sid("only cited")}`), refined);
  for (const left of [" ← ", "**meta:**", "Refine it further.", "**approval:**", "a fingerprint"]) assert.ok(!refined.includes(left), left);
  assert.ok(!out.includes("What under refined requires.") && !out.includes("What under middle requires."), out);
});

test("@spec s-38rzvkxyh2fmj9g prints each linked node as it prints the node itself, except for the level of its heading, its incoming links, its approval and its metadata", () => {
  const sections = show(spec, "s-kag2m9tzdnduxdx", "outgoing").split(/^#(?=# )/m).slice(1);
  assert.ok(sections.length > 0);
  for (const section of sections) {
    const itself = show(spec, /^`(s-\w+)`/m.exec(section)![1]!);
    const kept = itself
      .replace(/^\*\*(?:approval|meta):\*\*\n\n```json\n[^]*?\n```\n\n/gm, "")
      .replace(/^- \S+(?: \S+)? ← .*\n/gm, "");
    assert.equal(section.trimEnd(), kept.replace(/\*\*Links:\*\*\s*$/, "").trimEnd());
  }
});

test("@spec s-38rzvkxyh2fmj9g says, after the printed node, that no node is linked to it in the chosen direction", () => {
  const spec = linked();
  for (const [name, direction] of [["alone", "outgoing"], ["alone", "incoming"], ["only cited", "outgoing"], ["citing middle", "incoming"]] as const) {
    assert.equal(show(spec, sid(name), direction), `${show(spec, sid(name))}\nThis node has no ${direction} links.\n`, name);
  }
});

test("@spec s-k4nqjr96ux7a5m7 writes, under a second-level heading, each linked node that follows the printed node, without its incoming links, its approval and its metadata", () => {
  const spec = linked();
  spec.nodes.get(sid("refined"))!.node.approval = { fingerprint: "a fingerprint", by: OWNER };
  const { location } = spec.nodes.get(sid("refined"))!.node;
  const out = show(spec, sid("middle"), "outgoing");
  assert.ok(out.startsWith("# "), out);
  assert.ok(out.includes(`\n\n## ${location} refined\n\n\`${sid("refined")}\` · TextRule · draft\n\nWhat refined requires.\n\n**Links:**\n\n- cites → `), out);
  const after = out.slice(out.indexOf("\n## "));
  assert.ok(!after.includes(" ← ") && !after.includes("**meta:**") && !after.includes("**approval:**"), after);
});

test("@spec s-k4nqjr96ux7a5m7 writes a list whose members are objects as a table, the property it names first", () => {
  const root = repo({
    "specs/contracts/c.json": file("contracts", "c", node("levels", { kind: "section", text: "Levels.", children: [
      node("ranked", { list: { of: "the levels", property: "name", members: [{ name: "core", rank: 1 }, { rank: 2, name: "auxiliary", tags: ["a|b"] }, "edge"] } }),
    ] })),
  });
  reindex(root);
  const out = show(loadSpecification(root), sid("ranked"));
  assert.ok(out.includes("| name | rank | tags |"), out);
  assert.ok(out.includes("| core | 1 |  |"), out);
  assert.ok(out.includes(`| auxiliary | 2 | ["a\\|b"] |`), out);
  assert.ok(out.includes("| edge |  |  |"), out);
});

test("@spec s-k4nqjr96ux7a5m7 where a list has a member that is an object, writes the values of the list other than its members as JSON, puts first the column of the property that the list names, and writes each line break in a cell as <br>", () => {
  const list = { of: "the levels", property: "name", members: [{ when: "first\nand always", name: "core", limits: { max: 5 } }, "edge\r\ncase"] };
  const root = repo({ "specs/contracts/c.json": file("contracts", "c", node("levels", { kind: "section", text: "Levels.", children: [node("named", { list })] })) });
  reindex(root);
  const out = show(loadSpecification(root), sid("named"));
  const values = JSON.stringify({ of: "the levels", property: "name" }, null, 2);
  const rows = '| name | when | limits |\n|---|---|---|\n| core | first<br>and always | {"max":5} |\n| edge<br>case |  |  |';
  assert.ok(out.includes(`**list:**\n\n\`\`\`json\n${values}\n\`\`\`\n\n${rows}\n`), out);
});

test("@spec s-k4nqjr96ux7a5m7 writes the heading of a node below the sixth level at the sixth level", () => {
  const names = ["one", "two", "three", "four", "five", "six", "seven"].map((n) => `level ${n}`);
  const nested = names.reduceRight<SpecNode[]>((children, name) => [node(name, { kind: "section", text: `${name}.`, children })], []);
  const root = repo({ "specs/contracts/c.json": file("contracts", "c", ...nested) });
  reindex(root);
  const spec = loadSpecification(root);
  const out = nodeMarkdown(spec, spec.nodes.get(sid("level one"))!.node, 1);
  assert.deepEqual([...out.matchAll(/^(#+) /gm)].map((m) => m[1]!.length), [1, 2, 3, 4, 5, 6, 6]);
});

test("@spec s-k4nqjr96ux7a5m7 writes a node's heading, the line with its sid, its text, its reason, its other values and its links, in this order", () => {
  const root = repo({
    "specs/_schema/project.schema.json": { kinds: { noted: { needsCode: true, schema: { properties: { note: { type: "string" } } } } } },
    "specs/contracts/c.json": file("contracts", "c", node("ordered", { kind: "section", text: "Ordered.", children: [
      node("target"),
      node("all parts", { kind: "noted", refs: [{ type: "cites", to: sid("target") }], reason: "It is read.", note: "A value that is text.", examples: ["An example."] }),
    ] })),
  });
  reindex(root);
  const spec = loadSpecification(root);
  const at = (name: string) => spec.nodes.get(sid(name))!.node.location;
  assert.equal(show(spec, sid("all parts")), [
    `# ${at("all parts")} all parts`,
    `\`${sid("all parts")}\` · noted · draft`,
    "What all parts requires.",
    "*Why:* It is read.",
    "**note:** A value that is text.",
    '**examples:**\n\n```json\n[\n  "An example."\n]\n```',
    `**Links:**\n\n- cites → ${sid("target")} ${at("target")} target\n`,
  ].join("\n\n"));
});

test("@spec s-k4nqjr96ux7a5m7 writes each value that is not text as JSON under its key, whatever the kind of the node that holds it", () => {
  const schema = { type: "object", properties: { part: { enumSource: { from: "parts", gathered: [{ value: "bank", sid: sid("event") }] } } } };
  const root = repo({
    "specs/_schema/project.schema.json": { kinds: { RecordType: { needsCode: true, schema: { properties: { schema: { type: "object" } } } } } },
    "specs/contracts/c.json": file("contracts", "c", node("kinds", { kind: "section", text: "Kinds.", children: [
      node("event", { kind: "RecordType", text: "An event.", schema }),
    ] })),
  });
  reindex(root);
  const out = show(loadSpecification(root), sid("event"));
  assert.ok(out.includes(`**schema:**\n\n\`\`\`json\n${JSON.stringify(schema, null, 2)}\n\`\`\``), out);
});

test("@spec s-f5rz6b7dhxejjts lists every item of the todos, the newest first, those of one day in the order the specification reads, each with its date, author, text and node, the archive left out", () => {
  const item = (date: string, text: string) => ({ date, by: OWNER, text });
  const root = repo({
    "specs/_guidelines/project.json": file("_guidelines", "project", node("project", { kind: "section", owners: [OWNER], text: "Ours.", meta: { todos: [item("2026-11-01", "Name the levels.")] } })),
    "specs/zeta/z.json": file("zeta", "z", node("zeta section", { kind: "section", text: "Z.", children: [node("zeta rule", { meta: { todos: [item("2026-11-03", "Split it."), item("2026-11-01", "Word it.")] } })] })),
    "specs/alpha/a.json": file("alpha", "a", node("alpha section", { kind: "section", text: "A.", children: [node("alpha rule", { meta: { todos: [item("2026-11-03", "Test it.")] } })] })),
    "specs/_archive/alpha.json": file("alpha", "a", { ...node("gone rule", { meta: { todos: [item("2026-11-05", "Never listed.")] } }), location: "alpha/1.2", archived: { date: "2026-11-04", reason: "Gone." } }),
  });
  reindex(root);
  const spec = loadSpecification(root);
  const out = todos(spec);
  const at = (name: string) => `${sid(name)} · ${spec.nodes.get(sid(name))!.node.location} · ${name}`;
  assert.equal(out, [
    `2026-11-03 · ${OWNER}\nTest it.\n${at("alpha rule")}`,
    `2026-11-03 · ${OWNER}\nSplit it.\n${at("zeta rule")}`,
    `2026-11-01 · ${OWNER}\nName the levels.\n${at("project")}`,
    `2026-11-01 · ${OWNER}\nWord it.\n${at("zeta rule")}`,
  ].join("\n\n") + "\n");
});
