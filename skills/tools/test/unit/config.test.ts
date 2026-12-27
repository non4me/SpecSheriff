import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig, ownerSettings, readsAs, strictDefault } from "../../src/config.ts";
import { writeLists } from "../../src/reindex.ts";
import { loadSpecification } from "../../src/spec-files.ts";
import { codeProject, put } from "../code-project.ts";
import { sid } from "../fixture.ts";
import { pathWithRunners } from "../plugin.ts";
import { REPO } from "../repo.ts";

function withConfig(text: string): string {
  const root = mkdtempSync(join(tmpdir(), "sheriff-"));
  writeFileSync(join(root, "sheriff.config.json"), text);
  return root;
}

test("@spec s-tjsv2wv4j2cuapa reads the glob patterns for the system's code and for its tests, and gives every other project-wide setting its default when sheriff.config.json contains nothing else", () => {
  const { review: _, ...config } = loadConfig(withConfig('{ "code": ["src/**/*.ts"], "tests": ["test/**/*.test.ts"] }'));
  assert.deepEqual(config, {
    code: ["src/**/*.ts"], tests: ["test/**/*.test.ts"], testCommand: null,
    checks: [], generators: [], approvalStatus: [], strict: [], extensions: [], viewerAutostart: false, instructionFiles: [],
  });
});

test("@spec s-d3nkw9b6mn98vuw reads the entries of the approval status, of the strict flag and of the choice of each extension, and gives each setting the value of the last entry that sets it", () => {
  const a = "a@example.com";
  const b = "b@example.com";
  const config = loadConfig(withConfig(JSON.stringify({
    code: [], tests: [],
    approvalStatus: [{ status: "approved", by: a }, { status: "draft", by: b }],
    strict: [{ on: false, by: a }, { on: true, by: a }],
    extensions: [{ name: "domains", chosen: true, by: a }, { name: "views", chosen: true, by: a }, { name: "domains", chosen: false, by: b }],
  })));
  assert.deepEqual(config.approvalStatus, [{ status: "approved", by: a }, { status: "draft", by: b }]);
  assert.deepEqual(ownerSettings(config, false), { approved: false, strict: true, extensions: new Set(["views"]) });
  const approved = { ...config, approvalStatus: [...config.approvalStatus, { status: "approved" as const, by: a }] };
  assert.equal(ownerSettings(approved, false).approved, true);
});

test("@spec s-d3nkw9b6mn98vuw treats the specification as a draft where no entry sets its approval status, and gives the strict flag the default value that the schema of sheriff.config.json specifies where no entry sets the flag", () => {
  const root = withConfig('{ "code": [], "tests": [] }');
  const config = loadConfig(root);
  assert.deepEqual(ownerSettings(config, true), { approved: false, strict: true, extensions: new Set() });
  assert.deepEqual(ownerSettings(config, false), { approved: false, strict: false, extensions: new Set() });
  assert.equal(strictDefault(root), false);
});

test("@spec s-d3nkw9b6mn98vuw refuses an entry that holds a key other than those of its list, or a value its list does not allow", () => {
  const settings = (key: string, entry: unknown) => withConfig(JSON.stringify({ code: [], tests: [], [key]: [entry] }));
  assert.throws(() => loadConfig(settings("approvalStatus", { status: "approved", by: "a@example.com", at: "today" })), /approvalStatus\[0\]\.at/);
  assert.throws(() => loadConfig(settings("approvalStatus", { status: "live", by: "a@example.com" })), /approvalStatus\[0\]\.status/);
  assert.throws(() => loadConfig(settings("strict", { on: "yes", by: "a@example.com" })), /strict\[0\]\.on/);
  assert.throws(() => loadConfig(settings("extensions", { name: "domains", chosen: true })), /extensions\[0\]\.by/);
  assert.throws(() => loadConfig(withConfig('{ "code": [], "tests": [], "extensions": {} }')), /extensions must be a list/);
});

test("@spec s-b6qdtghnyha3fhk reads the command that runs the tests of the system's code", () => {
  assert.equal(loadConfig(withConfig('{ "code": [], "tests": [], "testCommand": "npm test" }')).testCommand, "npm test");
});

