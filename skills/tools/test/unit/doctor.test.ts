import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { doctor, type DoctorOptions } from "../../src/doctor.ts";
import type { Agent } from "../../src/agents.ts";
import { init } from "../../src/init.ts";
import { readSnapshot, snapshotPath } from "../../src/instruction-snapshot.ts";
import type { Runner } from "../../src/review.ts";
import { git, put } from "../code-project.ts";
import { gitConfig } from "../repo.ts";

/** The environment of an isolated machine on which the git hooks find the SpecSheriff tools in the default data directory of the plugin for Claude Code. */
function equipped(): NodeJS.ProcessEnv {
  const dir = mkdtempSync(join(tmpdir(), "sheriff-machine-"));
  const tools = join(dir, "plugins", "data", "specsheriff-specsheriff-marketplace");
  mkdirSync(tools, { recursive: true });
  writeFileSync(join(tools, "release"), "1.0.0 a test release\n");
  writeFileSync(join(tools, "package.json"), JSON.stringify({ engines: { node: ">=18.0.0" } }));
  return { ...process.env, GIT_CONFIG_GLOBAL: gitConfig(), CLAUDE_CODE_PLUGIN_CACHE_DIR: join(dir, "plugins"), CLAUDE_CONFIG_DIR: join(dir, "claude"), CODEX_HOME: join(dir, "codex") };
}

/** A repository that sheriff init has set up for the agent, with everything committed. */
function setUp(agent: Agent = "claude"): string {
  const root = mkdtempSync(join(tmpdir(), "sheriff-doctor-"));
  git(root, "init", "-q");
  git(root, "config", "user.email", "owner@example.org");
  git(root, "config", "user.name", "Owner");
  init(root, agent);
  git(root, "add", "-A");
  git(root, "commit", "-qm", "set up");
  return root;
}

/** Runs sheriff doctor with the given arguments on a machine that `equipped` sets up, as if run from a plugin whose file `agent` names the given agent, and collects what it prints. */
function run(root: string, args: string[], options: Partial<DoctorOptions> = {}): { code: number; out: string; err: string } {
  let out = "";
  let err = "";
  const code = doctor(root, args, { out: (t) => (out += t), err: (t) => (err += t), agent: "claude", setup: { env: equipped() }, ...options });
  return { code, out, err };
}

/** A runner whose answer contains no items. */
const quiet: Runner = () => ({ status: "ok", out: JSON.stringify({ items: [] }) });

test("@spec s-8ms6e658up8p6gs sheriff doctor prints the result of each check of the repository's setup to its standard output, and exits with code 0 where every check passes", () => {
  const result = run(setUp(), []);
  assert.equal(result.code, 0, result.out + result.err);
  const lines = result.out.trim().split("\n");
  assert.ok(lines.length >= 9);
  assert.ok(lines.every((l) => l.startsWith("passed: ")), result.out);
  assert.equal(result.err, "");
});

test("@spec s-8ms6e658up8p6gs for each check that fails, sheriff doctor prints the faults that the SpecSheriff tools report, and exits with code 1", () => {
  const root = setUp();
  rmSync(join(root, ".githooks", "commit-msg"));
  const result = run(root, []);
  assert.equal(result.code, 1);
  assert.match(result.out, /^failed: the git hooks that sheriff init writes are in \.githooks\/, as this release writes them$/m);
  assert.match(result.out, /^ {2}- the git hook \.githooks\/commit-msg, which sheriff init writes, is missing\. Running sheriff init again writes it\.$/m);
});

test("@spec s-8ms6e658up8p6gs sheriff doctor runs the checks for the agent named by the option --agent, or else for the agent named in the agent file, or else for claude", () => {
  const root = setUp("claude");
  const codexFault = /\.codex\/hooks\.json/;
  assert.match(run(root, ["--agent", "codex"]).out, codexFault);
  assert.match(run(root, [], { agent: "codex" }).out, codexFault);
  assert.doesNotMatch(run(root, [], { agent: null }).out, codexFault);
  assert.doesNotMatch(run(root, ["--agent", "claude"], { agent: "codex" }).out, codexFault);
  const antigravity = run(root, ["--agent", "antigravity"]);
  assert.equal(antigravity.code, 1);
  assert.deepEqual(antigravity.out.match(/^ {2}- .*$/gm), ["  - AGENTS.md lacks SpecSheriff's block of instructions. Running sheriff init --agent antigravity again writes it."]);
  assert.equal(run(setUp("antigravity"), ["--agent", "antigravity"], { agent: "codex" }).code, 0);
  for (const [agent, fault] of [["opencode", /\.opencode\/plugins\/specsheriff\.js/], ["pi", /\.pi\/extensions\/specsheriff\.js/], ["gemini", /\.gemini\/specsheriff\.mjs/], ["qwen", /\.qwen\/specsheriff\.mjs/]] as const) {
    assert.match(run(root, ["--agent", agent]).out, fault);
    assert.equal(run(setUp(agent), ["--agent", agent], { agent: "codex" }).code, 0, agent);
  }
});

