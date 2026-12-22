// The tests of the plugin for Claude Code in Grok Build, the command-line agent `grok`, which runs the hooks that the plugin
// declares to it. The plugin is installed with the command given in its guide.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { keepRealConfig } from "./harness/profile.mjs";
import { git } from "./harness/agent.mjs";
import { grok, installInGrok, lastMessages, toolOutputs, waitForSessionStart } from "./harness/grok.mjs";
import { must, projectWithRule, withStandIns } from "./harness/setup.mjs";

keepRealConfig();

const setting = async (profile, key) => (await git(profile, profile.dir, "config", "--global", "--get", key)).stdout.trim();

test("in Grok Build, the plugin's hooks refuse an edit that would leave a changed rule approved and tell the agent why, hand the agent what the checks find after an edit, and have the user confirm a command that approves a node", async () => {
  const scenario = { agent: [] };
  await withStandIns(scenario, async (profile, github, model) => {
    const { dir, file, sid } = await projectWithRule(profile, github);
    await installInGrok(profile, model);
    const before = readFileSync(file, "utf8");
    // The sid that names no node is assembled from parts. The SpecSheriff tools would reject this test file if its text
    // contained such a sid.
    const missing = "s-" + "z".repeat(15);
    const { schemaVersion } = JSON.parse(before);
    // The file's name comes after records.json, so that the new section does not change the locations of the nodes there.
    const draft = join(dir, "specs", "base", "times.json");
    const node = { kind: "TextRule", title: "A record is dated", status: "draft", text: `Each record has a date, as §${missing} says.`, reason: "A user sorts the records by date.", refs: [] };
    scenario.agent.push(
      { tool: "StrReplace", input: { path: file, old_string: "keeps each record that a user sends", new_string: "keeps each record that a user or an operator sends" } },
      { tool: "Write", input: { path: draft, contents: JSON.stringify({ schemaVersion, scope: "base", section: "times", nodes: [{ kind: "section", title: "Dates", text: "When a record was sent.", refs: [], children: [node] }] }, null, 2) + "\n" } },
      // Without a terminal, Grok Build cannot ask the user to confirm this command. It then ends the session, so the step comes last.
      { tool: "Shell", input: { command: `npx sheriff approve ${sid}`, description: "approve the rule" } },
    );
    const r = await grok(profile, dir);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const [edited, created] = toolOutputs(model);
    assert.match(edited, new RegExp(`sheriff hook before-edit: specs/base/records\\.json: ${sid} .*would stand approved`));
    assert.equal(readFileSync(file, "utf8"), before);
    assert.ok(existsSync(draft), created);
    assert.match(lastMessages(model), new RegExp(`cites ${missing} but holds no link to it`));
    assert.match(r.stdout + r.stderr, /sheriff approve[^]*asks: This command records the approval of a node[^]*was not run/);
  });
});

test("when a session starts in Grok Build, the plugin records the path of Grok Build's data directory and leaves the recorded path of Claude Code's data directory unchanged, the first hook that runs after a shell command hands the agent what the plugin's hook reports, and the git hooks run the SpecSheriff tools that Grok Build's data directory holds", async () => {
  const scenario = { agent: [] };
  await withStandIns(scenario, async (profile, github, model) => {
    const { dir } = await projectWithRule(profile, github, { settings: { code: ["src/**"], tests: ["test/**"] } });
    await installInGrok(profile, model);
    const elsewhere = join(profile.dir, "claude-data").replaceAll("\\", "/");
    await must(git(profile, dir, "config", "--global", "specsheriff.claudePluginData", elsewhere), "git config");
    scenario.agent.push(waitForSessionStart(profile), { tool: "Shell", input: { command: "echo hello", description: "say hello" } });
    const r = await grok(profile, dir);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    // Grok Build shows the user, not the agent, what the plugin's hook writes when a session starts. A later hook hands it to the agent.
    assert.equal(lastMessages(model).split("These settings of its runner claude are not confirmed on this machine").length, 2, `the agent is told once:\n${toolOutputs(model).join("\n")}`);
    assert.equal(await setting(profile, "specsheriff.claudePluginData"), elsewhere);
    const data = await setting(profile, "specsheriff.grokPluginData");
    assert.ok(existsSync(join(data, "dist", "cli.js")), `no SpecSheriff tools in ${data}`);
    // Neither Claude Code's data directory nor Codex's cache holds any tools here, so only Grok Build's copy can refuse the commit.
    mkdirSync(join(dir, "src"));
    writeFileSync(join(dir, "src", "records.js"), "export function keep(records, record) {\n  records.push(record);\n}\n");
    await must(git(profile, dir, "add", "-A"), "git add");
    const commit = await git(profile, dir, "commit", "-q", "-m", "Records: keep each record");
    assert.notEqual(commit.status, 0);
    assert.match(commit.stdout + commit.stderr, /src\/records\.js:\d+: keep carries no SpecTag that binds it/);
  });
});
