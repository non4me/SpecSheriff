import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { approve } from "../../src/approvals.ts";
import { show } from "../../src/show.ts";
import { loadSpecification } from "../../src/spec-files.ts";
import { fakeRunners } from "../fake-runners.ts";
import { BASE, file, loc, node, OWN, OWNER, repo, sid, taking } from "../fixture.ts";
import { codeProject, editSpec, nodeIn, put, withGenerator } from "../code-project.ts";
import { PLUGIN, pluginCopy, toolsOf } from "../plugin.ts";

const CLI = fileURLToPath(new URL("../../src/cli.ts", import.meta.url));
const sheriff = (root: string, ...args: string[]) => spawnSync(process.execPath, [CLI, ...args], { cwd: root, encoding: "utf8" });
const git = (root: string, ...args: string[]) => spawnSync("git", args, { cwd: root, encoding: "utf8" });

function project(): string {
  const root = repo({
    "specs/_guidelines/spec.json": BASE,
    "specs/_guidelines/project.json": OWN,
    "specs/contracts/c.json": file("contracts", "c",
      node("shared", { kind: "section", text: "Shared.", children: [node("term", { kind: "term", title: "user" })] }),
      node("more", { kind: "section", text: "More.", children: [node("ours", { text: "See §" + sid("shared") + ".", refs: [{ type: "cites", to: sid("shared") }] })] }),
    ),
  });
  git(root, "init", "-q");
  git(root, "config", "user.email", OWNER);
  git(root, "config", "user.name", "Owner");
  return root;
}

test("@spec s-f5rz6b7dhxejjts sheriff reindex rewrites the files it changed and reports it", () => {
  const root = project();
  const run = sheriff(root, "reindex");
  assert.equal(run.status, 0, run.stderr);
  const c = JSON.parse(readFileSync(join(root, "specs", "contracts", "c.json"), "utf8"));
  assert.equal(c.nodes[0].location, loc("contracts", "1"));
  assert.deepEqual(c.nodes[0].refs, [{ type: "cites", from: sid("ours") }]);
  assert.match(run.stdout, /written: specs\/contracts\/c\.json/);
});

test("@spec s-w5wg69pvvhedsws sheriff reindex names the merge of a key written twice in a file whose lists of tests it rewrites", () => {
  const root = codeProject();
  const open = sid("open");
  put(root, "test/open.test.ts", `test("${open} opens an account", () => {});\n`);
  editSpec(root, (d) => (nodeIn(d, "open").meta.tests = [`test/open.test.ts::${open} opens an account`]));
  const path = join(root, "specs", "contracts", "c.json");
  const todo = (text: string) => `{ "todos": [{ "date": "2026-11-26", "by": "owner", "text": "${text}" }] }`;
  writeFileSync(path, readFileSync(path, "utf8").replace('"title": "draft",', `"title": "draft", "meta": ${todo("First.")}, "meta": ${todo("Second.")},`));
  const run = sheriff(root, "reindex");
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /merged: specs\/contracts\/c\.json: "meta"/);
  assert.match(run.stdout, /rewritten: specs\/contracts\/c\.json/);
  const draft = JSON.parse(readFileSync(path, "utf8")).nodes[0].children[1];
  assert.deepEqual(draft.meta.todos.map((x: { text: string }) => x.text), ["First.", "Second."]);
});

test("@spec s-f5rz6b7dhxejjts sheriff validate passes what holds together and refuses what does not, naming where", () => {
  const root = project();
  sheriff(root, "reindex");
  const ok = sheriff(root, "validate");
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  const path = join(root, "specs", "contracts", "c.json");
  writeFileSync(path, readFileSync(path, "utf8").replace(`"location": "${loc("contracts", "1")}"`, `"location": "${loc("contracts", "9")}"`));
  const refused = sheriff(root, "validate");
  assert.equal(refused.status, 1);
  assert.match(refused.stdout, /specs\/contracts\/c\.json: .*contracts\/9 differs from the location computed for it/);
});

