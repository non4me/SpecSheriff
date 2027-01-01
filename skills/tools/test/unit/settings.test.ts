import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { changeSetting, parseChange, settingsText } from "../../src/settings.ts";
import { file, node, OWNER, sid } from "../fixture.ts";
import { codeProject, editSpec, git, nodeIn, put, withGenerator, withLibrary } from "../code-project.ts";
import { approve } from "../../src/approvals.ts";
import { reindex, writeLists } from "../../src/reindex.ts";
import { writeTypes } from "../../src/types.ts";

/** The rule of the base on a project's own checks, which the rule listing them refines. */
const OWN_CHECKS = "s-2fau85dfyyeq66m";

const settingsOf = (root: string) => JSON.parse(readFileSync(join(root, "sheriff.config.json"), "utf8"));
const setSettings = (root: string, change: (s: any) => void) => {
  const s = settingsOf(root);
  change(s);
  writeFileSync(join(root, "sheriff.config.json"), JSON.stringify(s, null, 2) + "\n");
};
const commitAll = (root: string, message = "next") => (git(root, "add", "-A"), git(root, "commit", "-qm", message));
/** A code project in which each extension of the guidelines is delivered by a file of its own holding no nodes. */
function project(): string {
  const root = codeProject();
  for (const name of ["domains", "views"]) put(root, `specs/_guidelines/extensions/${name}.json`, JSON.stringify(file("_guidelines/extensions", name), null, 2) + "\n");
  commitAll(root, "the extensions");
  return root;
}
const PAD = "/** @spec none formatting only, no rule of the system */\nexport function pad(s: string) {\n  return s.padStart(4);\n}\n\nexport function raw(s: string) {\n  return s;\n}\n";

/**
 * Adds to a project a check of its own that runs `script` with the model of the specification in the constant `model`. Unless the test
 * says otherwise, a failure of the check causes a refusal while the strict flag is on, and is only reported while the flag is off.
 */
function withOwnCheck(root: string, script: string, onFailure = "reportedUnlessStrict"): void {
  const path = join(root, "specs", "_guidelines", "project.json");
  const data = JSON.parse(readFileSync(path, "utf8"));
  data.nodes[0].children.push(node("our checks", { refs: [{ type: "refines", to: OWN_CHECKS }], list: { of: "the project's own checks", property: "name", members: [{ name: "ours", onFailure }] } }));
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
  put(root, "check.mjs", `import { appendFileSync, existsSync, readFileSync } from "node:fs";\nconst model = JSON.parse(readFileSync(0, "utf8"));\n${script}\n`);
  setSettings(root, (s) => (s.checks = [{ rule: sid("our checks"), name: "ours", command: "node check.mjs", code: ["check.mjs"], tests: [] }]));
  reindex(root);
  approve(root, [sid("our checks")], { me: OWNER });
  reindex(root);
  commitAll(root);
}

test("@spec s-chsfpkgpmfk4fft reads one change from its arguments, and accepts `--confirm` only with `status approved`", () => {
  assert.deepEqual(parseChange(["status", "approved"]), { change: { status: "approved" }, confirm: false });
  assert.deepEqual(parseChange(["status", "approved", "--confirm"]), { change: { status: "approved" }, confirm: true });
  assert.deepEqual(parseChange(["status", "draft"]), { change: { status: "draft" }, confirm: false });
  assert.deepEqual(parseChange(["strict", "on"]), { change: { strict: true }, confirm: false });
  assert.deepEqual(parseChange(["strict", "off"]), { change: { strict: false }, confirm: false });
  assert.deepEqual(parseChange(["extension", "views", "off"]), { change: { extension: "views", chosen: false }, confirm: false });
  for (const bad of [["status"], ["status", "done"], ["strict", "yes"], ["extension", "views"], ["strict", "on", "--confirm"], ["colour", "red"]]) {
    assert.throws(() => parseChange(bad), /sheriff settings/, bad.join(" "));
  }
});

