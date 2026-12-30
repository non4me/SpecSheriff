import { test } from "node:test";
import assert from "node:assert/strict";
import { approve } from "../../src/approvals.ts";
import { guide } from "../../src/generated.ts";
import { guideText, kindsOfWork } from "../../src/guide.ts";
import { reindex } from "../../src/reindex.ts";
import { nodeMarkdown, WITHOUT_LINKS } from "../../src/show.ts";
import { loadSpecification } from "../../src/spec-files.ts";
import { file, node, NONE, OWNER, repo, sid, table } from "../fixture.ts";

const SETTINGS = { approved: true, strict: false, extensions: new Set(["views"]) };
const needed = (...kinds: string[]) => ({ meta: { readBefore: kinds } });

/**
 * A project whose guidelines contain a rule for each case of `meta.readBefore`: a rule needed for tests, one for both tests and code, one
 * for a commit, one for no kind of work, and one without the property. The guidelines also contain a table that is needed for a commit. One
 * of the two rules in the cells of the table is needed for tests as well.
 */
function project() {
  const cells = table("commit table", [["commit cell", "refused"], ["test cell", "reported"]], needed("commit"));
  Object.assign((cells as any).groups[0].rows[0].cells.check.node, needed("commit"));
  Object.assign((cells as any).groups[0].rows[1].cells.check.node, needed("tests", "commit"));
  const root = repo({
    "specs/_guidelines/spec.json": file("_guidelines", "spec", node("base", { kind: "section", text: "The base.", ...needed("tests"), children: [
      node("both rule", { ...needed("tests", "code"), reason: "Because.", refs: [{ type: "cites", to: sid("commit rule") }], examples: ["An example."] }),
      node("commit rule", needed("commit")),
      node("inner section", { kind: "section", text: "The inside.", children: [node("test rule", needed("tests")), node("idle rule", needed())] }),
      cells,
    ] })),
    "specs/_guidelines/extensions/views.json": file("_guidelines/extensions", "views", node("views section", { kind: "section", text: "Views.", children: [node("views rule", needed("tests"))] })),
    "specs/_guidelines/extensions/domains.json": file("_guidelines/extensions", "domains", node("domains section", { kind: "section", text: "Domains.", children: [node("domains rule", needed("tests"))] })),
    "specs/_guidelines/project.json": file("_guidelines", "project", node("project", { kind: "section", owners: [OWNER], text: "Ours.", children: [
      node("unmarked rule"),
      node("own rule", needed("commit")),
    ] })),
    "specs/_guidelines/tools.json": file("_guidelines", "tools", node("the tools", { kind: "section", text: "The tools.", children: [
      node("tag form", needed("tests", "code")),
      node("message form", needed("commit")),
      node("idle tool", needed()),
      node("how it works"),
    ] })),
    "specs/contracts/c.json": file("contracts", "c", node("shared", { kind: "section", text: "Shared.", children: [node("shared rule", { ...needed("tests"), children: [node("under shared")] })] })),
  });
  reindex(root);
  approve(root, [sid("both rule"), sid("shared rule")], { me: OWNER });
  reindex(root);
  const spec = loadSpecification(root);
  return { root, spec, run: (...args: string[]) => guideText(root, spec, SETTINGS, args) };
}