test("@spec s-jau82aq9juv9zzh sheriff validate refuses a removed node an approval was given for, read against the last commit", () => {
  const root = project();
  sheriff(root, "reindex");
  assert.equal(sheriff(root, "approve", sid("term")).status, 0);
  git(root, "add", "-A");
  git(root, "commit", "-qm", "first");
  const path = join(root, "specs", "contracts", "c.json");
  const c = JSON.parse(readFileSync(path, "utf8"));
  c.nodes[0].children = [node("other")];
  writeFileSync(path, JSON.stringify(c, null, 2) + "\n");
  sheriff(root, "reindex");
  const run = sheriff(root, "validate");
  assert.equal(run.status, 1);
  assert.match(run.stdout, new RegExp(`${sid("term")}.*not in the archive`));
});

/** The approval that the node with the given name in the contracts file holds. */
const approvalOf = (root: string, name: string) => {
  let found: unknown;
  const walk = (nodes: any[]) => nodes.forEach((n) => (n.sid === sid(name) ? (found = n.approval) : walk(n.children ?? [])));
  walk(JSON.parse(readFileSync(join(root, "specs", "contracts", "c.json"), "utf8")).nodes);
  return found as { by: string; withdrawnBy?: string } | undefined;
};

test("@spec s-upkur92ry6332y5 sheriff approve approves as the email git is configured with, and refuses where that is none of the node's owners", () => {
  const root = project();
  sheriff(root, "reindex");
  const ok = sheriff(root, "approve", sid("ours"));
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(approvalOf(root, "ours")?.by, OWNER);
  // The section holding the node is built approved at once, so the next commit finds its status current (s-9kfdycuq34beqvs).
  assert.equal(JSON.parse(readFileSync(join(root, "specs", "contracts", "c.json"), "utf8")).nodes[1].status, "approved");
  git(root, "config", "user.email", "someone@example.org");
  const refused = sheriff(root, "approve", sid("term"));
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, new RegExp(`its owners are ${OWNER}, not someone@example\\.org`));
});

test("@spec s-xybjqp2rxh8gszf sheriff approve --withdraw records the withdrawal under the email address configured in git", () => {
  const root = project();
  sheriff(root, "reindex");
  assert.equal(sheriff(root, "approve", sid("ours")).status, 0);
  git(root, "config", "user.email", "someone@example.org");
  const withdrawn = sheriff(root, "approve", "--withdraw", sid("ours"));
  assert.equal(withdrawn.status, 0, withdrawn.stderr);
  assert.equal(approvalOf(root, "ours")?.withdrawnBy, "someone@example.org");
});

test("@spec s-f5rz6b7dhxejjts sheriff refuses the confirm command, which an earlier release accepted", () => {
  const root = project();
  sheriff(root, "reindex");
  assert.notEqual(sheriff(root, "confirm", sid("ours")).status, 0);
});

/** A project in which no Views extension is chosen. */
function withoutViews(): string {
  const root = project();
  sheriff(root, "reindex");
  const path = join(root, "sheriff.config.json");
  const settings = JSON.parse(readFileSync(path, "utf8"));
  settings.extensions = settings.extensions.filter((e: { name: string }) => e.name !== "views");
  writeFileSync(path, JSON.stringify(settings, null, 2) + "\n");
  return root;
}

test("@spec s-rpv4fkdqqguptqd sheriff map refuses to run where the project has not chosen the Views extension, naming it", () => {
  const refused = sheriff(withoutViews(), "map");
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /Views extension/);
});

test("@spec s-e3495enbc5h75c3 sheriff markdown refuses to run where the project has not chosen the Views extension, naming it", () => {
  const root = withoutViews();
  for (const command of ["markdown"]) {
    const refused = sheriff(root, command);
    assert.notEqual(refused.status, 0, command);
    assert.match(refused.stderr, /Views extension/, command);
  }
});