test("@spec s-chsfpkgpmfk4fft prints the settings that only an owner changes and every extension that the plugin delivers", () => {
  const root = project();
  setSettings(root, (s) => (s.extensions = [{ name: "views", chosen: true, by: OWNER }]));
  assert.equal(settingsText(root), [
    "status: draft",
    "strict: off",
    "extension domains: not chosen",
    "extension views: chosen",
    "",
  ].join("\n"));
});

test("@spec s-chsfpkgpmfk4fft records a change only when an owner of the specification makes it, naming that owner, and refuses a change that anyone else makes", async () => {
  const root = project();
  const refused = await changeSetting(root, { status: "draft" }, { me: "stranger@example.org" });
  assert.equal(refused.recorded, false);
  assert.match(refused.refused.join("\n"), /stranger@example\.org is not an owner of the specification/);
  const done = await changeSetting(root, { strict: true }, { me: OWNER });
  assert.equal(done.recorded, true, JSON.stringify(done));
  assert.deepEqual(settingsOf(root).strict, [{ on: true, by: OWNER }]);
});

test("@spec s-chsfpkgpmfk4fft records the choice of an extension only where the plugin delivers it", async () => {
  const root = project();
  const refused = await changeSetting(root, { extension: "nosuch", chosen: true }, { me: OWNER });
  assert.equal(refused.recorded, false);
  assert.match(refused.refused.join("\n"), /the installed SpecSheriff tools deliver no extension "nosuch"/);
  const done = await changeSetting(root, { extension: "views", chosen: true }, { me: OWNER });
  assert.equal(done.recorded, true, JSON.stringify(done));
  assert.deepEqual(settingsOf(root).extensions, [{ name: "views", chosen: true, by: OWNER }]);
});

test("@spec s-d3nkw9b6mn98vuw appends each entry to the end of its list, and records none that leaves its setting's value as it is", async () => {
  const root = project();
  setSettings(root, (s) => (s.strict = [{ on: false, by: OWNER }]));
  const same = await changeSetting(root, { strict: false }, { me: OWNER });
  assert.equal(same.recorded, false);
  assert.match(same.note ?? "", /already off/);
  await changeSetting(root, { strict: true }, { me: OWNER });
  await changeSetting(root, { strict: false }, { me: OWNER });
  assert.deepEqual(settingsOf(root).strict, [{ on: false, by: OWNER }, { on: true, by: OWNER }, { on: false, by: OWNER }]);
  const draft = await changeSetting(root, { status: "draft" }, { me: OWNER });
  assert.equal(draft.recorded, false);
  assert.equal(settingsOf(root).approvalStatus, undefined);
});

test("@spec s-m59dqwkw2e96wne approves a specification at once where the checks before an approval find nothing", async () => {
  const root = project();
  editSpec(root, (d) => (d.nodes[0].children = d.nodes[0].children.filter((n: any) => n.sid !== sid("draft"))));
  put(root, "test/states.test.ts", `test("@spec ${sid("states")} lists the states", () => {});\n`);
  await writeLists(root);
  commitAll(root);
  const done = await changeSetting(root, { status: "approved" }, { me: OWNER });
  assert.deepEqual(done.found, []);
  assert.equal(done.recorded, true, JSON.stringify(done));
  assert.deepEqual(settingsOf(root).approvalStatus, [{ status: "approved", by: OWNER }]);
});

