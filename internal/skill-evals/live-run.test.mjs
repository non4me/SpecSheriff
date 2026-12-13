// Tests tier 3 of the skill tests, the live run (live-run.mjs). Each test runs it in a temporary git repository that
// contains a skill, the SpecSheriff guidelines and the test cases. A fake tier3.py stands in for the real one: it writes
// the report that the live run reads, so no test runs SkillEvaluator or calls a model.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { liveRun, startLiveRun } from "./live-run.mjs";

const KEYS = { SKILLEVAL_ANTHROPIC_API_KEY: "sk-ant-test", SKILLEVAL_CLAUDE_OAUTH_TOKEN: "oauth-test", SKILLEVAL_NVIDIA_API_KEY: "nvapi-test" };

function git(dir, ...args) {
  const r = spawnSync("git", args, { cwd: dir, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
}
function write(path, content) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, typeof content === "string" ? content : JSON.stringify(content));
}

/** A repository in which a skill, the SpecSheriff guidelines and the test cases are committed, with a cache folder and a fake tier3.py. */
function setup(t, { driverFails = false, driverEnded = null } = {}) {
  const base = mkdtempSync(join(tmpdir(), "live-run-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const root = join(base, "repo");
  mkdirSync(root);
  git(root, "init", "-q", "-b", "main");
  git(root, "config", "user.email", "live-run@example.com");
  git(root, "config", "user.name", "Live run");
  git(root, "config", "core.hooksPath", join(root, ".git", "no-hooks"));
  write(join(root, "skills/claude-code/skills/spec/SKILL.md"), "---\nname: spec\n---\n");
  write(join(root, "specs/_guidelines/spec.json"), { nodes: [] });
  write(join(root, "internal/skill-evals/cases.json"), { evals: [{ id: "set1-a" }] });
  write(join(root, "docs/README.md"), "The docs.\n");
  commit(root, "The first commit");
  const driverRuns = [];
  const driver = (args, { env }) => {
    driverRuns.push({ args, env });
    if (driverFails) return { status: 1, stdout: "", stderr: "Docker is not running" };
    if (driverEnded) return { ...driverEnded, stdout: "[00:29:20] still running: agent:claude-code\n", stderr: "" };
    write(args[args.indexOf("--report") + 1], { cases: [{ id: "set1-a", with: [1, 1, 0.5], without: [0, 0.5, 0] }] });
    return { status: 0, stdout: "", stderr: "" };
  };
  const cacheDir = join(base, "cache");
  const run = () => liveRun({ root, env: KEYS, driver, cacheDir, log: () => {} });
  return { root, run, driverRuns, cacheDir };
}
const commit = (root, message) => { git(root, "add", "-A"); git(root, "commit", "-qm", message); };

test("runs tier3.py with the agent on the subscription and the judge on the API, and no other key", async (t) => {
  const { run, driverRuns } = setup(t);
  const { summary } = run();
  assert.equal(driverRuns.length, 1);
  const { env } = driverRuns[0];
  assert.equal(env.CLAUDE_CODE_OAUTH_TOKEN, "oauth-test");
  assert.equal(env.CLAUDE_FORCE_OAUTH, "1");
  assert.equal(env.ANTHROPIC_API_KEY, "sk-ant-test");
  assert.equal(env.NVIDIA_API_KEY, undefined);
  assert.match(summary, /set1-a: 0\.83 with the plugin, 0\.17 without it/);
});

test("reuses the report made for the same skills, guidelines and test cases, even after other files have changed", async (t) => {
  const { root, run, driverRuns } = setup(t);
  const first = run().report;
  write(join(root, "docs/README.md"), "The docs, longer.\n");
  commit(root, "Docs: a paragraph added");
  assert.equal(run().report, first);
  assert.equal(driverRuns.length, 1);
});

test("makes a new report when the skills, the guidelines or the test cases change", async (t) => {
  const { root, run, driverRuns } = setup(t);
  const reports = new Set([run().report]);
  for (const path of ["skills/claude-code/skills/spec/SKILL.md", "specs/_guidelines/spec.json", "internal/skill-evals/cases.json"]) {
    write(join(root, path), `changed ${path}\n`);
    commit(root, `${path} changed`);
    reports.add(run().report);
  }
  assert.equal(reports.size, 4);
  assert.equal(driverRuns.length, 4);
});

test("shows each case's scores beside those of the most recent other report", async (t) => {
  const { run, cacheDir } = setup(t);
  const older = join(cacheDir, "older", "report.json");
  write(older, { cases: [{ id: "set1-a", with: [0, 0, 0], without: [0, 0, 0] }] });
  utimesSync(older, new Date("2026-12-01T10:00:00Z"), new Date("2026-12-01T10:00:00Z"));
  write(join(cacheDir, "newer", "report.json"), { cases: [{ id: "set1-a", with: [0.5, 0.5, 0.5], without: [0, 0, 0] }] });
  const { summary } = run();
  assert.match(summary, /set1-a: 0\.83 with the plugin, 0\.17 without it; 0\.50 and 0\.00 in the previous report/);
  assert.ok(summary.includes(join(cacheDir, "newer", "report.json")));
});

test("refuses to run while the skills, the guidelines or the test cases differ from their versions at HEAD", async (t) => {
  const { root, run, driverRuns } = setup(t);
  write(join(root, "skills/claude-code/skills/spec/SKILL.md"), "---\nname: spec\n---\nAn uncommitted line.\n");
  assert.throws(run, /differ from them.*SKILL\.md/s);
  assert.equal(driverRuns.length, 0);
});

test("fails where tier3.py produces no report, with tier3.py's output", async (t) => {
  const { run } = setup(t, { driverFails: true });
  assert.throws(run, /no report.*Docker is not running/s);
});

test("fails where tier3.py is ended before it writes its report, naming the status or the signal with which it ended", async (t) => {
  // 3221225786 is 0xC000013A, the exit status of a program on Windows that ended because its console window was closed.
  assert.throws(setup(t, { driverEnded: { status: 3221225786, signal: null } }).run, /no report.*status 3221225786.*still running/s);
  assert.throws(setup(t, { driverEnded: { status: null, signal: "SIGTERM" } }).run, /no report.*signal SIGTERM.*still running/s);
});

test("the release starts the live run in the background where no report exists for the contents, and names where its report will be", async (t) => {
  const { root, cacheDir } = setup(t);
  const started = [];
  const message = startLiveRun({ root, cacheDir, start: (log) => started.push(log) });
  assert.equal(started.length, 1);
  const report = message.match(/report will be in (\S+?report\.json)/)?.[1];
  assert.ok(report, message);
  assert.equal(dirname(started[0]), dirname(report));
  assert.ok(existsSync(dirname(report)));
});

test("the release starts no live run where a report exists for the contents, and names that report", async (t) => {
  const { root, run, cacheDir } = setup(t);
  const { report } = run();
  const started = [];
  const message = startLiveRun({ root, cacheDir, start: (log) => started.push(log) });
  assert.equal(started.length, 0);
  assert.ok(message.includes(report), message);
});