test("@spec s-f5rz6b7dhxejjts sheriff markdown, sheriff map and sheriff guide write the export, write the map and print the guidelines", () => {
  const root = project();
  put(root, "specs/_guidelines/extensions/views.json", JSON.stringify(file("_guidelines/extensions", "views", node("a rule of the extension")), null, 2) + "\n");
  sheriff(root, "reindex");
  const exported = sheriff(root, "markdown");
  assert.equal(exported.status, 0, exported.stderr);
  assert.match(exported.stdout, /written: md-version\/contracts\/c\.md/);
  assert.match(readFileSync(join(root, "md-version", "contracts", "c.md"), "utf8"), /^#+ .*shared$/m);
  const rendered = sheriff(root, "map");
  assert.equal(rendered.status, 0, rendered.stderr);
  const map = readFileSync(join(root, "specs", "_map", "index.html"), "utf8");
  for (const part of [/markmap/, /shared/, /ours/]) assert.match(map, part);
  const guided = sheriff(root, "guide");
  assert.equal(guided.status, 0, guided.stderr);
  assert.match(guided.stdout, /contracts: 4 nodes, 0 approved/);
  assert.match(guided.stdout, /The specification is a draft\./);
  // The guidelines that the project follows are those of SpecSheriff, those of the chosen extensions and its own.
  for (const rule of ["base", "a rule of the extension", "project"]) assert.ok(guided.stdout.includes(sid(rule)), rule);
});

test("@spec s-a8fn72xa782wvbk sheriff types writes the files that a project's own generator prints, naming each file it writes and each node whose last approved wording is found neither in the files nor on the current branch", () => {
  const root = codeProject();
  withGenerator(root);
  const run = sheriff(root, "types");
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /^written: gen\/titles\.txt$/m);
  git(root, "add", "-A");
  git(root, "commit", "-qm", "the generator");
  editSpec(root, (d) => (nodeIn(d, "open").title = "open again"));
  approve(root, [sid("open")], { me: OWNER });
  editSpec(root, (d) => (nodeIn(d, "open").title = "open once more"));
  const named = sheriff(root, "types");
  assert.equal(named.status, 0, named.stdout + named.stderr);
  assert.match(named.stdout, new RegExp(`^${sid("open")}: its last approved wording is found neither in the files nor on the current branch$`, "m"));
  assert.doesNotMatch(named.stdout, /written:/);
});