test("@spec s-m59dqwkw2e96wne judges the working tree as if one commit added every node, the approvals in force, all the code, the tests and the bindings file, and records the approval of the specification only once the owner confirms it", async () => {
  const root = project();
  // Whoever approved the node is no longer one of its owners. The approval is still in force.
  editSpec(root, (d) => (nodeIn(d, "open").approval.by = "former@example.org"));
  put(root, "src/pad.ts", PAD);
  put(root, "test/pad.test.ts", 'test("pads", () => {});\n');
  put(root, "sheriff.bindings.json", JSON.stringify({ "src/open.ts": [`@spec ${sid("open")}`] }, null, 2) + "\n");
  const before = git(root, "status", "--porcelain").stdout;
  const first = await changeSetting(root, { status: "approved" }, { me: OWNER });
  assert.equal(first.recorded, false);
  assert.equal(first.unconfirmed, true);
  for (const problem of [
    /src\/pad\.ts:6: raw carries no SpecTag that binds it/,
    /test\/pad\.test\.ts:1: the test "pads" carries no SpecTag/,
    new RegExp(`${sid("states")} .*: an approved rule that the commit includes lacks a test that runs`),
    new RegExp(`${sid("open")} .*: approved by former@example\\.org, who is none of its owners`),
    /sheriff\.bindings\.json:2: the entry for src\/open\.ts binds nothing/,
  ]) {
    assert.ok(first.found.some((f) => problem.test(f)), `${problem}\n${first.found.join("\n")}`);
  }
  assert.equal(settingsOf(root).approvalStatus, undefined);
  assert.equal(git(root, "status", "--porcelain").stdout, before, "the checks change nothing in the repository");
  const confirmed = await changeSetting(root, { status: "approved" }, { me: OWNER, confirm: true });
  assert.equal(confirmed.recorded, true, JSON.stringify(confirmed));
  assert.deepEqual(settingsOf(root).approvalStatus, [{ status: "approved", by: OWNER }]);
});

test("@spec s-m59dqwkw2e96wne runs the checks before an approval as if the commit that adds the nodes and the code left the archive and the entries in sheriff.config.json unchanged", async () => {
  const root = project();
  const { sid: _, ...gone } = node("old rule");
  put(root, "specs/_archive/c.json", JSON.stringify(file("archive", "c", { ...gone, location: "contracts/9", archived: { date: "2026-11-01", reason: "Replaced.", replacedBy: sid("open") } }), null, 2) + "\n");
  // Whoever made these entries is no longer an owner of the specification.
  setSettings(root, (s) => (s.approvalStatus = [{ status: "approved", by: "former@example.org" }, { status: "draft", by: "former@example.org" }]));
  commitAll(root);
  const { found } = await changeSetting(root, { status: "approved" }, { me: OWNER });
  assert.deepEqual(found.filter((f) => /_archive|sheriff\.config\.json/.test(f)), []);
});

test("@spec s-m59dqwkw2e96wne shows the owner what sheriff validate, sheriff binding and sheriff citations find", async () => {
  const root = project();
  const path = join(root, "specs", "contracts", "c.json");
  const data = JSON.parse(readFileSync(path, "utf8"));
  nodeIn(data, "open").location = "contracts/9";
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
  put(root, "src/pad.ts", PAD);
  put(root, "README.md", `See §${sid("no such node")}.\n`);
  commitAll(root);
  const { found, recorded } = await changeSetting(root, { status: "approved" }, { me: OWNER });
  assert.equal(recorded, false);
  for (const problem of [/contracts\/9 differs from the location computed for it/, /raw carries no SpecTag/, new RegExp(`README\\.md:1: .*${sid("no such node")} names no node`)]) {
    assert.ok(found.some((f) => problem.test(f)), `${problem}\n${found.join("\n")}`);
  }
});

test("@spec s-m59dqwkw2e96wne treats the approval of a draft node as unchanged by the commit that the checks assume, so the checks add no approval to a draft", async () => {
  const root = project();
  // A draft that holds an approval of an earlier wording, recorded by someone who is not one of its owners.
  editSpec(root, (d) => (d.nodes[0].children.find((n: any) => n.sid === sid("draft")).approval = { fingerprint: "0".repeat(64), by: "stranger@example.org" }));
  commitAll(root);
  const result = await changeSetting(root, { status: "approved" }, { me: OWNER });
  assert.ok(!result.found.some((f) => /stranger/.test(f)), result.found.join("\n"));
});