test("@spec s-xr5xxa9cxf2mq5u reads the reviewer's runner and the time limit of its runs from the project's settings, and reads no model or effort from them", () => {
  assert.equal(loadConfig(withConfig('{ "code": [], "tests": [], "review": { "runner": "codex" } }')).review.runner, "codex");
  assert.equal(loadConfig(withConfig('{ "code": [], "tests": [], "review": { "minutes": 7 } }')).review.minutes, 7);
  assert.throws(() => loadConfig(withConfig('{ "code": [], "tests": [], "review": { "runner": "other" } }')), /runner/);
  for (const key of ["model", "effort"]) assert.throws(() => loadConfig(withConfig(`{ "code": [], "tests": [], "review": { "${key}": "high" } }`)), new RegExp(`review\\.${key}`));
  assert.throws(() => loadConfig(withConfig('{ "code": [], "tests": [], "review": { "colour": 1 } }')), /colour/);
});

test("@spec s-wgedv32rdaqca9k reads the time limit of a review from review.minutes in the project's settings, twenty minutes unless set", () => {
  assert.equal(loadConfig(withConfig('{ "code": [], "tests": [], "review": { "runner": "codex", "minutes": 5 } }')).review.minutes, 5);
  assert.equal(loadConfig(withConfig('{ "code": [], "tests": [], "review": { "runner": "codex" } }')).review.minutes, 20);
});

test("@spec s-zefk589ykh37b8u refuses a model or an effort in the project's settings, naming the key of the user's git configuration that holds it", () => {
  for (const [review, key] of [
    ['{ "model": "opus" }', "specsheriff.review.claudeModel"],
    ['{ "fallbackModel": "sonnet" }', "specsheriff.review.claudeFallbackModel"],
    ['{ "claude": { "model": "opus" } }', "specsheriff.review.claudeModel"],
    ['{ "codex": { "model": "gpt-6" } }', "specsheriff.review.codexModel"],
  ] as const) {
    assert.throws(() => loadConfig(withConfig(`{ "code": [], "tests": [], "review": ${review} }`)), new RegExp(key.replaceAll(".", "\\.")));
  }
});

test("@spec s-xr5xxa9cxf2mq5u accepts each of the runners claude, codex, agy, gemini and qwen as review.runner, whatever is installed", (t: TestContext) => {
  const path = process.env.PATH;
  t.after(() => (process.env.PATH = path));
  const runners = ["claude", "codex", "agy", "gemini", "qwen"] as const;
  for (const installed of [[], runners]) {
    process.env.PATH = path;
    process.env.PATH = pathWithRunners(...installed);
    for (const runner of runners) {
      const root = withConfig(JSON.stringify({ code: [], tests: [], review: { runner } }));
      for (const agent of ["claude", "codex", null]) assert.equal(loadConfig(root, agent).review.runner, runner, `${runner}, ${agent}`);
    }
  }
});

test("@spec s-xr5xxa9cxf2mq5u unless the project's settings name a runner, the runner is the first of the following whose CLI is on the search path: the runner that the file named agent specifies, claude, codex, agy, gemini and qwen. Where none is, it is the runner that this file specifies, or claude if there is no such file", (t: TestContext) => {
  const path = process.env.PATH;
  t.after(() => (process.env.PATH = path));
  const root = withConfig('{ "code": [], "tests": [] }');
  // The installed CLIs, and the runner of the tools of the plugin for Claude Code, of the plugin for Codex CLI and of tools without the file agent.
  const cases = [
    [["claude", "codex", "agy", "gemini", "qwen"], "claude", "codex", "claude"],
    [["codex", "agy"], "codex", "codex", "codex"],
    [["claude", "agy"], "claude", "claude", "claude"],
    [["agy", "gemini", "qwen"], "agy", "agy", "agy"],
    [["gemini", "qwen"], "gemini", "gemini", "gemini"],
    [["qwen"], "qwen", "qwen", "qwen"],
    [[], "claude", "codex", "claude"],
  ] as const;
  for (const [installed, ...runners] of cases) {
    process.env.PATH = path;
    process.env.PATH = pathWithRunners(...installed);
    assert.deepEqual(["claude", "codex", null].map((agent) => loadConfig(root, agent).review.runner), runners, `installed: ${installed.join(", ")}`);
  }
});

