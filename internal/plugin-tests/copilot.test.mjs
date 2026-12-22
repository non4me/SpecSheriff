// The tests of the plugin for Claude Code in GitHub Copilot CLI, which runs that plugin's hooks itself. The plugin is
// installed with the commands of its guide, and Copilot CLI is given the installed plugin's folder.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { keepRealConfig } from "./harness/profile.mjs";
import { git } from "./harness/agent.mjs";
import { pluginRoot } from "./harness/install.mjs";
import { copilot, firstRequest, SHELL_TOOL, toolOutputs } from "./harness/copilot.mjs";
import { must, projectWithRule, withStandIns } from "./harness/setup.mjs";

keepRealConfig();

const setting = async (profile, key) => (await git(profile, profile.dir, "config", "--global", "--get", key)).stdout.trim();

test("in Copilot CLI, the plugin's hooks refuse an edit that would leave a changed rule approved and a command that approves a node, tell the agent why, and hand the agent what the checks find after an edit", async () => {
  const scenario = { agent: [] };
  await withStandIns(scenario, async (profile, github, model) => {
    const { dir, file, sid } = await projectWithRule(profile, github);
    const before = readFileSync(file, "utf8");
    // The sid that names no node is assembled from parts. The SpecSheriff tools would reject this test file if its text
    // contained such a sid.
    const missing = "s-" + "z".repeat(15);
    const { schemaVersion } = JSON.parse(before);
    // The file's name comes after records.json, so that the new section does not change the locations of the nodes there.
    const draft = join(dir, "specs", "base", "times.json");
    const node = { kind: "TextRule", title: "A record is dated", status: "draft", text: `Each record has a date, as §${missing} says.`, reason: "A user sorts the records by date.", refs: [] };
    scenario.agent.push(
      { tool: "edit", input: { path: file, old_str: "keeps each record that a user sends", new_str: "keeps each record that a user or an operator sends" } },
      { tool: SHELL_TOOL, input: { command: `npx sheriff approve ${sid}`, description: "approve the rule" } },
      { tool: "create", input: { path: draft, file_text: JSON.stringify({ schemaVersion, scope: "base", section: "times", nodes: [{ kind: "section", title: "Dates", text: "When a record was sent.", refs: [], children: [node] }] }, null, 2) + "\n" } },
    );
    const r = await copilot(profile, model, dir, pluginRoot(profile));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const [edited, approved, created] = toolOutputs(model);
    assert.match(edited, new RegExp(`sheriff hook before-edit: specs/base/records\\.json: ${sid} .*would stand approved`));
    assert.equal(readFileSync(file, "utf8"), before);
    // Without a terminal, Copilot CLI cannot ask the user to confirm the command, so it denies the command.
    assert.match(approved, /This command records the approval of a node with sheriff approve/);
    assert.ok(existsSync(draft), created);
    assert.match(toolOutputs(model).join("\n"), new RegExp(`cites ${missing} but holds no link to it`));
  });
});

test("when a session starts in Copilot CLI, the agent is told what the plugin's hook reports, the plugin records Copilot's data directory without changing that of Claude Code, and the git hooks run the SpecSheriff tools in it", async () => {
  const scenario = { agent: [{ text: "Done." }] };
  await withStandIns(scenario, async (profile, github, model) => {
    const { dir } = await projectWithRule(profile, github, { settings: { code: ["src/**"], tests: ["test/**"] } });
    const elsewhere = join(profile.dir, "claude-data").replaceAll("\\", "/");
    await must(git(profile, dir, "config", "--global", "specsheriff.claudePluginData", elsewhere), "git config");
    const r = await copilot(profile, model, dir, pluginRoot(profile));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(firstRequest(model), /These settings of its runner claude are not confirmed on this machine/);
    assert.equal(await setting(profile, "specsheriff.claudePluginData"), elsewhere);
    const data = await setting(profile, "specsheriff.copilotPluginData");
    assert.ok(existsSync(join(data, "dist", "cli.js")), `no SpecSheriff tools in ${data}`);
    // Neither Claude Code's data directory nor Codex's cache holds any tools here, so only Copilot's copy can refuse the commit.
    mkdirSync(join(dir, "src"));
    writeFileSync(join(dir, "src", "records.js"), "export function keep(records, record) {\n  records.push(record);\n}\n");
    await must(git(profile, dir, "add", "-A"), "git add");
    const commit = await git(profile, dir, "commit", "-q", "-m", "Records: keep each record");
    assert.notEqual(commit.status, 0);
    assert.match(commit.stdout + commit.stderr, /src\/records\.js:\d+: keep carries no SpecTag that binds it/);
  });
});