test("@spec s-f5rz6b7dhxejjts sheriff show prints a node by its sid or its location, alone or together with the nodes linked to it", () => {
  const root = project();
  sheriff(root, "reindex");
  const run = sheriff(root, "show", loc("contracts", "1"));
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, new RegExp(`^# ${loc("contracts", "1")} shared\n\n\`${sid("shared")}\``));
  assert.match(run.stdout, /cites ← s-\w{15} contracts\/2\.1 ours/);
  assert.equal(sheriff(root, "show", sid("shared")).stdout, run.stdout);
  assert.doesNotMatch(run.stdout, /^## /m);
  assert.match(sheriff(root, "show", sid("shared"), "--incoming").stdout, /^## contracts\/2\.1 ours$/m);
  assert.match(sheriff(root, "show", sid("ours"), "--outgoing").stdout, /^## contracts\/1 shared$/m);
});

test("@spec s-2dhbqy43tcm6qj2 sheriff show prints a node to its standard output, and refuses to run without the node's sid or location", () => {
  const root = project();
  sheriff(root, "reindex");
  const run = sheriff(root, "show", sid("ours"));
  assert.deepEqual([run.status, run.stdout, run.stderr], [0, show(loadSpecification(root), sid("ours")), ""]);
  for (const options of [[], ["--outgoing"], ["--incoming"]]) {
    const run = sheriff(root, "show", ...options);
    assert.deepEqual([run.status, run.stdout], [1, ""], options.join(" "));
    assert.match(run.stderr, /^sheriff show: name a node by its sid or its location\n$/);
  }
});

test("@spec s-38rzvkxyh2fmj9g sheriff show --outgoing and --incoming print a node with the nodes linked to it, and both options together are refused", () => {
  const root = project();
  sheriff(root, "reindex");
  const outgoing = sheriff(root, "show", sid("ours"), "--outgoing");
  assert.equal(outgoing.status, 0, outgoing.stderr);
  assert.match(outgoing.stdout, /^# contracts\/2\.1 ours\n[^]*^## contracts\/1 shared\n/m);
  const incoming = sheriff(root, "show", "--incoming", sid("shared"));
  assert.equal(incoming.status, 0, incoming.stderr);
  assert.match(incoming.stdout, /^# contracts\/1 shared\n[^]*^## contracts\/2\.1 ours\n/m);
  const both = sheriff(root, "show", sid("ours"), "--outgoing", "--incoming");
  assert.equal(both.status, 1);
  assert.equal(both.stdout, "");
  assert.match(both.stderr, /--outgoing[^]*--incoming/);
});

test("@spec s-f5rz6b7dhxejjts sheriff todos prints every item of the todos with its node", () => {
  const root = project();
  const path = join(root, "specs", "contracts", "c.json");
  const data = JSON.parse(readFileSync(path, "utf8"));
  data.nodes[0].meta = { todos: [{ date: "2026-11-02", by: OWNER, text: "Define the user." }] };
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
  sheriff(root, "reindex");
  const run = sheriff(root, "todos");
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stdout, `2026-11-02 · ${OWNER}\nDefine the user.\n${sid("shared")} · ${loc("contracts", "1")} · shared\n`);
});

test("@spec s-xzcw3hv4hmxz7h7 sheriff reindex and sheriff binding refuse a file the schema refuses, naming it, rather than fail on it", () => {
  const root = project();
  sheriff(root, "reindex");
  const path = join(root, "specs", "contracts", "c.json");
  const data = JSON.parse(readFileSync(path, "utf8"));
  delete data.nodes[0].children[0].refs;
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
  for (const command of ["reindex", "binding"]) {
    const run = sheriff(root, command);
    assert.equal(run.status, 1, command);
    assert.match(run.stdout + run.stderr, /specs\/contracts\/c\.json: \/nodes\/0\/children\/0: must have required property 'refs'/, command);
    assert.doesNotMatch(run.stdout + run.stderr, /is not iterable|is not a function/, command);
  }
});

test("@spec s-chsfpkgpmfk4fft sheriff settings prints the settings when no terminal is attached, and, given arguments, records the change that they name as an entry that names the owner", () => {
  const root = project();
  sheriff(root, "reindex");
  const shown = sheriff(root, "settings");
  assert.equal(shown.status, 0, shown.stderr);
  assert.match(shown.stdout, /^status: draft$/m);
  assert.match(shown.stdout, /^strict: off$/m);
  assert.match(shown.stdout, /^extension views: chosen$/m);
  const last = (key: string) => JSON.parse(readFileSync(join(root, "sheriff.config.json"), "utf8"))[key].at(-1);
  for (const [args, key, entry] of [
    [["strict", "on"], "strict", { on: true }],
    [["strict", "off"], "strict", { on: false }],
    [["status", "approved", "--confirm"], "approvalStatus", { status: "approved" }],
    [["status", "draft"], "approvalStatus", { status: "draft" }],
    [["extension", "views", "off", "--defaults"], "extensions", { name: "views", chosen: false }],
    [["extension", "views", "on"], "extensions", { name: "views", chosen: true }],
  ] as const) {
    const done = sheriff(root, "settings", ...args);
    assert.equal(done.status, 0, done.stdout + done.stderr);
    assert.match(done.stdout, /^recorded/m, args.join(" "));
    assert.deepEqual(last(key), { ...entry, by: OWNER }, args.join(" "));
  }
  const refused = sheriff(root, "settings", "status");
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /sheriff settings/);
});

/**
 * Runs `sheriff settings` in `root` at a stand-in for a terminal: the command takes its standard input and its standard output for a terminal.
 * `answers` lists the questions that the command is to ask, in order, each with the answer that is typed once the command has asked it.
 */
async function settingsAtTerminal(root: string, answers: Array<[question: string, answer: string]>, cli = CLI): Promise<{ status: number | null; out: string; notAsked: string[] }> {
  const terminal = `data:text/javascript,${encodeURIComponent("process.stdin.isTTY = true; process.stdout.isTTY = true;")}`;
  const child = spawn(process.execPath, ["--import", terminal, cli, "settings"], { cwd: root, timeout: 90_000 });
  const left = [...answers];
  let out = "";
  let read = 0;
  child.stderr.on("data", (d) => (out += d));
  child.stdout.on("data", (d) => {
    out += d;
    const at = left.length ? out.indexOf(left[0]![0], read) : -1;
    if (at < 0) return;
    read = at + left[0]![0].length;
    child.stdin.write(`${left.shift()![1]}\n`);
  });
  const status = await new Promise<number | null>((ok) => child.on("close", ok));
  return { status, out, notAsked: left.map(([question]) => question) };
}
const WHICH = "Enter the number of a setting to change it, or press Enter to finish: ";

test("@spec s-chsfpkgpmfk4fft at a terminal, sheriff settings with no arguments lets the person who runs it change each setting and the choice of each extension, and asks the questions that withdrawing the choice of an extension raises", async () => {
  const root = codeProject();
  for (const name of ["domains", "views"]) put(root, `specs/_guidelines/extensions/${name}.json`, JSON.stringify(file("_guidelines/extensions", name), null, 2) + "\n");
  const settings = () => JSON.parse(readFileSync(join(root, "sheriff.config.json"), "utf8"));
  writeFileSync(join(root, "sheriff.config.json"), JSON.stringify({ ...settings(), extensions: [{ name: "domains", chosen: true, by: OWNER }] }, null, 2) + "\n");
  editSpec(root, (d) => (nodeIn(d, "draft").refs = [{ type: "consumes", to: sid("open") }]));
  git(root, "add", "-A");
  git(root, "commit", "-qm", "next");
  const run = await settingsAtTerminal(root, [
    [WHICH, "3"], ["Answer ", "delete"],
    [WHICH, "4"],
    [WHICH, "2"],
    [WHICH, "1"], ["Approve the specification all the same? [y/N] ", "y"],
    [WHICH, ""],
  ]);
  assert.deepEqual(run.notAsked, [], run.out);
  assert.equal(run.status, 0, run.out);
  assert.ok(run.out.startsWith("1. status: draft\n2. strict: off\n3. extension domains: chosen\n4. extension views: not chosen\n"), run.out);
  assert.match(run.out, /link-type:consumes\n {2}uses:\n/);
  const { approvalStatus, strict, extensions } = settings();
  assert.deepEqual(extensions, [{ name: "domains", chosen: true, by: OWNER }, { name: "domains", chosen: false, by: OWNER }, { name: "views", chosen: true, by: OWNER }]);
  assert.deepEqual(strict, [{ on: true, by: OWNER }]);
  assert.deepEqual(approvalStatus, [{ status: "approved", by: OWNER }]);
  const draft = nodeIn(JSON.parse(readFileSync(join(root, "specs", "contracts", "c.json"), "utf8")), "draft");
  assert.ok(!(draft.refs ?? []).some((r: any) => r.type === "consumes"), JSON.stringify(draft.refs));
});

test("@spec s-chsfpkgpmfk4fft at a terminal, sheriff settings with no arguments shows each chosen extension whose removal manifest the SpecSheriff tools keep, and lets the person who runs it withdraw the choice of that extension", async () => {
  const plugin = pluginCopy(PLUGIN, true);
  mkdirSync(`${toolsOf(plugin)}/removed`, { recursive: true });
  writeFileSync(`${toolsOf(plugin)}/removed/audit.json`, JSON.stringify({ name: "audit", file: file("_guidelines/extensions", "audit"), schema: {}, things: [], generated: [] }) + "\n");
  const root = taking({ "sheriff.config.json": { code: [], tests: [] } });
  const path = join(root, "sheriff.config.json");
  writeFileSync(path, JSON.stringify({ code: [], tests: [], extensions: [{ name: "audit", chosen: true, by: OWNER }] }, null, 2) + "\n");
  git(root, "init", "-q");
  git(root, "config", "user.email", OWNER);
  git(root, "config", "user.name", "Owner");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "a project that chose an extension that is no longer delivered");
  const run = await settingsAtTerminal(root, [[WHICH, "5"], [WHICH, ""]], `${toolsOf(plugin)}/dist/cli.js`);
  assert.deepEqual(run.notAsked, [], run.out);
  assert.equal(run.status, 0, run.out);
  assert.ok(run.out.startsWith("1. status: draft\n2. strict: off\n3. extension domains: not chosen\n4. extension views: not chosen\n5. extension audit: chosen\n"), run.out);
  assert.deepEqual(JSON.parse(readFileSync(path, "utf8")).extensions.at(-1), { name: "audit", chosen: false, by: OWNER }, run.out);
});

test("@spec s-chsfpkgpmfk4fft with no terminal attached, sheriff settings status approved records nothing where the checks before an approval find something, and records the specification's approval once --confirm is added", () => {
  const root = codeProject();
  put(root, "src/pad.ts", "/** @spec none formatting only, no rule of the system */\nexport function pad(s: string) {\n  return s.padStart(4);\n}\n\nexport function raw(s: string) {\n  return s;\n}\n");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "next");
  const settings = () => JSON.parse(readFileSync(join(root, "sheriff.config.json"), "utf8"));
  const first = sheriff(root, "settings", "status", "approved");
  assert.notEqual(first.status, 0);
  assert.match(first.stdout, /src\/pad\.ts:6: raw carries no SpecTag that binds it/);
  assert.match(first.stdout, /not recorded: .*sheriff settings status approved --confirm/);
  assert.equal(settings().approvalStatus, undefined);
  const confirmed = sheriff(root, "settings", "status", "approved", "--confirm");
  assert.equal(confirmed.status, 0, confirmed.stdout + confirmed.stderr);
  assert.deepEqual(settings().approvalStatus, [{ status: "approved", by: OWNER }]);
});

