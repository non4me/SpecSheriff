// Commits in a project that uses the plugin for Claude Code: the git hooks, the commit reviewer and the guide's recipe for CI.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { keepRealConfig } from "./harness/profile.mjs";
import { git, run } from "./harness/agent.mjs";
import { withAntigravityCli } from "./harness/antigravity.mjs";
import { startRegistry } from "./harness/npm-programs.mjs";
import { ROOT } from "./harness/release.mjs";
import { projectWithRule, reviews, sheriff, startSession, withStandIns } from "./harness/setup.mjs";

keepRealConfig();

const SETTINGS = { code: ["src/**"], tests: ["test/**"], testCommand: "node --test" };
const PASS = { verdict: "pass", findings: [] };

/** The script that the plugin's guide gives in its section "Running the checks in CI". */
function ciRecipe() {
  const guide = readFileSync(join(ROOT, "skills", "claude-code", "README.md"), "utf8");
  const section = guide.slice(guide.indexOf("## Running the checks in CI"));
  return section.split("```sh")[1].split("```")[0];
}

/** A project with one approved rule and with its code in `src` and its tests in `test`, in which a Claude Code session has been started. */
async function project(profile, github, tags = [], settings = {}) {
  const made = await projectWithRule(profile, github, { settings: { ...SETTINGS, ...settings }, tags });
  await startSession(profile, made.dir);
  return made;
}

/**
 * Writes a function and its test, both bound to the project's rule, runs `sheriff reindex`, as the agent's after-edit hook
 * does, and stages every change. `tag` is the comment that carries the function's SpecTag, and `body` is the function's body.
 */
async function writeCode(profile, dir, sid, { tag = `/** @spec ${sid} */\n`, body = "  records.push(record);\n" } = {}) {
  mkdirSync(join(dir, "src"), { recursive: true });
  mkdirSync(join(dir, "test"), { recursive: true });
  const check = `test("@spec ${sid} keeps each record that a user sends", () => {\n  const records = [];\n  keep(records, { id: 1 });\n  assert.deepEqual(records, [{ id: 1 }]);\n});\n`;
  writeFileSync(join(dir, "test", "records.test.js"), `import { test } from "node:test";\nimport assert from "node:assert/strict";\nimport { keep } from "../src/records.js";\n\n${check}`);
  writeFileSync(join(dir, "src", "records.js"), `${tag}export function keep(records, record) {\n${body}}\n`);
  const reindexed = await sheriff(profile, dir, "reindex");
  assert.equal(reindexed.status, 0, reindexed.stdout + reindexed.stderr);
  await git(profile, dir, "add", "-A");
}

const head = async (profile, dir) => (await git(profile, dir, "rev-parse", "HEAD")).stdout.trim();
const naming = (sid) => `Records: keep each record that a user sends\n\nImplements ${sid}.`;

test("the git hooks refuse a commit of a function that carries no SpecTag, and name the function", async () => {
  await withStandIns({ agent: [], reviewer: [] }, async (profile, github, model) => {
    const { dir, sid } = await project(profile, github);
    const before = await head(profile, dir);
    await writeCode(profile, dir, sid, { tag: "" });
    const r = await git(profile, dir, "commit", "-q", "-m", naming(sid));
    assert.notEqual(r.status, 0);
    assert.match(r.stdout + r.stderr, /src\/records\.js:\d+: keep carries no SpecTag that binds it/);
    assert.equal(await head(profile, dir), before);
    assert.equal(reviews(model), 0);
  });
});

test("the git hooks refuse a commit whose message does not name the approved rule to which the changed code is bound", async () => {
  await withStandIns({ agent: [], reviewer: [] }, async (profile, github, model) => {
    const { dir, sid } = await project(profile, github);
    const before = await head(profile, dir);
    await writeCode(profile, dir, sid);
    const r = await git(profile, dir, "commit", "-q", "-m", "Records: keep each record that a user sends");
    assert.notEqual(r.status, 0);
    assert.match(r.stdout + r.stderr, new RegExp(`the commit adds or changes code bound to ${sid}.*the message does not name it`));
    assert.equal(await head(profile, dir), before);
    assert.equal(reviews(model), 0);
  });
});

test("a commit whose message names the rule goes through once the reviewer's verdict is pass", async () => {
  await withStandIns({ agent: [], reviewer: [PASS] }, async (profile, github, model) => {
    const { dir, sid } = await project(profile, github);
    const before = await head(profile, dir);
    await writeCode(profile, dir, sid);
    const r = await git(profile, dir, "commit", "-q", "-m", naming(sid));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.notEqual(await head(profile, dir), before);
    assert.equal(reviews(model), 1);
  });
});

