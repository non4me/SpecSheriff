import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, sep } from "node:path";
import { editedFile, guard, type Edit, type HookInput } from "../../src/guard.ts";
import { fromRoot, outside, patchedFiles } from "../../src/patch.ts";
import { message, noChangeTrailers } from "../../src/message.ts";
import { claudeArgs, claudeRunner, codexArgs, codexRunner, defaultsNotice, programOfShim, review, reviewInput, runCli, runnerEnv, runnerSettings, SYSTEM_PROMPT, VERDICT_SCHEMA, WATCHDOG, type Runner } from "../../src/review.ts";
import { spawn, spawnSync } from "node:child_process";
import { gitConfig } from "../repo.ts";
import { pathsIn } from "../../src/diff.ts";
import { loadConfig } from "../../src/config.ts";
import { writeTypes } from "../../src/types.ts";
import { file, node, NONE, OWNER, SCHEMA_VERSION, sid, table, writing } from "../fixture.ts";
import { approve } from "../../src/approvals.ts";
import { fingerprint } from "../../src/model.ts";
import { reindex, writeLists } from "../../src/reindex.ts";
import { recordingSystemCalls } from "../system-calls.ts";
import { approveSpecification, codeProject, editSpec, forget, generatingMany, git, markStep, nodeIn, OPEN, OPEN_TEST, put, stageSubmodule, SUBMODULE_SETTINGS, titlesOf, withGenerator } from "../code-project.ts";

const CHANGED_OPEN = OPEN.replace("return amount;", "return amount * 2;");
const texts = (findings: Array<{ where: string; message: string }>) => findings.map((f) => `${f.where}: ${f.message}`);

test("@spec s-qqs2svksmjct753 passes a commit message that names every node that the SpecTags on the changed symbols name", async () => {
  const root = codeProject();
  put(root, "src/open.ts", CHANGED_OPEN);
  assert.deepEqual(texts(await message(root, `Accounts: opening doubles the amount (${sid("open")})\n`)), []);
});

test("@spec s-qqs2svksmjct753 refuses a commit message that leaves out a node that a changed symbol's SpecTag names, naming the node's file, sid and location", async () => {
  const root = codeProject();
  put(root, "src/open.ts", CHANGED_OPEN);
  const found = texts(await message(root, "Accounts: opening doubles the amount\n"));
  assert.ok(found.some((m) => new RegExp(`the commit adds or changes code bound to ${sid("open")} \\(contracts/[0-9.]+\\) in specs/contracts/c\\.json, and the message does not name it`).test(m)), found.join("\n"));
});

test("@spec s-qqs2svksmjct753 counts the code outside every symbol and a file that the bindings file binds", async () => {
  const root = codeProject();
  put(root, "src/boot.ts", `/** @spec ${sid("open")} */\n\nstart();\n`);
  put(root, "src/texts.json", "{}\n");
  put(root, "sheriff.bindings.json", JSON.stringify({ "src/texts.json": [`@spec ${sid("states")}`] }) + "\n");
  const found = texts(await message(root, "Accounts: the boot and the texts\n"));
  assert.ok(found.some((m) => m.includes(sid("open"))), found.join("\n"));
  assert.ok(found.some((m) => m.includes(sid("states"))), found.join("\n"));
  assert.deepEqual(texts(await message(root, `Accounts: the boot and the texts (${sid("open")}, ${sid("states")})\n`)), []);
});

test("@spec s-qqs2svksmjct753 ignores git's comment lines, by core.commentChar, and the scissors line with every line after it", async () => {
  const root = codeProject();
  put(root, "src/open.ts", CHANGED_OPEN);
  assert.ok(texts(await message(root, `Accounts: opening\n# ${sid("open")}\n`)).some((m) => m.includes(sid("open"))));
  git(root, "config", "core.commentChar", ";");
  assert.deepEqual(texts(await message(root, `Accounts: opening\n# ${sid("open")}\n`)), []);
  assert.ok(texts(await message(root, `Accounts: opening\n; ${sid("open")}\n`)).some((m) => m.includes(sid("open"))));
  const verbose = `Accounts: opening\n; ------------------------ >8 ------------------------\n; Do not modify or remove the line above.\ndiff --git a/src/open.ts b/src/open.ts\n+ ${sid("open")}\n`;
  assert.ok(texts(await message(root, verbose)).some((m) => m.includes(sid("open"))));
});

test("@spec s-qqs2svksmjct753 counts in a merge commit only the code that differs from every parent", async () => {
  const root = codeProject();
  git(root, "checkout", "-q", "-b", "side");
  put(root, "src/open.ts", CHANGED_OPEN);
  git(root, "add", "-A");
  git(root, "commit", "-qm", `Accounts: doubled (${sid("open")})`);
  git(root, "checkout", "-q", "-");
  put(root, "src/more.ts", `/** @spec ${sid("states")} */\nexport const more = 1;\n`);
  git(root, "add", "-A");
  git(root, "commit", "-qm", `Accounts: more (${sid("states")})`);
  git(root, "merge", "-q", "--no-ff", "--no-commit", "side");
  assert.deepEqual(texts(await message(root, "Merge the side branch\n")), []);
});

/** Which of the nodes with the given names are named in the refusals of a commit that has the given message. */
const unnamed = async (root: string, text: string, ...names: string[]) => {
  const found = texts(await message(root, text)).filter((m) => m.includes("the message does not name it"));
  return names.filter((name) => found.some((m) => m.includes(sid(name))));
};

test("@spec s-qqs2svksmjct753 names in the refusal each node whose sid the message lacks and no other, for code that the commit adds and code that it changes", async () => {
  const root = codeProject();
  put(root, "src/open.ts", CHANGED_OPEN);
  put(root, "src/more.ts", `/** @spec ${sid("states")} */\nexport const more = 1;\n`);
  const names = ["open", "states"];
  assert.deepEqual(await unnamed(root, "Accounts: more\n", ...names), names);
  assert.deepEqual(await unnamed(root, `Accounts: more (${sid("open")})\n`, ...names), ["states"]);
  assert.deepEqual(await unnamed(root, `Accounts: more (${sid("states")})\n`, ...names), ["open"]);
  // A symbol can have a SpecTag for each of several nodes.
  git(root, "checkout", "-q", "--", "src/open.ts");
  put(root, "src/more.ts", `/**\n * @spec ${sid("open")}\n * @spec ${sid("states")}\n */\nexport const more = 1;\n`);
  assert.deepEqual(await unnamed(root, "Accounts: more\n", ...names), names);
});

test("@spec s-qqs2svksmjct753 reads the SpecTags as the commit leaves them, and does not count code that the commit removes", async () => {
  const root = codeProject();
  put(root, "src/open.ts", OPEN.replace(sid("open"), sid("states")));
  assert.deepEqual(await unnamed(root, "Accounts: opening\n", "open", "states"), ["states"]);
  rmSync(join(root, "src/open.ts"));
  assert.deepEqual(texts(await message(root, "Accounts: opening is removed\n")), []);
});

test("@spec s-qqs2svksmjct753 counts a file bound as a whole by the SpecTag at its start, and no file outside the system's code", async () => {
  const root = codeProject();
  put(root, "scripts/tool.ts", `/** @spec ${sid("states")} */\nexport const tool = 1;\n`);
  assert.deepEqual(texts(await message(root, "Tools: a script\n")), []);
  put(root, "src/page.css", `/* @spec ${sid("open")} */\nbody { margin: 0; }\n`);
  assert.deepEqual(await unnamed(root, "Accounts: the page\n", "open", "states"), ["open"]);
  commitAll(root, "the page");
  put(root, "src/page.css", `/* @spec ${sid("open")} */\nbody { margin: 1px; }\n`);
  assert.deepEqual(await unnamed(root, "Accounts: the page\n", "open", "states"), ["open"]);
});

test("@spec s-qqs2svksmjct753 judges each symbol of a changed file separately, including a nested symbol, and requires no sid for an unchanged symbol, for technical code or for a moved file", async () => {
  const root = await boundProject();
  put(root, "src/desk.ts", nested(1));
  commitAll(root, "the desk");
  put(root, "src/desk.ts", nested(2));
  assert.deepEqual(await unnamed(root, "Accounts: the desk\n", "open", "states"), ["open"]);
  assert.equal(texts(await message(root, "Accounts: the desk\n")).length, 1);
  restore(root);
  put(root, "src/more.ts", codeOf("open", "more") + codeOf("states", "other", 2));
  assert.deepEqual(await unnamed(root, "Accounts: the other\n", "open", "states"), ["states"]);
  restore(root);
  git(root, "mv", "src/more.ts", "src/moved.ts");
  assert.deepEqual(texts(await message(root, "Accounts: a file is moved\n")).filter((m) => m.includes("does not name it")), []);
});

test("@spec s-qqs2svksmjct753 names the node to which the bindings file binds a file, where the commit changes only that file", async () => {
  const root = await boundProject();
  put(root, "src/texts.json", '{ "a": 1 }\n');
  assert.deepEqual(await unnamed(root, "Accounts: the texts\n", "open", "states"), ["open"]);
});

test("@spec s-qqs2svksmjct753 finds a node's sid anywhere in the message, except in the lines that git leaves out", async () => {
  const root = codeProject();
  put(root, "src/open.ts", CHANGED_OPEN);
  const scissors = "# ------------------------ >8 ------------------------\n";
  for (const text of [
    `${sid("open")}: opening doubles the amount\n`,
    `Accounts: opening\n\nIt doubles the amount (§${sid("open")}).\n`,
    `Accounts: opening\n\nIt doubles the amount.\n\nRule: ${sid("open")}\n`,
    `Accounts: request #12 (${sid("open")})\n\nIt doubles the amount.\n`,
    `Accounts: opening (${sid("open")})\n${scissors}# Do not modify or remove the line above.\n`,
  ]) assert.deepEqual(await unnamed(root, text, "open"), [], text);
  for (const text of [
    `Accounts: opening\n# Changes to be committed:\n#\t${sid("open")}\n`,
    `Accounts: opening\n${scissors}# Do not modify or remove the line above.\n+ ${sid("open")}\n`,
  ]) assert.deepEqual(await unnamed(root, text, "open"), ["open"], text);
});

test("@spec s-qqs2svksmjct753 counts in a merge commit the code that the merge itself changes, and not a file that only the merged branch changed", async () => {
  const root = codeProject();
  const amount = (factor: number) => OPEN.replace("return amount;", `return amount * ${factor};`);
  const files = (n: number) => {
    put(root, "src/open.ts", amount(n));
    put(root, "src/boot.ts", `/** @spec ${sid("states")} */\n\nstart(${n});\n`);
    put(root, "src/page.css", `/* @spec ${sid("page")} */\nbody { margin: ${n}px; }\n`);
  };
  editSpec(root, (d) => d.nodes[0].children.push(node("page")));
  commitAll(root, "the page is a rule");
  git(root, "checkout", "-q", "-b", "side");
  files(2);
  commitAll(root, "side");
  git(root, "checkout", "-q", "-");
  put(root, "README.md", "Changed.\n");
  commitAll(root, "the readme");
  git(root, "merge", "-q", "--no-ff", "--no-commit", "side");
  const names = ["open", "states", "page"];
  assert.deepEqual(await unnamed(root, "Merge the side branch\n", ...names), []);
  files(3);
  assert.deepEqual(await unnamed(root, "Merge the side branch\n", ...names), names);
});

test("@spec s-7gab4ptjt2khfr5 reads the trailers as git interpret-trailers --parse does, each spelled exactly as given and holding a single sid", () => {
  const root = codeProject();
  const body = (trailers: string) => `Accounts: reworded\n\nThe rule is reworded.\n\n${trailers}\n`;
  assert.deepEqual([...noChangeTrailers(root, body(`Implementation-Needs-No-Change: ${sid("open")}\nImplementation-Needs-No-Change: ${sid("states")}`))], [sid("open"), sid("states")]);
  assert.deepEqual([...noChangeTrailers(root, body(`implementation-needs-no-change: ${sid("open")}`))], []);
  assert.deepEqual([...noChangeTrailers(root, body(`Implementation-Needs-No-Change: ${sid("open")} ${sid("states")}`))], []);
  assert.deepEqual([...noChangeTrailers(root, `Accounts: Implementation-Needs-No-Change: ${sid("open")}\n`)], []);
});

/** A project with code, its specification approved and committed. */
function approvedCode(): string {
  const root = codeProject();
  approveSpecification(root);
  git(root, "add", "-A");
  git(root, "commit", "-qm", "approved");
  return root;
}
const reword = (root: string, name = "open") => {
  editSpec(root, (d) => (nodeIn(d, name).text = "Reworded."));
  approve(root, [sid(name)], { me: OWNER });
};
const lags = async (root: string, text: string) => texts(await message(root, text)).filter((m) => /lags? behind it/.test(m));

test("@spec s-txbwsthdqhvyzd2 refuses, while the specification is approved, a commit that changes a rule's approved wording and leaves its tests and its code as they are, naming the trailer", async () => {
  const root = approvedCode();
  reword(root);
  const said = `Accounts: reworded (${sid("open")})\n`;
  const found = await lags(root, said);
  assert.ok(found.some((m) => new RegExp(`${sid("open")} \\(contracts/[0-9.]+\\) in specs/contracts/c\\.json: its tests and its code lag behind it.*Implementation-Needs-No-Change: ${sid("open")}`).test(m)), found.join("\n"));
  put(root, "test/open.test.ts", `test("@spec ${sid("open")} opens an account", () => { void 0; });\n`);
  assert.match((await lags(root, said)).join("\n"), /its code lags behind it/);
  put(root, "src/open.ts", OPEN.replace("return amount;", "return amount + 0;"));
  assert.deepEqual(await lags(root, said), []);
});

test("@spec s-txbwsthdqhvyzd2 passes a commit whose message states with the trailer that the rule's implementation needs no change, and checks nothing while the specification is a draft", async () => {
  const root = approvedCode();
  reword(root);
  assert.deepEqual(await lags(root, `Accounts: reworded (${sid("open")})\n\nImplementation-Needs-No-Change: ${sid("open")}\n`), []);
  const draft = codeProject();
  reword(draft);
  assert.deepEqual(await lags(draft, `Accounts: reworded (${sid("open")})\n`), []);
});

test("@spec s-txbwsthdqhvyzd2 counts a wording approved after an earlier reword, and the tests and the code of a node that implements the rule", async () => {
  const root = approvedCode();
  editSpec(root, (d) => (nodeIn(d, "open").text = "Reworded."));
  git(root, "add", "-A");
  git(root, "commit", "-qm", "reworded, a draft");
  approve(root, [sid("open")], { me: OWNER });
  assert.match((await lags(root, `Accounts: approved (${sid("open")})\n`)).join("\n"), /its tests and its code lag behind it/);

  const chain = approvedCode();
  editSpec(chain, (d) => d.nodes[0].children.push(
    node("close", { text: "An account is closed." }),
    node("closing", { text: "Closing, carried out.", refs: [{ type: "implements", to: sid("close") }] }),
  ));
  approve(chain, [sid("close"), sid("closing")], { me: OWNER });
  put(chain, "src/close.ts", `/** @spec ${sid("closing")} */\nexport function close() {}\n`);
  put(chain, "test/close.test.ts", `test("@spec ${sid("closing")} closes", () => {});\n`);
  await writeLists(chain);
  git(chain, "add", "-A");
  git(chain, "commit", "-qm", "closing");
  reword(chain, "close");
  assert.match((await lags(chain, `Accounts: closing reworded (${sid("close")})\n`)).join("\n"), new RegExp(`${sid("close")} .*its tests and its code lag behind it`));
});

test("@spec s-txbwsthdqhvyzd2 counts in a merge commit only what the merge changes relative to every parent", async () => {
  const root = approvedCode();
  git(root, "checkout", "-q", "-b", "side");
  reword(root);
  git(root, "add", "-A");
  git(root, "commit", "-qm", `Accounts: reworded (${sid("open")})`);
  git(root, "checkout", "-q", "-");
  put(root, "docs/notes.md", "Notes.\n");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "notes");
  git(root, "merge", "-q", "--no-ff", "--no-commit", "side");
  assert.deepEqual(await lags(root, "Merge the side branch\n"), []);
});

/** What, according to the refusal, lags behind the rule with the given name: "tests", "code" or "tests and code". Nothing if the commit is not refused because of the rule. */
const lagOf = async (root: string, name = "open", text = "Accounts: changed\n") => {
  const found = (await lags(root, text)).filter((m) => m.startsWith(sid(name)));
  assert.ok(found.length <= 1, found.join("\n"));
  return found[0]?.match(/its tests and its code lag|its tests lag|its code lags/)?.[0].replace(/ lags?$/, "").replaceAll("its ", "");
};
const testOf = (name: string, title: string, body = "") => `test("@spec ${sid(name)} ${title}", () => {${body}});\n`;
const codeOf = (name: string, symbol: string, value = 1) => `/** @spec ${sid(name)} */\nexport const ${symbol} = ${value};\n`;
/** A class without a rule, with a method that is bound to the rule `open`. */
const nested = (value: number) => `/** @spec none it only groups the methods */\nexport class Desk {\n  /** @spec ${sid("open")} */\n  serve() {\n    return ${value};\n  }\n}\n`;
/** Resets the working tree and git's index to the last commit, and deletes the files that git does not track. */
const restore = (root: string) => {
  git(root, "reset", "-q", "--hard");
  git(root, "clean", "-fdq");
};

/**
 * A project with an approved specification. The rule `open` has two tests and two symbols. It also has a file bound as a whole, a file with code
 * outside every symbol and a file that the bindings file binds. The rule `states` has code and no test, and the rule `tested` has a test and no code.
 */
async function boundProject(): Promise<string> {
  const root = codeProject();
  editSpec(root, (d) => d.nodes[0].children.push(node("tested"), node("bare")));
  approve(root, [sid("tested"), sid("bare")], { me: OWNER });
  put(root, "test/more.test.ts", testOf("open", "opens one more account") + testOf("tested", "is tested"));
  put(root, "src/more.ts", codeOf("open", "more") + codeOf("states", "other"));
  put(root, "src/page.css", `/* @spec ${sid("open")} */\nbody { margin: 0; }\n`);
  put(root, "src/boot.ts", `/** @spec ${sid("open")} */\n\nstart();\n`);
  put(root, "src/texts.json", "{}\n");
  put(root, "sheriff.bindings.json", JSON.stringify({ "src/texts.json": [`@spec ${sid("open")}`] }) + "\n");
  put(root, "src/labels.json", "{}\n");
  approveSpecification(root);
  await writeLists(root);
  commitAll(root, "approved");
  return root;
}
/** The ways in which a commit adds, changes or removes a test that is bound to the rule `open` before or after the commit. */
const TOUCHING_TESTS: Array<[string, string, string | null]> = [
  ["adds a test", "test/new.test.ts", testOf("open", "opens a third account")],
  ["changes a test", "test/open.test.ts", testOf("open", "opens an account", " void 0; ")],
  ["removes a test", "test/open.test.ts", null],
  ["binds a test of another rule to the rule", "test/more.test.ts", testOf("open", "opens one more account") + testOf("open", "is tested")],
  ["binds a test of the rule to another rule", "test/more.test.ts", testOf("tested", "opens one more account") + testOf("tested", "is tested")],
];
/** The same for code other than tests. */
const TOUCHING_CODE: Array<[string, string, string | null]> = [
  ["adds a symbol", "src/new.ts", codeOf("open", "fresh")],
  ["adds a symbol that SpecTags bind to two rules", "src/new.ts", `/**\n * @spec ${sid("states")}\n * @spec ${sid("open")}\n */\nexport const fresh = 1;\n`],
  ["adds a symbol nested in another", "src/new.ts", nested(1)],
  ["adds a file bound as a whole", "src/new.css", `/* @spec ${sid("open")} */\nbody { margin: 0; }\n`],
  ["adds a file's entry to the bindings file", "sheriff.bindings.json", JSON.stringify({ "src/texts.json": [`@spec ${sid("open")}`], "src/labels.json": [`@spec ${sid("open")}`] }) + "\n"],
  ["changes a symbol", "src/more.ts", codeOf("open", "more", 2) + codeOf("states", "other")],
  ["removes a symbol", "src/more.ts", codeOf("states", "other")],
  ["binds a symbol of another rule to the rule", "src/states.ts", `/** @spec ${sid("open")} */\nexport type State = "open" | "closed";\n`],
  ["binds a symbol of the rule to another rule", "src/more.ts", codeOf("states", "more") + codeOf("states", "other")],
  ["changes a file bound as a whole", "src/page.css", `/* @spec ${sid("open")} */\nbody { margin: 1px; }\n`],
  ["binds a file bound as a whole to another rule", "src/page.css", `/* @spec ${sid("states")} */\nbody { margin: 0; }\n`],
  ["removes a file bound as a whole", "src/page.css", null],
  ["changes the code outside every symbol", "src/boot.ts", `/** @spec ${sid("open")} */\n\nstart(1);\n`],
  ["changes a file that the bindings file binds", "src/texts.json", '{ "a": 1 }\n'],
  ["removes a file's entry in the bindings file", "sheriff.bindings.json", "{}\n"],
];
const change = (root: string, path: string, text: string | null) => (text === null ? rmSync(join(root, path)) : put(root, path, text));

test("@spec s-txbwsthdqhvyzd2 says whether the tests, the code or both lag behind a reworded rule, judging by what the commit adds, changes or removes", async () => {
  const root = await boundProject();
  for (const [what, path, text] of TOUCHING_TESTS) {
    reword(root);
    change(root, path, text);
    assert.equal(await lagOf(root), "code", what);
    restore(root);
  }
  for (const [what, path, text] of TOUCHING_CODE) {
    reword(root);
    change(root, path, text);
    assert.equal(await lagOf(root), "tests", what);
    restore(root);
  }
  // None of these is a change to a test or to code that is bound to the rule.
  for (const [what, path, text] of [
    ["nothing else", "README.md", "Changed.\n"],
    ["a renamed test", "test/open.test.ts", testOf("open", "opens one account")],
    ["a test of another rule", "test/more.test.ts", testOf("open", "opens one more account") + testOf("tested", "is tested", " void 0; ")],
    ["a test outside the system's code", "scripts/check.test.ts", testOf("open", "is checked")],
    ["code of another rule", "src/more.ts", codeOf("open", "more") + codeOf("states", "other", 2)],
    ["a comment", "src/open.ts", OPEN.replace("  return", "  // The same amount.\n  return")],
    ["code outside the system's code", "scripts/tool.ts", codeOf("open", "tool")],
  ] as const) {
    reword(root);
    put(root, path, text);
    assert.equal(await lagOf(root), "tests and code", what);
    restore(root);
  }
});

test("@spec s-txbwsthdqhvyzd2 refuses a commit that adds, changes or removes a test of a rule and leaves the rule's code as it is, and passes one that changes only the code", async () => {
  const root = await boundProject();
  for (const [what, path, text] of TOUCHING_TESTS) {
    change(root, path, text);
    assert.equal(await lagOf(root), "code", what);
    put(root, "src/open.ts", CHANGED_OPEN);
    assert.equal(await lagOf(root), undefined, `${what}, and the code changes`);
    restore(root);
  }
  for (const [what, path, text] of TOUCHING_CODE) {
    change(root, path, text);
    assert.equal(await lagOf(root), undefined, what);
    restore(root);
  }
});

test("@spec s-txbwsthdqhvyzd2 judges only tests and code that were bound to the rule before the commit", async () => {
  const root = await boundProject();
  reword(root, "states");
  assert.equal(await lagOf(root, "states"), "code");
  restore(root);
  reword(root, "tested");
  assert.equal(await lagOf(root, "tested"), "tests");
  put(root, "test/more.test.ts", testOf("open", "opens one more account") + testOf("tested", "is tested", " void 0; "));
  assert.equal(await lagOf(root, "tested"), undefined);
  restore(root);
  reword(root, "bare");
  put(root, "test/bare.test.ts", testOf("bare", "has its first test"));
  assert.equal(await lagOf(root, "bare"), undefined);
});

test("@spec s-txbwsthdqhvyzd2 counts what is bound to a node that implements the rule through a chain of implements links, and not what is bound to a node that only cites the rule", async () => {
  const root = approvedCode();
  const linked = (name: string, type: string, to: string, text = `§${sid(to)} is carried out.`) => node(name, { text, refs: [{ type, to: sid(to) }] });
  editSpec(root, (d) => d.nodes[0].children.push(node("close"), linked("closing", "implements", "close"), linked("closing in steps", "implements", "closing"), node("cited"), linked("citing", "cites", "cited"), linked("noting", "cites", "close")));
  approve(root, ["close", "closing", "closing in steps", "cited", "citing", "noting"].map((name) => sid(name)), { me: OWNER });
  put(root, "src/close.ts", codeOf("closing in steps", "close") + codeOf("citing", "cite"));
  put(root, "test/close.test.ts", testOf("closing in steps", "closes") + testOf("citing", "cites"));
  await writeLists(root);
  commitAll(root, "closing");
  reword(root, "cited");
  assert.equal(await lagOf(root, "cited"), undefined);
  reword(root, "close");
  assert.equal(await lagOf(root, "close"), "tests and code");
  put(root, "test/note.test.ts", testOf("noting", "notes"));
  put(root, "src/note.ts", codeOf("noting", "note"));
  assert.equal(await lagOf(root, "close"), "tests and code");
  put(root, "test/close.test.ts", testOf("closing in steps", "closes", " void 0; ") + testOf("citing", "cites"));
  assert.equal(await lagOf(root, "close"), "code");
  put(root, "src/close.ts", codeOf("closing in steps", "close", 2) + codeOf("citing", "cite"));
  assert.equal(await lagOf(root, "close"), undefined);
  // The commit itself adds a node that implements the rule, with its test and its code.
  restore(root);
  reword(root, "close");
  editSpec(root, (d) => d.nodes[0].children.push(linked("closing at once", "implements", "close")));
  put(root, "test/once.test.ts", testOf("closing at once", "closes at once"));
  put(root, "src/once.ts", codeOf("closing at once", "once"));
  assert.equal(await lagOf(root, "close"), undefined);
  // The commit itself removes such a node, with its test and its code.
  restore(root);
  reword(root, "close");
  editSpec(root, (d) => (d.nodes[0].children = d.nodes[0].children.filter((n: { sid: string }) => n.sid !== sid("closing in steps"))));
  put(root, "test/close.test.ts", testOf("citing", "cites"));
  put(root, "src/close.ts", codeOf("citing", "cite"));
  assert.equal(await lagOf(root, "close"), undefined);
});

