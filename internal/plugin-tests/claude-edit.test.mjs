// The plugin's hooks that run before and after an edit in Claude Code: `sheriff hook before-edit` before the edit, and the checks
// after it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { keepRealConfig } from "./harness/profile.mjs";
import { claude } from "./harness/agent.mjs";
import { lastRequest, projectWithRule, toolResults, withStandIns } from "./harness/setup.mjs";

keepRealConfig();

const session = (profile, dir) => claude(profile, dir, ["-p", "change the rule", "--dangerously-skip-permissions", "--output-format", "json"]);

/** The content that Claude Code's Write tool would write to the rule's file after `change` is applied to the rule. */
function rewritten(file, change) {
  const data = JSON.parse(readFileSync(file, "utf8"));
  change(data.nodes[0].children[0]);
  return JSON.stringify(data, null, 2) + "\n";
}

test("sheriff hook before-edit refuses an edit that changes an approved rule's wording and leaves the rule approved, gives the agent its reason, and the file is unchanged", async () => {
  const scenario = { agent: [] };
  await withStandIns(scenario, async (profile, github, model) => {
    const { dir, file, sid } = await projectWithRule(profile, github);
    const before = readFileSync(file, "utf8");
    scenario.agent.push(
      { tool: "Read", input: { file_path: file } },
      { tool: "Edit", input: { file_path: file, old_string: "keeps each record that a user sends", new_string: "keeps each record that a user or an operator sends" } },
    );
    const r = await session(profile, dir);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(readFileSync(file, "utf8"), before);
    assert.match(toolResults(model), new RegExp(`sheriff hook before-edit: .*${sid}.*would stand approved`));
  });
});

test("sheriff hook before-edit lets through an edit that changes an approved rule's wording and makes the rule a draft", async () => {
  const scenario = { agent: [] };
  await withStandIns(scenario, async (profile, github) => {
    const { dir, file } = await projectWithRule(profile, github);
    const content = rewritten(file, (rule) => {
      rule.text = "The system keeps each record that a user or an operator sends.";
      rule.status = "draft";
    });
    scenario.agent.push({ tool: "Read", input: { file_path: file } }, { tool: "Write", input: { file_path: file, content } });
    const r = await session(profile, dir);
    assert.equal(r.status, 0, r.stderr);
    const rule = JSON.parse(readFileSync(file, "utf8")).nodes[0].children[0];
    assert.equal(rule.text, "The system keeps each record that a user or an operator sends.");
    assert.equal(rule.status, "draft");
  });
});

test("after an edit that makes a rule cite a node without a link to it, the agent's hook reports the missing link to the agent", async () => {
  const scenario = { agent: [] };
  await withStandIns(scenario, async (profile, github, model) => {
    const { dir, file } = await projectWithRule(profile, github);
    // The sid that names no node is assembled from parts. The SpecSheriff tools would reject this test file if its text
    // contained such a sid.
    const missing = "s-" + "z".repeat(15);
    const content = rewritten(file, (rule) => {
      rule.text = `The system keeps each record that a user sends, as §${missing} says.`;
      rule.status = "draft";
    });
    scenario.agent.push({ tool: "Read", input: { file_path: file } }, { tool: "Write", input: { file_path: file, content } });
    const r = await session(profile, dir);
    assert.equal(r.status, 0, r.stderr);
    assert.match(lastRequest(model), new RegExp(`after-edit[^]*cites ${missing} but holds no link to it`));
  });
});