test("@spec s-m59dqwkw2e96wne while the strict flag is on, refuses to approve the specification in each case in which turning the flag on would be refused, names what that refusal would name, and ends the run of sheriff settings", async () => {
  const specFile = (root: string) => join(root, "specs", "contracts", "c.json");
  const cases: Array<[RegExp, (root: string) => void]> = [
    [/sheriff untagged/, (root) => put(root, "src/pad.ts", PAD)],
    [/sheriff validate --strict/, (root) => withOwnCheck(root, "process.exit(1);")],
    [/sheriff validate\b(?! --strict)/, (root) => writeFileSync(specFile(root), readFileSync(specFile(root), "utf8").replace('"status": ', '"status": "draft",\n      "status": '))],
    [/sheriff validate\b(?! --strict)/, (root) => writeFileSync(specFile(root), readFileSync(specFile(root), "utf8").replace('"status": ', '"colour": "red",\n      "status": '))],
  ];
  for (const [names, fault] of cases) {
    const root = project();
    fault(root);
    const turningOn = await changeSetting(root, { strict: true }, { me: OWNER });
    assert.match(turningOn.refused.join("\n"), names);
    setSettings(root, (s) => (s.strict = [{ on: true, by: OWNER }]));
    const approving = await changeSetting(root, { status: "approved" }, { me: OWNER, confirm: true });
    assert.equal(approving.recorded, false);
    assert.deepEqual(approving.refused, turningOn.refused);
    assert.deepEqual(approving.found, [], "the run ends with the refusal, before the checks before an approval");
    assert.equal(settingsOf(root).approvalStatus, undefined);
  }
});

test("@spec s-nxgkp988mej79eg refuses to turn the strict flag on while sheriff untagged would list anything, and turns it on once nothing is unbound", async () => {
  const root = project();
  put(root, "src/pad.ts", PAD);
  const refused = await changeSetting(root, { strict: true }, { me: OWNER });
  assert.equal(refused.recorded, false);
  assert.match(refused.refused.join("\n"), /sheriff untagged/);
  assert.equal(settingsOf(root).strict, undefined);
  put(root, "src/pad.ts", PAD.replace("\nexport function raw", "\n/** @spec none formatting only */\nexport function raw"));
  put(root, "test/pad.test.ts", 'test("pads", () => {});\n');
  assert.match((await changeSetting(root, { strict: true }, { me: OWNER })).refused.join("\n"), /sheriff untagged/, "a test that no SpecTag binds is listed too");
  put(root, "test/pad.test.ts", `test("@spec ${sid("open")} pads", () => {});\n`);
  assert.equal((await changeSetting(root, { strict: true }, { me: OWNER })).recorded, true);
  assert.deepEqual(settingsOf(root).strict, [{ on: true, by: OWNER }]);
});

test("@spec s-nxgkp988mej79eg refuses to turn the strict flag on, and names sheriff validate --strict in the refusal, while one of the project's own checks would refuse a commit that changes nothing if the specification were approved and the flag were on", async () => {
  const root = project();
  // The specification is a draft and the flag is off, so the check fails only if it gets the model that the rule describes.
  withOwnCheck(root, 'process.exit(model.approvalStatus === "approved" && model.strict && !existsSync("passes.txt") ? 1 : 0);');
  const refused = await changeSetting(root, { strict: true }, { me: OWNER });
  assert.equal(refused.recorded, false);
  assert.match(refused.refused.join("\n"), /sheriff validate --strict/);
  assert.doesNotMatch(refused.refused.join("\n"), /sheriff untagged/);
  assert.equal(settingsOf(root).strict, undefined);
  put(root, "src/pad.ts", PAD);
  const both = (await changeSetting(root, { strict: true }, { me: OWNER })).refused.join("\n");
  assert.match(both, /sheriff untagged/);
  assert.match(both, /sheriff validate --strict/);
  put(root, "src/pad.ts", "");
  put(root, "passes.txt", "");
  assert.equal((await changeSetting(root, { strict: true }, { me: OWNER })).recorded, true);
});