test("@spec s-txbwsthdqhvyzd2 finds no change to a rule's approved wording where the commit leaves the rule a draft, where the rule had no approval before the commit, or where the commit restores the last approved wording", async () => {
  const root = approvedCode();
  const text = (to: string) => editSpec(root, (d) => (nodeIn(d, "open").text = to));
  text("Reworded.");
  assert.equal(await lagOf(root), undefined);
  commitAll(root, "reworded, a draft");
  text("What open requires.");
  approve(root, [sid("open")], { me: OWNER });
  assert.equal(await lagOf(root), undefined);
  restore(root);
  put(root, "src/draft.ts", codeOf("draft", "draft"));
  put(root, "test/draft.test.ts", testOf("draft", "is a draft"));
  await writeLists(root);
  commitAll(root, "code of a draft");
  reword(root, "draft");
  assert.equal(await lagOf(root, "draft"), undefined);
});

test("@spec s-txbwsthdqhvyzd2 reads the approvals of the commit's parent from the approvals file in which releases before 0.8.0 kept them", async () => {
  const root = approvedCode();
  const path = "specs/contracts/c.json";
  const data = JSON.parse(readFileSync(join(root, path), "utf8"));
  const { approval } = nodeIn(data, "open");
  delete nodeIn(data, "open").approval;
  put(root, path, JSON.stringify(data, null, 2) + "\n");
  put(root, "specs/_approvals.jsonl", JSON.stringify({ sid: sid("open"), fingerprint: approval.fingerprint, by: OWNER }) + "\n");
  commitAll(root, "written by an earlier release");
  reindex(root);
  reword(root);
  assert.equal(await lagOf(root), "tests and code");
});

test("@spec s-txbwsthdqhvyzd2 exempts only the rules that the trailers of the message name", async () => {
  const root = await boundProject();
  reword(root);
  reword(root, "states");
  const text = `Accounts: reworded\n\nImplementation-Needs-No-Change: ${sid("states")}\n`;
  assert.equal(await lagOf(root, "states", text), undefined);
  assert.equal(await lagOf(root, "open", text), "tests and code");
  // The trailer also counts where the commit changes only a test of the rule.
  restore(root);
  put(root, "test/open.test.ts", testOf("open", "opens an account", " void 0; "));
  assert.equal(await lagOf(root, "open", text), "code");
  assert.equal(await lagOf(root, "open", text.replace(sid("states"), sid("open"))), undefined);
});

test("@spec s-txbwsthdqhvyzd2 checks a TableRule, a node in one of its cells and a node of a project's own kind that needs code, and no node of a kind that needs none", async () => {
  const root = codeProject();
  put(root, "specs/_schema/project.schema.json", JSON.stringify({ kinds: { job: { needsCode: true, schema: {} }, note: { needsCode: false, schema: {} } } }));
  editSpec(root, (d) => d.nodes[0].children.push(table("limits", [["the daily limit", "refuses"]]), node("nightly", { kind: "job" }), node("remark", { kind: "note" })));
  const names = ["limits", "the daily limit", "nightly", "remark"];
  const wording = (to: string) => {
    editSpec(root, (d) => {
      for (const name of ["limits", "nightly", "remark"]) nodeIn(d, name).text = to;
      nodeIn(d, "limits").groups[0].rows[0].cells.check.node.text = to;
    });
    approve(root, names.map((name) => sid(name)), { me: OWNER });
  };
  wording("The first wording.");
  put(root, "src/kinds.ts", names.map((name, i) => codeOf(name, `kind${i}`)).join(""));
  approveSpecification(root);
  await writeLists(root);
  // The specification binds code to the remark too, although its kind needs none.
  editSpec(root, (d) => (nodeIn(d, "remark").meta = { ...nodeIn(d, "remark").meta, code: [{ file: "src/kinds.ts" }] }));
  commitAll(root, "the kinds");
  for (const name of names) assert.equal(await lagOf(root, name), undefined, name);
  wording("The second wording.");
  for (const name of names) assert.equal(await lagOf(root, name), name === "remark" ? undefined : "code", name);
});

test("@spec s-txbwsthdqhvyzd2 checks nothing where the commit itself returns the specification to draft", async () => {
  const root = approvedCode();
  reword(root);
  assert.equal(await lagOf(root), "tests and code");
  approveSpecification(root, { withdraw: true });
  assert.equal(await lagOf(root), undefined);
});

test("@spec s-txbwsthdqhvyzd2 counts in a merge commit only the tests and the code that the merge changes relative to every parent, and treats as bound to a rule before the merge whatever any parent binds to it", async () => {
  /** Commits the changes made by `side` on a new branch and those made by `main` on the current one, and then merges the new branch without committing the merge. */
  const merge = async (side: (root: string) => unknown, main: (root: string) => unknown) => {
    const root = await boundProject();
    git(root, "checkout", "-q", "-b", "side");
    await side(root);
    commitAll(root, "side");
    git(root, "checkout", "-q", "-");
    await main(root);
    commitAll(root, "main");
    const merged = git(root, "merge", "-q", "--no-ff", "--no-commit", "side");
    assert.equal(merged.status, 0, merged.stdout + merged.stderr);
    return root;
  };
  const readme = (root: string) => put(root, "README.md", "Changed.\n");
  const changed = testOf("open", "opens an account", " void 0; ");
  const moreChanged = testOf("open", "opens one more account", " void 0; ") + testOf("tested", "is tested");
  // A test changed on the merged branch alone, and a different test of the same rule changed on each branch.
  const one = await merge((root) => put(root, "test/open.test.ts", changed), readme);
  assert.equal(await lagOf(one), undefined);
  const each = await merge((root) => put(root, "test/open.test.ts", changed), (root) => put(root, "test/more.test.ts", moreChanged));
  assert.equal(await lagOf(each), undefined);
  // The merge commit itself changes a test, and the code that it takes over from the merged branch is not a change of its own.
  const own = await merge((root) => put(root, "src/open.ts", CHANGED_OPEN), readme);
  put(own, "test/open.test.ts", changed);
  assert.equal(await lagOf(own), "code");
  put(own, "src/open.ts", OPEN.replace("return amount;", "return amount * 3;"));
  assert.equal(await lagOf(own), undefined);
  // The same for a test that the merge commit removes.
  const removing = await merge(readme, (root) => put(root, "NOTES.md", "Notes.\n"));
  rmSync(join(removing, "test/open.test.ts"));
  assert.equal(await lagOf(removing), "code");
  // A test that was removed on the merged branch alone. The merge commit then rewords the rule itself.
  const testRemoved = await merge((root) => rmSync(join(root, "test/open.test.ts")), readme);
  assert.equal(await lagOf(testRemoved), undefined);
  reword(testRemoved);
  assert.equal(await lagOf(testRemoved), "tests and code");
  // Code that was removed on the merged branch alone. The merge commit then changes a test of the rule itself.
  const codeRemoved = await merge((root) => rmSync(join(root, "src/page.css")), readme);
  put(codeRemoved, "test/open.test.ts", changed);
  assert.equal(await lagOf(codeRemoved), "code");
  // A wording that was changed on one of the two branches.
  assert.equal(await lagOf(await merge(reword, readme)), undefined);
  assert.equal(await lagOf(await merge(readme, reword)), undefined);
  // The merge commit itself rewords a rule.
  const reworded = await merge(readme, (root) => put(root, "NOTES.md", "Notes.\n"));
  reword(reworded);
  assert.equal(await lagOf(reworded), "tests and code");
  // Only the merged branch binds a test and code to the rule `bare`.
  const bound = await merge(bindBare, readme);
  assert.equal(await lagOf(bound, "bare"), undefined);
  reword(bound, "bare");
  assert.equal(await lagOf(bound, "bare"), "tests and code");
  // Only the current branch binds them.
  const first = await merge(readme, bindBare);
  reword(first, "bare");
  assert.equal(await lagOf(first, "bare"), "tests and code");
  // The merge commit itself binds to the rule `bare` a symbol that the one parent binds to the rule `states` and the other to the rule `tested`.
  const binding = (root: string, name: string) => put(root, "src/more.ts", codeOf("open", "more") + codeOf(name, "other"));
  const rebound = await merge(async (root) => {
    binding(root, "tested");
    await writeLists(root);
  }, readme);
  reword(rebound, "tested");
  assert.equal(await lagOf(rebound, "tested"), "tests and code");
  binding(rebound, "bare");
  assert.equal(await lagOf(rebound, "tested"), "tests");
});

/** Binds a test and code to the rule `bare`. */
async function bindBare(root: string): Promise<void> {
  put(root, "src/bare.ts", codeOf("bare", "bare"));
  put(root, "test/bare.test.ts", testOf("bare", "is bound"));
  await writeLists(root);
}
/** Commits each of the given changes on a new branch of its own. Then merges all these branches with a single `git merge` command, which leaves the merge uncommitted. */
async function mergeAll(...changes: Array<(root: string) => unknown>): Promise<string> {
  return mergeInto(await boundProject(), ...changes);
}
/** Does in the given project what `mergeAll` does in a new one. */
async function mergeInto(root: string, ...changes: Array<(root: string) => unknown>): Promise<string> {
  for (const [i, apply] of changes.entries()) {
    git(root, "checkout", "-q", "-b", `side-${i}`);
    await apply(root);
    commitAll(root, `side ${i}`);
    git(root, "checkout", "-q", "-");
  }
  put(root, "README.md", "Changed.\n");
  commitAll(root, "the readme");
  const merged = git(root, "merge", "-q", "--no-ff", "--no-commit", ...changes.map((_, i) => `side-${i}`));
  assert.equal(merged.status, 0, merged.stdout + merged.stderr);
  return root;
}

test("@spec s-qqs2svksmjct753 compares a commit that merges several branches with each of them", async () => {
  const root = await mergeAll((r) => put(r, "src/open.ts", CHANGED_OPEN), (r) => put(r, "src/states.ts", codeOf("states", "changed")));
  assert.deepEqual(await unnamed(root, "Merge both branches\n", "open", "states"), []);
});

test("@spec s-txbwsthdqhvyzd2 compares a commit that merges several branches with each of them", async () => {
  const root = await mergeAll(bindBare, (r) => put(r, "test/open.test.ts", testOf("open", "opens an account", " void 0; ")));
  assert.equal(await lagOf(root), undefined);
  const last = await mergeAll((r) => put(r, "NOTES.md", "Notes.\n"), bindBare);
  assert.equal(await lagOf(last, "bare"), undefined);
  reword(last, "bare");
  assert.equal(await lagOf(last, "bare"), "tests and code");
});

/** Writes a file with two symbols and a file with two tests, all bound to the rule `open`. In each file, unchanged lines separate the two, so git can merge a change to one with a change to the other. */
const pairs = (first: number, second: number) => (root: string) => {
  const gap = "\n\n\n\n\n";
  put(root, "src/pair.ts", codeOf("open", "first", first) + gap + codeOf("open", "second", second));
  put(root, "test/pair.test.ts", testOf("open", "opens the first", ` void ${first}; `) + gap + testOf("open", "opens the second", ` void ${second}; `));
};
/** A merge commit whose two branches change different symbols of one file and different tests of another. */
const mergedPairs = async () => {
  const root = await boundProject();
  pairs(1, 1)(root);
  commitAll(root, "the pairs");
  return mergeInto(root, pairs(2, 1), pairs(1, 2));
};

test("@spec s-qqs2svksmjct753 compares a merge commit with its parents symbol by symbol", async () => {
  assert.deepEqual(await unnamed(await mergedPairs(), "Merge both branches\n", "open"), []);
});

test("@spec s-txbwsthdqhvyzd2 compares a merge commit with its parents test by test and symbol by symbol", async () => {
  const root = await mergedPairs();
  assert.equal(await lagOf(root), undefined);
  reword(root);
  assert.equal(await lagOf(root), "tests and code");
});

/** The findings on the message of a commit that `git commit --amend` makes to replace the last commit. Git gives the hook the author date of the replaced commit. */
const amended = async (root: string, text = "Accounts: amended\n") =>
  texts(await message(root, text, { env: { GIT_AUTHOR_DATE: `@${git(root, "log", "-1", "--format=%ad", "--date=raw").stdout.trim()}` } }));

test("@spec s-qqs2svksmjct753 compares a commit that git commit --amend makes with the parents of the commit that it replaces", async () => {
  const named = async (root: string) => (await amended(root)).filter((m) => m.includes("does not name it") && m.includes(sid("open"))).length;
  const root = codeProject();
  assert.equal(await named(root), 1, "the first commit of the repository");
  put(root, "README.md", "Changed.\n");
  commitAll(root, "the readme");
  assert.equal(await named(root), 0, "a commit that leaves the code as it is");
  put(root, "src/open.ts", CHANGED_OPEN);
  commitAll(root, "opening");
  assert.equal(await named(root), 1, "a commit that changes the code");
  const merged = await mergeAll((r) => put(r, "src/open.ts", CHANGED_OPEN));
  commitAll(merged, "Merge the branch");
  assert.equal(await named(merged), 0, "a merge commit that takes over the code of a branch");
});

test("@spec s-txbwsthdqhvyzd2 compares a commit that git commit --amend makes with the parents of the commit that it replaces", async () => {
  const lagging = async (root: string) => (await amended(root)).filter((m) => m.startsWith(sid("open")) && /behind it/.test(m)).length;
  const root = await boundProject();
  put(root, "src/open.ts", CHANGED_OPEN);
  put(root, "test/open.test.ts", testOf("open", "opens an account", " void 0; "));
  commitAll(root, "a test and its code");
  put(root, "test/open.test.ts", testOf("open", "opens an account", " void 1; "));
  assert.equal(await lagging(root), 0, "the amended commit changes the test again");
  restore(root);
  reword(root);
  commitAll(root, "reworded");
  assert.equal(await lagging(root), 1, "the amended commit keeps the new wording");
});

test("@spec s-txbwsthdqhvyzd2 does not count the project's own tools and their tests as code and tests of the system", async () => {
  const root = await boundProject();
  // `sheriff reindex` also lists the project's own tools, such as a check, and their tests in the rule that they carry out.
  editSpec(root, (d) => (nodeIn(d, "bare").meta = { code: [{ file: "scripts/check.ts" }], tests: [`scripts/check.test.ts::@spec ${sid("bare")} checks`] }));
  commitAll(root, "a check of the project");
  reword(root, "bare");
  assert.equal(await lagOf(root, "bare"), undefined);
});

test("@spec s-txbwsthdqhvyzd2 does not check a rule in a file that the repository does not keep", async () => {
  const root = approvedCode();
  const wording = (text: string) => {
    put(root, "specs/contracts/kept.json", JSON.stringify(file("contracts", "Kept", node("kept", { text })), null, 2) + "\n");
    approve(root, [sid("kept")], { me: OWNER });
  };
  wording("The first wording.");
  put(root, "src/kept.ts", codeOf("kept", "kept"));
  put(root, "test/kept.test.ts", testOf("kept", "is kept"));
  await writeLists(root);
  commitAll(root, "one more file");
  wording("The second wording.");
  assert.equal(await lagOf(root, "kept"), "tests and code");
  put(root, ".gitignore", "specs/contracts/kept.json\n");
  git(root, "rm", "-q", "--cached", "specs/contracts/kept.json");
  assert.equal(await lagOf(root, "kept"), undefined);
});

test("@spec s-qqs2svksmjct753 requires the sids both while the specification is approved and while it is a draft", async () => {
  const root = approvedCode();
  put(root, "src/open.ts", CHANGED_OPEN);
  assert.deepEqual(await unnamed(root, "Accounts: opening\n", "open"), ["open"]);
  approveSpecification(root, { withdraw: true });
  assert.deepEqual(await unnamed(root, "Accounts: opening\n", "open"), ["open"]);
});

test("@spec s-qqs2svksmjct753 ignores the SpecTags of the tests, and those on symbols in the tests, when it determines which nodes a commit message must name", async () => {
  const root = codeProject();
  put(root, "test/open.test.ts", `${OPEN_TEST}/** @spec ${sid("open")} */\nexport function helper() {\n  return 2;\n}\n`);
  assert.deepEqual(texts(await message(root, "Tests: a helper added\n")), []);
  put(root, "test/open.test.ts", testOf("open", "opens an account", " void 0; ") + testOf("open", "opens a second account"));
  assert.deepEqual(texts(await message(root, "Tests: one test changed and one added\n")), []);
});

test("@spec s-qqs2svksmjct753 accepts a message that names a section or a sid of no node", async () => {
  const root = codeProject();
  assert.deepEqual(texts(await message(root, `Accounts (${sid("accounts")}, ${NONE})\n`)), []);
});

test("@spec s-jau82aq9juv9zzh passes a message of a commit that changes no code", async () => {
  const root = codeProject();
  put(root, "README.md", "Reworded.\n");
  assert.deepEqual(texts(await message(root, "Docs: the readme reworded\n")), []);
});

const edit = (file_path: string, old_string: string, new_string: string) => ({ tool_name: "Edit", tool_input: { file_path, old_string, new_string } });

test("@spec s-83ev4wwesbwnhnp refuses before it is made an edit changing the code of a rule no test carries the sid of", async () => {
  const root = codeProject();
  const refused = await guard(root, { tool_name: "Write", tool_input: { file_path: join(root, "src", "draft.ts"), content: `/** @spec ${sid("draft")} */\nexport const drafted = 1;\n` } });
  assert.match(refused ?? "", new RegExp(`no test carries the SpecTag of ${sid("draft")}`));
});

test("@spec s-83ev4wwesbwnhnp refuses an edit to the code of a rule of a project's own kind of node while no test has the rule's SpecTag, and lets the edit through once a test has it", async () => {
  const root = codeProject();
  writeFileSync(join(root, "specs", "_schema", "project.schema.json"), JSON.stringify({ kinds: { job: { needsCode: true, schema: {} } } }));
  editSpec(root, (d) => d.nodes[0].children.push(node("nightly", { kind: "job" })));
  reindex(root);
  approve(root, [sid("nightly")], { me: OWNER });
  reindex(root);
  const code = { tool_name: "Write", tool_input: { file_path: join(root, "src", "nightly.ts"), content: `/** @spec ${sid("nightly")} */\nexport const nightly = 1;\n` } };
  assert.match((await guard(root, code)) ?? "", new RegExp(`no test carries the SpecTag of ${sid("nightly")}`));
  put(root, "test/nightly.test.ts", `test("@spec ${sid("nightly")} runs at night", () => {});\n`);
  assert.equal(await guard(root, code), null);
});

test("@spec s-83ev4wwesbwnhnp lets an edit through where a test carries the sid of every rule whose code it changes, and an edit to a test", async () => {
  const root = codeProject();
  assert.equal(await guard(root, edit(join(root, "src", "open.ts"), "return amount;", "return amount * 2;")), null);
  assert.equal(await guard(root, { tool_name: "Write", tool_input: { file_path: join(root, "test", "draft.test.ts"), content: `test("@spec ${sid("draft")} drafts", () => {});\n` } }), null);
});

test("@spec s-st6td4mua9uqt9z reads the tests as the edit would leave the working tree", async () => {
  const root = codeProject();
  const path = join(root, "test", "open.test.ts");
  const refused = await guard(root, { tool_name: "MultiEdit", tool_input: { file_path: path, edits: [{ old_string: sid("open"), new_string: sid("draft") }] } });
  assert.equal(refused, null);
  put(root, "test/open.test.ts", `test("@spec ${sid("draft")} drafts", () => {});\n`);
  assert.match((await guard(root, edit(join(root, "src", "open.ts"), "return amount;", "return amount * 2;"))) ?? "", /no test carries/);
});

test("@spec s-st6td4mua9uqt9z judges together the code and the tests that one edit changes: lets through a patch that adds code with its first test, and refuses a patch that changes code and deletes its only test", async () => {
  const root = codeProject();
  const code = ["*** Add File: src/draft.ts", `+/** @spec ${sid("draft")} */`, "+export const drafted = 1;"];
  assert.match((await guard(root, patch(...code))) ?? "", new RegExp(`no test carries the SpecTag of ${sid("draft")}`));
  assert.equal(await guard(root, patch(...code, "*** Add File: test/draft.test.ts", `+test("@spec ${sid("draft")} drafts", () => {});`)), null);
  const change = ["*** Update File: src/open.ts", "@@", "-  return amount;", "+  return amount * 2;"];
  assert.equal(await guard(root, patch(...change)), null);
  assert.match((await guard(root, patch(...change, "*** Delete File: test/open.test.ts"))) ?? "", new RegExp(`no test carries the SpecTag of ${sid("open")}`));
});

test("@spec s-st6td4mua9uqt9z judges the nodes only in the files that the repository keeps, and not in the files of the SpecSheriff guidelines, which the plugin delivers", async () => {
  const root = codeProject();
  const kept = readFileSync(join(root, "specs", "contracts", "c.json"), "utf8");
  const forged = kept.replaceAll(`"by": "${OWNER}"`, '"by": "other@example.com"').replace("What open requires.", "What open requires, reworded.");
  const written = (file_path: string) => guard(root, { tool_name: "Write", tool_input: { file_path, content: forged } });
  assert.match((await written(join(root, "specs", "contracts", "c.json"))) ?? "", /sheriff approve/);
  assert.match((await written(join(root, "specs", "contracts", "d.json"))) ?? "", /would stand approved/);
  const guidelines = join(root, "specs", "_guidelines", "spec.json");
  assert.match((await written(guidelines)) ?? "", /would stand approved/, "in the repository where the guidelines are written");
  writing(null);
  assert.equal(await written(guidelines), null);
  // The plugin delivers no extension with this name, so the SpecSheriff tools read this file as one of the project's own.
  const undelivered = await written(join(root, "specs", "_guidelines", "extensions", "undelivered.json"));
  assert.match(undelivered ?? "", /would stand approved/);
  assert.match(undelivered ?? "", /the edit changes its approval/);
});

test("@spec s-st6td4mua9uqt9z builds the edited file with CRLF line endings as Claude Code's Edit leaves it, matching the text to replace against the file's content with its line endings read as LF", async () => {
  const root = codeProject();
  // The file's first symbol is bound to a rule that no test names, and the edit leaves that symbol as it was.
  put(root, "src/draft.ts", `/** @spec ${sid("states")} */\r\nexport const kept = 1;\r\n\r\n/** @spec ${sid("draft")} */\r\nexport function drafted() {\r\n  return 1;\r\n}\r\n`);
  const changed = () => guard(root, edit(join(root, "src", "draft.ts"), "export function drafted() {\n  return 1;", "export function drafted() {\n  return 2;"));
  const refused = (await changed()) ?? "";
  assert.match(refused, new RegExp(`no test carries the SpecTag of ${sid("draft")}`));
  assert.doesNotMatch(refused, new RegExp(sid("states")));
  // With a test of the edited symbol's rule, the edit goes through. The first symbol, which the edit leaves as it was, does not count as changed.
  put(root, "test/draft.test.ts", `test("@spec ${sid("draft")} drafts", () => {});\n`);
  assert.equal(await changed(), null);
});

test("@spec s-st6td4mua9uqt9z refuses an edit while a file of the specification that it needs cannot be read, naming the file, and judges an edit to that file as if the edit did not write it", async () => {
  const root = codeProject();
  const path = join(root, "specs", "contracts", "c.json");
  const text = readFileSync(path, "utf8");
  put(root, "specs/contracts/c.json", text.slice(0, -10));
  assert.match((await guard(root, edit(join(root, "src", "open.ts"), "return amount;", "return amount * 2;"))) ?? "", /specs\/contracts\/c\.json/);
  assert.equal(await guard(root, { tool_name: "Write", tool_input: { file_path: path, content: text } }), null);
  assert.equal(await guard(root, { tool_name: "Write", tool_input: { file_path: join(root, "README.md"), content: "Notes.\n" } }), null);
});

test("@spec s-st6td4mua9uqt9z refuses an edit while the SpecSheriff tools refuse sheriff.config.json, naming the file, and judges an edit to that file only by the lists that an owner changes", async () => {
  const root = codeProject();
  const path = join(root, "sheriff.config.json");
  const settings = JSON.parse(readFileSync(path, "utf8"));
  put(root, "sheriff.config.json", JSON.stringify({ ...settings, unknown: true }, null, 2) + "\n");
  assert.match((await guard(root, edit(join(root, "src", "open.ts"), "return amount;", "return amount * 2;"))) ?? "", /sheriff\.config\.json/);
  assert.equal(await guard(root, { tool_name: "Write", tool_input: { file_path: path, content: JSON.stringify(settings, null, 2) + "\n" } }), null);
  const approved = { ...settings, approvalStatus: [{ status: "approved", by: OWNER }] };
  assert.match((await guard(root, { tool_name: "Write", tool_input: { file_path: path, content: JSON.stringify(approved, null, 2) + "\n" } })) ?? "", /approvalStatus.*sheriff settings/);
});

test("@spec s-st6td4mua9uqt9z names sheriff reindex where only a test carrying a bare sid names the rule whose code an edit changes", async () => {
  const root = codeProject();
  put(root, "test/open.test.ts", `test("${sid("open")} opens an account", () => {});\n`);
  const refused = await guard(root, edit(join(root, "src", "open.ts"), "return amount;", "return amount * 2;"));
  assert.match(refused ?? "", new RegExp(`no test carries the SpecTag of ${sid("open")}.*bare sid.*sheriff reindex`));
});

