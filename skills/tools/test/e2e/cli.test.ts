import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { REPO } from "../repo.ts";

const CLI = fileURLToPath(new URL("../../src/cli.ts", import.meta.url));
const sheriff = (...args: string[]) => spawnSync(process.execPath, [CLI, ...args], { cwd: REPO, encoding: "utf8" });
const version = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")).version;

test("@spec s-f5rz6b7dhxejjts sheriff --version prints the version of the SpecSheriff tools", () => {
  const run = sheriff("--version");
  assert.equal(run.status, 0);
  assert.equal(run.stdout.trim(), version);
});

test("@spec s-f5rz6b7dhxejjts sheriff with no command lists the commands", () => {
  const run = sheriff();
  assert.equal(run.status, 0);
  assert.match(run.stdout, /Usage: sheriff <command>/);
});

test("@spec s-f5rz6b7dhxejjts sheriff with no command lists sheriff doctor, which runs the checks of the repository's setup and, with --read, has the reader of instruction files for agents read those files", () => {
  const run = sheriff();
  assert.match(run.stdout, /^ {2}doctor \[--agent claude\|codex\|antigravity\|opencode\|pi\|gemini\|qwen\] \[--read \| --snapshot\]$/m);
  assert.match(run.stdout, /run the checks of the repository's setup; --read has the reader of/);
});

test("@spec s-f5rz6b7dhxejjts sheriff with no command lists sheriff hook, which checks an agent's edit before it is made and an agent's shell command before it runs, writes what is generated from the nodes and runs the checks after an agent's edit or shell command, and answers the agent's harness", () => {
  const run = sheriff();
  assert.match(run.stdout, /^ {2}hook <kind> --agent <name> {2}judge the edit \(before-edit\) or the shell command \(before-command\)/m);
  assert.match(run.stdout, /or write what is generated from the nodes and run the checks\n +after an edit or a shell command \(after-edit\), and answer the harness of the agent named\n +claude, codex, copilot, cursor, grok, antigravity, opencode, pi, gemini\n +or qwen$/m);
});

test("@spec s-8ms6e658up8p6gs sheriff doctor, run in a repository whose root contains no sheriff.config.json, says that sheriff init has not set the repository up, and exits with code 1", () => {
  const dir = mkdtempSync(join(tmpdir(), "sheriff-doctor-"));
  const run = spawnSync(process.execPath, [CLI, "doctor"], { cwd: dir, encoding: "utf8" });
  assert.equal(run.status, 1);
  assert.equal(run.stdout, "sheriff doctor: sheriff init has not set this repository up: its root contains no sheriff.config.json.\n");
});

test("@spec s-f5rz6b7dhxejjts sheriff with no command lists sheriff install, which puts a copy of the SpecSheriff tools from the npm package on the machine", () => {
  const run = spawnSync(process.execPath, [CLI], { encoding: "utf8" });
  assert.match(run.stdout, /^ {2}install +put a copy of the SpecSheriff tools from the npm package on the machine/m);
});

test("@spec s-f5rz6b7dhxejjts given an unknown word in place of a command, sheriff reports the word as unknown, prints the list of its commands and exits with code 2", () => {
  const run = sheriff("nonsense");
  assert.equal(run.status, 2);
  assert.match(run.stderr, /unknown command: nonsense/);
  assert.ok(run.stderr.includes(sheriff().stdout), "the list of the commands follows the report");
});

/** The commands that sheriff accepts, as the list of its commands names them. */
const COMMANDS = [
  "validate", "binding", "citations", "hook", "commit-message", "review", "refusals", "init", "remove", "install", "doctor", "approve", "request-approval",
  "reindex", "types", "json", "todos", "guide", "settings", "untagged", "show", "markdown", "map", "view", "mcp",
];

test("@spec s-f5rz6b7dhxejjts sheriff with no command lists each command that it accepts", () => {
  const usage = sheriff().stdout;
  for (const command of COMMANDS) assert.match(usage, new RegExp(`^ {2}${command}(?= |$)`, "m"), command);
});

test("@spec s-f5rz6b7dhxejjts sheriff accepts each command in the list of its commands, and reports none of them as unknown", () => {
  const dir = mkdtempSync(join(tmpdir(), "sheriff-commands-"));
  for (const command of COMMANDS) {
    // An empty directory holds no specification, so each command ends at once, most of them with an error of their own.
    const run = spawnSync(process.execPath, [CLI, command], { cwd: dir, encoding: "utf8", input: "", timeout: 60_000 });
    assert.notEqual(run.status, null, `${command} ended`);
    assert.doesNotMatch(run.stderr, /unknown command/, command);
  }
});

test("@spec s-9hc55sfxyaxudej run by something other than a command of the npm package, sheriff install changes nothing, says so and exits with code 2", () => {
  const home = mkdtempSync(join(tmpdir(), "sheriff-install-home-"));
  const env = { ...process.env, HOME: home, USERPROFILE: home, GIT_CONFIG_GLOBAL: join(home, "gitconfig") };
  const run = spawnSync(process.execPath, [CLI, "install"], { cwd: home, encoding: "utf8", env });
  assert.equal(run.status, 2, run.stdout + run.stderr);
  assert.match(run.stderr, /sheriff install has changed nothing: only the npm package specsheriff can run it/);
  assert.deepEqual(readdirSync(home), []);
});

test("@spec s-gp5r2hrv4bdjpyu sheriff hook reads the hook's input from its standard input, and stops with an error, exiting with code 1, where it is given an option other than --agent", () => {
  const root = mkdtempSync(join(tmpdir(), "sheriff-hook-"));
  spawnSync("git", ["init", "-q"], { cwd: root });
  writeFileSync(join(root, "sheriff.config.json"), '{ "code": [], "tests": [] }\n');
  const hook = (args: string[], input: string) => spawnSync(process.execPath, [CLI, "hook", ...args], { cwd: root, encoding: "utf8", input });
  const forged = JSON.stringify({ tool_name: "Write", tool_input: { file_path: join(root, "specs", "_approvals.jsonl"), content: "forged\n" } });
  const refused = hook(["before-edit", "--agent", "claude"], forged);
  assert.equal(refused.status, 0, refused.stderr);
  const { permissionDecision, permissionDecisionReason } = JSON.parse(refused.stdout).hookSpecificOutput;
  assert.equal(permissionDecision, "deny");
  assert.match(permissionDecisionReason, /specs\/_approvals\.jsonl/);
  // Antigravity runs a hook outside the project, and only the input names the project.
  const elsewhere = mkdtempSync(join(tmpdir(), "sheriff-hook-elsewhere-"));
  const input = JSON.stringify({ cwd: root, toolCall: { name: "write_file", args: { Path: join(root, "specs", "_approvals.jsonl"), Content: "forged\n" } } });
  const denied = spawnSync(process.execPath, [CLI, "hook", "before-edit", "--agent", "antigravity"], { cwd: elsewhere, encoding: "utf8", input });
  assert.equal(denied.status, 0, denied.stderr);
  assert.equal(JSON.parse(denied.stdout).decision, "deny");
  assert.match(JSON.parse(denied.stdout).reason, /specs\/_approvals\.jsonl/);
  const wrong = hook(["before-edit", "--harness", "claude"], forged);
  assert.equal(wrong.status, 1, wrong.stdout + wrong.stderr);
  assert.match(wrong.stderr, /--agent claude, .*--agent grok, --agent antigravity, --agent opencode, --agent pi, --agent gemini or --agent qwen/);
});