test("the reviewer's verdict refuse stops the commit, and the git hooks show the reviewer's finding", async () => {
  const problem = "keep also prints the record, which no rule states";
  const scenario = { agent: [], reviewer: [] };
  await withStandIns(scenario, async (profile, github, model) => {
    const { dir, sid } = await project(profile, github);
    scenario.reviewer.push({ verdict: "refuse", findings: [{ nodes: [sid], problem, judgement: "code", file: "src/records.js", line: 4 }] });
    const before = await head(profile, dir);
    await writeCode(profile, dir, sid, { body: "  console.log(record);\n  records.push(record);\n" });
    const r = await git(profile, dir, "commit", "-q", "-m", naming(sid));
    assert.notEqual(r.status, 0);
    assert.match(r.stdout + r.stderr, new RegExp(problem));
    assert.equal(await head(profile, dir), before);
    assert.equal(reviews(model), 1);
  });
});

test("where sheriff.config.json names the runner agy, Antigravity CLI runs the commit reviewer: its verdict refuse stops the commit, with the reviewer's finding shown, and its verdict pass lets the commit through", async () => {
  const problem = "keep also prints the record, which no rule states";
  const scenario = { agent: [], reviewer: [] };
  await withStandIns(scenario, async (profile, github, model) => {
    const { dir, sid } = await project(profile, github, [], { review: { runner: "agy" } });
    scenario.reviewer.push({ verdict: "refuse", findings: [{ nodes: [sid], problem, judgement: "code", file: "src/records.js", line: 4 }] }, PASS);
    const env = withAntigravityCli(profile, model);
    const commit = () => run("git", ["commit", "-q", "-m", naming(sid)], { cwd: dir, env, timeout: 120000 });
    /** The requests that Antigravity CLI sent to the stand-in for the model to get the reviewer's verdict, as JSON text. */
    const asked = () => model.requests.filter((r) => /generateContent$/i.test(r.path) && r.body.tools?.length).map((r) => JSON.stringify(r.body));
    const before = await head(profile, dir);
    await writeCode(profile, dir, sid, { body: "  console.log(record);\n  records.push(record);\n" });
    const refused = await commit();
    assert.notEqual(refused.status, 0);
    assert.match(refused.stdout + refused.stderr, new RegExp(problem));
    assert.equal(await head(profile, dir), before);
    assert.equal(asked().length, 1);
    assert.match(asked()[0], /console\.log\(record\)/, "the reviewer is given the changed code");
    await writeCode(profile, dir, sid);
    const passed = await commit();
    assert.equal(passed.status, 0, passed.stdout + passed.stderr);
    assert.notEqual(await head(profile, dir), before);
    assert.equal(asked().length, 2);
  });
});

test("the guide's recipe for CI accepts a branch whose commits passed the git hooks, and refuses a branch with a commit made with --no-verify", async (t) => {
  const script = ciRecipe();
  await withStandIns({ agent: [], reviewer: [PASS, PASS] }, async (profile, github, model) => {
    const { dir, sid } = await project(profile, github);
    const registry = await startRegistry(profile);
    t.after(registry.close);
    mkdirSync(join(github.folder, "team"), { recursive: true });
    await git(profile, join(github.folder, "team"), "init", "-q", "--bare", "project.git");
    await git(profile, dir, "remote", "add", "origin", "https://github.com/team/project");
    assert.equal((await git(profile, dir, "push", "-q", "origin", "main")).status, 0);

    await git(profile, dir, "checkout", "-q", "-b", "feature");
    await writeCode(profile, dir, sid);
    const committed = await git(profile, dir, "commit", "-q", "-m", naming(sid));
    assert.equal(committed.status, 0, committed.stdout + committed.stderr);
    await git(profile, dir, "checkout", "-q", "-b", "skipped", "main");
    await writeCode(profile, dir, sid, { tag: "" });
    await git(profile, dir, "commit", "-q", "--no-verify", "-m", naming(sid));
    assert.equal((await git(profile, dir, "push", "-q", "origin", "feature", "skipped")).status, 0);

    /** Runs the guide's script for CI as a CI job does, in a fresh clone of the branch `branch`, stopping at the first command that fails. */
    const job = async (branch) => {
      const checkout = join(profile.dir, `ci-${branch}`);
      const temp = join(profile.dir, `runner-${branch}`);
      mkdirSync(temp);
      await git(profile, profile.dir, "clone", "-q", "--branch", branch, "https://github.com/team/project", checkout);
      return run("sh", ["-e", "-c", script], { cwd: checkout, env: { ...profile.env, RUNNER_TEMP: temp } });
    };
    const accepted = await job("feature");
    assert.equal(accepted.status, 0, accepted.stdout + accepted.stderr);
    const refused = await job("skipped");
    assert.notEqual(refused.status, 0);
    assert.match(refused.stdout + refused.stderr, /src\/records\.js:\d+: keep carries no SpecTag that binds it/);
    assert.equal(reviews(model), 2);
  });
});