test("@spec s-qzthyh7yqvfhsa2 sheriff settings status approved --confirm shows the owner what the checks before an approval find, and records the approval", () => {
  const root = codeProject();
  for (const name of ["domains", "views"]) put(root, `specs/_guidelines/extensions/${name}.json`, JSON.stringify(file("_guidelines/extensions", name), null, 2) + "\n");
  editSpec(root, (d) => (d.nodes[0].children = [...d.nodes[0].children.filter((n: any) => n.sid !== sid("draft")), node("uncoded")]));
  approve(root, [sid("uncoded")], { me: OWNER });
  sheriff(root, "reindex");
  put(root, "src/pad.ts", "/** @spec none formatting only, no rule of the system */\nexport function pad(s: string) {\n  return s.padStart(4);\n}\n\nexport function raw(s: string) {\n  return s;\n}\n");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "next");
  const run = sheriff(root, "settings", "status", "approved", "--confirm");
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /src\/pad\.ts:6: raw carries no SpecTag that binds it/);
  // Only an approved specification requires each approved rule to have code and a test. The specification is still a draft here, and the
  // checks run as if it were approved: they find the approved rule "states", which has no test, and "uncoded", which has no code either.
  assert.match(run.stdout, new RegExp(`${sid("states")} .*: an approved rule that the commit includes lacks a test that runs`));
  assert.match(run.stdout, new RegExp(`${sid("uncoded")} .*: an approved rule that the commit includes lacks .*code`));
  assert.match(run.stdout, /recorded in sheriff\.config\.json/);
  // The checks treat all of the code as added by one commit, and the check for a commit that marks no step of the task file is skipped.
  assert.doesNotMatch(run.stdout, /task file/);
});

