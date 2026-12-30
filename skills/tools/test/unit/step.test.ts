import { test } from "node:test";
import assert from "node:assert/strict";
import { approve } from "../../src/approvals.ts";
import { reindex } from "../../src/reindex.ts";
import { nodeMarkdown, show } from "../../src/show.ts";
import { loadSpecification } from "../../src/spec-files.ts";
import { stepText } from "../../src/step.ts";
import { TASK_FILE } from "../../src/task.ts";
import { put } from "../code-project.ts";
import { file, node, NONE, OWNER, repo, sid } from "../fixture.ts";

const to = (type: string, name: string) => ({ type, to: sid(name) });

/**
 * A project whose rule "cancelling" has links in both directions: it cites a term, refines a rule and is refined by another, and a third
 * rule only cites it. The rule "retrying" also cites the term. One rule is linked neither to "cancelling" nor to "retrying".
 */
function project(steps: string) {
  const root = repo({
    "specs/contracts/c.json": file("contracts", "c", node("requests", { kind: "section", owners: [OWNER], text: "Requests.", children: [
      node("cancelling", { refs: [to("cites", "request"), to("refines", "ending")], meta: { comments: [{ date: "2026-12-30", by: OWNER, text: "Ask the operators." }] }, children: [node("under cancelling")] }),
      node("retrying", { refs: [to("cites", "request")] }),
      node("request", { kind: "term", text: "What a user asks for.", refs: [to("cites", "ending")], meta: { comments: [{ date: "2026-12-30", by: OWNER, text: "Compare the standard." }] } }),
      node("ending"),
      node("archived", { refs: [to("refines", "cancelling")] }),
      node("mentioning", { refs: [to("cites", "cancelling")] }),
      node("unrelated"),
    ] })),
  });
  reindex(root);
  approve(root, [sid("cancelling"), sid("request")], { me: OWNER });
  reindex(root);
  if (steps) put(root, TASK_FILE, `# Ending a request\n\n## What is to be solved\nA request never ends.\n\n## Why\nThe queue grows.\n\n## Steps\n\n${steps}`);
  const spec = loadSpecification(root);
  return { root, spec, run: (number?: string) => stepText(root, spec, number) };
}
const step = (title: string, { done = false, rules = ["cancelling"], account = [] as string[] } = {}) => {
  const cite = (names: string[]) => names.map((n) => `§${sid(n)}`).join(", ");
  return `- [${done ? "x" : " "}] **${title}** The system does it.\n  Rules: ${cite(rules)}\n  Takes into account: ${cite(account) || "none"}\n`;
};
/** The parts of what `sheriff step` prints, keyed by their first-level headings. */
const parts = (text: string) => new Map(text.split(/^# /m).slice(1).map((p) => [p.slice(0, p.indexOf("\n")), p.slice(p.indexOf("\n")).trim()] as const));
const RULES = "The rules that the step implements";
const ACCOUNT = "The nodes that the step takes into account";
const OTHERS = "The other nodes linked with these rules";

test("@spec s-e723hhg6yfj8jmb sheriff step prints the title of the task and the step as the task file states it, then the rules that the step implements, the nodes that it takes into account and the list of the other linked nodes", () => {
  const { run } = project(step("Cancelling.", { account: ["request"] }));
  const out = run();
  assert.deepEqual([...parts(out).keys()], ["Ending a request", RULES, ACCOUNT, OTHERS]);
  assert.equal(parts(out).get("Ending a request"), step("Cancelling.", { account: ["request"] }).trim());
});

test("@spec s-e723hhg6yfj8jmb sheriff step prints the step with every line that the task file holds for it, and no line of another step", () => {
  const long = `1. [ ] **Cancelling.** The system does it:\n   - for a waiting request;\n   - for a running one.\n\n   Rules: §${sid("cancelling")}\n   Takes into account: none`;
  const { run } = project(`${long}\n2. [ ] **Retrying.** The system does it.\n   Rules: §${sid("retrying")}\n   Takes into account: none\n`);
  assert.equal(parts(run("1")).get("Ending a request"), long);
});

test("@spec s-e723hhg6yfj8jmb sheriff step takes the step with the given number, counted from 1 in the order of the task file, and, without a number, the first step that is not marked as done", () => {
  const { run } = project(step("One.", { done: true }) + step("Two.", { rules: ["retrying"] }) + step("Three."));
  for (const [number, title] of [["1", "One."], ["2", "Two."], ["3", "Three."], [undefined, "Two."]] as const) assert.match(parts(run(number)).get("Ending a request")!, new RegExp(`\\*\\*${title}\\*\\*`), String(number));
});

test("@spec s-e723hhg6yfj8jmb sheriff step prints each rule of the step as sheriff show prints a node, but without its approval, and each node that the step takes into account as sheriff show prints a linked node", () => {
  const { spec, run } = project(step("Cancelling.", { rules: ["cancelling", "retrying"], account: ["request", "unrelated"] }));
  const out = parts(run());
  const shown = (name: string) => show(spec, sid(name)).trim();
  assert.match(shown("cancelling"), /\*\*approval:\*\*/);
  const [cancelling, retrying] = out.get(RULES)!.split(/\n\n(?=## )/);
  assert.equal(cancelling, `#${shown("cancelling").replace(/\*\*approval:\*\*\n\n```json\n[^]*?\n```\n\n/, "")}`);
  assert.ok(cancelling!.includes("Ask the operators.") && cancelling!.includes(` ← ${sid("archived")}`), "with its metadata and all its links");
  assert.equal(retrying, `#${shown("retrying")}`);
  const linked = show(spec, sid("cancelling"), "outgoing").split(/\n\n(?=## )/).find((n) => n.includes(`\`${sid("request")}\` ·`))!;
  assert.equal(out.get(ACCOUNT)!.split(/\n\n(?=## )/)[0], linked.trim());
  assert.ok(!linked.includes("Compare the standard.") && !linked.includes("approval") && !linked.includes(" ← ") && linked.includes(` → ${sid("ending")}`), linked);
  assert.ok(!run().includes("under cancelling"), "without the nodes under a node");
});

test("@spec s-e723hhg6yfj8jmb sheriff step lists the sid, the location and the title of each other node to which a rule of the step has a link, or which has a link of a type other than cites to such a rule, and says that the task file is to name those that the step takes into account", () => {
  const listed = (out: string) => (parts(out).get(OTHERS) ?? "").split("\n").filter((l) => l.startsWith("- "));
  const { spec, run } = project(
    step("One.") + step("Two.", { account: ["request", "archived"] }) + step("Three.", { rules: ["cancelling", "retrying", "ending"] }) + step("Four.", { account: ["request", "archived", "ending"] }) + step("Five.", { rules: ["unrelated"] }),
  );
  const line = (name: string) => `- ${sid(name)} ${spec.nodes.get(sid(name))!.node.location} ${name}`;
  assert.deepEqual(listed(run("1")).sort(), ["request", "ending", "archived"].map(line).sort(), "not the rule that only cites it, nor a rule linked to neither");
  assert.deepEqual(listed(run("2")), [line("ending")], "without the nodes that the step already names");
  assert.deepEqual(listed(run("3")).sort(), ["request", "archived"].map(line).sort(), "a node linked with two rules once, and no rule of the step");
  for (const number of ["4", "5"]) assert.ok(!parts(run(number)).has(OTHERS), `step ${number} has no other linked node`);
  assert.match(parts(run("1")).get(OTHERS)!, /^The step in sheriff\.task\.md is to name each of these nodes that it takes into account\.\n\n- /);
});

test("@spec s-e723hhg6yfj8jmb sheriff step names a linked node that is in a cell of a TableRule, and so has no title, by its sid and location alone", () => {
  const { root } = project("");
  put(root, "specs/contracts/t.json", JSON.stringify(file("contracts", "t", node("checks", { kind: "section", text: "Checks.", children: [{
    ...node("check table"), kind: "TableRule", columns: [{ key: "check", heading: "What is checked", holds: "node" }],
    groups: [{ heading: null, rows: [{ cells: { check: { node: { ...node("in a cell", { refs: [to("checks", "ending")] }), title: undefined } } } }] }],
  }] })), null, 2) + "\n");
  put(root, TASK_FILE, `# Ending\n\n## Steps\n${step("Ending.", { rules: ["ending"], account: ["cancelling", "request"] })}`);
  reindex(root);
  const spec = loadSpecification(root);
  assert.ok(stepText(root, spec).endsWith(`\n\n- ${sid("in a cell")} ${spec.nodes.get(sid("in a cell"))!.node.location}\n`), stepText(root, spec));
});

test("@spec s-e723hhg6yfj8jmb sheriff step without a number says that every step is marked as done where that is so, and prints nothing else", () => {
  const { run } = project(step("One.", { done: true }) + step("Two.", { done: true }));
  assert.equal(run(), "Every step of sheriff.task.md is marked as done.\n");
  assert.match(run("2"), /\*\*Two\.\*\*/, "a step that is done is printed by its number");
});

test("@spec s-e723hhg6yfj8jmb sheriff step refuses to run where the repository holds no task file, where the task file contains no step with the given number, and where the step cites a sid that names no node, and says which of these cases applies", () => {
  assert.throws(() => project("").run(), /^Error: the repository holds no task file, sheriff\.task\.md$/);
  const { run } = project(step("One."));
  for (const number of ["0", "2", "one"]) assert.throws(() => run(number), new RegExp(`^Error: sheriff\\.task\\.md contains no step with the number ${number}$`));
  const cites = (text: string) => project(step("One.").replace("The system does it.", text)).run;
  for (const wrong of [cites(`It ends (§${NONE}).`), project(step("One.").replace("none", `§${NONE}`)).run, project(step("One.").replace("Rules: ", `Rules: §${NONE}, `)).run]) {
    assert.throws(() => wrong(), new RegExp(`^Error: the step cites a sid that names no node: ${NONE}$`));
  }
});

test("@spec s-k4nqjr96ux7a5m7 sheriff step writes each node under a second-level heading and leaves out the approval of each, as well as the incoming links and the metadata of a node that the step takes into account", () => {
  const { spec, run } = project(step("Cancelling.", { account: ["request"] }));
  const n = (name: string) => spec.nodes.get(sid(name))!.node;
  const out = run();
  assert.ok(out.includes(`\n\n${nodeMarkdown(spec, n("cancelling"), 2, { approval: false, children: false })}\n\n# `));
  assert.ok(out.includes(`\n\n${nodeMarkdown(spec, n("request"), 2, { approval: false, metadata: false, links: "outgoing", children: false })}\n\n# `));
});