test("@spec s-nxgkp988mej79eg turns the strict flag on although one of the project's own checks fails, if that check's failure is only reported even with the flag on", async () => {
  const root = project();
  withOwnCheck(root, "process.exit(1);", "reported");
  assert.equal((await changeSetting(root, { strict: true }, { me: OWNER })).recorded, true);
});

test("@spec s-nxgkp988mej79eg refuses to turn the strict flag on, and names sheriff validate in the refusal, while a file of the specification contains a key written more than once in one object", async () => {
  const root = project();
  const path = join(root, "specs", "contracts", "c.json");
  writeFileSync(path, readFileSync(path, "utf8").replace('"status": ', '"status": "draft",\n      "status": '));
  const refused = await changeSetting(root, { strict: true }, { me: OWNER });
  assert.equal(refused.recorded, false);
  assert.match(refused.refused.join("\n"), /sheriff validate\b/);
  assert.equal(settingsOf(root).strict, undefined);
});

test("@spec s-nxgkp988mej79eg refuses to turn the strict flag on while a file of the specification fails the validation against its schema, naming sheriff validate", async () => {
  const root = project();
  const path = join(root, "specs", "contracts", "c.json");
  const data = JSON.parse(readFileSync(path, "utf8"));
  nodeIn(data, "open").colour = "red";
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
  const refused = await changeSetting(root, { strict: true }, { me: OWNER });
  assert.equal(refused.recorded, false);
  assert.match(refused.refused.join("\n"), /sheriff validate\b/);
});

test("@spec s-n4ny597qdv9c9bu sheriff settings withdraws the choice of an extension through the procedure that ends each use of the extension, and records the entry with the files that the procedure rewrote", async () => {
  const root = project();
  setSettings(root, (s) => (s.extensions = [{ name: "views", chosen: true, by: OWNER }]));
  put(root, "specs/_guidelines/extensions/views.json", JSON.stringify(file("_guidelines/extensions", "views", node("views", { kind: "section", text: "Views.", children: [node("a view")] })), null, 2) + "\n");
  editSpec(root, (d) => {
    nodeIn(d, "draft").text = `Drawn as §${sid("a view")} says.`;
    nodeIn(d, "draft").refs = [{ type: "cites", to: sid("a view") }];
  });
  commitAll(root);
  const done = await changeSetting(root, { extension: "views", chosen: false }, { me: OWNER });
  assert.equal(done.recorded, true, JSON.stringify(done));
  assert.deepEqual(settingsOf(root).extensions.at(-1), { name: "views", chosen: false, by: OWNER });
  assert.ok(done.report!.rewritten.includes("specs/contracts/c.json"), JSON.stringify(done.report));
  const draft = nodeIn(JSON.parse(readFileSync(join(root, "specs", "contracts", "c.json"), "utf8")), "draft");
  assert.ok(!draft.text.includes(sid("a view")), draft.text);
  assert.ok(!(draft.refs ?? []).some((r: any) => r.to === sid("a view")), JSON.stringify(draft.refs));
});

test("@spec s-chsfpkgpmfk4fft sheriff settings extension <name> off records nothing while a question that the withdrawal raises is left unanswered, listing every question, and withdraws the choice once the arguments answer each", async () => {
  const root = project();
  setSettings(root, (s) => (s.extensions = [{ name: "domains", chosen: true, by: OWNER }]));
  editSpec(root, (d) => (nodeIn(d, "draft").refs = [{ type: "consumes", to: sid("open") }]));
  commitAll(root);
  const asked = await changeSetting(root, { extension: "domains", chosen: false }, { me: OWNER });
  assert.equal(asked.recorded, false);
  assert.match(asked.unanswered!.join("\n"), /link-type:consumes/);
  assert.equal(git(root, "status", "--porcelain").stdout, "");
  const done = await changeSetting(root, { extension: "domains", chosen: false }, { me: OWNER, answers: { "link-type:consumes": "delete" } });
  assert.equal(done.recorded, true, JSON.stringify(done));
  const draft = nodeIn(JSON.parse(readFileSync(join(root, "specs", "contracts", "c.json"), "utf8")), "draft");
  assert.ok(!(draft.refs ?? []).some((r: any) => r.type === "consumes"), JSON.stringify(draft.refs));
});