test("@spec s-83ev4wwesbwnhnp refuses an edit before it is made, where the edit would leave a node approved with a wording that no approval records", async () => {
  const root = codeProject();
  const path = join(root, "specs", "contracts", "c.json");
  const text = readFileSync(path, "utf8");
  const refused = await guard(root, edit(path, "What open requires.", "What open requires, reworded."));
  assert.match(refused ?? "", new RegExp(`${sid("open")}.*would stand approved over a wording for which no approval is in force`));
  const drafted = text.replace("What open requires.", "What open requires, reworded.").replace(/("sid": "[^"]+",\n\s+"kind": "TextRule",\n\s+"title": "open",\n\s+"status": )"approved"/, '$1"draft"');
  assert.equal(await guard(root, { tool_name: "Write", tool_input: { file_path: path, content: drafted } }), null);
});

test("@spec s-83ev4wwesbwnhnp lets an edit change a node's owners, an approved node keeping its approval, and leaves a section's status to the reindex", async () => {
  const root = codeProject();
  const path = join(root, "specs", "_guidelines", "project.json");
  assert.equal(await guard(root, edit(path, `"${OWNER}"`, `"other@example.com"`)), null);
  const contracts = join(root, "specs", "contracts", "c.json");
  const section = readFileSync(contracts, "utf8").replace(/("title": "accounts",\n\s+"status": )"[a-z]+"/, '$1"approved"');
  assert.equal(await guard(root, { tool_name: "Write", tool_input: { file_path: contracts, content: section } }), null);
});

/** The text of the contracts file with the node "open" removed, and that node. */
function withoutOpen(root: string): { text: string; open: any } {
  const data = JSON.parse(readFileSync(join(root, "specs", "contracts", "c.json"), "utf8"));
  const section = data.nodes[0];
  const open = section.children.find((n: any) => n.sid === sid("open"));
  section.children = section.children.filter((n: any) => n !== open);
  return { text: JSON.stringify(data, null, 2) + "\n", open };
}

test("@spec s-st6td4mua9uqt9z refuses an edit that changes the approval of a node, naming the node, sheriff approve and sheriff request-approval", async () => {
  const root = codeProject();
  const path = join(root, "specs", "contracts", "c.json");
  const refused = await guard(root, edit(path, `"by": "${OWNER}"`, `"by": "other@example.com"`));
  assert.match(refused ?? "", new RegExp(`specs/contracts/c\\.json: ${sid("open")} \\(contracts/1\\.1\\): .*approval.*sheriff approve.*sheriff request-approval`));
  const forged = readFileSync(path, "utf8").replace(/("title": "draft",\n(\s+)"status": "draft",)/, `$1\n$2"approval": { "fingerprint": "${"0".repeat(64)}", "by": "${OWNER}" },`);
  assert.match((await guard(root, { tool_name: "Write", tool_input: { file_path: path, content: forged } })) ?? "", new RegExp(`${sid("draft")}.*sheriff approve.*sheriff request-approval`));
});

test("@spec s-st6td4mua9uqt9z refuses an edit that removes the approval of a node, even one that also makes the node a draft", async () => {
  const root = codeProject();
  const path = join(root, "specs", "contracts", "c.json");
  const data = JSON.parse(readFileSync(path, "utf8"));
  const open = nodeIn(data, "open");
  delete open.approval;
  open.status = "draft";
  const refused = await guard(root, { tool_name: "Write", tool_input: { file_path: path, content: JSON.stringify(data, null, 2) + "\n" } });
  assert.match(refused ?? "", new RegExp(`${sid("open")}.*the edit changes its approval.*sheriff approve`));
});

test("@spec s-st6td4mua9uqt9z lets through an edit that leaves unchanged a node that already has the status approved while no approval of its wording is in force, and refuses an edit that rewords that node", async () => {
  const root = codeProject();
  const path = join(root, "specs", "contracts", "c.json");
  const data = JSON.parse(readFileSync(path, "utf8"));
  const write = () => guard(root, { tool_name: "Write", tool_input: { file_path: path, content: JSON.stringify(data, null, 2) + "\n" } });
  nodeIn(data, "open").text = "What open requires, reworded.";
  put(root, "specs/contracts/c.json", JSON.stringify(data, null, 2) + "\n");
  nodeIn(data, "draft").text = "What draft requires, reworded.";
  assert.equal(await write(), null);
  nodeIn(data, "open").text = "What open requires, reworded again.";
  assert.match((await write()) ?? "", new RegExp(`${sid("open")}.*would stand approved`));
});

test("@spec s-st6td4mua9uqt9z names every node, every rule and every missing extension for which it refuses an edit", async () => {
  const root = codeProject();
  const path = join(root, "specs", "contracts", "c.json");
  const write = (change: (n: any) => void) => {
    const data = JSON.parse(readFileSync(path, "utf8"));
    for (const name of ["open", "states"]) change(nodeIn(data, name));
    return guard(root, { tool_name: "Write", tool_input: { file_path: path, content: JSON.stringify(data, null, 2) + "\n" } });
  };
  const reworded = await write((n) => (n.text = "Reworded."));
  for (const name of ["open", "states"]) assert.match(reworded ?? "", new RegExp(`${sid(name)}.*would stand approved`));
  const reapproved = await write((n) => (n.approval.by = "other@example.com"));
  for (const name of ["open", "states"]) assert.match(reapproved ?? "", new RegExp(`${sid(name)}.*the edit changes its approval`));
  const rules = ["draft", "states"];
  const untested = await guard(root, patch(...rules.flatMap((name) => [`*** Add File: src/${name}-new.ts`, `+/** @spec ${sid(name)} */`, `+export const ${name}New = 1;`])));
  for (const name of rules) assert.match(untested ?? "", new RegExp(`no test carries the SpecTag of ${sid(name)}`));
  const settings = JSON.parse(readFileSync(join(root, "sheriff.config.json"), "utf8"));
  const extensions = ["audit", "billing"].map((name) => ({ name, chosen: true, by: OWNER }));
  put(root, "sheriff.config.json", JSON.stringify({ ...settings, extensions }, null, 2) + "\n");
  const missing = await guard(root, { tool_name: "Write", tool_input: { file_path: join(root, "notes.md"), content: "Notes.\n" } });
  for (const { name } of extensions) assert.ok(missing?.includes(`"${name}"`), missing ?? "nothing refused");
});

test("@spec s-st6td4mua9uqt9z judges every node that an edit leaves in a file, a node without a sid and a node with another node's sid included", async () => {
  const root = codeProject();
  const path = join(root, "specs", "contracts", "c.json");
  const write = (data: unknown) => guard(root, { tool_name: "Write", tool_input: { file_path: path, content: JSON.stringify(data, null, 2) + "\n" } });
  const forged = (n: any) => ({ ...n, status: "approved", approval: { fingerprint: fingerprint(n), by: OWNER } });
  // Two nodes without a sid: the first approved with an approval that the edit forges, the second a draft after it.
  const sidless = JSON.parse(readFileSync(path, "utf8"));
  sidless.nodes[0].children.push(forged({ kind: "TextRule", title: "forged", text: "What nobody approved." }), { kind: "TextRule", title: "plain", status: "draft", text: "A draft." });
  assert.match((await write(sidless)) ?? "", /forged.*sheriff approve/);
  // A reworded copy of an approved node, with the node's sid and an approval forged for the new wording, before the node itself.
  const copied = JSON.parse(readFileSync(path, "utf8"));
  const { sid: _, ...open } = nodeIn(copied, "open");
  copied.nodes[0].children.unshift({ sid: sid("open"), ...forged({ ...open, text: "What open requires, reworded." }) });
  assert.match((await write(copied)) ?? "", new RegExp(`${sid("open")}.*sheriff approve`));
});

test("@spec s-st6td4mua9uqt9z lets an edit move an approved node or archive it, matching the node as the last commit holds it where the working tree no longer does", async () => {
  const root = codeProject();
  const { text, open } = withoutOpen(root);
  assert.equal(await guard(root, { tool_name: "Write", tool_input: { file_path: join(root, "specs", "contracts", "c.json"), content: text } }), null);
  writeFileSync(join(root, "specs", "contracts", "c.json"), text);
  const moved = JSON.stringify({ schemaVersion: SCHEMA_VERSION, scope: "contracts", section: "moved", nodes: [{ ...node("moved here", { kind: "section", text: "Moved here." }), children: [open] }] }, null, 2) + "\n";
  assert.equal(await guard(root, { tool_name: "Write", tool_input: { file_path: join(root, "specs", "contracts", "moved.json"), content: moved } }), null);
  const { sid: _, refs: __, ...kept } = open;
  const archive = (approval: unknown) => JSON.stringify({ schemaVersion: SCHEMA_VERSION, scope: "contracts", section: "contracts", nodes: [{ ...kept, approval, refs: [], archived: { date: "2026-11-29", reason: "Gone." } }] }, null, 2) + "\n";
  const archivePath = join(root, "specs", "_archive", "contracts.json");
  assert.equal(await guard(root, { tool_name: "Write", tool_input: { file_path: archivePath, content: archive(open.approval) } }), null);
  assert.match((await guard(root, { tool_name: "Write", tool_input: { file_path: archivePath, content: archive({ ...open.approval, by: "other@example.com" }) } })) ?? "", /specs\/_archive\/contracts\.json: .*approval.*sheriff approve/);
});

test("@spec s-83ev4wwesbwnhnp judges no tool that makes no edit, and no file outside the repository's code, tests and specification", async () => {
  const root = codeProject();
  assert.equal(await guard(root, { tool_name: "Read", tool_input: { file_path: join(root, "src", "open.ts") } }), null);
  assert.equal(await guard(root, { tool_name: "Write", tool_input: { file_path: join(root, "notes.txt"), content: "x" } }), null);
});

const patch = (...lines: string[]) => ({ tool_name: "apply_patch", tool_input: { command: ["*** Begin Patch", ...lines, "*** End Patch"].join("\n") } });

test("@spec s-st6td4mua9uqt9z compares the approval of a node with the approval that the node had in the working tree before the edit, even where the last commit holds a different one", async () => {
  const root = codeProject();
  const path = join(root, "specs", "contracts", "c.json");
  const committed = readFileSync(path, "utf8");
  approve(root, [sid("draft")], { me: OWNER });
  const approved = readFileSync(path, "utf8");
  assert.notEqual(approved, committed);
  const write = (content: string) => guard(root, { tool_name: "Write", tool_input: { file_path: path, content } });
  assert.equal(await write(approved.replace('"title": "accounts"', '"title": "the accounts"')), null);
  assert.match((await write(committed)) ?? "", new RegExp(`${sid("draft")}.*the edit changes its approval`));
});

test("@spec s-st6td4mua9uqt9z lets one patch move an approved node to another file together with its approval", async () => {
  const root = codeProject();
  const lines = (content: string) => content.trimEnd().split("\n").map((l) => `+${l}`);
  const content = readFileSync(join(root, "specs", "contracts", "c.json"), "utf8");
  const moved = (text: string) => guard(root, patch("*** Delete File: specs/contracts/c.json", "*** Add File: specs/contracts/moved.json", ...lines(text)));
  assert.equal(await moved(content), null);
  assert.match((await moved(content.replaceAll(`"by": "${OWNER}"`, '"by": "other@example.com"'))) ?? "", new RegExp(`specs/contracts/moved\\.json: ${sid("open")}.*the edit changes its approval`));
});

test("@spec s-st6td4mua9uqt9z judges the other files of a patch that also repairs or adds a file of the specification that is not valid JSON", async () => {
  const lines = (content: string) => content.trimEnd().split("\n").map((l) => `+${l}`);
  const forged = ["*** Add File: specs/_approvals.jsonl", "+forged"];
  const refusal = /specs\/_approvals\.jsonl: .*sheriff approve/;
  // The patch repairs a file that is not valid JSON.
  const broken = codeProject();
  const content = readFileSync(join(broken, "specs", "contracts", "c.json"), "utf8");
  put(broken, "specs/contracts/c.json", content.slice(0, -10));
  const repair = ["*** Add File: specs/contracts/c.json", ...lines(content)];
  assert.equal(await guard(broken, patch(...repair)), null);
  assert.match((await guard(broken, patch(...repair, ...forged))) ?? "", refusal);
  // The patch leaves a file that is not valid JSON.
  const valid = codeProject();
  const breaking = ["*** Add File: specs/contracts/new.json", "+{ not json"];
  assert.equal(await guard(valid, patch(...breaking)), null);
  assert.match((await guard(valid, patch(...breaking, ...forged))) ?? "", refusal);
  assert.match((await guard(valid, patch(...breaking, "*** Add File: src/draft.ts", `+/** @spec ${sid("draft")} */`, "+export const drafted = 1;"))) ?? "", new RegExp(`no test carries the SpecTag of ${sid("draft")}`));
});

test("@spec s-83ev4wwesbwnhnp refuses an edit to code in a folder of the repository whose name begins with two dots, as it refuses one to any other code", async () => {
  const root = codeProject();
  const settings = JSON.parse(readFileSync(join(root, "sheriff.config.json"), "utf8"));
  put(root, "sheriff.config.json", JSON.stringify({ ...settings, code: ["src/**", "..lib/**"] }, null, 2) + "\n");
  const content = `/** @spec ${sid("draft")} */\nexport function drafted() {\n  return 1;\n}\n`;
  const refused = await guard(root, { tool_name: "Write", tool_input: { file_path: join(root, "..lib", "draft.ts"), content } });
  assert.match(refused ?? "", new RegExp(`no test carries the SpecTag of ${sid("draft")}`));
  const patched = await guard(root, patch("*** Add File: ..lib/drafted.ts", ...content.trimEnd().split("\n").map((l) => `+${l}`)));
  assert.match(patched ?? "", new RegExp(`no test carries the SpecTag of ${sid("draft")}`));
});

test("@spec s-st6td4mua9uqt9z refuses an edit to the approvals file or the confirmations file of a release before 0.8.0, naming the file and sheriff approve", async () => {
  const root = codeProject();
  const forged = `{"sid":"${sid("draft")}","fingerprint":"${"0".repeat(64)}","by":"${OWNER}"}\n`;
  for (const file of ["_approvals", "_confirmations"]) {
    const refused = await guard(root, { tool_name: "Write", tool_input: { file_path: join(root, "specs", `${file}.jsonl`), content: forged } });
    assert.match(refused ?? "", new RegExp(`specs/${file}\\.jsonl: .*sheriff approve`));
  }
  const approvals = join(root, "specs", "_approvals.jsonl");
  writeFileSync(approvals, forged);
  assert.match((await guard(root, edit(approvals, OWNER, "other@example.com"))) ?? "", /specs\/_approvals\.jsonl: .*sheriff approve/);
  assert.match((await guard(root, patch("*** Delete File: specs/_approvals.jsonl"))) ?? "", /specs\/_approvals\.jsonl: .*sheriff approve/);
  const moved = await guard(root, patch("*** Update File: README.md", "*** Move to: specs/_confirmations.jsonl", "@@", `-See §${sid("open")}.`, "+forged"));
  assert.match(moved ?? "", /specs\/_confirmations\.jsonl: .*sheriff approve/);
});

test("@spec s-st6td4mua9uqt9z judges an edit to a path written in a different letter case as an edit to the file that the path names, where the file system ignores letter case", { skip: process.platform !== "win32" && process.platform !== "darwin" }, async () => {
  const root = codeProject();
  const forged = `{"sid":"${sid("draft")}","fingerprint":"${"0".repeat(64)}","by":"${OWNER}"}\n`;
  const journal = await guard(root, { tool_name: "Write", tool_input: { file_path: join(root, "Specs", "_Approvals.jsonl"), content: forged } });
  assert.match(journal ?? "", /specs\/_approvals\.jsonl: .*sheriff approve/i);
  const changed = readFileSync(join(root, "specs", "contracts", "c.json"), "utf8").replace(`"by": "${OWNER}"`, `"by": "other@example.com"`);
  const node = await guard(root, { tool_name: "Write", tool_input: { file_path: join(root, "SPECS", "Contracts", "C.json"), content: changed } });
  assert.match(node ?? "", new RegExp(`specs/contracts/c\\.json: ${sid("open")} \\(contracts/1\\.1\\): .*approval.*sheriff approve`));
  const settings = JSON.parse(readFileSync(join(root, "sheriff.config.json"), "utf8"));
  const approved = { ...settings, approvalStatus: [...(settings.approvalStatus ?? []), { status: "approved", by: OWNER }] };
  const config = await guard(root, { tool_name: "Write", tool_input: { file_path: join(root, "Sheriff.Config.json"), content: JSON.stringify(approved, null, 2) + "\n" } });
  assert.match(config ?? "", /approvalStatus.*sheriff settings/);
});

test("@spec s-st6td4mua9uqt9z judges an edit to a file in the repository whatever path names the file: a path through a link to the repository's folder or to a folder in it or, on Windows, a path with the prefix for long paths", async () => {
  const root = codeProject();
  const link = join(mkdtempSync(join(tmpdir(), "sheriff-link-")), "link");
  symlinkSync(root, link, "junction");
  symlinkSync(join(root, "specs"), join(root, "notes"), "junction");
  const folders = [join(link, "specs"), join(root, "notes"), ...(process.platform === "win32" ? [`\\\\?\\${join(root, "specs")}`] : [])];
  for (const folder of folders) {
    const journal = join(folder, "_approvals.jsonl");
    assert.match((await guard(root, { tool_name: "Write", tool_input: { file_path: journal, content: "forged\n" } })) ?? "", /specs\/_approvals\.jsonl: .*sheriff approve/, folder);
    assert.match((await guard(root, patch(`*** Add File: ${journal}`, "+forged"))) ?? "", /specs\/_approvals\.jsonl: .*sheriff approve/, folder);
    const forged = await guard(root, edit(join(folder, "contracts", "c.json"), `"by": "${OWNER}"`, '"by": "other@example.com"'));
    assert.match(forged ?? "", new RegExp(`specs/contracts/c\\.json: ${sid("open")} .*sheriff approve`), folder);
  }
});

test("@spec s-st6td4mua9uqt9z judges the file as all the edits of one MultiEdit together leave it, and refuses the MultiEdit where it would refuse a Write that gives the file the same content", async () => {
  const root = codeProject();
  const edits = [{ old_string: `"by": "${OWNER}"`, new_string: '"by": "somebody"' }, { old_string: '"by": "somebody"', new_string: '"by": "other@example.com"' }];
  const refused = await guard(root, { tool_name: "MultiEdit", tool_input: { file_path: join(root, "specs", "contracts", "c.json"), edits } });
  assert.match(refused ?? "", new RegExp(`specs/contracts/c\\.json: ${sid("open")} .*sheriff approve`));
});

test("@spec s-n76wt2bkqdmh78x applies each part of a patch that updates a file to that file as the preceding parts leave it", async () => {
  const root = codeProject();
  const lines = readFileSync(join(root, "specs", "contracts", "c.json"), "utf8").split("\n");
  const text = lines.find((l) => l.includes("What open requires."))!;
  const title = lines.find((l) => l.includes('"title": "draft"'))!;
  const twice = patch(
    "*** Update File: specs/contracts/c.json", "@@", `-${text}`, `+${text.replace("requires.", "requires, reworded.")}`,
    "*** Update File: specs/contracts/c.json", "@@", `-${title}`, `+${title.replace('"draft"', '"drafted"')}`,
  );
  assert.match((await guard(root, twice)) ?? "", new RegExp(`${sid("open")}.*would stand approved`));
});

test("@spec s-n76wt2bkqdmh78x judges each file a patch adds, updates, deletes or moves as an edit made with the file tools", async () => {
  const root = codeProject();
  const line = readFileSync(join(root, "specs", "contracts", "c.json"), "utf8").split("\n").find((l) => l.includes("What open requires."))!;
  const reworded = await guard(root, patch("*** Update File: specs/contracts/c.json", "@@", `-${line}`, `+${line.replace("requires.", "requires, reworded.")}`));
  assert.match(reworded ?? "", new RegExp(`${sid("open")}.*would stand approved`));
  const added = await guard(root, patch("*** Add File: src/draft.ts", `+/** @spec ${sid("draft")} */`, "+export const drafted = 1;"));
  assert.match(added ?? "", new RegExp(`no test carries the SpecTag of ${sid("draft")}`));
  const by = readFileSync(join(root, "specs", "contracts", "c.json"), "utf8").split("\n").find((l) => l.includes(`"by": "${OWNER}"`))!;
  const forged = await guard(root, patch("*** Update File: specs/contracts/c.json", "@@", `-${by}`, `+${by.replace(OWNER, "other@example.com")}`));
  assert.match(forged ?? "", new RegExp(`${sid("open")}.*sheriff approve`));
  assert.equal(await guard(root, patch("*** Update File: src/open.ts", "@@", " export function open(amount: number) {", "-  return amount;", "+  return amount * 2;")), null);
  const declared = OPEN_TEST.trimEnd();
  assert.equal(await guard(root, patch("*** Update File: test/open.test.ts", "*** Move to: test/opened.test.ts", "@@", `-${declared}`, `+${declared.replace("an account", "an account at once")}`)), null);
});

test("@spec s-n76wt2bkqdmh78x refuses the whole patch where it refuses one of its files", async () => {
  const root = codeProject();
  const refused = await guard(root, patch("*** Add File: notes.txt", "+one", "*** Add File: src/draft.ts", `+/** @spec ${sid("draft")} */`, "+export const drafted = 1;"));
  assert.match(refused ?? "", new RegExp(`no test carries the SpecTag of ${sid("draft")}`));
});

test("@spec s-n76wt2bkqdmh78x lets through a patch that updates and deletes files outside the repository, including, on Windows, files on another drive", async () => {
  const root = codeProject();
  const elsewhere = mkdtempSync(join(tmpdir(), "sheriff-elsewhere-"));
  // To Node.js, a path of this form is on a drive other than the repository's, although it names the same folder.
  const folders = process.platform === "win32" ? [elsewhere, `\\\\?\\${elsewhere}`] : [elsewhere];
  for (const folder of folders) {
    for (const name of ["a.txt", "b.txt"]) writeFileSync(join(elsewhere, name), "one\n");
    assert.equal(await guard(root, patch(`*** Update File: ${join(folder, "a.txt")}`, "@@", "-one", "+two", `*** Delete File: ${join(folder, "b.txt")}`)), null, folder);
  }
});

/** The ways in which an agent can edit the file at a path: the inputs of the hook, keyed by the name of the tool or by what a patch does to the file. */
const editsOf = (file: string) => ({
  Write: { tool_name: "Write", tool_input: { file_path: file, content: "two\n" } },
  Edit: { tool_name: "Edit", tool_input: { file_path: file, old_string: "one", new_string: "two" } },
  add: patch("*** Add File: " + file, "+one"),
  update: patch("*** Update File: " + file, "@@", "-one", "+two"),
  delete: patch("*** Delete File: " + file),
});

test("@spec s-4d7neeqqdhspdfw on Windows, sheriff hook before-edit lets through an edit to a file named by a path that begins with the name of a machine, without accessing the file, even where that machine is the user's own", { skip: process.platform !== "win32" }, async () => {
  const root = codeProject();
  // No machine has the name sheriff.invalid. Even a check whether a file exists accesses the machine, so no call to the system may name the file.
  const folders = ["\\\\sheriff.invalid\\share", "//sheriff.invalid/share", "\\\\?\\UNC\\sheriff.invalid\\share", root.replace(/^([a-z]):/i, "\\\\localhost\\$1$") + "\\specs"];
  for (const folder of folders) {
    for (const [tool, input] of Object.entries(editsOf(join(folder, "_approvals.jsonl")))) {
      const { result, calls } = await recordingSystemCalls(() => guard(root, input));
      assert.equal(result, null, tool + " " + folder);
      assert.deepEqual(calls.filter(({ strings }) => strings.some((s) => /sheriff\.invalid|localhost/i.test(s))), [], tool + " " + folder);
    }
  }
});

test("@spec s-4d7neeqqdhspdfw sheriff hook before-edit does not read a file outside the repository, and lets through a patch that updates or deletes a file that does not exist there", async () => {
  const root = codeProject();
  const elsewhere = mkdtempSync(join(tmpdir(), "sheriff-elsewhere-"));
  for (const [tool, input] of Object.entries(editsOf(join(elsewhere, "missing.txt")))) assert.equal(await guard(root, input), null, tool);
  const file = join(elsewhere, "a.txt");
  writeFileSync(file, "one\n");
  for (const [tool, input] of Object.entries(editsOf(file))) {
    const { result, calls } = await recordingSystemCalls(() => guard(root, input));
    assert.equal(result, null, tool);
    const naming = calls.filter(({ strings }) => strings.some((s) => s.endsWith("a.txt"))).map(({ name }) => name);
    assert.ok(naming.length, tool + ": the call that follows the links in the path is recorded");
    assert.deepEqual(naming.filter((name) => /^(read(?!link)|open|createReadStream)/.test(name)), [], tool);
  }
});

test("@spec s-st6td4mua9uqt9z while the plugin lacks a chosen extension, or a file of the specification states a version of its structure other than the one that the plugin writes, sheriff hook before-edit refuses an edit to a file in the repository and lets through an edit that names only files outside it", async () => {
  const elsewhere = join(mkdtempSync(join(tmpdir(), "sheriff-elsewhere-")), "a.txt");
  const without = codeProject();
  const settings = JSON.parse(readFileSync(join(without, "sheriff.config.json"), "utf8"));
  settings.extensions = [...(settings.extensions ?? []), { name: "audit", chosen: true, by: "owner@example.com" }];
  writeFileSync(join(without, "sheriff.config.json"), JSON.stringify(settings, null, 2) + "\n");
  const later = codeProject();
  const file = join(later, "specs", "contracts", "c.json");
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), schemaVersion: 99 }, null, 2) + "\n");
  for (const [root, reason] of [[without, /"audit"/], [later, /99/]] as const) {
    for (const [tool, input] of Object.entries(editsOf(elsewhere))) assert.equal(await guard(root, input), null, tool);
    assert.match((await guard(root, editsOf(join(root, "notes.txt")).add)) ?? "", reason);
  }
});

