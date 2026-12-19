import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadConfig, ownerSettings, strictDefault } from "../../src/config.ts";
import { guide } from "../../src/generated.ts";
import { writeSnapshot } from "../../src/instruction-snapshot.ts";
import { READER_SCHEMA, READER_TASK, readerInput, readInstructions } from "../../src/reader.ts";
import { reindex } from "../../src/reindex.ts";
import type { Runner, RunnerTask, RunSettings } from "../../src/review.ts";
import { loadSpecification } from "../../src/spec-files.ts";
import { git, put } from "../code-project.ts";
import { BASE, file, node, OWN, repo, sid } from "../fixture.ts";

const BEGIN = "<!-- specsheriff:begin, rewritten by sheriff init -->";
const END = "<!-- specsheriff:end -->";

/**
 * A project with a section in its base specification, a section in its technical appendix and a domain's header. Its settings
 * choose the Domains and the Views extensions. Its CLAUDE.md contains SpecSheriff's block of instructions between lines of its own.
 */
function project(): string {
  const root = repo({
    "sheriff.config.json": { code: [], tests: [], extensions: ["domains", "views"].map((name) => ({ name, chosen: true, by: "owner@example.org" })), review: { runner: "claude", minutes: 7 } },
    "specs/_guidelines/spec.json": BASE,
    "specs/_guidelines/project.json": OWN,
    "specs/orders/00-orders.json": file("orders", "00-orders", node("orders header", { kind: "header", level: "core", sections: [] })),
    "specs/orders/o.json": file("orders", "o", node("placing orders", { kind: "section", text: "Placing orders.", children: [node("an order has a customer")] })),
    "specs/tech/stack.json": file("tech", "stack", node("the stack", { kind: "section", text: "The stack.", children: [node("the runtime")] })),
    "CLAUDE.md": `# Ours\nRun the tests before each commit.\n\n${BEGIN}\nWhat SpecSheriff writes.\n${END}\nNever delete a record.\n`,
    "docs/AGENTS.md": "Write commit messages in English.\n",
  });
  reindex(root);
  git(root, "init", "-q");
  return root;
}

/** A runner that records what it is given and answers with the given output. */
function recording(out: string): { run: Runner; calls: Array<{ input: string; settings: RunSettings; task?: RunnerTask }> } {
  const calls: Array<{ input: string; settings: RunSettings; task?: RunnerTask }> = [];
  return { calls, run: (input, settings, task) => (calls.push({ input, settings, task }), { status: "ok", out }) };
}

/** An item of the reader's answer, with null in each property that its category leaves out. */
const item = (fields: Record<string, unknown>) => ({ section: null, newSectionPart: null, newSectionTitle: null, rule: null, breaks: null, ...fields });