test("@spec s-qzthyh7yqvfhsa2 the checks before an approval include the checks of an extension that the project has chosen, and leave out the review, the checks of a commit message and the run of the tests", () => {
  const root = codeProject();
  for (const name of ["domains", "views"]) put(root, `specs/_guidelines/extensions/${name}.json`, JSON.stringify(file("_guidelines/extensions", name), null, 2) + "\n");
  // The table of checks of the Domains extension has every domain's folder hold the domain's header, which the folder specs/bank/ lacks.
  put(root, "specs/bank/a.json", JSON.stringify(file("bank", "a", node("loans", { kind: "section", text: "Loans.", children: [node("lend")] })), null, 2) + "\n");
  const tested = join(mkdtempSync(join(tmpdir(), "sheriff-tested-")), "tested").replaceAll("\\", "/");
  const settings = JSON.parse(readFileSync(join(root, "sheriff.config.json"), "utf8"));
  put(root, "sheriff.config.json", JSON.stringify({ ...settings, extensions: [{ name: "domains", chosen: true, by: OWNER }], testCommand: `node -e "require('fs').writeFileSync('${tested}', '')"` }, null, 2) + "\n");
  assert.equal(sheriff(root, "reindex").status, 0);
  const { env, ran } = fakeRunners();
  const run = spawnSync(process.execPath, [CLI, "settings", "status", "approved", "--confirm"], { cwd: root, encoding: "utf8", env });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /specs\/bank\/: domain bank has no header/);
  assert.throws(ran, /ENOENT/, "no reviewer runs");
  assert.doesNotMatch(run.stdout, /the message/);
  assert.ok(!existsSync(tested), "the project's tests do not run");
});