test("@spec s-4d7neeqqdhspdfw sheriff hook before-edit judges an edit to a file in the repository that a link points to, even where that file does not exist yet", async () => {
  const root = codeProject();
  const elsewhere = mkdtempSync(join(tmpdir(), "sheriff-link-"));
  // The folder that the link points to does not exist yet.
  symlinkSync(join(root, "specs", "later"), join(elsewhere, "folder"), "junction");
  const named = JSON.parse(readFileSync(join(root, "specs", "contracts", "c.json"), "utf8"));
  named.nodes = [{ kind: "TextRule", title: "forged", status: "approved", text: "Forged.", reason: "None." }];
  const forged = JSON.stringify(named, null, 2) + "\n";
  assert.match((await guard(root, { tool_name: "Write", tool_input: { file_path: join(elsewhere, "folder", "c.json"), content: forged } })) ?? "", /specs\/later\/c\.json: .*would stand approved/);
  let linked = true;
  try {
    symlinkSync(join(root, "specs", "_approvals.jsonl"), join(elsewhere, "file.jsonl"), "file");
  } catch {
    linked = false; // On Windows, only some users may create a link to a file.
  }
  if (linked) assert.match((await guard(root, editsOf(join(elsewhere, "file.jsonl")).Write)) ?? "", /specs\/_approvals\.jsonl: .*sheriff approve/);
});

test("@spec s-4d7neeqqdhspdfw sheriff hook before-edit judges a file whose path is inside the repository once each .. in the path is resolved, and a file whose path leads into the repository once the links in the path are followed", async () => {
  const root = codeProject();
  const elsewhere = mkdtempSync(join(tmpdir(), "sheriff-link-"));
  symlinkSync(join(root, "specs", "contracts"), join(elsewhere, "inside"), "junction");
  symlinkSync(elsewhere, join(root, "out"), "junction");
  const journal = /specs\/_approvals\.jsonl: .*sheriff approve/;
  const by = (file: string) => guard(root, editsOf(file).Write);
  assert.match((await by([root, "out", "..", "specs", "_approvals.jsonl"].join(sep))) ?? "", journal, "the .. resolved in the path as it is written");
  // Windows resolves each .. before it follows a link, so there this path leads to a file beside the link.
  const followed = await by([elsewhere, "inside", "..", "_approvals.jsonl"].join(sep));
  if (process.platform === "win32") assert.equal(followed, null);
  else assert.match(followed ?? "", journal, "the .. resolved after the link is followed");
});

test("@spec s-83ev4wwesbwnhnp refuses an edit to a file named by a path that begins with the name of a machine only where that path, as given, is inside the repository", { skip: process.platform !== "win32" }, () => {
  const share = "\\\\sheriff.invalid\\share\\project";
  assert.equal(fromRoot(share, share + "\\specs\\base.json"), "specs/base.json", "the repository is on that machine");
  assert.ok(outside(fromRoot("C:\\project", share + "\\specs\\base.json")), "the repository is on this machine");
});

test("@spec s-n76wt2bkqdmh78x leaves out each of a patch's files that is outside the repository and judges the remaining files, and refuses a patch that moves a file from outside the repository into it", async () => {
  const root = codeProject();
  const elsewhere = mkdtempSync(join(tmpdir(), "sheriff-elsewhere-"));
  const file = join(elsewhere, "a.txt");
  writeFileSync(file, "one\n");
  const line = "See §" + sid("open") + ".";
  for (const lines of [["*** Update File: " + file, "@@", "-one", "+two"], ["*** Delete File: " + file], ["*** Update File: README.md", "*** Move to: " + file, "@@", "-" + line, "+two"]]) {
    assert.equal(await guard(root, patch(...lines)), null, lines[0]);
    assert.match((await guard(root, patch(...lines, "*** Add File: specs/_approvals.jsonl", "+forged"))) ?? "", /specs\/_approvals\.jsonl: .*sheriff approve/, "the rest of the patch is judged");
  }
  const missing = join(elsewhere, "missing.txt");
  for (const lines of [["*** Update File: " + file, "@@", "-three", "+two"], ["*** Update File: " + missing, "@@", "-one", "+two"], ["*** Delete File: " + missing]]) {
    assert.equal(await guard(root, patch(...lines)), null, `a patch that cannot be applied outside the repository: ${lines.join(" ")}`);
  }
  const moved = await guard(root, patch("*** Update File: " + file, "*** Move to: notes.txt", "@@", "-one", "+two"));
  assert.match(moved ?? "", /cannot judge the patch: it moves .*a\.txt from outside the repository to notes\.txt\. Add notes\.txt with its text in the patch instead/);
});

test("@spec s-n76wt2bkqdmh78x refuses a patch it cannot read or apply", async () => {
  const root = codeProject();
  assert.match((await guard(root, { tool_name: "apply_patch", tool_input: { command: "not a patch" } })) ?? "", /cannot read the patch/);
  assert.match((await guard(root, patch("*** Frobnicate File: src/open.ts"))) ?? "", /cannot read the patch/);
  assert.match((await guard(root, patch("*** Update File: src/open.ts", "@@", "-  return nothing;", "+  return amount;"))) ?? "", /cannot apply the patch to src\/open\.ts/);
  assert.match((await guard(root, patch("*** Update File: src/missing.ts", "@@", "-a", "+b"))) ?? "", /cannot apply the patch to src\/missing\.ts/);
  assert.match((await guard(root, patch("*** Add File: notes.txt", "one"))) ?? "", /cannot read the patch/);
});

test("@spec s-n76wt2bkqdmh78x compares indentation too, as Codex does, when it looks for the line that the header of a part of a patch names", () => {
  const root = codeProject();
  const lines = (...all: string[]) => all.join(String.fromCharCode(10)) + String.fromCharCode(10);
  writeFileSync(join(root, "notes.txt"), lines("run", "old", "  run", "old"));
  const patched = (header: string) =>
    patchedFiles(root, (path) => path, lines("*** Begin Patch", "*** Update File: notes.txt", header, "-old", "+new", "*** End Patch"))[0]!.after;
  assert.equal(patched("@@   run"), lines("run", "old", "  run", "new"));
  assert.equal(patched("@@ run"), lines("run", "new", "  run", "old"));
  assert.equal(patched("@@"), lines("run", "new", "  run", "old"));
});

test("@spec s-n76wt2bkqdmh78x reads the header of a part of a patch as Codex does: it ignores spaces at the end of the header, treats a header without a line as naming no line, and refuses a header that has no space between @@ and the line", () => {
  const root = codeProject();
  const lines = (...all: string[]) => all.join("\n") + "\n";
  writeFileSync(join(root, "notes.txt"), lines("run", "old", "", "old", "run  ", "old"));
  const patched = (header: string) =>
    patchedFiles(root, (path) => path, lines("*** Begin Patch", "*** Update File: notes.txt", header, "-old", "+new", "*** End Patch"))[0]!.after;
  for (const header of ["@@", "@@ ", "@@ run", "@@ run  "]) assert.equal(patched(header), lines("run", "new", "", "old", "run  ", "old"), JSON.stringify(header));
  assert.throws(() => patched("@@run"), /cannot read the patch at the line: @@run/);
});

test("@spec s-n76wt2bkqdmh78x looks for the lines of a part of a patch that ends with *** End of File only at the end of the file, as Codex does, and refuses the patch if they are not there", () => {
  const root = codeProject();
  const lines = (...all: string[]) => all.join("\n") + "\n";
  // At the end of the file, "one" is followed by a space, so only the earlier lines are exactly those of the patch.
  writeFileSync(join(root, "notes.txt"), lines("one", "two", "one ", "two"));
  const patched = (...body: string[]) =>
    patchedFiles(root, (path) => path, lines("*** Begin Patch", "*** Update File: notes.txt", "@@", ...body, "*** End of File", "*** End Patch"))[0]!.after;
  assert.equal(patched("-one", "-two", "+three"), lines("one", "two", "three"));
  assert.throws(() => patched("-one", "+three"), /cannot apply the patch to notes\.txt: it finds no lines one/);
});

test("@spec s-n76wt2bkqdmh78x reads the paths of a patch from the directory the session works in", async () => {
  const root = codeProject();
  const from = async (folder: string, ...lines: string[]) => (await guard(root, { ...patch(...lines), cwd: join(root, folder) })) ?? "";
  assert.match(await from("src", "*** Add File: draft.ts", `+/** @spec ${sid("draft")} */`, "+export const drafted = 1;"), new RegExp(`no test carries the SpecTag of ${sid("draft")}`));
  const line = readFileSync(join(root, "specs", "contracts", "c.json"), "utf8").split("\n").find((l) => l.includes("What open requires."))!;
  assert.match(await from("specs", "*** Update File: contracts/c.json", "@@", `-${line}`, `+${line.replace("requires.", "requires, reworded.")}`), new RegExp(`${sid("open")}.*would stand approved`));
  writeFileSync(join(root, "specs", "_approvals.jsonl"), "one\n");
  assert.match(await from("specs", "*** Delete File: _approvals.jsonl"), /specs\/_approvals\.jsonl: .*sheriff approve/);
  assert.match(await from("specs", "*** Update File: _approvals.jsonl", "*** Move to: ../moved.txt", "@@", "-one", "+two"), /specs\/_approvals\.jsonl: .*sheriff approve/);
  assert.match(await from("specs", "*** Update File: ../README.md", "*** Move to: _confirmations.jsonl", "@@", `-See §${sid("open")}.`, "+forged"), /specs\/_confirmations\.jsonl: .*sheriff approve/);
});

const answer = (verdict: string, findings: object[] = []): Runner => () => ({ status: "ok", out: JSON.stringify({ verdict, findings }) });

/** Runs `body` with the user's global git configuration a file of its own holding `settings`, written as git writes them. */
async function withUserConfig<T>(settings: Record<string, string>, body: (file: string) => T | Promise<T>): Promise<T> {
  const file = gitConfig();
  for (const [key, value] of Object.entries(settings)) spawnSync("git", ["config", "--file", file, `specsheriff.review.${key}`, value]);
  const saved = process.env.GIT_CONFIG_GLOBAL;
  process.env.GIT_CONFIG_GLOBAL = file;
  try {
    return await body(file);
  } finally {
    process.env.GIT_CONFIG_GLOBAL = saved;
  }
}

test("@spec s-tnz9zgqx8c629a7 reads each runner's settings from the user's git configuration, counting an empty setting as confirmed, and uses the default of each setting that the configuration lacks", async () => {
  const root = codeProject();
  await withUserConfig({ claudeModel: "sonnet", codexModel: "" }, () => {
    assert.deepEqual(runnerSettings(root, "claude"), {
      values: { claudeModel: "sonnet", claudeFallbackModel: "sonnet", claudeEffort: "high" },
      defaulted: ["claudeFallbackModel", "claudeEffort"],
    });
    assert.deepEqual(runnerSettings(root, "codex"), { values: { codexModel: "", codexEffort: "high" }, defaulted: ["codexEffort"] });
  });
  await withUserConfig({}, () => {
    assert.deepEqual(runnerSettings(root, "claude"), {
      values: { claudeModel: "opus", claudeFallbackModel: "sonnet", claudeEffort: "high" },
      defaulted: ["claudeModel", "claudeFallbackModel", "claudeEffort"],
    });
    assert.deepEqual(runnerSettings(root, "codex"), { values: { codexModel: "", codexEffort: "high" }, defaulted: ["codexModel", "codexEffort"] });
  });
});

test("@spec s-tnz9zgqx8c629a7 runs the reviewer with the settings it has read, and in every review that ran with a default names each setting whose default it used and how the user confirms that setting", async () => {
  const root = codeProject();
  put(root, "src/open.ts", CHANGED_OPEN);
  markStep(root, "open");
  const msg = `Accounts (${sid("open")})\n`;
  let given: unknown;
  const notices: string[] = [];
  const run: Runner = (_input, settings) => ((given = settings), { status: "ok", out: JSON.stringify({ verdict: "pass", findings: [] }) });
  await withUserConfig({ claudeModel: "sonnet" }, () => review(root, msg, { run, notice: (m) => notices.push(m) }));
  assert.deepEqual(given, { minutes: 20, values: { claudeModel: "sonnet", claudeFallbackModel: "sonnet", claudeEffort: "high" } });
  assert.equal(notices.length, 1);
  for (const key of ["claudeFallbackModel", "claudeEffort"]) assert.match(notices[0]!, new RegExp(`specsheriff\\.review\\.${key}`));
  assert.doesNotMatch(notices[0]!, /specsheriff\.review\.claudeModel /);
  assert.match(notices[0]!, /git config --global specsheriff\.review\.claudeEffort high/);
  assert.match(notices[0]!, /\/config/);
  notices.length = 0;
  await withUserConfig({ claudeModel: "opus", claudeFallbackModel: "sonnet", claudeEffort: "high" }, () => review(root, msg, { run, notice: (m) => notices.push(m) }));
  assert.deepEqual(notices, []);
  const codex = defaultsNotice("codex", ["codexModel", "codexEffort"]);
  assert.match(codex, /git config --global specsheriff\.review\.codexModel "" {3}\(the model Codex chooses for your account\)/);
  assert.match(codex, /git config --global specsheriff\.review\.codexEffort high/);
  assert.doesNotMatch(codex, /\/config/);
});

test("@spec s-tnz9zgqx8c629a7 names no setting whose default it would have used where the runner's program is missing, since no review ran", async () => {
  const root = codeProject();
  put(root, "src/open.ts", CHANGED_OPEN);
  markStep(root, "open");
  const notices: string[] = [];
  const run: Runner = () => ({ status: "missing", detail: "the Claude Code CLI, claude, is not installed" });
  const findings = await withUserConfig({}, () => review(root, `Accounts (${sid("open")})\n`, { run, notice: (m) => notices.push(m) }));
  assert.match(findings[0]!.message, /no reviewer to run/);
  assert.deepEqual(notices, []);
});

/** A node of the technical appendix that implements `implemented`, added to a file of its own and approved, uncommitted. */
function withAppendix(root: string, name = "opening", implemented = sid("open")): void {
  put(root, `specs/tech/${name}.json`, JSON.stringify(file("tech", name, node(`${name} section`, { kind: "section", text: "How it is built.", children: [
    node(name, { text: `How ${name} is built.`, refs: [{ type: "implements", to: implemented }] }),
  ] })), null, 2) + "\n");
  reindex(root);
  approve(root, [sid(name)], { me: OWNER });
  reindex(root);
}

