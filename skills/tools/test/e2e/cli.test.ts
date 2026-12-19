import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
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
  assert.match(run.stdout, /^ {2}doctor \[--agent claude\|codex\] \[--read \| --snapshot\]$/m);
  assert.match(run.stdout, /run the checks of the repository's setup; --read has the reader of/);
});

test("@spec s-8ms6e658up8p6gs sheriff doctor, run in a repository whose root contains no sheriff.config.json, says that sheriff init has not set the repository up, and exits with code 1", () => {
  const dir = mkdtempSync(join(tmpdir(), "sheriff-doctor-"));
  const run = spawnSync(process.execPath, [CLI, "doctor"], { cwd: dir, encoding: "utf8" });
  assert.equal(run.status, 1);
  assert.equal(run.stdout, "sheriff doctor: sheriff init has not set this repository up: its root contains no sheriff.config.json.\n");
});

test("@spec s-f5rz6b7dhxejjts given an unknown word in place of a command, sheriff reports the word as unknown, prints the list of its commands and exits with code 2", () => {
  const run = sheriff("nonsense");
  assert.equal(run.status, 2);
  assert.match(run.stderr, /unknown command: nonsense/);
  assert.ok(run.stderr.includes(sheriff().stdout), "the list of the commands follows the report");
});

/** The commands that sheriff accepts, as the list of its commands names them. */
const COMMANDS = [
  "validate", "binding", "citations", "guard", "commit-message", "review", "init", "remove", "doctor", "approve", "request-approval",
  "reindex", "types", "json", "todos", "guide", "settings", "untagged", "show", "markdown", "map", "view",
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