test("@spec s-chsfpkgpmfk4fft a refusal caused by the strict flag names the command sheriff untagged for code that no SpecTag binds, and the command sheriff validate --strict for the project's own checks", async () => {
  const root = project();
  put(root, "src/pad.ts", PAD);
  // The project's own check only reports what it finds, unless the strict flag is on.
  const path = join(root, "specs", "_guidelines", "project.json");
  const data = JSON.parse(readFileSync(path, "utf8"));
  data.nodes[0].children.push(node("our checks", { refs: [{ type: "refines", to: OWN_CHECKS }], list: { of: "the project's own checks", property: "name", members: [{ name: "nothing passes", onFailure: "reportedUnlessStrict" }] } }));
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
  put(root, "check.mjs", "process.exit(1);\n");
  setSettings(root, (s) => (s.checks = [{ rule: sid("our checks"), name: "nothing passes", command: "node check.mjs", code: ["check.mjs"], tests: [] }]));
  reindex(root);
  approve(root, [sid("our checks")], { me: OWNER });
  reindex(root);
  commitAll(root);
  const names = (refused: string[]) => refused.map((r) => /: (sheriff [a-z]+(?: --strict)?) lists/.exec(r)?.[1]);
  const turnedOn = await changeSetting(root, { strict: true }, { me: OWNER });
  assert.equal(turnedOn.recorded, false);
  assert.deepEqual(names(turnedOn.refused), ["sheriff untagged", "sheriff validate --strict"], turnedOn.refused.join("\n"));
  setSettings(root, (s) => (s.strict = [{ on: true, by: OWNER }]));
  const approved = await changeSetting(root, { status: "approved" }, { me: OWNER, confirm: true });
  assert.equal(approved.recorded, false);
  assert.deepEqual(names(approved.refused), ["sheriff untagged", "sheriff validate --strict"], approved.refused.join("\n"));
});

test("@spec s-chsfpkgpmfk4fft reads the answers to the questions that the withdrawal of an extension raises, and `--defaults`, only after `extension <name> off`", () => {
  assert.deepEqual(parseChange(["extension", "domains", "off", "--answer", "link-type:consumes=delete", "--answer", "property:header.level=keep"]), {
    change: { extension: "domains", chosen: false },
    confirm: false,
    answers: { "link-type:consumes": "delete", "property:header.level": "keep" },
  });
  assert.deepEqual(parseChange(["extension", "domains", "off", "--defaults"]), { change: { extension: "domains", chosen: false }, confirm: false, defaults: true });
  for (const bad of [["extension", "domains", "on", "--defaults"], ["strict", "on", "--answer", "a=b"], ["extension", "domains", "off", "--answer"], ["extension", "domains", "off", "--answer", "delete"]]) {
    assert.throws(() => parseChange(bad), /sheriff settings/, bad.join(" "));
  }
});

test("@spec s-chsfpkgpmfk4fft prints each chosen extension that the plugin does not deliver and whose removal manifest the SpecSheriff tools keep", () => {
  const root = project();
  const removed = mkdtempSync(join(tmpdir(), "sheriff-removed-"));
  writeFileSync(join(removed, "audit.json"), JSON.stringify({ name: "audit", file: file("_guidelines/extensions", "audit"), schema: {}, things: [], generated: [] }) + "\n");
  setSettings(root, (s) => (s.extensions = [{ name: "audit", chosen: true, by: OWNER }, { name: "lost", chosen: true, by: OWNER }]));
  assert.equal(settingsText(root, removed), [
    "status: draft",
    "strict: off",
    "extension domains: not chosen",
    "extension views: not chosen",
    "extension audit: chosen",
    "",
  ].join("\n"));
});