test("@spec s-tq39ewyqr8u2wnt sheriff request-approval prints, for each node that it names, whether the node is now approved and, for a node that is not, each reason why", () => {
  const root = project();
  sheriff(root, "reindex");
  assert.equal(sheriff(root, "approve", sid("ours")).status, 0);
  const run = sheriff(root, "request-approval", sid("ours"), sid("term"), "--replacement");
  assert.match(run.stdout, new RegExp(`^${sid("ours")}: an owner's own approval of its current wording is already in force$`, "m"), run.stderr);
  assert.match(run.stdout, new RegExp(`^${sid("term")}: not approved: it has never been approved$`, "m"), run.stderr);
});

test("@spec s-tq39ewyqr8u2wnt sheriff request-approval prints that a node is approved where the reviewer's verdict approves it, and the reviewer's reasons where the verdict does not", () => {
  const root = project();
  sheriff(root, "reindex");
  approve(root, [sid("ours"), sid("term")], { me: OWNER });
  git(root, "add", "-A");
  git(root, "commit", "-qm", "approved");
  editSpec(root, (d) => {
    for (const n of [d.nodes[0].children[0], d.nodes[1].children[0]]) Object.assign(n, { text: `${n.text} Reworded.`, status: "draft" });
  });
  const { env } = fakeRunners([sid("ours")]);
  const run = spawnSync(process.execPath, [CLI, "request-approval", sid("ours"), sid("term"), "--replacement"], { cwd: root, encoding: "utf8", env });
  assert.match(run.stdout, new RegExp(`^${sid("ours")}: approved by the independent reviewer on behalf of ${OWNER}$`, "m"), run.stderr);
  assert.match(run.stdout, new RegExp(`^${sid("term")}: not approved: it states more than the decision settles$`, "m"), run.stderr);
});