/** The sids of the nodes that a text contains in full, in the order in which they appear. */
const inFull = (text: string) => [...text.matchAll(/^`(s-\w{15})` · \w+ · (?:draft|approved)$/gm)].map((m) => m[1]!);
/** The items of the list under the first-level heading that begins with the given words. */
const listed = (text: string, heading: string) => (text.split(/^# /m).find((part) => part.startsWith(heading)) ?? "").split("\n").filter((l) => l.startsWith("- "));
const named = (...names: string[]) => names.map((n) => `- ${n} (${sid(n)})`);
const OTHERS = "The other rules of the guidelines";
const APPENDIX = "The nodes of the appendix of the tools";

test("@spec s-sq4dnnrap93jkgw sheriff guide --for prints in full each rule of the guidelines that at least one of the given kinds of work needs, once, in the order in which sheriff guide prints them and without the sections", () => {
  const { spec, run } = project();
  const everyRule = inFull(guide(spec, SETTINGS));
  const expected = {
    tests: ["both rule", "test rule", "test cell", "views rule", "unmarked rule"],
    code: ["both rule", "unmarked rule"],
    "tests,code": ["both rule", "test rule", "test cell", "views rule", "unmarked rule"],
    planning: ["unmarked rule"],
  };
  for (const [kinds, names] of Object.entries(expected)) {
    const printed = inFull(run("--for", kinds));
    assert.deepEqual(printed, names.map(sid), kinds);
    assert.deepEqual(printed, everyRule.filter((s) => printed.includes(s)), `${kinds}: in the order of sheriff guide`);
  }
});

test("@spec s-sq4dnnrap93jkgw sheriff guide --for, where it prints a TableRule, prints the rules in its cells only as part of the table", () => {
  const { spec, run } = project();
  const out = run("--for", "commit,tests");
  assert.deepEqual(inFull(out), ["both rule", "commit rule", "test rule", "commit table", "views rule", "unmarked rule", "own rule"].map(sid));
  for (const name of ["commit cell", "test cell"]) assert.ok(out.includes(`| ${spec.nodes.get(sid(name))!.node.location} What ${name} requires. |`), name);
});

test("@spec s-sq4dnnrap93jkgw sheriff guide --for begins with what sheriff guide prints about the number of nodes, the approval status of the specification and its strict flag", () => {
  const { root, spec, run } = project();
  const standing = guide(spec, SETTINGS).split(/^(?=# )/m)[0]!;
  assert.match(standing, /contracts: 3 nodes, \d approved[^]*The specification is approved\.\nThe specification's strict flag is off\./);
  assert.ok(run("--for", "tests").startsWith(standing));
  assert.match(guideText(root, spec, { ...SETTINGS, approved: false, strict: true }, ["--for", "tests"]), /The specification is a draft\.\nThe specification's strict flag is on\./);
});

test("@spec s-sq4dnnrap93jkgw after the rules, sheriff guide --for lists the title and the sid of each other rule of the guidelines that has a title, tells the agent to read in full each of them that bears on its work, and says how to print one", () => {
  const { run } = project();
  const out = run("--for", "tests");
  assert.deepEqual(listed(out, OTHERS), named("commit rule", "idle rule", "commit table", "own rule"));
  assert.ok(out.indexOf(`# ${OTHERS}`) > out.lastIndexOf("` · TextRule · "), "after the rules in full");
  const above = out.slice(out.indexOf(`# ${OTHERS}`), out.indexOf(named("commit rule")[0]!));
  assert.match(above, /Read in full each of these rules that bears on your work\. `sheriff guide <sid>\.\.\.` prints the nodes whose sids it is given\./);
});

test("@spec s-sq4dnnrap93jkgw at the end, sheriff guide --for lists the title and the sid of each node of the appendix whose meta.readBefore contains a given kind of work, tells the agent to read a node before doing what it describes, and says how to print one and how to list the whole appendix", () => {
  const { run } = project();
  assert.deepEqual(listed(run("--for", "tests"), APPENDIX), named("tag form"));
  assert.deepEqual(listed(run("--for", "commit,code"), APPENDIX), named("tag form", "message form"));
  assert.ok(!run("--for", "planning").includes(sid("how it works")));
  const out = run("--for", "tests");
  assert.ok(out.indexOf(`# ${APPENDIX}`) > out.indexOf(`# ${OTHERS}`), "after the titles of the rules");
  const above = out.slice(out.indexOf(`# ${APPENDIX}`), out.indexOf(named("tag form")[0]!));
  assert.match(above, /Read a node of this list in full before you do what it describes\. `sheriff guide <sid>\.\.\.` prints the nodes whose sids it is given\. `sheriff guide` without `--for` lists the whole appendix\./);
});

test("@spec s-sq4dnnrap93jkgw sheriff guide refuses to run where --for is given without a kind of work, or with a word that is not one, naming that word and the kinds of work", () => {
  const { root, run } = project();
  const kinds = "planning, nodes, tests, code, commit, approval, settings";
  assert.equal(kindsOfWork(root).join(", "), kinds);
  for (const args of [["--for"], ["--for", ""], ["--for", ","]]) assert.throws(() => run(...args), new RegExp(`^Error: --for is given without a kind of work\\. The kinds of work are ${kinds}$`));
  assert.throws(() => run("--for", "tests,rules"), new RegExp(`^Error: rules: not a kind of work\\. The kinds of work are ${kinds}$`));
});

test("@spec s-t9j29hppag2nren the SpecSheriff tools read in the project's own guidelines the kinds of work that need each of its rules", () => {
  const { run } = project();
  assert.ok(inFull(run("--for", "commit")).includes(sid("own rule")));
  assert.ok(!inFull(run("--for", "code")).includes(sid("own rule")));
});

test("@spec s-hcqvjvsapkpx69s sheriff guide, given sids, prints only the nodes with these sids, in the given order and without the nodes under them, wherever in the specification they are", () => {
  const { spec, run } = project();
  const names = ["shared rule", "tag form", "commit table", "both rule", "domains section", "test cell"];
  const nodes = names.map((n) => spec.nodes.get(sid(n))!.node);
  assert.equal(run(...names.map(sid)), nodes.map((n) => nodeMarkdown(spec, n, 2, { ...WITHOUT_LINKS, children: false })).join("\n\n") + "\n");
  assert.deepEqual(inFull(run(...names.map(sid))), names.map(sid));
  assert.equal(run(sid("shared rule")), `## ${nodes[0]!.location} shared rule\n\n\`${sid("shared rule")}\` · TextRule · approved\n\nWhat shared rule requires.\n`);
});

test("@spec s-hcqvjvsapkpx69s sheriff guide refuses to run where a sid names no node, naming that sid, and where --for is given as well as a sid", () => {
  const { run } = project();
  assert.throws(() => run(sid("both rule"), NONE), new RegExp(`^Error: ${NONE}: no node`));
  for (const args of [[sid("both rule"), "--for", "tests"], ["--for", "tests", sid("both rule")]]) assert.throws(() => run(...args), new RegExp(`^Error: ${sid("both rule")}: with --for`));
});

test("@spec s-k4nqjr96ux7a5m7 sheriff guide leaves out the links, the approval and the metadata of each node, and writes under a second-level heading each node that it prints for a kind of work or for a sid", () => {
  const { spec, run } = project();
  const { location, approval } = spec.nodes.get(sid("both rule"))!.node;
  assert.ok(approval, "the rule is approved");
  const whole = `${location} both rule\n\n\`${sid("both rule")}\` · TextRule · approved\n\nWhat both rule requires.\n\n*Why:* Because.\n\n**examples:**\n\n\`\`\`json\n[\n  "An example."\n]\n\`\`\`\n`;
  for (const args of [[], ["--for", "code"], [sid("both rule")]]) {
    const out = run(...args);
    assert.ok(out.includes(`\n## ${whole}`) || out.startsWith(`## ${whole}`), args.join(" "));
    assert.ok(!/\*\*(Links|approval|meta):\*\*/.test(out), args.join(" "));
  }
  assert.deepEqual([...run("--for", "commit,tests").matchAll(/^(#+) \S+(?= [a-z ]+\n\n`s-)/gm)].map((m) => m[1]), Array(7).fill("##"));
});