test("@spec s-6xq3kzr8wfm2n7p sheriff settings places the files that git ignores in the copy that it makes for the checks before an approval, so that a project's generator finds a library installed for the project", async () => {
  const root = project();
  editSpec(root, (d) => (d.nodes[0].children = d.nodes[0].children.filter((n: any) => n.sid !== sid("draft"))));
  put(root, "test/states.test.ts", `test("@spec ${sid("states")} lists the states", () => {});\n`);
  withGenerator(root);
  withLibrary(root);
  writeTypes(root);
  reindex(root);
  await writeLists(root);
  commitAll(root);
  const done = await changeSetting(root, { status: "approved" }, { me: OWNER });
  // The fixture's guidelines lack the rule that the generator's rule refines, so only what concerns the generator is judged here.
  assert.deepEqual(done.found.filter((f) => f.includes("titles")), []);
});

test("@spec s-m59dqwkw2e96wne runs the checks before an approval on a copy of the working tree's files, places in the copy each file and directory outside specs/ that git ignores, and gives the project's own checks a model in which the specification is approved and the strict flag has the value that the entries in sheriff.config.json set", async () => {
  for (const strict of [false, true]) {
    const root = project();
    const log = join(mkdtempSync(join(tmpdir(), "sheriff-log-")), "log.txt").replaceAll("\\", "/");
    put(root, ".gitignore", "node_modules/\nlocal.json\nspecs/contracts/aside.json\n");
    put(root, "node_modules/marks/index.js", "export {};\n");
    put(root, "local.json", "{}\n");
    put(root, "specs/contracts/aside.json", JSON.stringify(file("contracts", "aside", node("set aside")), null, 2) + "\n");
    setSettings(root, (s) => (s.strict = [{ on: strict, by: OWNER }]));
    withOwnCheck(root, `appendFileSync("${log}", JSON.stringify({ at: process.cwd(), library: existsSync("node_modules/marks/index.js"), local: existsSync("local.json"), aside: existsSync("specs/contracts/aside.json"), status: model.approvalStatus, strict: model.strict }) + "\\n");`);
    await changeSetting(root, { status: "approved" }, { me: OWNER });
    // While the flag is on, the check also runs in the working tree first, as it does when the flag is to be turned on.
    const runs = readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line));
    const copied = runs.filter((run) => realpathSync(root) !== run.at);
    assert.deepEqual(copied.map(({ at, ...run }) => run), [{ library: true, local: true, aside: false, status: "approved", strict }]);
  }
});

test("@spec s-m59dqwkw2e96wne runs each of the project's own generators as sheriff types does, shows the owner, in a report, each line that a generator writes to its standard error, and writes no file", async () => {
  const root = project();
  editSpec(root, (d) => (d.nodes[0].children = d.nodes[0].children.filter((n: any) => n.sid !== sid("draft"))));
  put(root, "test/states.test.ts", `test("@spec ${sid("states")} lists the states", () => {});\n`);
  withGenerator(root);
  writeTypes(root);
  const gen = join(root, "gen.mjs");
  writeFileSync(gen, `process.stderr.write("${sid("states")} is left out\\n");\n` + readFileSync(gen, "utf8"));
  reindex(root);
  await writeLists(root);
  commitAll(root);
  // The file that the generator prints is missing, so a run that wrote it would bring it back.
  rmSync(join(root, "gen", "titles.txt"));
  const before = git(root, "status", "--porcelain").stdout;
  const done = await changeSetting(root, { status: "approved" }, { me: OWNER });
  assert.ok(done.found.includes(`reported: titles: ${sid("states")} is left out`), done.found.join("\n"));
  assert.ok(!existsSync(join(root, "gen", "titles.txt")), "the generated file is not written");
  assert.equal(git(root, "status", "--porcelain").stdout, before, "the checks write no file into the repository");
});
