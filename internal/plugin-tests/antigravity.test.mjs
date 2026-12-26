// The tests of the plugin for Claude Code in Antigravity CLI, the command-line agent `agy`, which runs the hooks that the plugin
// declares to it. The plugin is installed with the command given in its guide.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { keepRealConfig } from "./harness/profile.mjs";
import { git } from "./harness/agent.mjs";
import { antigravity, installInAntigravity, lastTexts, toolOutputs } from "./harness/antigravity.mjs";
import { must, projectWithRule, withStandIns } from "./harness/setup.mjs";

keepRealConfig();

const setting = async (profile, key) => (await git(profile, profile.dir, "config", "--global", "--get", key)).stdout.trim();
const shell = (command) => ({ tool: "run_command", input: { CommandLine: command, WaitMsBeforeAsync: 10000, toolSummary: "run a command" } });

test("in Antigravity, the plugin's hooks refuse an edit that would leave a changed rule approved and tell the agent why, hand the agent what the checks find after an edit, and refuse a command that approves a node in a session that runs commands without asking the user", async () => {
  const scenario = { agent: [] };
  await withStandIns(scenario, async (profile, github, model) => {
    const { dir, file, sid } = await projectWithRule(profile, github);
    await installInAntigravity(profile);
    const before = readFileSync(file, "utf8");
    // The sid that names no node is assembled from parts. The SpecSheriff tools would reject this test file if its text
    // contained such a sid.
    const missing = "s-" + "z".repeat(15);
    const { schemaVersion } = JSON.parse(before);
    // The file's name comes after records.json, so that the new section does not change the locations of the nodes there.
    const draft = join(dir, "specs", "base", "times.json");
    const node = { kind: "TextRule", title: "A record is dated", status: "draft", text: `Each record has a date, as §${missing} says.`, reason: "A user sorts the records by date.", refs: [] };
    scenario.agent.push(
      { tool: "edit_file", input: { Path: file, Target: "keeps each record that a user sends", Replacement: "keeps each record that a user or an operator sends" } },
      { tool: "write_file", input: { Path: draft, Content: JSON.stringify({ schemaVersion, scope: "base", section: "times", nodes: [{ kind: "section", title: "Dates", text: "When a record was sent.", refs: [], children: [node] }] }, null, 2) + "\n" } },
      shell(`npx sheriff approve ${sid}`),
    );
    const r = await antigravity(profile, model, dir);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const [edited, created, approved] = toolOutputs(model);
    assert.match(edited, new RegExp(`sheriff hook before-edit: specs/base/records\\.json: ${sid} .*would stand approved`));
    assert.equal(readFileSync(file, "utf8"), before);
    assert.ok(existsSync(draft), created);
    assert.match(created, new RegExp(`cites ${missing} but holds no link to it`));
    assert.match(approved, /denied by pre-tool hook: This command records the approval of a node[^]*Ask the user to run it themselves/);
  });
});

test("when a session starts in Antigravity, the plugin records the path of the data directory that Antigravity gives it and leaves the recorded path of Claude Code's data directory unchanged, the agent is told what the plugin's hook reports, and the git hooks run the SpecSheriff tools that the plugin's data directory in Antigravity holds", async () => {
  const scenario = { agent: [] };
  await withStandIns(scenario, async (profile, github, model) => {
    const { dir } = await projectWithRule(profile, github, { settings: { code: ["src/**"], tests: ["test/**"] } });
    await installInAntigravity(profile);
    const elsewhere = join(profile.dir, "claude-data").replaceAll("\\", "/");
    await must(git(profile, dir, "config", "--global", "specsheriff.claudePluginData", elsewhere), "git config");
    scenario.agent.push(shell("echo hello"));
    const r = await antigravity(profile, model, dir);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    // The project is set up for Claude Code. sheriff init writes SpecSheriff's block of instructions into CLAUDE.md, which Antigravity does not read.
    const told = lastTexts(model);
    assert.match(told, /AGENTS\.md[^]*Running sheriff init --agent antigravity again/);
    assert.equal(told.split("These settings of its runner claude are not confirmed on this machine").length, 2, `the agent is told once:\n${told}`);
    assert.match(toolOutputs(model)[0], /hello/);
    assert.equal(await setting(profile, "specsheriff.claudePluginData"), elsewhere);
    const data = await setting(profile, "specsheriff.antigravityPluginData");
    assert.ok(existsSync(join(data, "dist", "cli.js")), `no SpecSheriff tools in ${data}`);
    // Neither Claude Code's data directory nor Codex's cache holds any tools here, so only the copy made in Antigravity can refuse the commit.
    mkdirSync(join(dir, "src"));
    writeFileSync(join(dir, "src", "records.js"), "export function keep(records, record) {\n  records.push(record);\n}\n");
    await must(git(profile, dir, "add", "-A"), "git add");
    const commit = await git(profile, dir, "commit", "-q", "-m", "Records: keep each record");
    assert.notEqual(commit.status, 0);
    assert.match(commit.stdout + commit.stderr, /src\/records\.js:\d+: keep carries no SpecTag that binds it/);
  });
});