test("@spec s-8ms6e658up8p6gs where the repository's root contains no sheriff.config.json, sheriff doctor only says that sheriff init has not set the repository up, and exits with code 1", () => {
  const root = setUp();
  rmSync(join(root, "sheriff.config.json"));
  for (const args of [[], ["--read"], ["--snapshot"]]) {
    const result = run(root, args, { run: quiet });
    assert.equal(result.code, 1, args.join(" "));
    assert.equal(result.out + result.err, "sheriff doctor: sheriff init has not set this repository up: its root contains no sheriff.config.json.\n");
  }
  assert.ok(!existsSync(snapshotPath(root)), "no check ran, so no snapshot was written");
});

test("@spec s-8ms6e658up8p6gs sheriff doctor refuses any other agent or option, and --read together with --snapshot: it names the agents and the options that it accepts, and exits with code 2", () => {
  const root = setUp();
  for (const args of [["--agent", "cline"], ["--agent"], ["--verbose"], ["--read", "--snapshot"], ["extra"]]) {
    const result = run(root, args, { run: quiet });
    assert.equal(result.code, 2, args.join(" "));
    assert.equal(result.out, "");
    assert.match(result.err, /--agent claude, --agent codex, --agent antigravity, --agent opencode, --agent pi, --agent gemini, --agent qwen, --read and --snapshot/);
    assert.match(result.err, /not both --read and --snapshot/);
  }
  assert.ok(!existsSync(snapshotPath(root)), "a refused command runs no check");
});

test("@spec s-8ms6e658up8p6gs with --snapshot, sheriff doctor writes the snapshot of the instruction files from the files as they are now, and then runs the checks", () => {
  const root = setUp();
  run(root, []);
  put(root, "CLAUDE.md", `# Added\n\n${readFileSync(join(root, "CLAUDE.md"), "utf8")}`);
  assert.match(run(root, []).out, /^failed: the instruction files for agents are unchanged/m);
  const result = run(root, ["--snapshot"]);
  assert.equal(result.code, 0, result.out);
  assert.match(result.out, /^passed: the instruction files for agents are unchanged/m);
  const snapshot = readSnapshot(root)!;
  assert.equal(snapshot.byDoctor, true);
  assert.match(snapshot.files["CLAUDE.md"]!, /^# Added/);
});

test("@spec s-8ms6e658up8p6gs with --read, sheriff doctor prints the results of the checks to its standard error, and the answer of the reader of instruction files for agents as JSON to its standard output", () => {
  const root = setUp();
  put(root, "AGENTS.md", "Never delete a record.\n");
  const answer = { items: [{ file: "AGENTS.md", first: 1, last: 1, category: "rule", section: null, newSectionPart: "orders", newSectionTitle: "Records", rule: null, breaks: null }] };
  let given = "";
  const result = run(root, ["--read"], { run: (input) => ((given = input), { status: "ok", out: JSON.stringify(answer) }) });
  assert.equal(result.code, 0, result.err);
  assert.deepEqual(JSON.parse(result.out), answer);
  assert.match(result.err, /^passed: /m);
  assert.match(given, /^\+1: Never delete a record\.$/m);
});

test("@spec s-8ms6e658up8p6gs with --read, where no line counts as added or changed, sheriff doctor says so and runs no reader", () => {
  const root = setUp();
  run(root, ["--snapshot"]);
  let ran = false;
  const result = run(root, ["--read"], { run: () => ((ran = true), { status: "ok", out: JSON.stringify({ items: [] }) }) });
  assert.equal(ran, false);
  assert.equal(result.code, 0);
  assert.equal(result.out, "");
  assert.match(result.err, /no line of the instruction files for agents has been added or changed/);
});

test("@spec s-8ms6e658up8p6gs with --read, where the reader of instruction files for agents cannot be run or gives no answer that sheriff doctor can read, sheriff doctor says why and exits with code 1", () => {
  const root = setUp();
  put(root, "AGENTS.md", "Run the tests before each commit.\n");
  const missing = run(root, ["--read"], { run: () => ({ status: "missing", detail: "the claude CLI is not installed" }) });
  assert.equal(missing.code, 1);
  assert.equal(missing.out, "");
  assert.match(missing.err, /sheriff doctor: the reader of instruction files for agents cannot be run: the claude CLI is not installed/);
  const unreadable = run(root, ["--read"], { run: () => ({ status: "ok", out: "no JSON" }) });
  assert.equal(unreadable.code, 1);
  assert.match(unreadable.err, /cannot be read/);
});

test("@spec s-8ms6e658up8p6gs with --read, sheriff doctor still exits with code 1 where a check of the repository's setup fails", () => {
  const root = setUp();
  rmSync(join(root, ".githooks", "pre-push"));
  put(root, "AGENTS.md", "Run the tests before each commit.\n");
  const result = run(root, ["--read"], { run: quiet });
  assert.equal(result.code, 1);
  assert.match(result.err, /\.githooks\/pre-push/);
  assert.deepEqual(JSON.parse(result.out), { items: [] });
});