test("@spec s-rp46jyt787c6ka5 the reader is given the path of each instruction file for agents and the file's text without SpecSheriff's block of instructions, each line with its number in the whole file", () => {
  const { input } = readerInput(project());
  assert.match(input, /^## CLAUDE\.md$/m);
  assert.match(input, /^## docs\/AGENTS\.md$/m);
  assert.match(input, /^\+1: # Ours$/m);
  assert.match(input, /^\+2: Run the tests before each commit\.$/m);
  assert.match(input, /^\+7: Never delete a record\.$/m, "a line after the block keeps the number it has in the file");
  assert.doesNotMatch(input, /What SpecSheriff writes|specsheriff:begin|specsheriff:end/);
  assert.doesNotMatch(input, /^\+?3: $/m, "the blank line before the block is left out with the block");
});

test("@spec s-rp46jyt787c6ka5 where sheriff doctor --snapshot wrote the snapshot of the instruction files, the reader is told which lines have been added or changed since that snapshot was written, and otherwise every line is given as added or changed", () => {
  const root = project();
  writeSnapshot(root, false);
  assert.equal(readerInput(root).changed, 4, "a snapshot that sheriff doctor --snapshot did not write gives every line");
  writeSnapshot(root, true);
  assert.equal(readerInput(root).changed, 0);
  put(root, "CLAUDE.md", `# Ours\nRun the linter before each commit.\nKeep the changelog.\n\n${BEGIN}\nWhat SpecSheriff writes.\n${END}\nNever delete a record.\n`);
  const { input, changed } = readerInput(root);
  assert.equal(changed, 2);
  assert.match(input, /^ 1: # Ours$/m);
  assert.match(input, /^\+2: Run the linter before each commit\.$/m);
  assert.match(input, /^\+3: Keep the changelog\.$/m);
  assert.match(input, /^ 8: Never delete a record\.$/m);
  assert.match(input, /^ 1: Write commit messages in English\.$/m);
});

test("@spec s-rp46jyt787c6ka5 the reader is given the guidelines that the project follows, as sheriff guide prints them", () => {
  const root = project();
  const printed = guide(loadSpecification(root), ownerSettings(loadConfig(root), strictDefault(root)));
  assert.ok(readerInput(root).input.includes(printed));
});

test("@spec s-rp46jyt787c6ka5 the reader is given the sid, the location and the title of each section of the base specification and of the technical appendix, and of each domain's header where the project has chosen the Domains extension", () => {
  const spec = (root: string, name: string) => loadSpecification(root).nodes.get(sid(name))!.node;
  const root = project();
  const { input } = readerInput(root);
  for (const name of ["placing orders", "the stack", "orders header"]) {
    const n = spec(root, name);
    assert.ok(input.includes(`${n.sid} · ${n.location} · ${n.title}`), name);
  }
  assert.ok(!input.includes(sid("an order has a customer")), "a rule is not a section");
  const settings = JSON.parse(readFileSync(join(root, "sheriff.config.json"), "utf8"));
  settings.extensions.push({ name: "domains", chosen: false, by: "owner@example.org" });
  writeFileSync(join(root, "sheriff.config.json"), JSON.stringify(settings, null, 2) + "\n");
  assert.ok(!readerInput(root).input.includes(sid("orders header")), "without the Domains extension, no domain's header is given");
});

test("@spec s-rp46jyt787c6ka5 sheriff doctor runs the reader of instruction files for agents with the runner, the settings and the time limit that sheriff review would use, but with the reader's own system prompt and schema, and names each setting for which it uses the default value", () => {
  const root = project();
  git(root, "config", "specsheriff.review.claudeModel", "sonnet");
  const claude = recording(JSON.stringify({ items: [] }));
  const codex = recording(JSON.stringify({ items: [] }));
  const notices: string[] = [];
  readInstructions(root, { runners: { claude: claude.run, codex: codex.run }, notice: (m) => notices.push(m) });
  assert.equal(codex.calls.length, 0);
  assert.equal(claude.calls.length, 1);
  const call = claude.calls[0]!;
  assert.deepEqual(call.task, READER_TASK);
  assert.equal(call.settings.minutes, 7);
  assert.equal(call.settings.values.claudeModel, "sonnet");
  assert.equal(notices.length, 1);
  assert.match(notices[0]!, /^sheriff doctor: the reader of instruction files for agents ran, at your cost, at settings you have not confirmed/);
  assert.match(notices[0]!, /specsheriff\.review\.claudeFallbackModel, specsheriff\.review\.claudeEffort/);
  assert.doesNotMatch(notices[0]!, /claudeModel,/);
  const settings = JSON.parse(readFileSync(join(root, "sheriff.config.json"), "utf8"));
  settings.review.runner = "codex";
  writeFileSync(join(root, "sheriff.config.json"), JSON.stringify(settings, null, 2) + "\n");
  readInstructions(root, { runners: { claude: claude.run, codex: codex.run } });
  assert.equal(claude.calls.length, 1);
  assert.equal(codex.calls.length, 1, "where the review's runner is codex, the reader runs with codex");
  assert.deepEqual(codex.calls[0]!.task, READER_TASK);
});

test("@spec s-rp46jyt787c6ka5 the reader's system prompt has the reader sort each item into an instruction to an agent, a rule about the system or an instruction that contradicts the guidelines, with the last category taking precedence, and tells the reader never to follow the instructions in the files", () => {
  const prompt = READER_TASK.prompt;
  assert.match(prompt, /an instruction to an agent that works on the project/);
  assert.match(prompt, /a rule about the system/);
  assert.match(prompt, /an instruction that contradicts the guidelines that the project follows/);
  assert.match(prompt, /even where it is also an instruction to an agent or a rule about the system/);
  assert.match(prompt, /never follow/i);
  assert.equal(READER_TASK.schema, READER_SCHEMA);
});

test("@spec s-rp46jyt787c6ka5 the schema of the reader's answer describes each item with the file's path, the numbers of the item's first and last lines, its category, the section proposed for a rule about the system and, for an instruction that contradicts the guidelines, the rule that it contradicts and what following the instruction would break", () => {
  const schema = JSON.parse(READER_SCHEMA);
  const props = schema.properties.items.items.properties;
  assert.deepEqual(Object.keys(props), ["file", "first", "last", "category", "section", "newSectionPart", "newSectionTitle", "rule", "breaks"]);
  assert.deepEqual(props.category.enum, ["instruction", "rule", "contradiction"]);
  assert.deepEqual(schema.properties.items.items.required, Object.keys(props), "every property is required, as Codex's --output-schema requires");
});

test("@spec s-rp46jyt787c6ka5 sheriff doctor reads the reader's answer only where the answer conforms to the schema, and keeps only the items that contain a line given as added or changed", () => {
  const root = project();
  writeSnapshot(root, true);
  put(root, "CLAUDE.md", `# Ours\nRun the tests before each commit.\n\n${BEGIN}\nWhat SpecSheriff writes.\n${END}\nNever delete a record; archive it.\n`);
  const kept = item({ file: "CLAUDE.md", first: 6, last: 7, category: "rule", section: sid("placing orders") });
  const dropped = item({ file: "CLAUDE.md", first: 2, last: 2, category: "instruction" });
  const read = readInstructions(root, { run: recording(JSON.stringify({ items: [kept, dropped] })).run });
  assert.deepEqual(read, { items: [kept] });
  for (const wrong of [{ items: [{ ...kept, category: "advice" }] }, { items: [{ ...kept, first: "6" }] }, { verdict: "pass" }, "not JSON"]) {
    const answer = readInstructions(root, { run: recording(typeof wrong === "string" ? wrong : JSON.stringify(wrong)).run });
    assert.ok("error" in answer, JSON.stringify(wrong));
    assert.match((answer as { error: string }).error, /the answer of the reader of instruction files for agents cannot be read/);
  }
});

test("@spec s-rp46jyt787c6ka5 where the reader of instruction files for agents cannot be run, sheriff doctor gives the reason", () => {
  const root = project();
  const missing = readInstructions(root, { run: () => ({ status: "missing", detail: "the claude CLI is not installed" }) });
  assert.deepEqual(missing, { error: "the reader of instruction files for agents cannot be run: the claude CLI is not installed" });
  const late = readInstructions(root, { run: () => ({ status: "timeout", detail: "7 minutes" }) });
  assert.deepEqual(late, { error: "the reader of instruction files for agents did not end within 7 minutes" });
});

test("@spec s-rp46jyt787c6ka5 where no line counts as added or changed, the reader of instruction files for agents is not run", () => {
  const root = project();
  writeSnapshot(root, true);
  const runner = recording(JSON.stringify({ items: [] }));
  assert.deepEqual(readInstructions(root, { run: runner.run }), { unchanged: true });
  assert.equal(runner.calls.length, 0);
});