const commitAll = (root: string, message = "next") => (git(root, "add", "-A"), git(root, "commit", "-qm", message));
const sectionOf = (input: string, title: string) => input.split(new RegExp(`^# ${title}$`, "m"))[1]?.split(/^# The /m)[0];

test("@spec s-vp24dqydygztqbt gives the reviewer the change and the wording of the nodes that its message and its SpecTags name, and nothing else", async () => {
  const root = codeProject();
  editSpec(root, (d) => {
    nodeIn(d, "draft").text = "Drafting is described here.";
    nodeIn(d, "open").examples = ["Opening with 5 keeps 5."];
  });
  put(root, "src/open.ts", CHANGED_OPEN);
  put(root, "test/open.test.ts", `${OPEN_TEST}test("@spec ${sid("states")} lists the states", () => {});\n`);
  const input = await reviewInput(root, `Accounts (${sid("open")})\n`);
  const nodes = sectionOf(input, "The nodes that bear on the commit")!;
  assert.ok(input.includes("return amount * 2;"));
  assert.ok(nodes.includes("What open requires."), nodes);
  assert.ok(nodes.includes("Opening with 5 keeps 5."), nodes);
  assert.ok(nodes.includes("What states requires."), nodes);
  assert.ok(nodes.includes('"valueList"'), nodes);
  assert.ok(!nodes.includes("Drafting is described here."), nodes);
});

test("@spec s-vp24dqydygztqbt gives the reviewer the commit's message", async () => {
  const root = codeProject();
  put(root, "src/open.ts", CHANGED_OPEN);
  const message = `Accounts: opening doubles the amount (${sid("open")})\n\nThe amount was kept as it was.`;
  assert.equal(sectionOf(await reviewInput(root, `${message}\n`), "The commit's message")!.trim(), message);
});

test("@spec s-vp24dqydygztqbt gives the reviewer a node's wording without the node's `approval` field, which is not part of the wording", async () => {
  const root = codeProject();
  approve(root, [sid("open")], { me: OWNER });
  put(root, "src/open.ts", CHANGED_OPEN);
  const nodes = sectionOf(await reviewInput(root, `Accounts (${sid("open")})\n`), "The nodes that bear on the commit")!;
  assert.ok(nodes.includes("What open requires."), nodes);
  assert.ok(!nodes.includes('"approval"') && !nodes.includes(OWNER), nodes);
});

test("@spec s-vp24dqydygztqbt gives the reviewer the wording of a node in a cell with the headings of its column and its group and the text cells of its row, and with no title", async () => {
  const root = codeProject();
  const { title: _, ...rowCheck } = node("row check");
  put(root, "specs/contracts/t.json", JSON.stringify(file("contracts", "t", node("checks", { kind: "section", text: "Checks.", children: [
    node("checks table", {
      kind: "TableRule",
      text: "What is checked, and what a failure costs.",
      columns: [{ key: "check", heading: "What is checked", holds: "node" }, { key: "cost", heading: "On failure", holds: "text" }],
      groups: [{ heading: "On a commit", rows: [{ cells: { check: { node: rowCheck }, cost: { text: "refused" } } }] }],
    }),
  ] })), null, 2) + "\n");
  reindex(root);
  const nodes = sectionOf(await reviewInput(root, `Checks (${sid("row check")})\n`), "The nodes that bear on the commit")!;
  for (const part of ["- column: What is checked", "- group: On a commit", "- On failure: refused", "What row check requires."]) assert.ok(nodes.includes(part), nodes);
  assert.ok(!nodes.includes("undefined"), nodes);
});

test("@spec s-vp24dqydygztqbt asks for a verdict on a commit whose message states that a rule's implementation needs no change, and on one that approves a node of the technical appendix implementing a rule of the base specification", async () => {
  const root = codeProject();
  let asked = 0;
  const run: Runner = () => ((asked += 1), { status: "ok", out: JSON.stringify({ verdict: "pass", findings: [] }) });
  await review(root, `Docs\n\nImplementation-Needs-No-Change: ${sid("open")}\n`, { run });
  assert.equal(asked, 1);
  withAppendix(root);
  await review(root, "Opening\n", { run });
  assert.equal(asked, 2);
  commitAll(root);
  await review(root, "Docs\n", { run });
  assert.equal(asked, 2);
});

test("@spec s-vp24dqydygztqbt asks for a verdict on a commit that marks no step of a task but adds or changes a SpecTag or a comment", async () => {
  const root = codeProject();
  put(root, "src/shut.ts", `// Shuts an account.\n/** @spec ${sid("open")} */\nexport const shut = 1;\n`);
  put(root, "src/shut.conf", `# @spec ${sid("open")}\n# Shuts an account.\nshut = 1\n`);
  reindex(root);
  commitAll(root);
  const commits: Record<string, () => void> = {
    "adds code with a SpecTag": () => put(root, "src/more.ts", `/** @spec ${sid("open")} */\nexport const more = 1;\n`),
    "adds code marked as technical": () => put(root, "src/wiring.ts", "/** @spec none wiring */\nexport const wiring = 1;\n"),
    "binds code to another rule": () => put(root, "src/open.ts", OPEN.replace(sid("open"), sid("states"))),
    "adds a test": () => put(root, "test/open.test.ts", `${OPEN_TEST}test("@spec ${sid("open")} opens an account twice", () => {});\n`),
    "adds a comment": () => put(root, "src/open.ts", `// Opens an account.\n${OPEN}`),
    "changes a comment": () => put(root, "src/shut.ts", readFileSync(join(root, "src/shut.ts"), "utf8").replace("Shuts an account.", "Closes an account.")),
    "changes a comment in a file whose syntax tree is not built": () => put(root, "src/shut.conf", readFileSync(join(root, "src/shut.conf"), "utf8").replace("Shuts an account.", "Closes an account.")),
  };
  for (const [name, change] of Object.entries(commits)) {
    change();
    let asked = 0;
    await review(root, "Accounts\n", { run: () => ((asked += 1), { status: "ok", out: JSON.stringify({ verdict: "pass", findings: [] }) }) });
    assert.equal(asked, 1, `a commit that ${name}`);
    git(root, "add", "-A");
    git(root, "reset", "-q", "--hard");
  }
});

test("@spec s-vp24dqydygztqbt asks for no verdict on a commit that needs none of the reviewer's judgements", async () => {
  const root = codeProject();
  put(root, "src/wiring.ts", "/** @spec none wiring */\nexport const wiring = 1;\n");
  commitAll(root);
  const commits: Record<string, () => void> = {
    "changes only the wording of a draft rule": () => editSpec(root, (d) => (nodeIn(d, "draft").text = "What draft requires now.")),
    "removes code bound to no rule": () => rmSync(join(root, "src/wiring.ts")),
    "changes code and marks no step": () => put(root, "src/open.ts", CHANGED_OPEN),
    "removes code bound to a rule and marks no step": () => rmSync(join(root, "src/open.ts")),
    "changes a test and marks no step": () => put(root, "test/open.test.ts", OPEN_TEST.replace("() => {}", "() => { open(5); }")),
    "removes a test and marks no step": () => put(root, "test/open.test.ts", ""),
    "changes only a document": () => put(root, "README.md", "Accounts.\n"),
    "approves a rule of the base specification": () => (approve(root, [sid("draft")], { me: OWNER }), reindex(root)),
    "approves a node of the technical appendix that implements no rule of the base specification": () => {
      put(root, "specs/tech/apart.json", JSON.stringify(file("tech", "apart", node("apart section", { kind: "section", text: "How it is built.", children: [node("apart")] })), null, 2) + "\n");
      reindex(root);
      approve(root, [sid("apart")], { me: OWNER });
      reindex(root);
    },
  };
  for (const [name, change] of Object.entries(commits)) {
    change();
    assert.notEqual(git(root, "status", "--porcelain").stdout.trim(), "", `a commit that ${name}`);
    let asked = 0;
    assert.deepEqual(await review(root, "Accounts\n", { run: () => ((asked += 1), { status: "ok", out: "" }) }), [], `a commit that ${name}`);
    assert.equal(asked, 0, `a commit that ${name}`);
    git(root, "add", "-A");
    git(root, "reset", "-q", "--hard");
  }
});

test("@spec s-vp24dqydygztqbt disregards a finding on a statement that a rule's implementation needs no change while the commit leaves the specification a draft", async () => {
  const root = codeProject();
  put(root, "src/open.ts", CHANGED_OPEN);
  const msg = `Accounts (${sid("open")})\n\nImplementation-Needs-No-Change: ${sid("states")}\n`;
  const statement = { nodes: [sid("states")], judgement: "statement", file: null, line: null, problem: "the states change" };
  const code = { nodes: [sid("open")], judgement: "code", file: "src/open.ts", line: 3, problem: "doubles" };
  assert.deepEqual(await review(root, msg, { run: answer("refuse", [statement]) }), []);
  assert.deepEqual(texts(await review(root, msg, { run: answer("refuse", [statement, code]) })), [`src/open.ts:3: ${sid("open")}: doubles`]);
  const comment = { nodes: [sid("open")], judgement: "comments", file: "src/open.ts", line: 1, problem: "the comment says it halves" };
  const left = await review(root, msg, { run: answer("refuse", [statement, comment]) });
  assert.deepEqual(left.map((f) => f.reported), [true], "the finding on the comment is left, and only as a warning");
  approveSpecification(root);
  assert.deepEqual(texts(await review(root, msg, { run: answer("refuse", [statement]) })), [`the review: ${sid("states")}: the states change`]);
});

test("@spec s-vp24dqydygztqbt leaves out every file that `sheriff types` writes, including those of a project's generator, names those of them that the commit changes, and keeps the bindings file", async () => {
  const root = codeProject();
  withGenerator(root);
  writeTypes(root);
  commitAll(root, "generator");
  put(root, "gen/titles.txt", "# a hand edit\n");
  put(root, "src/open.ts", CHANGED_OPEN);
  put(root, "src/limits.json", '{ "max": 3 }\n');
  put(root, "sheriff.bindings.json", JSON.stringify({ "src/limits.json": [`@spec ${sid("open")}`] }, null, 2) + "\n");
  git(root, "add", "-A");
  const input = await reviewInput(root, `Accounts (${sid("open")})\n`);
  const change = sectionOf(input, "The change")!;
  assert.ok(change.includes("sheriff.bindings.json"), change);
  assert.ok(!change.includes("a hand edit"), change);
  assert.ok(!sectionOf(input, "The code the commit adds or changes")!.includes("gen/titles.txt"), input);
  assert.match(sectionOf(input, "The files left out of the change")!, /^- gen\/titles\.txt$/m);
  commitAll(root);
  put(root, "src/open.ts", OPEN);
  assert.equal(sectionOf(await reviewInput(root, `Accounts (${sid("open")})\n`), "The files left out of the change"), undefined);
});

test("@spec s-nyh9yk22ba6g77q gives the reviewer the commit's change, without the files generated from the specification, even where the commit changes so many of them that their paths are too long for one command line", async () => {
  const root = codeProject();
  withGenerator(root);
  generatingMany(root);
  put(root, "src/open.ts", CHANGED_OPEN);
  // A line of a document that contains the header of the change to a generated file, after a carriage return.
  put(root, "docs/notes.md", "The first line.\rdiff --git a/gen/titles.txt b/gen/titles.txt\nThe second line.\n");
  writeTypes(root);
  git(root, "add", "-A");
  const change = sectionOf(await reviewInput(root, `Accounts (${sid("open")})\n`), "The change")!;
  assert.match(change, /^\+  return amount \* 2;$/m);
  assert.match(change, /^\+The second line\.$/m);
  assert.doesNotMatch(change, /\ndiff --git a\/gen\//);
});

test("@spec s-94k7b6r5kf65udf refuses the commit where git cannot print what the commit changes, since the tools then cannot tell which judgements the commit needs", async () => {
  const root = codeProject();
  put(root, "docs/notes.md", "The first line.\n");
  commitAll(root, "notes");
  put(root, "docs/notes.md", "The second line.\n");
  put(root, "src/open.ts", CHANGED_OPEN);
  git(root, "add", "-A");
  forget(root, "HEAD", "docs/notes.md");
  await assert.rejects(review(root, `Accounts (${sid("open")})\n`, { run: () => assert.fail("the reviewer is run") }), /git diff failed, so the SpecSheriff tools cannot tell what has changed/);
});

test("@spec s-nyh9yk22ba6g77q leaves a file generated from the specification out of the commit's change even where the user has set git to detect copies and the file is a copy of another file", async () => {
  const root = codeProject();
  withGenerator(root);
  put(root, "docs/titles.md", titlesOf());
  put(root, "docs/old.md", "The first line.\nThe second line.\nThe third line.\n");
  commitAll(root, "generator");
  git(root, "mv", "docs/old.md", "docs/new.md");
  git(root, "config", "diff.renames", "copies");
  put(root, "docs/titles.md", `${titlesOf()}One more line.\n`);
  writeTypes(root);
  put(root, "src/open.ts", CHANGED_OPEN);
  git(root, "add", "-A");
  assert.match(git(root, "diff", "HEAD").stdout, /^copy to gen\/titles\.txt$/m);
  const change = sectionOf(await reviewInput(root, `Accounts (${sid("open")})\n`), "The change")!;
  assert.match(change, /^\+One more line\.$/m);
  assert.match(change, /^rename to docs\/new\.md$/m);
  assert.doesNotMatch(change, /gen\/titles\.txt/);
});

test("@spec s-nyh9yk22ba6g77q gives the reviewer a commit's change to a submodule whatever the user's git settings on submodules say, even where the commit changes nothing else", async () => {
  for (const [name, value] of SUBMODULE_SETTINGS) {
    const root = codeProject();
    git(root, "config", name, value);
    stageSubmodule(root, "vendor/lib");
    const input = await reviewInput(root, `The library\n\nImplementation-Needs-No-Change: ${sid("open")}\n`);
    assert.match(sectionOf(input, "The change")!, /^diff --git a\/vendor\/lib b\/vendor\/lib$/m, name);
  }
});

test("@spec s-nyh9yk22ba6g77q shows the reviewer that the commit deletes a file even where git takes a file generated from the specification for that file, renamed", async () => {
  const root = codeProject();
  withGenerator(root);
  put(root, "docs/titles.md", titlesOf());
  commitAll(root, "generator");
  rmSync(join(root, "docs/titles.md"), { force: true });
  writeTypes(root);
  put(root, "src/open.ts", CHANGED_OPEN);
  git(root, "add", "-A");
  assert.match(git(root, "diff", "HEAD").stdout, /^rename from docs\/titles\.md\nrename to gen\/titles\.txt$/m);
  const change = sectionOf(await reviewInput(root, `Accounts (${sid("open")})\n`), "The change")!;
  assert.match(change, /^diff --git a\/docs\/titles\.md b\/docs\/titles\.md\ndeleted file/m);
  assert.doesNotMatch(change, /gen\/titles\.txt/);
});

test("@spec s-nyh9yk22ba6g77q finds which file each part of the commit's diff belongs to, whatever characters the file's path contains", () => {
  const section = (header: string, ...lines: string[]) => [`diff --git ${header}`, ...lines, "@@ -1 +1 @@", "-rename to x", "+rename from x", ""].join("\n");
  const same = (path: string) => ({ before: path, path });
  assert.deepEqual(pathsIn(section("a/gen/a b/c.txt b/gen/a b/c.txt")), same("gen/a b/c.txt"));
  assert.deepEqual(pathsIn(section('"a/gen/a \\"b\\".txt" "b/gen/a \\"b\\".txt"')), same('gen/a "b".txt'));
  assert.deepEqual(pathsIn(section("a/one.txt b/two.txt", "rename from one.txt", 'rename to "t\\two.txt"')), { before: "one.txt", path: "t\two.txt" });
});

test("@spec s-nyh9yk22ba6g77q tells the reviewer that each file left out of the change is generated from the specification, and that it is to treat what a rule requires of generated code as implemented by that code", async () => {
  const root = codeProject();
  withGenerator(root);
  writeTypes(root);
  commitAll(root, "generator");
  editSpec(root, (d) => (nodeIn(d, "open").title = "Opening"));
  approve(root, [sid("open")], { me: OWNER });
  writeTypes(root);
  git(root, "add", "-A");
  const left = sectionOf(await reviewInput(root, `Accounts (${sid("open")})\n`), "The files left out of the change")!;
  assert.match(left, /^- gen\/titles\.txt$/m);
  assert.match(left, /generated from the specification/);
  assert.match(left, /what a project's generator wrote/);
  assert.match(left, /compares them with what the nodes produce/);
  assert.doesNotMatch(left, /RecordType/);
  assert.match(SYSTEM_PROMPT, /what a rule requires of generated code as carried out by that code/i);
  assert.doesNotMatch(SYSTEM_PROMPT, /RecordType/);
});

test("@spec s-vp24dqydygztqbt gives the reviewer the whole change that the commit makes, including its changes to the specification, the documents and the settings", async () => {
  const root = codeProject();
  put(root, "src/open.ts", CHANGED_OPEN);
  put(root, "README.md", "Opening doubles the amount.\n");
  editSpec(root, (d) => (nodeIn(d, "draft").title = "draft renamed"));
  const input = await reviewInput(root, `Accounts (${sid("open")})\n`);
  assert.ok(input.includes("return amount * 2;"), input);
  assert.ok(input.includes("+Opening doubles the amount."), input);
  assert.ok(input.includes("draft renamed"), input);
});

test("@spec s-68ds99w8wd67aae passes where the reviewer passes, and refuses, naming the nodes, the file and the line of each finding", async () => {
  const root = codeProject();
  put(root, "src/open.ts", CHANGED_OPEN);
  markStep(root, "open");
  assert.deepEqual(await review(root, `Accounts (${sid("open")})\n`, { run: answer("pass") }), []);
  const refused = texts(await review(root, `Accounts (${sid("open")})\n`, { run: answer("refuse", [{ nodes: [sid("open")], judgement: "code", file: "src/open.ts", line: 3, problem: "doubles what the rule does not ask to double" }]) }));
  assert.deepEqual(refused, [`src/open.ts:3: ${sid("open")}: doubles what the rule does not ask to double`]);
});

test("@spec s-68ds99w8wd67aae reads a verdict that passes with findings on comments alone, each a warning, and one that refuses with a finding under a judgement other than the one on comments", async () => {
  const root = codeProject();
  put(root, "src/open.ts", CHANGED_OPEN);
  markStep(root, "open");
  const msg = `Accounts (${sid("open")})\n`;
  const comment = { nodes: [sid("open")], judgement: "comments", file: "src/open.ts", line: 2, problem: "the comment says it halves" };
  const code = { nodes: [sid("open")], judgement: "code", file: null, line: null, problem: "doubles" };
  const passed = await review(root, msg, { run: answer("pass", [comment]) });
  assert.deepEqual(passed.map((f) => [f.where, f.message, f.reported]), [["src/open.ts:2", `${sid("open")}: the comment says it halves`, true]]);
  const refused = await review(root, msg, { run: answer("refuse", [comment, code]) });
  assert.deepEqual(refused.map((f) => [f.where, Boolean(f.reported)]), [["src/open.ts:2", true], ["the review", false]]);
  assert.match(texts(await review(root, msg, { run: answer("refuse", [comment]) }))[0]!, /cannot be read/);
});

test("@spec s-68ds99w8wd67aae refuses the commit where the review cannot be carried out, and says why", async () => {
  const root = codeProject();
  put(root, "src/open.ts", CHANGED_OPEN);
  markStep(root, "open");
  const msg = `Accounts (${sid("open")})\n`;
  assert.match(texts(await review(root, msg, { run: () => ({ status: "missing", detail: "claude" }) }))[0]!, /no reviewer to run/);
  assert.match(texts(await review(root, msg, { run: () => ({ status: "timeout", detail: "20 minutes" }) }))[0]!, /did not end/);
  assert.match(texts(await review(root, msg, { run: () => ({ status: "ok", out: "I think it is fine." }) }))[0]!, /cannot be read/);
});

test("@spec s-68ds99w8wd67aae only warns, saying why no verdict could be read, where the commit needs only the judgement on comments", async () => {
  const failures: Array<[ReturnType<Runner>, RegExp]> = [
    [{ status: "missing", detail: "claude" }, /no reviewer to run/],
    [{ status: "timeout", detail: "20 minutes" }, /did not end/],
    [{ status: "failed", detail: "the service is overloaded" }, /the service is overloaded/],
    [{ status: "ok", out: "I think it is fine." }, /cannot be read/],
  ];
  const root = codeProject();
  put(root, "src/open.ts", `// Opens an account.\n${OPEN}`);
  for (const [result, why] of failures) {
    const findings = await review(root, "Comments\n", { run: () => result });
    assert.equal(findings.length, 1);
    assert.equal(findings[0]!.reported, true, findings[0]!.message);
    assert.match(findings[0]!.message, why);
  }
  // Where the commit also marks a step, each of those failures refuses the commit.
  put(root, "src/open.ts", `// Opens an account.\n${CHANGED_OPEN}`);
  markStep(root, "open");
  for (const [result, why] of failures) {
    const findings = await review(root, `Accounts (${sid("open")})\n`, { run: () => result });
    assert.equal(findings.length, 1);
    assert.equal(findings[0]!.reported, undefined, findings[0]!.message);
    assert.match(findings[0]!.message, why);
  }
});

/**
 * Commits that need a judgement other than the one on comments, each for a different reason. The key names what the reviewer has to judge.
 * The value holds what the commit changes, apart from a comment that each of these commits adds, and the commit's message.
 */
const NEEDING_ANOTHER_JUDGEMENT: Record<string, [change: (root: string) => void, message: string]> = {
  "a step": [(root) => markStep(root, "open"), "Accounts\n"],
  "a SpecTag": [(root) => put(root, "src/wiring.ts", "/** @spec none the module loader finds the module by this name */\nexport const wiring = 1;\n"), "Accounts\n"],
  "a statement that a rule's implementation needs no change": [() => {}, `Accounts\n\nImplementation-Needs-No-Change: ${sid("open")}\n`],
  "a node of the technical appendix": [(root) => withAppendix(root), "Accounts\n"],
};
/** What the review of each of these commits reports if the reviewer's run ends with `result`: the message, and whether it is only a warning. */
async function reportedOnEach(result: ReturnType<Runner>): Promise<Array<{ judged: string; message: string; warning: boolean }>> {
  const reported = [];
  for (const [judged, [change, message]] of Object.entries(NEEDING_ANOTHER_JUDGEMENT)) {
    const root = codeProject();
    put(root, "src/open.ts", `// Opens an account.\n${OPEN}`);
    change(root);
    const findings = await review(root, message, { run: () => result });
    assert.equal(findings.length, 1, judged);
    reported.push({ judged, message: findings[0]!.message, warning: Boolean(findings[0]!.reported) });
  }
  return reported;
}

test("@spec s-68ds99w8wd67aae refuses each commit that needs a judgement other than the one on comments, whichever judgement it is, unless the reviewer gives a verdict that can be read", async () => {
  for (const { judged, message, warning } of await reportedOnEach({ status: "ok", out: "I think it is fine." })) {
    assert.match(message, /cannot be read/, judged);
    assert.equal(warning, false, judged);
  }
});

test("@spec s-94k7b6r5kf65udf refuses each commit that needs a judgement other than the one on comments, whichever judgement it is, where the review cannot be carried out, and says why", async () => {
  const failures: Array<[ReturnType<Runner>, RegExp]> = [
    [{ status: "missing", detail: "claude" }, /no reviewer to run/],
    [{ status: "timeout", detail: "20 minutes" }, /did not end/],
    [{ status: "failed", detail: "the service is overloaded" }, /the service is overloaded/],
  ];
  for (const [result, why] of failures) {
    for (const { judged, message, warning } of await reportedOnEach(result)) {
      assert.match(message, why, judged);
      assert.equal(warning, false, judged);
    }
  }
});

test("@spec s-94k7b6r5kf65udf refuses the commit where the runner's CLI exits with an error, and states the reason that the CLI reports, wherever in its output the CLI prints it", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sheriff-failing-"));
  const root = codeProject();
  put(root, "src/open.ts", CHANGED_OPEN);
  markStep(root, "open");
  // The outputs follow those that the CLIs printed on 2026-12-23. The Claude Code CLI gives the reason in `result`, after the figures
  // of the run, and may also write a line to standard error. The Codex CLI repeats its input before it gives the reason.
  const envelope = { usage: Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`figure_${i}`, 0])), is_error: true, result: "Prompt is too long", type: "result" };
  const cases: Array<[string, string, RegExp]> = [
    [JSON.stringify(envelope), "", /the reviewer failed: Prompt is too long$/m],
    [JSON.stringify({ ...envelope, result: "The selected model may not exist." }), '[claude-code:unrecognized_model] {"model":"none"}\n', /the reviewer failed: The selected model may not exist\.$/m],
    ["", `OpenAI Codex\n--------\nuser\n${"What a rule requires.\n".repeat(5000)}\nError: Input exceeds the maximum length of 1048576 characters.\n`, /Error: Input exceeds the maximum length of 1048576 characters\.$/m],
    ["", "", /exit status 3/],
  ];
  const cli = join(dir, "cli.mjs");
  for (const [out, err, why] of cases) {
    writeFileSync(cli, `process.stdout.write(${JSON.stringify(out)}, () => process.stderr.write(${JSON.stringify(err)}, () => process.exit(3)));\n`);
    const findings = await review(root, `Accounts (${sid("open")})\n`, { run: (input, settings) => runCli(process.execPath, [cli], "test runner", input, settings, dir) });
    assert.equal(findings.length, 1);
    assert.equal(findings[0]!.reported, undefined);
    assert.match(findings[0]!.message, why);
  }
});

test("@spec s-vp24dqydygztqbt names, in the refusal or in the warning, each part of what the reviewer was given, with that part's length in characters, where the runner ends with an error", async () => {
  const root = codeProject();
  withGenerator(root);
  writeTypes(root);
  commitAll(root, "generator");
  const named = async (message: string) => {
    let given = "";
    const [finding, ...others] = await review(root, message, { run: (input) => ((given = input), { status: "failed", detail: "Prompt is too long" }) });
    assert.deepEqual(others, []);
    // Each part of the input begins with a first-level heading, and two line feeds separate it from the next one.
    const parts = given.replace(/\n$/, "").split(/\n\n(?=^# )/m);
    const listed = finding!.message.split("\n").filter((line) => line.startsWith("- "));
    assert.deepEqual(listed, parts.map((part) => `- ${part.slice(2, part.indexOf("\n"))}: ${[...part].length.toLocaleString("en-US")} characters`));
    return { finding: finding!, titles: parts.map((part) => part.slice(2, part.indexOf("\n"))) };
  };
  // A commit that has something for each judgement but those on SpecTags and on the technical appendix, and that changes a generated file. One of its characters takes two UTF-16 code units.
  put(root, "src/open.ts", `// Opens an account 🤠.\n${CHANGED_OPEN}`);
  put(root, "README.md", "A long document.\n".repeat(100));
  put(root, "gen/titles.txt", "# a hand edit\n");
  markStep(root, "open");
  const refused = await named(`Accounts (${sid("open")})\n\nImplementation-Needs-No-Change: ${sid("states")}\n`);
  assert.equal(refused.finding.reported, undefined);
  assert.match(refused.finding.message, /^the reviewer failed: Prompt is too long$/m);
  assert.deepEqual(refused.titles, [
    "The commit's message", "The task file", "The step that the commit marks as done", "The nodes that bear on the commit", "The code the commit adds or changes", TESTS_SECTION, "The comments the commit adds or changes",
    "The rules whose implementation, as the message states, needs no change", "The change", "The files left out of the change",
  ]);
  git(root, "add", "-A");
  git(root, "reset", "-q", "--hard");
  put(root, "src/open.ts", `// Opens an account.\n${OPEN}`);
  const warned = await named("Comments\n");
  assert.equal(warned.finding.reported, true);
  assert.match(warned.finding.message, /^the reviewer failed: Prompt is too long$/m);
});

test("@spec s-jau82aq9juv9zzh asks for no review of a commit that changes only a document and marks no step of a task", async () => {
  const root = codeProject();
  put(root, "README.md", "Reworded.\n");
  let asked = false;
  assert.deepEqual(await review(root, "Docs\n", { run: () => ((asked = true), { status: "ok", out: "" }) }), []);
  assert.equal(asked, false);
});

test("@spec s-tnz9zgqx8c629a7 passes no flag for an empty setting, leaving its value to the runner's CLI", () => {
  const claude = claudeArgs({ claudeModel: "", claudeFallbackModel: "", claudeEffort: "" }, "/prompt.md");
  for (const flag of ["--model", "--fallback-model", "--effort"]) assert.ok(!claude.includes(flag), flag);
  const codex = codexArgs({ codexModel: "", codexEffort: "" }, { prompt: "/p", schema: "/s", out: "/o" });
  assert.ok(!codex.some((a) => a.startsWith("model_reasoning_effort")), codex.join(" "));
  assert.ok(!codex.some((a) => a === "-m" || a === "--model" || a === "" || /^model=/.test(a)), codex.join(" "));
});

test("@spec s-wgedv32rdaqca9k ends the whole tree of the runner's processes when the review runs out of time", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sheriff-tree-"));
  const marker = join(dir, "outlived.txt");
  const child = join(dir, "child.mjs");
  writeFileSync(child, `import { writeFileSync } from "node:fs";\nsetTimeout(() => writeFileSync(${JSON.stringify(marker)}, "alive"), 4000);\n`);
  const parent = join(dir, "parent.mjs");
  writeFileSync(parent, `import { spawn } from "node:child_process";\nspawn(process.execPath, [${JSON.stringify(child)}], { stdio: "ignore" });\nsetTimeout(() => {}, 60000);\n`);
  const result = runCli(process.execPath, [parent], "test runner", "", { minutes: 0.02, values: {} }, dir);
  assert.equal(result.status, "timeout");
  await new Promise((done) => setTimeout(done, 5000));
  assert.ok(!existsSync(marker), "a process that the runner started outlived the limit");
});

test("@spec s-wgedv32rdaqca9k ends the whole tree of the runner's processes when the process that enforces the time limit is itself ended, so that no run outlives the limit", { skip: process.platform === "win32" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "sheriff-tree-"));
  const marker = join(dir, "outlived.txt");
  const child = join(dir, "child.mjs");
  writeFileSync(child, `import { writeFileSync } from "node:fs";\nsetTimeout(() => writeFileSync(${JSON.stringify(marker)}, "alive"), 4000);\n`);
  const parent = join(dir, "parent.mjs");
  writeFileSync(parent, `import { spawn } from "node:child_process";\nspawn(process.execPath, [${JSON.stringify(child)}], { stdio: "ignore" });\nsetTimeout(() => {}, 60000);\n`);
  // Terminates the process that enforces a time limit of ten minutes after one second, as Ctrl-C does during a commit.
  const watchdog = spawn(process.execPath, ["-e", WATCHDOG, JSON.stringify({ program: process.execPath, args: [parent], ms: 600_000 })], { stdio: ["pipe", "ignore", "ignore"] });
  watchdog.stdin.end();
  await new Promise((done) => setTimeout(done, 1000));
  watchdog.kill("SIGTERM");
  await new Promise((done) => setTimeout(done, 5000));
  assert.ok(!existsSync(marker), "a process that the runner started outlived the process that enforces the limit");
});

test("@spec s-3wh8uhgn9jr2k74 starts the Claude Code CLI in print mode, without keeping a session, with the given model, reasoning effort and fallback model", () => {
  const args = claudeArgs({ claudeModel: "opus", claudeFallbackModel: "sonnet", claudeEffort: "high" }, "/prompt.md");
  for (const flag of ["-p", "--no-session-persistence"]) assert.ok(args.includes(flag), flag);
  const value = (flag: string) => args[args.indexOf(flag) + 1];
  assert.equal(value("--model"), "opus");
  assert.equal(value("--fallback-model"), "sonnet");
  assert.equal(value("--effort"), "high");
});

test("@spec s-avvnasjhsfkgajh starts the Claude Code CLI with no settings, MCP servers or slash commands, with the reviewer's own system prompt and, where the reviewer does not open the project's files itself, with no tools", () => {
  const args = claudeArgs({ claudeModel: "opus", claudeFallbackModel: "sonnet", claudeEffort: "high" }, "/prompt.md");
  for (const flag of ["--strict-mcp-config", "--disable-slash-commands"]) assert.ok(args.includes(flag), flag);
  const value = (flag: string) => args[args.indexOf(flag) + 1];
  assert.equal(value("--tools"), "");
  assert.equal(value("--setting-sources"), "");
  assert.equal(value("--system-prompt-file"), "/prompt.md");
});

/** Builds the command-line arguments for the Codex CLI, with the model left empty and the reasoning effort set to "high", and returns them together with functions that read the value or values following a flag. */
const codexRun = () => {
  const args = codexArgs({ codexModel: "", codexEffort: "high" }, { prompt: "/prompt.md", schema: "/schema.json", out: "/out.json" });
  return { args, value: (flag: string) => args[args.indexOf(flag) + 1], values: (flag: string) => args.flatMap((a, i) => (a === flag ? [args[i + 1]] : [])) };
};

test("@spec s-u2n5hwwqkb6zk4z starts the Codex CLI with the codex exec command, without keeping a session, with no skills, with the given model and reasoning effort and, where the reviewer does not open the project's files itself, with the sandbox option set to read-only", () => {
  const { args, value, values } = codexRun();
  assert.equal(args[0], "exec");
  for (const flag of ["--ephemeral", "--skip-git-repo-check"]) assert.ok(args.includes(flag), flag);
  assert.equal(value("-s"), "read-only");
  for (const setting of ["model_reasoning_effort='high'", "skills.include_instructions=false", "skills.bundled.enabled=false"]) assert.ok(values("-c").includes(setting), setting);
  assert.ok(!args.includes("-m"), "an empty model asks for the one Codex chooses for the account");
  const chosen = codexArgs({ codexModel: "gpt-6", codexEffort: "high" }, { prompt: "/p", schema: "/s", out: "/o" });
  assert.equal(chosen[chosen.indexOf("-m") + 1], "gpt-6");
});

test("@spec s-avvnasjhsfkgajh sheriff review starts the Codex CLI with the reviewer's own system prompt and, where the reviewer does not open the project's files itself, turns off every tool that a setting can turn off. sheriff review also keeps the Codex CLI from reading any AGENTS.md, because another user of the machine could put one into the system's temporary directory", () => {
  const { values } = codexRun();
  for (const setting of ["model_instructions_file='/prompt.md'", "web_search='disabled'", "project_doc_max_bytes=0"]) assert.ok(values("-c").includes(setting), setting);
  for (const feature of ["shell_tool", "unified_exec", "apps", "browser_use", "computer_use", "hooks", "image_generation", "multi_agent", "plugins", "view_image"]) {
    assert.ok(values("--disable").includes(feature), feature);
  }
});

test("@spec s-68ds99w8wd67aae requires the Codex CLI's answer to match the schema of the verdict, and reads it from the file that the CLI writes", () => {
  const { value } = codexRun();
  assert.equal(value("--output-schema"), "/schema.json");
  assert.equal(value("-o"), "/out.json");
});

test("@spec s-68ds99w8wd67aae the schema of the verdict allows the verdicts \"pass\" and \"refuse\", and requires each finding to name its nodes, its problem, its judgement, its file and its line", () => {
  const schema = JSON.parse(VERDICT_SCHEMA);
  assert.deepEqual(schema.properties.verdict.enum, ["pass", "refuse"]);
  assert.deepEqual(schema.properties.findings.items.required, ["nodes", "problem", "judgement", "file", "line"]);
});