test("@spec s-zefk589ykh37b8u accepts the setting writesSpecSheriffGuidelines that an earlier release wrote, and ignores it", () => {
  const config = loadConfig(withConfig('{ "code": [], "tests": [], "writesSpecSheriffGuidelines": true }'));
  assert.ok(!("writesSpecSheriffGuidelines" in config));
});

test("@spec s-zefk589ykh37b8u reads the code for tags, the tests for sids, and a file neither names for neither", () => {
  const config = { code: ["src/**/*.ts"], tests: ["src/**/*.test.ts", "test/**"] };
  assert.equal(readsAs(config, "src/a/b.ts"), "code");
  assert.equal(readsAs(config, "src/a/b.test.ts"), "tests");
  assert.equal(readsAs(config, "test/x.py"), "tests");
  assert.equal(readsAs(config, "tools/build.ts"), null);
  assert.equal(readsAs(config, "sheriff.config.json"), null);
});

test("@spec s-zefk589ykh37b8u reads this repository's settings, whose tests are the tools' own", () => {
  const config = loadConfig(REPO);
  assert.equal(readsAs(config, "skills/tools/test/unit/config.test.ts"), "tests");
  assert.equal(readsAs(config, "skills/tools/src/config.ts"), null);
});

test("@spec s-zefk589ykh37b8u refuses settings that are missing, not JSON, or hold a key nobody declared", () => {
  assert.throws(() => loadConfig(mkdtempSync(join(tmpdir(), "sheriff-"))), /sheriff\.config\.json/);
  assert.throws(() => loadConfig(withConfig("{ nope")), /sheriff\.config\.json/);
  assert.throws(() => loadConfig(withConfig('{ "code": [], "tests": [], "other": 1 }')), /other/);
  assert.throws(() => loadConfig(withConfig('{ "code": "src", "tests": [] }')), /code/);
});

test("@spec s-zefk589ykh37b8u reads each of the project's own checks and generators: the rule listing it, its name there, its command and the globs of its code and tests", () => {
  const tool = { rule: "s-" + "a".repeat(15), name: "no internal names", command: "node tools/scan.mjs", code: ["tools/scan.mjs"], tests: ["tools/scan.test.mjs"] };
  const config = loadConfig(withConfig(JSON.stringify({ code: [], tests: [], checks: [tool], generators: [{ ...tool, name: "routes" }] })));
  assert.deepEqual(config.checks, [tool]);
  assert.deepEqual(config.generators, [{ ...tool, name: "routes" }]);
  assert.throws(() => loadConfig(withConfig(JSON.stringify({ code: [], tests: [], checks: [{ ...tool, command: undefined }] }))), /checks.*command/);
});

test("@spec s-tjsv2wv4j2cuapa reads the key viewerAutostart as false where the key is absent, and refuses a value that is neither true nor false", () => {
  assert.equal(loadConfig(withConfig(JSON.stringify({ code: [], tests: [] }))).viewerAutostart, false);
  assert.equal(loadConfig(withConfig(JSON.stringify({ code: [], tests: [], viewerAutostart: true }))).viewerAutostart, true);
  assert.throws(() => loadConfig(withConfig(JSON.stringify({ code: [], tests: [], viewerAutostart: "yes" }))), /viewerAutostart/);
});

test("@spec s-tjsv2wv4j2cuapa reads the key instructionFiles as an empty list where the key is absent, and refuses a value that is not a list of glob patterns", () => {
  assert.deepEqual(loadConfig(withConfig(JSON.stringify({ code: [], tests: [] }))).instructionFiles, []);
  assert.deepEqual(loadConfig(withConfig(JSON.stringify({ code: [], tests: [], instructionFiles: ["docs/agents/*.md"] }))).instructionFiles, ["docs/agents/*.md"]);
  assert.throws(() => loadConfig(withConfig(JSON.stringify({ code: [], tests: [], instructionFiles: "AGENTS.md" }))), /instructionFiles/);
  assert.throws(() => loadConfig(withConfig(JSON.stringify({ code: [], tests: [], instructionFiles: [1] }))), /instructionFiles/);
});