test("@spec s-7exdet2mtdzhsq7 sheriff refusals prints a refusal by sheriff request-approval, and sheriff refusals --record records its cause", () => {
  const root = project();
  sheriff(root, "reindex");
  approve(root, [sid("ours")], { me: OWNER });
  git(root, "add", "-A");
  git(root, "commit", "-qm", "approved");
  editSpec(root, (d) => Object.assign(d.nodes[1].children[0], { text: `${d.nodes[1].children[0].text} Reworded.`, status: "draft" }));
  const { env } = fakeRunners();
  const asked = spawnSync(process.execPath, [CLI, "request-approval", sid("ours"), "--replacement"], { cwd: root, encoding: "utf8", env });
  assert.equal(asked.status, 1, asked.stderr);
  const printed = sheriff(root, "refusals");
  assert.equal(printed.status, 0, printed.stderr);
  assert.match(printed.stdout, new RegExp(`^1\\. \\S+ request-approval --replacement\\n {3}1\\.1 ${sid("ours")}: it states more than the decision settles$`, "m"));
  const result = join(root, "result.json");
  writeFileSync(result, JSON.stringify([{ cause: 1, findings: ["1.1"] }, { cause: "Haste", findings: ["1.2"] }]));
  const refused = sheriff(root, "refusals", "--record", result);
  assert.equal(refused.status, 1);
  assert.equal(refused.stdout, "item 1: the log holds no cause 1\nitem 2: the log holds no finding 1.2\nnothing was recorded\n");
  writeFileSync(result, JSON.stringify([{ cause: "The decision is not read again", findings: ["1.1"] }]));
  const recorded = sheriff(root, "refusals", "--record", result);
  assert.equal(recorded.status, 0, recorded.stderr);
  assert.equal(recorded.stdout, "recorded under cause 1: The decision is not read again\n");
  assert.match(sheriff(root, "refusals").stdout, /No finding waits for its cause\.\n\nRecorded causes:\n\n1\. The decision is not read again\n {3}findings: 1\n/);
});

test("@spec s-f5rz6b7dhxejjts sheriff with no command lists sheriff refusals, which prints what an agent needs in order to analyse the reviewer's refusals, and records the causes and the corrective actions", () => {
  const usage = sheriff(project()).stdout;
  assert.match(usage, /^ {2}refusals \[--record <file>\] {2}print the findings of the reviewer's refusals that have no recorded cause, the recorded causes and\n +how to analyse the findings, or record the result of the analysis/m);
});

test("@spec s-tq39ewyqr8u2wnt sheriff request-approval prints every reason why a node is not approved, where there are several", () => {
  const root = project();
  sheriff(root, "reindex");
  const run = sheriff(root, "request-approval", sid("term"), "--implements", sid("shared"));
  const reasons = ["it is not a node of the technical appendix", `${sid("shared")} is not a rule of the base specification`, `it has no implements link to ${sid("shared")}`];
  assert.equal(run.stdout, `${sid("term")}: not approved: ${reasons.join("; ")}\n`, run.stderr);
});

test("@spec s-f5rz6b7dhxejjts sheriff with no command lists sheriff request-approval with its options", () => {
  const usage = sheriff(project());
  assert.match(usage.stdout, /^ {2}request-approval <sid>\.\.\. --decision <file> \| --implements <sid> \| --replacement$/m);
});

test("@spec s-y5yk7eu6h4zrjpr sheriff types copies to its own standard error each line that a project's generator writes to its standard error, preceded by the generator's name, whether or not it refuses the generator", () => {
  const root = codeProject();
  withGenerator(root);
  const gen = join(root, "gen.mjs");
  const text = readFileSync(gen, "utf8");
  writeFileSync(gen, 'process.stderr.write("the first line\\nanother line\\n");\n' + text);
  const written = sheriff(root, "types");
  assert.equal(written.status, 0, written.stdout + written.stderr);
  assert.match(written.stderr, /^titles: the first line$/m);
  assert.match(written.stderr, /^titles: another line$/m);
  writeFileSync(gen, 'process.exitCode = 1;\nprocess.stderr.write("cannot go on\\n");\n' + text);
  const refused = sheriff(root, "types");
  assert.equal(refused.status, 1, refused.stdout + refused.stderr);
  assert.match(refused.stderr, /^titles: cannot go on$/m);
});