test("@spec s-u2n5hwwqkb6zk4z runs the Codex CLI with a Codex home of its own holding a copy of the user's sign-in credentials and nothing else, which is deleted after the run", () => {
  const user = mkdtempSync(join(tmpdir(), "sheriff-user-codex-"));
  const held: Array<[string, string]> = [["auth.json", '{"token":"t"}'], ["config.toml", 'model = "x"\n'], ["AGENTS.md", "Be someone.\n"], ["hooks.json", "{}"]];
  for (const [name, text] of held) writeFileSync(join(user, name), text);
  const bin = mkdtempSync(join(tmpdir(), "sheriff-fake-codex-"));
  const log = join(bin, "log.json");
  // A stand-in for the Codex CLI: it records what it was given and answers with a verdict where -o names.
  writeFileSync(join(bin, "fake.mjs"), [
    'import { readdirSync, readFileSync, writeFileSync } from "node:fs";',
    "const args = process.argv.slice(2);",
    "const home = process.env.CODEX_HOME;",
    "const prompt = args.find((a) => a.startsWith(\"model_instructions_file='\")).slice(25, -1);",
    "const schema = args[args.indexOf(\"--output-schema\") + 1];",
    `writeFileSync(${JSON.stringify(log)}, JSON.stringify({ home, files: readdirSync(home), auth: readFileSync(home + "/auth.json", "utf8"), cwd: readdirSync(process.cwd()), input: readFileSync(0, "utf8"), prompt: readFileSync(prompt, "utf8"), schema: readFileSync(schema, "utf8") }));`,
    'writeFileSync(args[args.indexOf("-o") + 1], JSON.stringify({ verdict: "pass", findings: [] }));',
  ].join("\n"));
  writeFileSync(join(bin, "codex"), '#!/bin/sh\nexec node "$(dirname "$0")/fake.mjs" "$@"\n', { mode: 0o755 });
  writeFileSync(join(bin, "codex.cmd"), '@node "%~dp0fake.mjs" %*\r\n');
  const saved = { PATH: process.env.PATH, CODEX_HOME: process.env.CODEX_HOME };
  process.env.PATH = [bin, process.env.PATH].join(delimiter);
  process.env.CODEX_HOME = user;
  try {
    const result = codexRunner("the reviewer's input\n", { minutes: 20, values: { codexModel: "", codexEffort: "high" } });
    assert.equal(result.status, "ok", JSON.stringify(result));
    assert.deepEqual(JSON.parse((result as { out: string }).out), { verdict: "pass", findings: [] });
    const seen = JSON.parse(readFileSync(log, "utf8"));
    assert.deepEqual(seen.files, ["auth.json"]);
    assert.equal(seen.auth, '{"token":"t"}');
    assert.equal(seen.input, "the reviewer's input\n");
    assert.ok(!existsSync(seen.home), "the Codex home deleted after the run");
  } finally {
    process.env.PATH = saved.PATH;
    if (saved.CODEX_HOME === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = saved.CODEX_HOME;
  }
});

test("@spec s-avvnasjhsfkgajh of everything that the Codex CLI keeps for the user, sheriff review gives it only the credentials, in a Codex home of its own that the variable CODEX_HOME names. Where the reviewer does not open the project's files itself, sheriff review starts the Codex CLI in an empty directory. It starts the Codex CLI with the system prompt that sheriff review writes, and with only those of the user's variables that the list of variables allows", () => {
  const user = mkdtempSync(join(tmpdir(), "sheriff-user-codex-"));
  for (const [name, text] of [["auth.json", '{"token":"t"}'], ["config.toml", 'model = "x"\n'], ["AGENTS.md", "Be someone.\n"]] as const) writeFileSync(join(user, name), text);
  const bin = mkdtempSync(join(tmpdir(), "sheriff-fake-codex-"));
  const log = join(bin, "log.json");
  // A stand-in for the Codex CLI: it records its Codex home, its working directory, its environment and its system prompt, and answers with a verdict where -o names.
  writeFileSync(join(bin, "fake.mjs"), [
    'import { readdirSync, readFileSync, writeFileSync } from "node:fs";',
    "const args = process.argv.slice(2);",
    "const home = process.env.CODEX_HOME;",
    "const prompt = args.find((a) => a.startsWith(\"model_instructions_file='\")).slice(25, -1);",
    `writeFileSync(${JSON.stringify(log)}, JSON.stringify({ home, files: readdirSync(home), cwd: readdirSync(process.cwd()), env: process.env, prompt: readFileSync(prompt, "utf8") }));`,
    'writeFileSync(args[args.indexOf("-o") + 1], JSON.stringify({ verdict: "pass", findings: [] }));',
  ].join("\n"));
  writeFileSync(join(bin, "codex"), '#!/bin/sh\nexec node "$(dirname "$0")/fake.mjs" "$@"\n', { mode: 0o755 });
  writeFileSync(join(bin, "codex.cmd"), '@node "%~dp0fake.mjs" %*\r\n');
  const session = { CLAUDECODE: "1", CODEX_THREAD_ID: "t", GIT_DIR: "/r/.git", SHERIFF_TEST_SECRET: "x" };
  const given = { PATH: [bin, process.env.PATH].join(delimiter), CODEX_HOME: user, OPENAI_API_KEY: "k", ...session };
  const saved = Object.fromEntries(Object.keys(given).map((key) => [key, process.env[key]]));
  Object.assign(process.env, given);
  try {
    const result = codexRunner("the reviewer's input\n", { minutes: 20, values: { codexModel: "", codexEffort: "high" } });
    assert.equal(result.status, "ok", JSON.stringify(result));
    const seen = JSON.parse(readFileSync(log, "utf8"));
    assert.notEqual(seen.home, user);
    assert.deepEqual(seen.files, ["auth.json"]);
    assert.deepEqual(seen.cwd, []);
    assert.equal(seen.prompt, SYSTEM_PROMPT);
    assert.equal(seen.env.OPENAI_API_KEY, "k");
    for (const key of Object.keys(session)) assert.equal(seen.env[key], undefined, key);
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("@spec s-u2n5hwwqkb6zk4z copies credentials that the Codex CLI refreshed during a run over the user's credentials, whatever the outcome of the run, unless the user's credentials have changed in the meantime", () => {
  const user = mkdtempSync(join(tmpdir(), "sheriff-user-codex-"));
  const bin = mkdtempSync(join(tmpdir(), "sheriff-fake-codex-"));
  const plan = join(bin, "plan.json");
  // A stand-in for the Codex CLI. It refreshes the credentials in its Codex home, and does what plan.json says: it changes the
  // user's credentials too, and exits with the exit code that plan.json specifies.
  writeFileSync(join(bin, "fake.mjs"), [
    'import { readFileSync, writeFileSync } from "node:fs";',
    `const plan = JSON.parse(readFileSync(${JSON.stringify(plan)}, "utf8"));`,
    'writeFileSync(process.env.CODEX_HOME + "/auth.json", \'{"token":"refreshed"}\');',
    `if (plan.userChanges) writeFileSync(${JSON.stringify(join(user, "auth.json"))}, '{"token":"signed in again"}');`,
    "const args = process.argv.slice(2);",
    'writeFileSync(args[args.indexOf("-o") + 1], JSON.stringify({ verdict: "pass", findings: [] }));',
    "process.exit(plan.exit);",
  ].join("\n"));
  writeFileSync(join(bin, "codex"), '#!/bin/sh\nexec node "$(dirname "$0")/fake.mjs" "$@"\n', { mode: 0o755 });
  writeFileSync(join(bin, "codex.cmd"), '@node "%~dp0fake.mjs" %*\r\n');
  const saved = { PATH: process.env.PATH, CODEX_HOME: process.env.CODEX_HOME };
  process.env.PATH = [bin, process.env.PATH].join(delimiter);
  process.env.CODEX_HOME = user;
  const run = (exit: number, userChanges: boolean) => {
    writeFileSync(join(user, "auth.json"), '{"token":"old"}');
    writeFileSync(plan, JSON.stringify({ exit, userChanges }));
    codexRunner("the reviewer's input\n", { minutes: 20, values: { codexModel: "", codexEffort: "high" } });
    return readFileSync(join(user, "auth.json"), "utf8");
  };
  try {
    assert.equal(run(0, false), '{"token":"refreshed"}');
    assert.equal(run(1, false), '{"token":"refreshed"}', "a failed run keeps the refreshed credentials too");
    assert.equal(run(0, true), '{"token":"signed in again"}', "credentials that the user changed during the run stay as the user left them");
  } finally {
    process.env.PATH = saved.PATH;
    if (saved.CODEX_HOME === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = saved.CODEX_HOME;
  }
});

test("@spec s-68ds99w8wd67aae holds the Claude Code CLI's answer to the schema of the verdict", () => {
  const args = claudeArgs({ claudeModel: "opus", claudeFallbackModel: "sonnet", claudeEffort: "high" }, "/prompt.md");
  assert.equal(args[args.indexOf("--json-schema") + 1], VERDICT_SCHEMA);
});

test("@spec s-68ds99w8wd67aae reads the verdict from structured_output, where the Claude Code CLI puts the answer that conforms to the schema, whatever text result holds", async () => {
  const root = codeProject();
  put(root, "src/open.ts", CHANGED_OPEN);
  markStep(root, "open");
  const msg = `Accounts (${sid("open")})\n`;
  const finding = { nodes: [sid("open")], judgement: "code", file: "src/open.ts", line: 3, problem: "doubles" };
  const envelope: Runner = () => ({ status: "ok", out: JSON.stringify({ result: "The commit is refused.", structured_output: { verdict: "refuse", findings: [finding] } }) });
  const found = texts(await review(root, msg, { run: envelope }));
  assert.ok(!found.some((m) => /cannot be read/.test(m)), found.join("\n"));
  assert.ok(found.some((m) => m.startsWith("src/open.ts:3") && m.includes("doubles")), found.join("\n"));
});

test("@spec s-68ds99w8wd67aae treats an answer that passes the commit with a finding on code, or refuses it with no finding, as one that cannot be read", async () => {
  const root = codeProject();
  put(root, "src/open.ts", CHANGED_OPEN);
  markStep(root, "open");
  const msg = `Accounts (${sid("open")})\n`;
  const finding = { nodes: [sid("open")], judgement: "code", file: "src/open.ts", line: 3, problem: "doubles" };
  assert.match(texts(await review(root, msg, { run: answer("pass", [finding]) }))[0]!, /cannot be read/);
  assert.match(texts(await review(root, msg, { run: answer("refuse", []) }))[0]!, /cannot be read/);
});

test("@spec s-68ds99w8wd67aae treats an answer that does not conform to the schema of the verdict as one that cannot be read", async () => {
  const root = codeProject();
  put(root, "src/open.ts", CHANGED_OPEN);
  markStep(root, "open");
  const finding = { nodes: [sid("open")], judgement: "code", file: "src/open.ts", line: 3, problem: "doubles" };
  const verdict = { verdict: "refuse", findings: [finding] };
  const without = (o: object, key: string) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== key));
  const first = async (answered: unknown) => texts(await review(root, `Accounts (${sid("open")})\n`, { run: () => ({ status: "ok", out: JSON.stringify(answered) }) }))[0]!;
  assert.match(await first(verdict), /doubles/);
  const broken: unknown[] = [
    ...Object.keys(verdict).map((key) => without(verdict, key)),
    ...Object.keys(finding).map((key) => ({ ...verdict, findings: [without(finding, key)] })),
    { ...verdict, verdict: "reject" },
    { ...verdict, note: "one more property" },
    { ...verdict, findings: [{ ...finding, note: "one more property" }] },
    { ...verdict, findings: [{ ...finding, judgement: "style" }] },
    { ...verdict, findings: [{ ...finding, nodes: sid("open") }] },
    { ...verdict, findings: [{ ...finding, nodes: [1] }] },
    { ...verdict, findings: [{ ...finding, problem: null }] },
    { ...verdict, findings: [{ ...finding, file: 1 }] },
    { ...verdict, findings: [{ ...finding, line: "3" }] },
    { ...verdict, findings: finding },
    [verdict],
  ];
  for (const answered of broken) assert.match(await first(answered), /cannot be read/, JSON.stringify(answered));
});

test("@spec s-avvnasjhsfkgajh starts the Claude Code CLI with the system prompt that sheriff review writes, with none of the settings, servers, commands, tools or variables of the session that made the change, without keeping a session and, where the reviewer does not open the project's files itself, in an empty directory", () => {
  const bin = mkdtempSync(join(tmpdir(), "sheriff-fake-claude-"));
  const log = join(bin, "log.json");
  // A stand-in for the Claude Code CLI: it records what it was given and answers with a verdict in the CLI's JSON envelope.
  writeFileSync(join(bin, "fake.mjs"), [
    'import { readdirSync, readFileSync, writeFileSync } from "node:fs";',
    "const args = process.argv.slice(2);",
    'const prompt = args[args.indexOf("--system-prompt-file") + 1];',
    `writeFileSync(${JSON.stringify(log)}, JSON.stringify({ args, cwd: readdirSync(process.cwd()), env: Object.keys(process.env), prompt: readFileSync(prompt, "utf8"), input: readFileSync(0, "utf8") }));`,
    'process.stdout.write(JSON.stringify({ result: JSON.stringify({ verdict: "pass", findings: [] }) }));',
  ].join("\n"));
  writeFileSync(join(bin, "claude"), '#!/bin/sh\nexec node "$(dirname "$0")/fake.mjs" "$@"\n', { mode: 0o755 });
  writeFileSync(join(bin, "claude.cmd"), '@node "%~dp0fake.mjs" %*\r\n');
  const saved = { PATH: process.env.PATH, CLAUDECODE: process.env.CLAUDECODE };
  process.env.PATH = [bin, process.env.PATH].join(delimiter);
  process.env.CLAUDECODE = "1";
  try {
    const result = claudeRunner("the reviewer's input\n", { minutes: 20, values: { claudeModel: "opus", claudeFallbackModel: "sonnet", claudeEffort: "high" } });
    assert.equal(result.status, "ok", JSON.stringify(result));
    const seen = JSON.parse(readFileSync(log, "utf8"));
    assert.deepEqual(seen.cwd, []);
    assert.equal(seen.prompt, SYSTEM_PROMPT);
    assert.equal(seen.input, "the reviewer's input\n");
    assert.ok(!seen.env.some((k: string) => k.toUpperCase() === "CLAUDECODE"), seen.env.join(" "));
    const value = (flag: string) => seen.args[seen.args.indexOf(flag) + 1];
    assert.equal(value("--setting-sources"), "");
    assert.equal(value("--tools"), "");
    for (const flag of ["--strict-mcp-config", "--disable-slash-commands", "--no-session-persistence"]) assert.ok(seen.args.includes(flag), flag);
  } finally {
    process.env.PATH = saved.PATH;
    if (saved.CLAUDECODE === undefined) delete process.env.CLAUDECODE;
    else process.env.CLAUDECODE = saved.CLAUDECODE;
  }
});

test("@spec s-avvnasjhsfkgajh passes a runner only the environment variables that it needs, and none that an agent or git sets", () => {
  const env = runnerEnv({ PATH: "/bin", HOME: "/home/u", LANG: "C.UTF-8", HTTPS_PROXY: "http://p", ANTHROPIC_API_KEY: "k", CLAUDE_CONFIG_DIR: "/c",
    CLAUDECODE: "1", CLAUDE_EFFORT: "low", CLAUDE_CODE_SESSION_ID: "s", GIT_DIR: "/r/.git", GIT_WORK_TREE: "/tmp/x", OPENAI_API_KEY: "o", SECRET_TOKEN: "x" });
  assert.deepEqual(Object.keys(env).sort(), ["ANTHROPIC_API_KEY", "CLAUDE_CONFIG_DIR", "HOME", "HTTPS_PROXY", "LANG", "OPENAI_API_KEY", "PATH"]);
  // The case of a name makes no difference, whether the list gives the whole name or its beginning.
  assert.deepEqual(Object.keys(runnerEnv({ Path: "/bin", https_proxy: "http://p", no_proxy: "localhost", lc_all: "C", claudecode: "1", Git_Dir: "/r/.git" })).sort(), ["Path", "https_proxy", "lc_all", "no_proxy"]);
  // The variables by which Claude Code chooses and reaches each provider of the model reach the runner too.
  const provider = { CLAUDE_CODE_USE_FOUNDRY: "1", CLAUDE_CODE_USE_ANTHROPIC_AWS: "1", CLAUDE_CODE_SKIP_BEDROCK_AUTH: "1", CLAUDE_CODE_SKIP_FOUNDRY_AUTH: "1",
    VERTEX_REGION_CLAUDE_5_5_OPUS: "europe-west1", CLAUDE_CODE_CLIENT_CERT: "/c.pem", CLAUDE_CODE_CLIENT_KEY: "/k.pem", CLAUDE_CODE_CLIENT_KEY_PASSPHRASE: "p" };
  assert.deepEqual(Object.keys(runnerEnv({ ...provider, CLAUDE_CODE_ENTRYPOINT: "cli" })).sort(), Object.keys(provider).sort());
  // The variables for signing in without stored credentials, or for signing in to Foundry through Microsoft Entra ID, reach the runner
  // as well. So do the variables that name gcloud's configuration folder and the certificates to trust. The variables that name the
  // folders where the user's own Codex keeps its state are not passed to the runner.
  const signIn = { CODEX_API_KEY: "k", CODEX_ACCESS_TOKEN: "t", AZURE_CLIENT_ID: "i", AZURE_TENANT_ID: "t", AZURE_CLIENT_SECRET: "s",
    CLOUDSDK_CONFIG: "/g", CLAUDE_CODE_CERT_STORE: "system", CODEX_CA_CERTIFICATE: "/ca.pem" };
  assert.deepEqual(Object.keys(runnerEnv({ ...signIn, CODEX_HOME: "/h", CODEX_SQLITE_HOME: "/s" })).sort(), Object.keys(signIn).sort());
  // So do the variables by which Antigravity CLI finds its credentials or reaches the provider of the model, but not those that it sets for its session.
  const antigravity = { GEMINI_API_KEY: "k", GOOGLE_GEMINI_BASE_URL: "http://g", AGY_ADC_AUTH: "true", GOOGLE_CLOUD_LOCATION: "l", GOOGLE_CLOUD_QUOTA_PROJECT: "p",
    GOOGLE_APPLICATION_CREDENTIALS: "/a.json", DBUS_SESSION_BUS_ADDRESS: "unix:path=/run/bus" };
  assert.deepEqual(Object.keys(runnerEnv({ ...antigravity, ANTIGRAVITY_AGENT: "1", ANTIGRAVITY_CONVERSATION_ID: "c" })).sort(), Object.keys(antigravity).sort());
  // So do those by which Gemini CLI and Qwen Code find their credentials and choose the model and its provider, but not those that they set for their sessions or that name the user's own folders.
  const others = { GEMINI_API_KEY_AUTH_MECHANISM: "bearer", GEMINI_CLI_CUSTOM_HEADERS: "h", GEMINI_CLI_USE_COMPUTE_ADC: "true", GEMINI_FORCE_FILE_STORAGE: "true", GEMINI_FORCE_ENCRYPTED_FILE_STORAGE: "true", GEMINI_MODEL: "m",
    GOOGLE_API_KEY: "k", GOOGLE_GENAI_USE_VERTEXAI: "true", CLOUD_SHELL: "true", WSL_DISTRO_NAME: "Ubuntu", DASHSCOPE_API_KEY: "k", QWEN_MODEL: "m", QWEN_OAUTH: "o" };
  assert.deepEqual(Object.keys(runnerEnv({ ...others, GEMINI_CLI: "1", GEMINI_CLI_HOME: "/h", GEMINI_SYSTEM_MD: "/s", QWEN_CODE: "1", QWEN_HOME: "/q", QWEN_SYSTEM_MD: "/s" })).sort(), Object.keys(others).sort());
});

test("@spec s-avvnasjhsfkgajh starts the program that an npm command script starts, with the arguments that the script passes, rather than starting the script through a shell", () => {
  const exe = '@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\n"%dp0%\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe"   %*\r\n';
  assert.deepEqual(programOfShim(exe, "C:\\npm"), { program: "C:\\npm\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe", args: [] });
  const js = '@ECHO off\r\nSETLOCAL\r\nCALL :find_dp0\r\nIF EXIST "%dp0%\\node.exe" (\r\n  SET "_prog=%dp0%\\node.exe"\r\n) ELSE (\r\n  SET "_prog=node"\r\n)\r\nendLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js" %*\r\n';
  assert.deepEqual(programOfShim(js, "C:\\npm"), { program: process.execPath, args: ["C:\\npm\\node_modules\\@openai\\codex\\bin\\codex.js"] });
});

test("@spec s-rd9nftptjuz6bwv gives the runner the nodes with their reasons and each changed symbol in full with the SpecTags that bind it", async () => {
  const root = codeProject();
  editSpec(root, (d) => (nodeIn(d, "open").reason = "An account holds what is put in."));
  put(root, "src/open.ts", CHANGED_OPEN);
  markStep(root, "open");
  const input = await reviewInput(root, `Accounts (${sid("open")})\n`);
  assert.ok(input.includes("An account holds what is put in."), input);
  const code = sectionOf(input, "The code the commit adds or changes");
  assert.ok(code && code.includes("src/open.ts:2-4 open") && code.includes(sid("open")) && code.includes("return amount * 2;"), input);
});

test("@spec s-rd9nftptjuz6bwv gives the runner the changed symbols and tests of the system's code, telling a symbol with no SpecTag from one that carries `@spec none`", async () => {
  const root = codeProject();
  put(root, "src/open.ts", CHANGED_OPEN);
  put(root, "src/pad.ts", "/** @spec none formatting only, no rule of the system */\nexport function pad(s: string) {\n  return s.padStart(4);\n}\n\nexport function raw(s: string) {\n  return s;\n}\n");
  put(root, "test/helper.test.ts", "export function helper() {\n  return 1;\n}\n");
  put(root, "test/open.test.ts", `test("@spec ${sid("open")} opens an account", () => {\n  open(5);\n});\n`);
  const input = await reviewInput(root, `Accounts (${sid("open")})\n`);
  const section = sectionOf(input, "The code the commit adds or changes")!;
  assert.ok(!section.includes("test/helper.test.ts"), section);
  assert.match(section, /src\/pad\.ts:\d+-\d+ pad \(SpecTags: @spec none formatting only, no rule of the system\)/);
  assert.match(section, /src\/pad\.ts:\d+-\d+ raw \(SpecTags: no SpecTag\)/);
  assert.ok(section.includes(`test/open.test.ts:1-3 the test "@spec ${sid("open")} opens an account" (SpecTags: ${sid("open")})`), section);
  assert.ok(section.includes("open(5);"), section);
});

test("@spec s-rd9nftptjuz6bwv gives the reviewer each changed file bound as a whole and the changed code outside every symbol, whole, with its lines and the SpecTags at the file's start", async () => {
  const root = codeProject();
  put(root, "src/setup.sh", `# @spec ${sid("open")}\necho opening\n`);
  put(root, "src/boot.ts", `/** @spec ${sid("states")} */\nconsole.log("booting");\n\n/** @spec ${sid("open")} */\nexport function boot() {\n  return 1;\n}\n`);
  const input = await reviewInput(root, `Accounts (${sid("open")})\n`);
  const section = sectionOf(input, "The code the commit adds or changes")!;
  assert.ok(section.includes(`src/setup.sh:1-2 the whole file (SpecTags: ${sid("open")})`), section);
  assert.ok(section.includes("echo opening"), section);
  assert.ok(section.includes(`src/boot.ts:2 the code outside every symbol (SpecTags: ${sid("states")})`), section);
  assert.ok(section.includes('console.log("booting");'), section);
  assert.ok(section.includes(`src/boot.ts:5-7 boot (SpecTags: ${sid("open")})`), section);
});

test("@spec s-kgqxg4gunzynwsv gives the reviewer, for each rule that a trailer names, its wording before and after the commit, and the code and the tests bound to it in full, directly or through implements links", async () => {
  const root = codeProject();
  withAppendix(root);
  put(root, "src/opening.ts", `/** @spec ${sid("opening")} */\nexport function opening() {\n  return "opened";\n}\n`);
  reindex(root);
  commitAll(root);
  editSpec(root, (d) => (nodeIn(d, "open").text = "What open requires, said again."));
  const input = await reviewInput(root, `Reword open\n\nImplementation-Needs-No-Change: ${sid("open")}\n`);
  const section = sectionOf(input, "The rules whose implementation, as the message states, needs no change")!;
  assert.ok(section, input);
  assert.match(section, /What open requires\.\n/);
  assert.match(section, /What open requires, said again\./);
  for (const expected of ["src/open.ts:2-4 open", "return amount;", `test/open.test.ts:1 the test "@spec ${sid("open")} opens an account"`, "src/opening.ts:2-4 opening", 'return "opened";']) {
    assert.ok(section.includes(expected), `${expected}\n${section}`);
  }
  assert.ok(!section.includes("src/states.ts"), section);
  assert.match(SYSTEM_PROMPT, /"statement"/);
});

const TESTS_SECTION = "The tests of the rules that the step implements";
const OTHER_TESTS_SECTION = "The tests of the other rules whose tests the commit changes or removes";

test("@spec s-nyh9yk22ba6g77q where a commit marks a step, gives the reviewer the wording and the tests of each rule whose test the commit removes, with the tests as the commit leaves them", async () => {
  const root = codeProject();
  put(root, "test/open.test.ts", `${OPEN_TEST}test("@spec ${sid("open")} opens an account twice", () => {});\n`);
  reindex(root);
  commitAll(root);
  put(root, "test/open.test.ts", `${OPEN_TEST}test("@spec ${sid("states")} opens an account twice", () => {});\n`);
  reindex(root);
  markStep(root, "draft");
  const input = await reviewInput(root, "Accounts\n");
  const nodes = sectionOf(input, "The nodes that bear on the commit")!;
  assert.ok(nodes.includes("What open requires.") && nodes.includes("What states requires."), nodes);
  const tests = sectionOf(input, OTHER_TESTS_SECTION)!;
  for (const expected of [`## ${sid("open")}`, `the test "@spec ${sid("open")} opens an account"`]) {
    assert.ok(tests.includes(expected), `${expected}\n${tests}`);
  }
  assert.ok(!tests.includes(`@spec ${sid("open")} opens an account twice`), tests);
});

test("@spec s-vp24dqydygztqbt refuses a commit for a finding on code, on the tests of a rule or on a node that the commit approves, whether the specification is a draft or approved, and lists each such finding", async () => {
  const root = codeProject();
  put(root, "src/open.ts", CHANGED_OPEN);
  withAppendix(root);
  const code = { nodes: [sid("open")], judgement: "code", file: "src/open.ts", line: 3, problem: "doubles the amount" };
  const tests = { nodes: [sid("open")], judgement: "tests", file: null, line: null, problem: "no test checks that a doubled amount is refused" };
  const appendix = { nodes: [sid("opening"), sid("open")], judgement: "appendix", file: null, line: null, problem: "contradicts the rule" };
  const listed = [`src/open.ts:3: ${sid("open")}: doubles the amount`, `the review: ${sid("open")}: no test checks that a doubled amount is refused`, `the review: ${sid("opening")}, ${sid("open")}: contradicts the rule`];
  for (const approved of [false, true]) {
    if (approved) approveSpecification(root);
    const findings = await review(root, `Accounts (${sid("open")})\n`, { run: answer("refuse", [code, tests, appendix]) });
    assert.deepEqual(texts(findings), listed);
    assert.ok(findings.every((f) => !f.reported));
    for (const [i, finding] of [code, tests, appendix].entries()) assert.deepEqual(texts(await review(root, `Accounts (${sid("open")})\n`, { run: answer("refuse", [finding]) })), [listed[i]]);
  }
});

test("@spec s-68ds99w8wd67aae allows a finding on the tests of a rule to name neither a file nor a line, since such a finding concerns no particular piece of code", () => {
  const judgement = JSON.parse(VERDICT_SCHEMA).properties.findings.items.properties.judgement;
  assert.ok(judgement.enum.includes("tests"), JSON.stringify(judgement));
  assert.match(SYSTEM_PROMPT, /A finding that concerns a particular piece of code names its file/);
  assert.match(SYSTEM_PROMPT, /Any other finding, such as one on what a rule's tests leave out, gives null for both/);
});

test("@spec s-4bwa4zepd4nwcv8 gives the reviewer each node of the technical appendix whose approval the commit adds and that implements a rule of the base specification, with the rules of the base specification that bear on it", async () => {
  const root = codeProject();
  editSpec(root, (d) => d.nodes.push(node("billing", { kind: "section", text: "Billing.", children: [
    node("bill", { text: `Bills what §${sid("open")} opens.`, refs: [{ type: "cites", to: sid("open") }] }),
    node("other"),
  ] })));
  commitAll(root);
  withAppendix(root);
  const input = await reviewInput(root, "Opening\n");
  const section = sectionOf(input, "The nodes of the technical appendix that the commit approves")!;
  assert.ok(section, input);
  for (const expected of ["How opening is built.", "What open requires.", "What draft requires.", "What states requires.", `Bills what §${sid("open")} opens.`]) {
    assert.ok(section.includes(expected), `${expected}\n${section}`);
  }
  assert.ok(!section.includes("What other requires."), section);
  assert.match(SYSTEM_PROMPT, /"appendix"/);
  // Once those approvals are committed, a commit that leaves them as they are adds none, and the reviewer is given no such node.
  commitAll(root);
  put(root, "notes.md", "Notes.\n");
  assert.equal(sectionOf(await reviewInput(root, "Notes\n"), "The nodes of the technical appendix that the commit approves"), undefined);
});

test("@spec s-4bwa4zepd4nwcv8 gives the reviewer, for each approved node of the technical appendix, the rules of the base specification that bear on that node", async () => {
  const root = codeProject();
  put(root, "specs/contracts/d.json", JSON.stringify(file("contracts", "d", node("lone"), node("lone too")), null, 2) + "\n");
  reindex(root);
  commitAll(root);
  withAppendix(root);
  withAppendix(root, "stating", sid("states"));
  withAppendix(root, "solo", sid("lone"));
  const section = sectionOf(await reviewInput(root, "Three nodes\n"), "The nodes of the technical appendix that the commit approves")!;
  const accounts = ["open", "draft", "states"];
  const outside = ["lone", "lone too"];
  for (const rule of [...accounts, ...outside]) assert.ok(section.includes(`What ${rule} requires.`), `${rule}\n${section}`);
  for (const [name, bearing, others] of [["opening", accounts, outside], ["stating", accounts, outside], ["solo", outside, accounts]] as const) {
    const given = section.split(/^## /m).find((part) => part.includes(`How ${name} is built.`))!;
    for (const rule of bearing) assert.ok(given.includes(sid(rule)), `${name}: ${rule}\n${given}`);
    for (const rule of others) assert.ok(!given.includes(sid(rule)), `${name}: ${rule}\n${given}`);
  }
  assert.match(SYSTEM_PROMPT, /names the sids of the rules of the base specification that bear on it/);
});

test("@spec s-4bwa4zepd4nwcv8 has the reviewer judge every node of the technical appendix that a commit approves, even when it approves many of them", async () => {
  const root = codeProject();
  const rules = Array.from({ length: 40 }, (_, i) => `rule ${i}`);
  const built = Array.from({ length: 48 }, (_, i) => `built ${i}`);
  editSpec(root, (d) => d.nodes.push(node("keeping", { kind: "section", text: "What the system keeps.", children: rules.map((rule) => node(rule, { text: `What ${rule} requires. ${"The system keeps what this rule describes. ".repeat(40)}` })) })));
  commitAll(root);
  put(root, "specs/tech/built.json", JSON.stringify(file("tech", "built", node("built section", { kind: "section", text: "How it is built.", children: built.map((name, i) => (
    node(name, { text: `How ${name} is built.`, refs: [{ type: "implements", to: sid(rules[i % rules.length]!) }] })
  )) })), null, 2) + "\n");
  reindex(root);
  approve(root, built.map((name) => sid(name)), { me: OWNER });
  reindex(root);
  const input = await reviewInput(root, "Built\n");
  const section = sectionOf(input, "The nodes of the technical appendix that the commit approves")!;
  for (const name of built) assert.ok(section.includes(`How ${name} is built.`), name);
  for (const rule of rules) assert.ok(section.includes(`What ${rule} requires.`), rule);
  // The Codex CLI refuses an input longer than 1,048,576 characters (measured on 2026-12-23 with version 0.166.0).
  assert.ok(input.length < 1_048_576, `${input.length} characters`);
});

test("@spec s-4bwa4zepd4nwcv8 refuses a commit where the reviewer finds that an approved node contradicts a rule of the base specification or does not refine a rule that it implements, naming the node and the rule, whatever the specification's approval status", async () => {
  assert.match(SYSTEM_PROMPT, /Refuse the commit where the node contradicts a rule of the base specification, or implements a rule of the base specification without refining that rule\. The finding names the node and that rule\./);
  for (const approved of [false, true]) {
    const root = codeProject();
    if (approved) approveSpecification(root);
    commitAll(root, "status");
    withAppendix(root);
    for (const problem of ["contradicts the rule", "does not refine the rule"]) {
      const finding = { nodes: [sid("opening"), sid("open")], judgement: "appendix", file: null, line: null, problem };
      const findings = await review(root, "Opening\n", { run: () => ({ status: "ok", out: JSON.stringify({ verdict: "refuse", findings: [finding] }) }) });
      assert.equal(findings.length, 1, texts(findings).join("\n"));
      assert.equal(findings[0]!.reported, undefined);
      for (const part of [sid("opening"), sid("open"), problem]) assert.ok(findings[0]!.message.includes(part), `${part}: ${findings[0]!.message}`);
    }
  }
});

test("@spec s-4bwa4zepd4nwcv8 does not ask the reviewer to judge an approved node of the technical appendix that has no implements link to a rule of the base specification", async () => {
  const root = codeProject();
  withAppendix(root);
  commitAll(root);
  put(root, "specs/tech/apart.json", JSON.stringify(file("tech", "apart", node("apart section", { kind: "section", text: "How it is built.", children: [
    node("citing", { text: `Built beside §${sid("open")}.`, refs: [{ type: "cites", to: sid("open") }] }),
    node("nested", { text: "How opening is built in detail.", refs: [{ type: "implements", to: sid("opening") }] }),
  ] })), null, 2) + "\n");
  reindex(root);
  approve(root, [sid("citing"), sid("nested")], { me: OWNER });
  reindex(root);
  assert.equal(sectionOf(await reviewInput(root, "Apart\n"), "The nodes of the technical appendix that the commit approves"), undefined);
  let asked = false;
  assert.deepEqual(await review(root, "Apart\n", { run: () => ((asked = true), { status: "ok", out: "" }) }), []);
  assert.equal(asked, false);
});

test("@spec s-4bwa4zepd4nwcv8 gives the reviewer a node of the technical appendix whose approval the independent reviewer gave", async () => {
  const root = codeProject();
  withAppendix(root);
  const path = join(root, "specs", "tech", "opening.json");
  const data = JSON.parse(readFileSync(path, "utf8"));
  const opening = data.nodes[0].children[0];
  opening.approval = { fingerprint: opening.approval.fingerprint, by: OWNER, byReviewer: true, updatedAt: opening.approval.updatedAt };
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
  reindex(root);
  const section = sectionOf(await reviewInput(root, "Opening\n"), "The nodes of the technical appendix that the commit approves");
  assert.ok(section?.includes("How opening is built."), section);
});

test("@spec s-4bwa4zepd4nwcv8 gives the reviewer, for a rule of the base specification in no section, the other rules of its folder that are in no section either", async () => {
  const root = codeProject();
  put(root, "specs/contracts/d.json", JSON.stringify(file("contracts", "d", node("lone"), node("lone too")), null, 2) + "\n");
  put(root, "specs/requests/e.json", JSON.stringify(file("requests", "e", node("lone elsewhere")), null, 2) + "\n");
  reindex(root);
  commitAll(root);
  withAppendix(root, "solo", sid("lone"));
  const section = sectionOf(await reviewInput(root, "Solo\n"), "The nodes of the technical appendix that the commit approves")!;
  for (const expected of ["How solo is built.", "What lone requires.", "What lone too requires."]) assert.ok(section.includes(expected), `${expected}\n${section}`);
  // The rule open is in the same folder, contracts, but in a section. The rule lone elsewhere is in no section, but in another folder.
  for (const other of ["What open requires.", "What lone elsewhere requires."]) assert.ok(!section.includes(other), `${other}\n${section}`);
});

test("@spec s-4bwa4zepd4nwcv8 gives the reviewer, for a rule of the base specification in a nested section, the rules of the whole top-level section that contains it, and none from any other top-level section", async () => {
  const root = codeProject();
  editSpec(root, (d) => d.nodes.push(node("keeping", { kind: "section", text: "Keeping.", children: [
    node("upper"),
    node("inner", { kind: "section", text: "Inner.", children: [node("deep")] }),
    node("other inner", { kind: "section", text: "Other inner.", children: [node("deep too")] }),
  ] })));
  commitAll(root);
  withAppendix(root, "deepening", sid("deep"));
  const section = sectionOf(await reviewInput(root, "Deepening\n"), "The nodes of the technical appendix that the commit approves")!;
  for (const expected of ["What deep requires.", "What deep too requires.", "What upper requires."]) assert.ok(section.includes(expected), `${expected}\n${section}`);
  assert.ok(!section.includes("What open requires."), section);
});

test("@spec s-7vpsdsy8dpqdy6r asks for a verdict on a commit that changes only comments, and gives the reviewer each changed comment with the code that it describes", async () => {
  const root = codeProject();
  put(root, "src/open.ts", `/**\n * Opens an account with the amount given.\n * @spec ${sid("open")}\n */\nexport function open(amount: number) {\n  // The amount is kept as it is.\n  return amount;\n}\n`);
  put(root, "src/states.ts", `/** @spec ${sid("states")} */\nexport type State = "open" | "closed";\n\n// The states end here.\n`);
  let asked = 0;
  const run: Runner = () => ((asked += 1), { status: "ok", out: JSON.stringify({ verdict: "pass", findings: [] }) });
  await review(root, "Comments\n", { run });
  assert.equal(asked, 1);
  const input = await reviewInput(root, "Comments\n");
  assert.equal(sectionOf(input, "The code the commit adds or changes"), undefined, input);
  const section = sectionOf(input, "The comments the commit adds or changes")!;
  assert.ok(section, input);
  const [, first, second, third] = section.split(/^## /m);
  assert.match(first!, /^src\/open\.ts:1-4\n[\s\S]*Opens an account with the amount given\.[\s\S]*src\/open\.ts:5-8 open/);
  assert.match(second!, /^src\/open\.ts:6\n[\s\S]*The amount is kept as it is\.[\s\S]*src\/open\.ts:5-8 open/);
  assert.match(third!, /^src\/states\.ts:4\n[\s\S]*The states end here\.[\s\S]*src\/states\.ts:1-4 the whole file/);
  const nodes = sectionOf(input, "The nodes that bear on the commit")!;
  assert.ok(nodes.includes("What states requires."), nodes);
  assert.match(SYSTEM_PROMPT, /"comments"/);
  assert.match(SYSTEM_PROMPT, /tell the comments apart from the code/i);
});

test("@spec s-7vpsdsy8dpqdy6r has the reviewer itself tell the comments apart from the code in each file that a commit adds or changes and whose syntax tree the SpecSheriff tools do not build, even if the commit marks no step of a task as done", async () => {
  const root = codeProject();
  const settings = (comment: string) => `# @spec ${sid("open")}\n# ${comment}\nopening = 1\n`;
  put(root, "src/account.conf", settings("The smallest amount."));
  const project = join(root, "specs", "_guidelines", "project.json");
  const data = JSON.parse(readFileSync(project, "utf8"));
  data.nodes[0].children = [...(data.nodes[0].children ?? []), node("no comments", { refs: [{ type: "refines", to: "s-kgbzk2ph9e6jfb4" }], list: { of: "the files whose format allows no comments", members: ["src/**/*.txt"] } })];
  writeFileSync(project, JSON.stringify(data, null, 2) + "\n");
  reindex(root);
  approve(root, [sid("no comments")], { me: OWNER });
  put(root, "src/limits.txt", "largest 1\n");
  put(root, "sheriff.bindings.json", JSON.stringify({ "src/limits.txt": [`@spec ${sid("open")}`] }, null, 2) + "\n");
  reindex(root);
  commitAll(root);
  let asked = 0;
  const failing: Runner = () => ((asked += 1), { status: "failed", detail: "no answer" });
  // A format that allows no comments gives the reviewer nothing to judge.
  put(root, "src/limits.txt", "largest 2\n");
  assert.deepEqual(await review(root, "Accounts\n", { run: failing }), []);
  assert.equal(asked, 0);
  put(root, "src/account.conf", settings("The first amount."));
  // The commit needs only the judgement on comments, so a review that cannot be carried out is only a warning.
  const [warned] = await review(root, "Accounts\n", { run: failing });
  assert.equal(asked, 1);
  assert.equal(warned?.reported, true);
  const input = await reviewInput(root, "Accounts\n");
  assert.ok(input.includes(settings("The first amount.").trim()), input);
  const section = sectionOf(input, "The comments the commit adds or changes") ?? "";
  assert.match(section, /^\s*## src\/account\.conf\n\nThe comments of this file are not listed\. Tell them apart from the code yourself\.\n/);
  assert.ok(!section.includes("limits.txt"), section);
  assert.match(SYSTEM_PROMPT, /Where the section names a file without listing its comments, tell the comments apart from the code yourself, and judge each comment that the commit adds or changes\./);
});

test("@spec s-7vpsdsy8dpqdy6r judges a comment only where its text, with whitespace ignored, differs from the text of every comment in the same file in the commit's parent", async () => {
  const root = codeProject();
  put(root, "src/open.ts", `${OPEN}// The first.\n\n// The second.\n`);
  put(root, "src/other.ts", "// The third.\n");
  commitAll(root);
  for (const [name, comments, judged] of [
    ["moves two comments", "// The second.\n\n// The first.\n", []],
    ["repeats a comment", "// The first.\n\n// The second.\n\n// The first.\n", []],
    ["changes the whitespace of a comment", "//   The   first.\n\n// The second.\n", []],
    ["changes a comment", "// The first one.\n\n// The second.\n", ["src/open.ts:5"]],
    ["adds a comment that another file contains", "// The first.\n\n// The second.\n\n// The third.\n", ["src/open.ts:9"]],
  ] as const) {
    put(root, "src/open.ts", `${OPEN}${comments}`);
    const section = sectionOf(await reviewInput(root, "Comments\n"), "The comments the commit adds or changes") ?? "";
    assert.deepEqual([...section.matchAll(/^## (\S+)$/gm)].map(([, place]) => place), judged, `a commit that ${name}`);
  }
});

test("@spec s-7vpsdsy8dpqdy6r counts a comment whose text differs only in its SpecTags or its whitespace as unchanged", async () => {
  const root = codeProject();
  put(root, "src/open.ts", `/** @spec ${sid("open")} */\nexport function open(amount: number) {\n  return amount;\n}\n// Spare   words.\n`);
  commitAll(root);
  put(root, "src/open.ts", `/**\n * @spec ${sid("open")}\n */\nexport function open(amount: number) {\n  return amount;\n}\n// Spare words.\n`);
  let asked = 0;
  await review(root, "Reflow\n", { run: () => ((asked += 1), { status: "ok", out: "" }) });
  assert.equal(asked, 0);
});

/** The part of the reviewer's system prompt that describes one judgement. */
const judgementOn = (name: string) => SYSTEM_PROMPT.split(/^The judgement on /m).find((part) => part.includes(`, "${name}".`))!;

/** A project whose generator prints a comment and a symbol bound to `open`, with an uncommitted change that alters both. */
function withChangedGeneratedCode(): string {
  const root = codeProject();
  withGenerator(root, "gen/title.ts");
  const gen = readFileSync(join(root, "gen.mjs"), "utf8");
  put(root, "gen.mjs", gen.replace(/content: .*?, sids:/, 'content: "/** @spec " + open.sid + " */\\nexport const title = " + JSON.stringify(open.title) + ";\\n// " + open.title + "\\n", sids:'));
  writeTypes(root);
  commitAll(root, "generator");
  editSpec(root, (d) => (nodeIn(d, "open").title = "Opening"));
  approve(root, [sid("open")], { me: OWNER });
  writeTypes(root);
  assert.match(readFileSync(join(root, "gen/title.ts"), "utf8"), /title = "Opening";\n\/\/ Opening/);
  return root;
}

test("@spec s-rd9nftptjuz6bwv refuses the commit for a finding on the changed code, and names the rule, the file and the line", async () => {
  const root = codeProject();
  put(root, "src/open.ts", CHANGED_OPEN);
  markStep(root, "open");
  const code = { nodes: [sid("open")], judgement: "code", file: "src/open.ts", line: 3, problem: "doubles the amount" };
  const found = await review(root, `Accounts (${sid("open")})\n`, { run: answer("refuse", [code]) });
  assert.deepEqual(found, [{ where: "src/open.ts:3", message: `${sid("open")}: doubles the amount` }]);
});

test("@spec s-rd9nftptjuz6bwv where a commit marks a step, shows the reviewer no code from the files generated from the specification", async () => {
  const root = withChangedGeneratedCode();
  markStep(root, "open");
  assert.equal(sectionOf(await reviewInput(root, "Titles\n"), "The code the commit adds or changes"), undefined);
});

/** The rules whose wording the reviewer is given. */
const wordedRules = (input: string) => [...sectionOf(input, "The nodes that bear on the commit")!.matchAll(/^## .*\((s-\S+)\)$/gm)].map(([, rule]) => rule).sort();

/** Calls `check` before each of several commits. Its arguments are the root of the project, the sids of the rules that a SpecTag binds to what the commit changes, and a description of the commit. */
async function eachBindingCommit(check: (root: string, rules: string[], commit: string) => Promise<void>): Promise<void> {
  const root = codeProject();
  const script = `# @spec ${sid("open")}\necho opening\n`;
  const marked = `import pytest\n\n@pytest.mark.spec("@spec ${sid("open")}")\ndef test_open():\n    pass\n`;
  put(root, "src/setup.sh", script);
  put(root, "test/test_open.py", marked);
  commitAll(root);
  const rebound = (text: string) => text.replaceAll(sid("open"), sid("states"));
  const commits: Array<[string, () => void, string[]]> = [
    ["changes a symbol", () => put(root, "src/open.ts", CHANGED_OPEN), ["open"]],
    ["binds a symbol to another rule", () => put(root, "src/open.ts", rebound(OPEN)), ["open", "states"]],
    ["adds a symbol", () => put(root, "src/shut.ts", rebound(OPEN)), ["states"]],
    ["removes a symbol", () => rmSync(join(root, "src/open.ts")), ["open"]],
    ["changes a file bound as a whole", () => put(root, "src/setup.sh", `${script}echo open\n`), ["open"]],
    ["binds a file to another rule", () => put(root, "src/setup.sh", rebound(script)), ["open", "states"]],
    ["removes a file bound as a whole", () => rmSync(join(root, "src/setup.sh")), ["open"]],
    ["changes a test", () => put(root, "test/open.test.ts", OPEN_TEST.replace("() => {}", "() => { open(5); }")), ["open"]],
    ["binds a test to another rule", () => put(root, "test/open.test.ts", rebound(OPEN_TEST)), ["open", "states"]],
    ["binds a test to another rule in its pytest mark", () => put(root, "test/test_open.py", rebound(marked)), ["open", "states"]],
    ["removes a test", () => put(root, "test/open.test.ts", ""), ["open"]],
  ];
  for (const [name, change, rules] of commits) {
    change();
    await check(root, rules.map(sid).sort(), `a commit that ${name}`);
    git(root, "add", "-A");
    git(root, "reset", "-q", "--hard");
  }
}

/** A project in which `opening` implements `open`, and `steps` implements `opening`. Code and a test are bound to `steps`. */
function withChain(): string {
  const root = codeProject();
  withAppendix(root);
  withAppendix(root, "steps", sid("opening"));
  put(root, "src/steps.ts", `/** @spec ${sid("steps")} */\nexport function steps() {\n  return 3;\n}\n`);
  put(root, "test/steps.test.ts", `test("@spec ${sid("steps")} counts the steps", () => {});\n`);
  reindex(root);
  commitAll(root);
  return root;
}
const CODE_OF_STEPS = `src/steps.ts:2-4 steps (SpecTags: ${sid("steps")})`;
const TEST_OF_STEPS = `test/steps.test.ts:1 the test "@spec ${sid("steps")} counts the steps" (SpecTags: ${sid("steps")})`;
/** What the reviewer is shown of the tests of `open`, the rule that the step marked by the commit implements. */
async function testsOfChanged(root: string): Promise<string> {
  put(root, "src/open.ts", CHANGED_OPEN);
  markStep(root, "open");
  return sectionOf(await reviewInput(root, "Accounts\n"), TESTS_SECTION)!;
}
/** What the reviewer is shown of the code and the tests of `open`, whose implementation, as the commit's message states, needs no change. */
const boundToStated = async (root: string) => sectionOf(await reviewInput(root, `Docs\n\nImplementation-Needs-No-Change: ${sid("open")}\n`), "The rules whose implementation, as the message states, needs no change")!;

test("@spec s-kgqxg4gunzynwsv shows the reviewer the code and the tests bound to a rule through a chain of several implements links", async () => {
  const section = await boundToStated(withChain());
  for (const piece of [CODE_OF_STEPS, TEST_OF_STEPS]) assert.ok(section.includes(`#### ${piece}`), `${piece}\n${section}`);
});

test("@spec s-nyh9yk22ba6g77q shows the reviewer the tests of a rule that the step marked by the commit implements, and the code and the tests of a rule whose implementation, as the commit's message states, needs no change. Both include what is bound to the rule through a chain of several implements links", async () => {
  const root = withChain();
  const stated = await boundToStated(root);
  for (const piece of ["src/open.ts:2-4 open", `test/open.test.ts:1 the test "@spec ${sid("open")} opens an account"`, CODE_OF_STEPS, TEST_OF_STEPS]) assert.ok(stated.includes(`#### ${piece}`), `${piece}\n${stated}`);
  const tests = await testsOfChanged(root);
  for (const piece of [`test/open.test.ts:1 the test "@spec ${sid("open")} opens an account"`, TEST_OF_STEPS]) assert.ok(tests.includes(`### ${piece}`), `${piece}\n${tests}`);
});

test("@spec s-swwa85yvjyb4zpf refuses the commit for a finding on the tests of a rule, and names the rule and what its tests leave out", async () => {
  const root = codeProject();
  put(root, "src/open.ts", CHANGED_OPEN);
  markStep(root, "open");
  const tests = { nodes: [sid("open")], judgement: "tests", file: null, line: null, problem: "no test checks the amount" };
  const found = await review(root, `Accounts (${sid("open")})\n`, { run: answer("refuse", [tests]) });
  assert.deepEqual(found, [{ where: "the review", message: `${sid("open")}: no test checks the amount` }]);
});

test("@spec s-kgqxg4gunzynwsv refuses the commit for a finding on a statement that a rule's implementation needs no change, naming the rule, only where the commit leaves the specification approved, and disregards the finding silently where the commit leaves it a draft", async () => {
  assert.match(judgementOn("statement"), /Refuse the commit where that code and those tests do not implement the rule as it reads after the commit\. The finding names the rule\./);
  const root = codeProject();
  put(root, "README.md", "Accounts.\n");
  const run = answer("refuse", [{ nodes: [sid("states")], judgement: "statement", file: null, line: null, problem: "the states change" }]);
  const told: string[] = [];
  const reviewed = () => review(root, `Accounts\n\nImplementation-Needs-No-Change: ${sid("states")}\n`, { run, notice: (m) => told.push(m) });
  assert.deepEqual(await reviewed(), []);
  assert.ok(!told.some((m) => m.includes("the states change")), told.join("\n"));
  approveSpecification(root);
  assert.deepEqual(await reviewed(), [{ where: "the review", message: `${sid("states")}: the states change` }]);
});

test("@spec s-kgqxg4gunzynwsv shows the reviewer, for each of several rules that trailers name, the code bound to the rule, including each file bound as a whole", async () => {
  const root = codeProject();
  put(root, "src/setup.sh", `# @spec ${sid("open")}\necho opening\n`);
  commitAll(root);
  const trailers = ["open", "states"].map((name) => `Implementation-Needs-No-Change: ${sid(name)}\n`).join("");
  const section = sectionOf(await reviewInput(root, `Docs\n\n${trailers}`), "The rules whose implementation, as the message states, needs no change")!;
  const [, open, states] = section.split(/^## s-\S+$/m);
  assert.ok(open!.includes(`src/setup.sh:1-2 the whole file (SpecTags: ${sid("open")})`), section);
  assert.ok(states!.includes(`src/states.ts:2 State (SpecTags: ${sid("states")})`), section);
});

test("@spec s-7vpsdsy8dpqdy6r names, as the code that a comment describes, the innermost symbol or test that the comment is in or directly above, otherwise the symbol or the test that follows it, and otherwise the whole file", async () => {
  const root = codeProject();
  const tag = (name: string) => ` * @spec ${sid(name)}\n`;
  put(root, "src/account.ts", `/** @spec ${sid("open")} */\nexport class Account {\n  /**\n   * Adds an amount.\n  ${tag("states")}   */\n  add(amount: number) {\n    // Nothing is rounded.\n    return amount;\n  }\n\n  // Nothing is taken.\n  take() {}\n}\n\n// The limits follow.\n\n/** @spec ${sid("open")} */\nexport const first = 1;\n\n/** @spec ${sid("open")} */\nexport const second = 2;\n\n// The limits end here.\n`);
  put(root, "src/setup.sh", `# @spec ${sid("open")}\necho opening\n# Accounts are open now.\n`);
  put(root, "test/open.test.ts", `// Opens one account.\n${OPEN_TEST.replace("() => {}", "() => {\n  // Five is any amount.\n  open(5);\n}")}`);
  put(root, "test/limits.test.ts", `// The limits are tested here.\n\ntest("@spec ${sid("states")} has limits", () => {});\n`);
  const section = sectionOf(await reviewInput(root, "Accounts\n"), "The comments the commit adds or changes")!;
  const described = Object.fromEntries([...section.matchAll(/^## (\S+)\n[^]*?The code that it describes:\n\n### (.*?) \(SpecTags/gm)].map(([, comment, code]) => [comment, code]));
  const opening = `test/open.test.ts:2-5 the test "@spec ${sid("open")} opens an account"`;
  assert.deepEqual(described, {
    "src/account.ts:3-6": "src/account.ts:7-10 add",
    "src/account.ts:8": "src/account.ts:7-10 add",
    "src/account.ts:12": "src/account.ts:2-14 Account",
    "src/account.ts:16": "src/account.ts:19 first",
    "src/account.ts:24": "src/account.ts:1-24 the whole file",
    "src/setup.sh:3": "src/setup.sh:1-3 the whole file",
    "test/limits.test.ts:1": `test/limits.test.ts:3 the test "@spec ${sid("states")} has limits"`,
    "test/open.test.ts:1": opening,
    "test/open.test.ts:3": opening,
  });
});

test("@spec s-7vpsdsy8dpqdy6r judges only the comments in the system's code, and none in the files generated from the specification", async () => {
  const root = codeProject();
  put(root, "scripts/tool.ts", "// A tool of the repository.\nexport const tool = 1;\n");
  put(root, "src/tool.ts", "// A part of the system.\nexport const tool = 1;\n");
  git(root, "add", "-A");
  const section = sectionOf(await reviewInput(root, "Tools\n"), "The comments the commit adds or changes")!;
  assert.deepEqual([...section.matchAll(/^## (\S+)$/gm)].map(([, place]) => place), ["src/tool.ts:1"]);
  assert.equal(sectionOf(await reviewInput(withChangedGeneratedCode(), "Titles\n"), "The comments the commit adds or changes"), undefined);
});

test("@spec s-7vpsdsy8dpqdy6r only warns of a finding on a comment, and names the file, the line, the problem and the rules that the comment contradicts", async () => {
  const root = codeProject();
  put(root, "src/open.ts", OPEN.replace("  return amount;", "  // Half the amount.\n  return amount;"));
  const comment = { nodes: [sid("open")], judgement: "comments", file: "src/open.ts", line: 3, problem: "the amount is not halved" };
  assert.deepEqual(await review(root, "Comments\n", { run: answer("pass", [comment]) }), [{ where: "src/open.ts:3", message: `${sid("open")}: the amount is not halved`, reported: true }]);
});

test("@spec s-7vpsdsy8dpqdy6r asks the reviewer to judge the text of a comment without its SpecTags, to find a problem only where the comment states something that the code does not do or contradicts a rule that a SpecTag on that code names, and to name each rule that it contradicts", () => {
  const asked = judgementOn("comments");
  assert.match(asked, /Judge the comment's text, except its SpecTags\./);
  assert.match(asked, /Find a problem only where the comment states something that the code it describes does not do, or contradicts a rule that a SpecTag on that code names\./);
  assert.match(asked, /A finding on a comment names each rule that the comment contradicts, if any\./);
});

test("@spec s-nyh9yk22ba6g77q gives the reviewer, for each rule bound to code that a changed comment describes, its title, its text, its reason, its examples and the fields that its kind adds", async () => {
  const root = codeProject();
  editSpec(root, (d) => Object.assign(nodeIn(d, "states"), { title: "The states of an account", reason: "A state says what can be done.", examples: ["A new account is open."] }));
  commitAll(root);
  put(root, "src/states.ts", `// The states.\n${readFileSync(join(root, "src/states.ts"), "utf8")}`);
  const nodes = sectionOf(await reviewInput(root, "Comments\n"), "The nodes that bear on the commit")!;
  for (const expected of [`The states of an account (${sid("states")})`, "What states requires.", "A state says what can be done.", "A new account is open.", '"valueList"']) assert.ok(nodes.includes(expected), `${expected}\n${nodes}`);
});

test("@spec s-nyh9yk22ba6g77q gives the reviewer the wording of each rule that a SpecTag binds, before or after the commit, to code or a test that the commit adds, changes or removes outside the files generated from the specification, even where the commit's message does not name the rule and the commit marks no step of a task as done", async () => {
  await eachBindingCommit(async (root, rules, commit) => {
    const input = await reviewInput(root, "Accounts\n");
    assert.deepEqual(wordedRules(input), rules, commit);
    const nodes = sectionOf(input, "The nodes that bear on the commit")!;
    for (const name of ["open", "states"]) assert.equal(nodes.includes(`What ${name} requires.`), rules.includes(sid(name)), commit);
  });
  assert.deepEqual(wordedRules(await reviewInput(withChangedGeneratedCode(), "Titles\n")), [], "a commit that changes only generated code");
});

test("@spec s-nyh9yk22ba6g77q gives the reviewer the wording of each rule and of each term that the commit's message names", async () => {
  const root = codeProject();
  editSpec(root, (d) => d.nodes[0].children.push(node("deposit", { kind: "term", title: "deposit", text: "An amount that is put into an account." })));
  commitAll(root);
  put(root, "README.md", "Accounts.\n");
  const input = await reviewInput(root, `Accounts (${sid("deposit")}, ${sid("draft")})\n`);
  assert.deepEqual(wordedRules(input), [sid("deposit"), sid("draft")].sort());
  assert.ok(input.includes("An amount that is put into an account.") && input.includes("What draft requires."), input);
});

/** Makes the changes of one commit, which adds and changes code of four kinds: symbols, tests, files bound as a whole and code outside every symbol. Returns the headings under which the reviewer is shown this code. */
function withEveryKindOfCode(root: string): string[] {
  const outside = (statement: string) => `/** @spec ${sid("open")} */\n${statement};\n`;
  const kept = `\n/** @spec ${sid("states")} */\nexport const kept = 1;\n`;
  const script = `# @spec ${sid("open")}\necho opening\n`;
  put(root, "src/setup.sh", script);
  put(root, "src/boot.ts", `${outside("boot(1)")}${kept}`);
  commitAll(root);
  put(root, "src/setup.sh", `${script}echo open\n`);
  put(root, "src/stop.sh", script);
  put(root, "src/boot.ts", `${outside("boot(2)")}${kept}`);
  put(root, "src/start.ts", outside("start()"));
  put(root, "src/open.ts", `${CHANGED_OPEN}\n/** @spec ${sid("open")} */\nexport const added = 1;\n`);
  put(root, "test/open.test.ts", `${OPEN_TEST.replace("() => {}", "() => { open(5); }")}test("@spec ${sid("states")} lists the states", () => {});\n`);
  const bound = (piece: string, rule = "open") => `${piece} (SpecTags: ${sid(rule)})`;
  return [
    bound("src/boot.ts:2 the code outside every symbol"), bound("src/open.ts:2-4 open"), bound("src/open.ts:7 added"), bound("src/setup.sh:1-3 the whole file"),
    bound("src/start.ts:2 the code outside every symbol"), bound("src/stop.sh:1-2 the whole file"),
    bound(`test/open.test.ts:1 the test "@spec ${sid("open")} opens an account"`), bound(`test/open.test.ts:2 the test "@spec ${sid("states")} lists the states"`, "states"),
  ].sort();
}
const changedCode = async (root: string) => [...(sectionOf(await reviewInput(root, "Accounts\n"), "The code the commit adds or changes") ?? "").matchAll(/^## (.*)$/gm)].map(([, piece]) => piece).sort();

test("@spec s-rd9nftptjuz6bwv shows the reviewer only the symbols, the files bound as a whole, the tests and the code outside every symbol that the commit adds or changes", async () => {
  const root = codeProject();
  const shown = withEveryKindOfCode(root);
  assert.deepEqual(await changedCode(root), shown);
});

test("@spec s-nyh9yk22ba6g77q shows the reviewer the code and the tests that the commit adds or changes, except those in files generated from the specification", async () => {
  const root = codeProject();
  const shown = withEveryKindOfCode(root);
  assert.deepEqual(await changedCode(root), shown);
  assert.deepEqual(await changedCode(withChangedGeneratedCode()), []);
});

test("@spec s-nyh9yk22ba6g77q gives the reviewer the wording of each rule that a SpecTag binds to code or a test that an added or changed comment describes, and shows the reviewer that code or that test, unless it is in a file generated from the specification", async () => {
  const root = codeProject();
  const script = `# @spec ${sid("states")}\necho opening\n`;
  put(root, "src/setup.sh", `${script}# Accounts open.\n`);
  commitAll(root);
  const comments = [
    ["adds a comment on code", "src/states.ts", `// The states.\n\n${readFileSync(join(root, "src/states.ts"), "utf8")}`, "states", "src/states.ts:4 State"],
    ["adds a comment on a test", "test/open.test.ts", `// Opens one account.\n${OPEN_TEST}`, "open", `test/open.test.ts:2 the test "@spec ${sid("open")} opens an account"`],
    ["changes a comment in a file bound as a whole", "src/setup.sh", `${script}# Accounts are open now.\n`, "states", "src/setup.sh:1-3 the whole file"],
  ] as const;
  for (const [name, path, text, rule, piece] of comments) {
    put(root, path, text);
    const input = await reviewInput(root, "Comments\n");
    assert.deepEqual(wordedRules(input), [sid(rule)], `a commit that ${name}`);
    const section = sectionOf(input, "The comments the commit adds or changes")!;
    assert.ok(section.includes(`### ${piece} (SpecTags: ${sid(rule)})`), `a commit that ${name}\n${section}`);
    git(root, "reset", "-q", "--hard");
  }
  assert.equal(sectionOf(await reviewInput(withChangedGeneratedCode(), "Titles\n"), "The comments the commit adds or changes"), undefined);
});

test("@spec s-nyh9yk22ba6g77q gives the reviewer, for each rule whose implementation needs no change according to the commit's message, the rule's wording before the commit and after it", async () => {
  const root = codeProject();
  const names = ["open", "states"];
  editSpec(root, (d) => names.forEach((name) => (nodeIn(d, name).text = `What ${name} requires, said again.`)));
  const trailers = names.map((name) => `Implementation-Needs-No-Change: ${sid(name)}\n`).join("");
  const section = sectionOf(await reviewInput(root, `Reword\n\n${trailers}`), "The rules whose implementation, as the message states, needs no change")!;
  for (const name of names) {
    const [, before, after] = section.split(`\n## ${sid(name)}\n`)[1]!.split(/^### Its wording (?:before|after) the commit$/m);
    assert.ok(before!.includes(`What ${name} requires.`) && !before!.includes("said again"), before);
    assert.ok(after!.includes(`What ${name} requires, said again.`), after);
  }
});

test("@spec s-nyh9yk22ba6g77q gives the reviewer, for a node of the technical appendix that the commit approves, the wording of the rule that it implements, of each rule with a link to or from that rule, and of each rule in the same top-level section", async () => {
  const root = codeProject();
  editSpec(root, (d) => {
    d.nodes.push(node("billing", { kind: "section", text: "Billing.", children: [
      node("bill", { text: `Bills what §${sid("open")} opens.`, refs: [{ type: "cites", to: sid("open") }] }),
      node("fee"),
      node("other"),
    ] }));
    Object.assign(nodeIn(d, "open"), { text: `Opening costs §${sid("fee")}.`, refs: [{ type: "cites", to: sid("fee") }] });
  });
  commitAll(root);
  withAppendix(root);
  const section = sectionOf(await reviewInput(root, "Opening\n"), "The nodes of the technical appendix that the commit approves")!;
  const [own, bearing] = section.split("## The wordings of the rules of the base specification that bear on these nodes");
  assert.ok(own!.includes("How opening is built."), section);
  assert.deepEqual([...bearing!.matchAll(/^### .*\((s-\S+)\)$/gm)].map(([, rule]) => rule).sort(), ["open", "draft", "states", "bill", "fee"].map(sid).sort());
});

test("@spec s-st6td4mua9uqt9z refuses an edit of sheriff.config.json that changes the specification's approval status, the strict flag or the chosen extensions, naming the list and the command sheriff settings", async () => {
  const root = codeProject();
  const path = join(root, "sheriff.config.json");
  const settings = JSON.parse(readFileSync(path, "utf8"));
  for (const [key, entry] of [["approvalStatus", { status: "approved", by: OWNER }], ["strict", { on: true, by: OWNER }], ["extensions", { name: "views", chosen: true, by: OWNER }]] as const) {
    const changed = { ...settings, [key]: [...(settings[key] ?? []), entry] };
    const refused = await guard(root, { tool_name: "Write", tool_input: { file_path: path, content: JSON.stringify(changed, null, 2) + "\n" } });
    assert.match(refused ?? "", new RegExp(`${key}.*sheriff settings`), key);
  }
  const globs = { ...settings, code: [...settings.code, "lib/**"] };
  assert.equal(await guard(root, { tool_name: "Write", tool_input: { file_path: path, content: JSON.stringify(globs, null, 2) + "\n" } }), null);
});

test("@spec s-st6td4mua9uqt9z refuses an edit that changes a file bound as a whole to a rule whose SpecTag no test carries, and names the rule by its sid and its location", async () => {
  const root = codeProject();
  const refused = await guard(root, { tool_name: "Write", tool_input: { file_path: join(root, "src", "run.sh"), content: `# @spec ${sid("states")}\necho running\n` } });
  assert.match(refused ?? "", new RegExp(`no test carries the SpecTag of ${sid("states")} \\(contracts/1\\.3\\)`));
});

test("@spec s-st6td4mua9uqt9z names the file and the location of a node that an edit would leave approved with a wording that no approval records", async () => {
  const root = codeProject();
  const path = join(root, "specs", "contracts", "c.json");
  const refused = await guard(root, edit(path, "What open requires.", "What open requires, reworded."));
  assert.match(refused ?? "", new RegExp(`specs/contracts/c\\.json: ${sid("open")} \\([^)]+\\) would stand approved`));
});

test("@spec s-st6td4mua9uqt9z refuses every edit while the installed SpecSheriff plugin lacks an extension of the guidelines that the project has chosen, and names the extension and the version of the SpecSheriff tools in the plugin", async () => {
  const root = codeProject();
  const version = JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "package.json"), "utf8")).version as string;
  const settings = JSON.parse(readFileSync(join(root, "sheriff.config.json"), "utf8"));
  put(root, "sheriff.config.json", JSON.stringify({ ...settings, extensions: [{ name: "audit", chosen: true, by: OWNER }] }, null, 2) + "\n");
  const refused = await guard(root, { tool_name: "Write", tool_input: { file_path: join(root, "notes.md"), content: "Notes.\n" } });
  assert.ok(refused?.includes('"audit"') && refused.includes(version), refused ?? "nothing refused");
});

test("@spec s-st6td4mua9uqt9z lets the editing tool refuse an Edit or a MultiEdit that cannot be applied, such as one whose text to replace is not in the file", async () => {
  const root = codeProject();
  // The function drafted is bound to a rule whose SpecTag no test carries, so an edit to that function that applies is refused.
  put(root, "src/draft.ts", `/** @spec ${sid("draft")} */\nexport function drafted() {\n  return 1;\n}\n`);
  const path = join(root, "src", "draft.ts");
  assert.match((await guard(root, edit(path, "return 1;", "return 2;"))) ?? "", new RegExp(`no test carries the SpecTag of ${sid("draft")}`));
  assert.equal(await guard(root, edit(path, "return 3;", "return 2;")), null);
  assert.equal(await guard(root, { tool_name: "MultiEdit", tool_input: { file_path: path, edits: [{ old_string: "return 1;", new_string: "return 2;" }, { old_string: "return 3;", new_string: "return 4;" }] } }), null);
});

/** An edit whose input holds the field `exact`, made with `Edit` where there is one replacement and with `MultiEdit` otherwise. */
const exactEdit = (file_path: string, edits: Edit[], exact: unknown = true): HookInput =>
  edits.length === 1 ? { tool_name: "Edit", tool_input: { file_path, ...edits[0]!, exact: exact as boolean } } : { tool_name: "MultiEdit", tool_input: { file_path, edits, exact: exact as boolean } };

test("@spec s-st6td4mua9uqt9z where the field exact is true, sheriff hook before-edit itself refuses an edit where the file is missing, where a text to replace is empty, is not in the file or is in the file more than once while the edit does not replace every occurrence, or where two of the replacements overlap. It lets the tool refuse the same edit where the field is missing or false", async () => {
  const root = codeProject();
  put(root, "notes.txt", "one two\none three\naaa\n");
  const path = join(root, "notes.txt");
  const pair = (old_string: string, new_string = "x", replace_all?: boolean): Edit => ({ old_string, new_string, ...(replace_all === undefined ? {} : { replace_all }) });
  for (const [edits, why, at = path] of [
    [[pair("two")], /cannot apply the edit to missing\.txt: no such file/, join(root, "missing.txt")],
    [[pair("")], /cannot apply the edit to notes\.txt: a text to replace is empty/],
    [[pair("two"), pair("", "x", true)], /a text to replace is empty/],
    [[pair("  two  ")], /the file does not contain the text to replace " {2}two {2}"/],
    [[pair("two"), pair("four", "x", true)], /the file does not contain the text to replace "four"/],
    [[pair("one")], /the file contains the text to replace "one" more than once/],
    [[pair("one", "x", false)], /more than once/],
    [[pair("aa")], /more than once/],
    [[pair("one two"), pair("two")], /two of the replacements overlap/],
    [[pair("two"), pair("two")], /two of the replacements overlap/],
    [[pair("one", "x", true), pair("one three")], /two of the replacements overlap/],
  ] as Array<[Edit[], RegExp, string?]>) {
    assert.match((await guard(root, exactEdit(at, edits))) ?? "", why, JSON.stringify(edits));
  }
  assert.equal(await guard(root, exactEdit(path, [pair("four")], false)), null);
  assert.equal(await guard(root, edit(path, "four", "x")), null);
  assert.equal(await guard(root, exactEdit(path, [pair("two")])), null);
  assert.equal(await guard(root, exactEdit(join(mkdtempSync(join(tmpdir(), "sheriff-elsewhere-")), "missing.txt"), [pair("four")])), null, "a file outside the repository");
});

test("@spec s-st6td4mua9uqt9z where the field exact is true, sheriff hook before-edit looks for each text to replace in the file as it is before the edit, regardless of whether a line ends with LF or CRLF, and judges the file with all the replacements made at the same time", () => {
  const root = codeProject();
  const left = (text: string, ...edits: Edit[]) => {
    put(root, "notes.txt", text);
    const { tool_name, tool_input } = exactEdit(join(root, "notes.txt"), edits);
    return editedFile(root, (path) => fromRoot(root, path), tool_name!, tool_input!)[0]!.after;
  };
  const pair = (old_string: string, new_string: string, replace_all = false): Edit => ({ old_string, new_string, replace_all });
  assert.equal(left("A B", pair("A", "B"), pair("B", "C")), "B C");
  assert.equal(left("A B", pair("B", "$&"), pair("A", "B")), "B $&");
  assert.equal(left("A B A", pair("A", "B", true), pair("B", "A")), "B A B");
  assert.equal(left("AB", pair("A", ""), pair("B", "A")), "A");
  assert.equal(left("aaaa", pair("aa", "b", true)), "bb");
  for (const eol of ["\n", "\r\n"]) {
    for (const given of ["\n", "\r\n"]) {
      const text = ["one", "two", "three", ""].join(eol);
      assert.equal(left(text, pair(`one${given}two`, `1${given}2`)), ["1", "2", "three", ""].join(eol), JSON.stringify([eol, given]));
      assert.equal(left(text, pair(`one${given}`, ""), pair(`three${given}`, `3${given}`)), ["two", "3", ""].join(eol), JSON.stringify([eol, given]));
    }
  }
});

test("@spec s-st6td4mua9uqt9z refuses an edit of sheriff.config.json that changes an entry in one of the lists approvalStatus, strict or extensions without adding or removing any entry", async () => {
  const root = codeProject();
  const path = join(root, "sheriff.config.json");
  const settings = JSON.parse(readFileSync(path, "utf8"));
  const lists = { approvalStatus: [{ status: "approved", by: OWNER }], strict: [{ on: true, by: OWNER }], extensions: [{ name: "views", chosen: true, by: OWNER }] };
  put(root, "sheriff.config.json", JSON.stringify({ ...settings, ...lists }, null, 2) + "\n");
  const changes = [["approvalStatus", { status: "draft", by: OWNER }], ["approvalStatus", { status: "approved", by: "other@example.com" }], ["strict", { on: false, by: OWNER }], ["extensions", { name: "views", chosen: false, by: OWNER }]] as const;
  for (const [key, entry] of changes) {
    const content = JSON.stringify({ ...settings, ...lists, [key]: [entry] }, null, 2) + "\n";
    const refused = await guard(root, { tool_name: "Write", tool_input: { file_path: path, content } });
    assert.match(refused ?? "", new RegExp(`${key}.*sheriff settings`), JSON.stringify(entry));
  }
});

test("@spec s-st6td4mua9uqt9z refuses in an approved specification every edit that it refuses in a draft specification", async () => {
  const root = codeProject();
  approveSpecification(root);
  const spec = join(root, "specs", "contracts", "c.json");
  const settings = JSON.parse(readFileSync(join(root, "sheriff.config.json"), "utf8"));
  const refusals: Array<[object, RegExp]> = [
    [edit(spec, "What open requires.", "What open requires, reworded."), /would stand approved/],
    [{ tool_name: "Write", tool_input: { file_path: join(root, "src", "run.sh"), content: `# @spec ${sid("states")}\necho running\n` } }, /no test carries the SpecTag/],
    [edit(spec, `"by": "${OWNER}"`, `"by": "other@example.com"`), /approval.*sheriff approve.*sheriff request-approval/],
    [{ tool_name: "Write", tool_input: { file_path: join(root, "specs", "_approvals.jsonl"), content: "forged\n" } }, /specs\/_approvals\.jsonl: .*sheriff approve/],
    [{ tool_name: "Write", tool_input: { file_path: join(root, "sheriff.config.json"), content: JSON.stringify({ ...settings, strict: [{ on: true, by: OWNER }] }, null, 2) + "\n" } }, /strict.*sheriff settings/],
  ];
  for (const [input, reason] of refusals) assert.match((await guard(root, input)) ?? "", reason);
});

test("@spec s-st6td4mua9uqt9z leaves out a node whose approval status is derived from other nodes, such as a section", async () => {
  const root = codeProject();
  const path = join(root, "specs", "contracts", "c.json");
  const write = (change: (data: any) => void) => {
    const data = JSON.parse(readFileSync(path, "utf8"));
    change(data);
    return guard(root, { tool_name: "Write", tool_input: { file_path: path, content: JSON.stringify(data, null, 2) + "\n" } });
  };
  assert.equal(JSON.parse(readFileSync(path, "utf8")).nodes[0].status, "draft");
  // A section left approved with no approval of its own is let through; a rule left so is refused.
  assert.equal(await write((data) => (data.nodes[0].status = "approved")), null);
  assert.match((await write((data) => (nodeIn(data, "draft").status = "approved"))) ?? "", new RegExp(`${sid("draft")} \\([^)]+\\) would stand approved`));
});

test("@spec s-st6td4mua9uqt9z judges a node in a cell of a TableRule", async () => {
  const root = codeProject();
  const path = join(root, "specs", "contracts", "t.json");
  put(root, "specs/contracts/t.json", JSON.stringify(file("contracts", "t", node("checks", { kind: "section", text: "Checks.", children: [table("checks table", [["row check", "refused"]])] })), null, 2) + "\n");
  reindex(root);
  const text = readFileSync(path, "utf8");
  const cell = text.indexOf(`"sid": "${sid("row check")}"`);
  const status = text.indexOf('"status": "draft"', cell);
  const approved = text.slice(0, status) + '"status": "approved"' + text.slice(status + '"status": "draft"'.length);
  const refused = await guard(root, { tool_name: "Write", tool_input: { file_path: path, content: approved } });
  assert.match(refused ?? "", new RegExp(`specs/contracts/t\\.json: ${sid("row check")} \\([^)]+\\) would stand approved`));
});

test("@spec s-st6td4mua9uqt9z lets through an edit after which a file of the specification would not be valid JSON, since the checks that run after the edit judge that file", async () => {
  const root = codeProject();
  const path = join(root, "specs", "contracts", "c.json");
  // The same change, made as valid JSON, is refused, since it leaves an approved rule's wording without an approval.
  assert.match((await guard(root, edit(path, "What open requires.", "What open requires, reworded."))) ?? "", /would stand approved/);
  assert.equal(await guard(root, edit(path, "What open requires.", 'What open "requires, reworded.')), null);
});

test("@spec s-st6td4mua9uqt9z treats each of the lists approvalStatus, strict and extensions as empty where sheriff.config.json is missing or is not valid JSON", async () => {
  const root = codeProject();
  const path = join(root, "sheriff.config.json");
  const settings = JSON.parse(readFileSync(path, "utf8"));
  const entries: Record<string, unknown[]> = { approvalStatus: [{ status: "approved", by: OWNER }], strict: [{ on: true, by: OWNER }], extensions: [{ name: "views", chosen: true, by: OWNER }] };
  const deleted = { tool_name: "apply_patch", tool_input: { command: "*** Begin Patch\n*** Delete File: sheriff.config.json\n*** End Patch" }, cwd: root };
  for (const [key, entry] of Object.entries(entries)) {
    const holding = JSON.stringify({ ...settings, [key]: entry }, null, 2) + "\n";
    const refusal = new RegExp(`${key}.*sheriff settings`);
    const write = { tool_name: "Write", tool_input: { file_path: path, content: holding } };
    // After an edit that leaves sheriff.config.json not valid JSON, or that deletes it, the list is empty, so the edit removes its entry.
    put(root, "sheriff.config.json", holding);
    assert.match((await guard(root, { tool_name: "Write", tool_input: { file_path: path, content: "{ not json" } })) ?? "", refusal, key);
    assert.match((await guard(root, deleted)) ?? "", refusal, key);
    // Before an edit to a sheriff.config.json that is not valid JSON or is missing, the list is empty, so an edit that writes an entry into it adds the entry.
    put(root, "sheriff.config.json", "{ not json");
    assert.match((await guard(root, write)) ?? "", refusal, `${key}, not valid JSON before the edit`);
    rmSync(path);
    assert.match((await guard(root, write)) ?? "", refusal, `${key}, missing before the edit`);
  }
});

test("@spec s-st6td4mua9uqt9z refuses an edit that adds a node with the status approved while no approval of its wording is in force", async () => {
  const root = codeProject();
  const path = join(root, "specs", "contracts", "c.json");
  const added = (status: string) => {
    const data = JSON.parse(readFileSync(path, "utf8"));
    data.nodes[0].children.push({ sid: "s-" + "x".repeat(15), kind: "TextRule", title: "added", status, text: "What the added rule requires.", refs: [] });
    return { tool_name: "Write", tool_input: { file_path: path, content: JSON.stringify(data, null, 2) + "\n" } };
  };
  assert.equal(await guard(root, added("draft")), null);
  assert.match((await guard(root, added("approved"))) ?? "", /specs\/contracts\/c\.json: s-x{15} \([^)]+\) would stand approved/);
});