test("@spec s-tjsv2wv4j2cuapa reads each project-wide setting that sheriff.config.json defines: the approval status, the strict flag, the extensions, the test command and the reviewer's settings", () => {
  const by = "a@example.com";
  const settings = {
    code: ["src/**"], tests: ["test/**"], testCommand: "npm test", review: { runner: "codex", minutes: 7 },
    approvalStatus: [{ status: "approved", by }], strict: [{ on: true, by }], extensions: [{ name: "views", chosen: true, by }],
    viewerAutostart: true, instructionFiles: ["docs/agents/*.md"],
  };
  assert.deepEqual(loadConfig(withConfig(JSON.stringify(settings)), null), { ...settings, checks: [], generators: [] });
});

test("@spec s-tjsv2wv4j2cuapa reads, for each of the project's own checks and generators, the rule that lists it, its name in that rule, its command and the globs of its code and tests", () => {
  const check = { rule: "s-" + "b".repeat(15), name: "no secrets", command: "node tools/secrets.mjs", code: ["tools/secrets.mjs"], tests: ["tools/secrets.test.mjs"] };
  const generator = { ...check, name: "routes", command: "node tools/routes.mjs" };
  const config = loadConfig(withConfig(JSON.stringify({ code: [], tests: [], checks: [check], generators: [generator] })));
  assert.deepEqual(config.checks, [check]);
  assert.deepEqual(config.generators, [generator]);
});

test("@spec s-tjsv2wv4j2cuapa refuses a sheriff.config.json file that is not valid JSON or does not conform to its schema", () => {
  assert.throws(() => loadConfig(withConfig("{ nope")), /sheriff\.config\.json/);
  assert.throws(() => loadConfig(withConfig('{ "code": [], "tests": [], "colour": 1 }')), /colour/);
  assert.throws(() => loadConfig(withConfig('{ "code": [], "tests": "test/**" }')), /tests/);
  assert.throws(() => loadConfig(withConfig('{ "code": [], "tests": [], "testCommand": 1 }')), /testCommand/);
});

test("@spec s-tjsv2wv4j2cuapa treats a file as a test if it matches a pattern for tests, even if it also matches a pattern for code, as code if it matches only a pattern for code, and as neither if it matches no pattern", () => {
  const config = { code: ["src/**"], tests: ["src/**/*.spec.ts", "test/**"] };
  assert.equal(readsAs(config, "src/a.spec.ts"), "tests");
  assert.equal(readsAs(config, "test/a.ts"), "tests");
  assert.equal(readsAs(config, "src/a.ts"), "code");
  assert.equal(readsAs(config, "docs/a.ts"), null);
});

test("@spec s-tjsv2wv4j2cuapa reads SpecTags only from the files that match a pattern for code or for tests, and from the bindings file", async () => {
  const root = codeProject();
  put(root, "test/states.test.ts", `test("@spec ${sid("states")} lists the states", () => {});\n`);
  put(root, "tools/build.ts", `/** @spec ${sid("states")} */\nexport const build = 1;\n`);
  put(root, "tools/build.test.ts", `test("@spec ${sid("states")} builds", () => {});\n`);
  put(root, "src/texts.json", `{ "greeting": "hello" }\n`);
  put(root, "sheriff.bindings.json", JSON.stringify({ "src/texts.json": [`@spec ${sid("states")}`] }));
  await writeLists(root);
  const meta = loadSpecification(root).nodes.get(sid("states"))!.node.meta as { code: Array<{ file: string }>; tests: string[] };
  assert.deepEqual(meta.code.map((c) => c.file), ["src/states.ts", "src/texts.json"]);
  assert.deepEqual(meta.tests, [`test/states.test.ts::@spec ${sid("states")} lists the states`]);
});
