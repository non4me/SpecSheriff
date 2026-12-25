// Approvals in a project that uses the plugin for Claude Code. The agent's hook denies the `sheriff approve` command that the
// agent runs in the bypassPermissions permission mode. In the default permission mode, Claude Code asks the owner to confirm
// the command. The independent reviewer approves a rule on an owner's behalf where the owner has typed the decision.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { keepRealConfig } from "./harness/profile.mjs";
import { claude, git } from "./harness/agent.mjs";
import { pluginRoot } from "./harness/install.mjs";
import { must, lastRequest, projectWithRule, reviews, sheriff, toolResults, withStandIns } from "./harness/setup.mjs";
import { typeIntoClaude } from "./harness/terminal.mjs";

keepRealConfig();

const OWNER = "plugin-tests@example.com";
const WIDER = "The system keeps each record that a user or an operator sends.";

/** The content of the rule's file after the rule's text is replaced with the value of `WIDER` and the rule's status is set to draft, as an edit to a rule's wording requires. */
function reworded(file) {
  const data = JSON.parse(readFileSync(file, "utf8"));
  Object.assign(data.nodes[0].children[0], { text: WIDER, status: "draft" });
  return JSON.stringify(data, null, 2) + "\n";
}

const ruleIn = (file) => JSON.parse(readFileSync(file, "utf8")).nodes[0].children[0];

/**
 * Sets up a project with `projectWithRule`, rewords the project's rule and sets the rule's status to draft. Then runs `sheriff reindex`,
 * as the agent's hooks do after an edit. Returns the project's fields plus one more field, `approve`: the shell command
 * that approves the rule with the script that the skills of the plugin for Claude Code run.
 */
async function draftRule(profile, github) {
  const project = await projectWithRule(profile, github);
  writeFileSync(project.file, reworded(project.file));
  await must(sheriff(profile, project.dir, "reindex"), "sheriff reindex");
  return { ...project, approve: `node "${join(pluginRoot(profile), "hooks", "sheriff.mjs")}" approve ${project.sid}` };
}

test("the agent's hook denies the sheriff approve command that the agent runs in the bypassPermissions permission mode, names sheriff request-approval in its reason, and the rule stays a draft", async () => {
  const scenario = { agent: [] };
  await withStandIns(scenario, async (profile, github, model) => {
    const { dir, file, approve } = await draftRule(profile, github);
    scenario.agent.push({ tool: "Bash", input: { command: approve, description: "Approve the rule" } });
    await must(claude(profile, dir, ["-p", "approve the rule", "--dangerously-skip-permissions", "--output-format", "json"]), "claude -p");
    const said = toolResults(model);
    assert.match(said, /Ask the user to run it themselves/);
    assert.match(said, /sheriff request-approval/);
    assert.equal(ruleIn(file).status, "draft");
  });
});

// Claude Code 2.1.346 starts in the `auto` permission mode unless `--permission-mode` names another mode. In that mode a
// classifier, not the user, decides whether a command runs. The hook's request that Claude Code ask the user must still
// reach the user.
for (const mode of ["default", "auto"]) {
  test(`in the ${mode} permission mode, Claude Code asks the owner to confirm the sheriff approve command that the agent runs, giving the hook's reason, and the owner's confirmation approves the rule`, async () => {
    const scenario = { agent: [] };
    await withStandIns(scenario, async (profile, github, model) => {
      const { dir, file, approve } = await draftRule(profile, github);
      scenario.agent.push({ tool: "Bash", input: { command: approve, description: "Approve the rule" } });
      const shown = await typeIntoClaude(profile, model, dir, "approve the rule", {
        args: ["--permission-mode", mode],
        answers: [{ when: /Do you want to proceed\?/, keys: "\r" }],
      });
      assert.match(shown, /This command records the approval of a node with sheriff approve\./);
      const rule = ruleIn(file);
      assert.equal(rule.status, "approved");
      assert.equal(rule.approval.by, OWNER);
      assert.equal(rule.approval.byReviewer, undefined);
    });
  });
}

test("sheriff request-approval --decision records the approval that the reviewer gives on the owner's behalf, marked as the reviewer's, where the owner typed the decision into a session", async () => {
  const decision = `Operators send records too: the rule should say "${WIDER}"`;
  const scenario = { agent: [], reviewer: [] };
  await withStandIns(scenario, async (profile, github, model) => {
    const { dir, file, sid } = await projectWithRule(profile, github);
    scenario.agent.push({ tool: "Read", input: { file_path: file } }, { tool: "Write", input: { file_path: file, content: reworded(file) } });
    scenario.reviewer.push({ nodes: [{ sid, falls: true, reasons: [] }] });
    await typeIntoClaude(profile, model, dir, decision, { args: ["--permission-mode", "acceptEdits"] });
    assert.equal(ruleIn(file).status, "draft");
    await must(git(profile, dir, "commit", "-q", "-am", "Specification: operators send records too"), "git commit");

    const quoted = join(profile.dir, "decision.txt");
    writeFileSync(quoted, decision);
    await must(sheriff(profile, dir, "request-approval", "--decision", quoted, sid), "sheriff request-approval");
    const rule = ruleIn(file);
    assert.equal(rule.text, WIDER);
    assert.equal(rule.status, "approved");
    assert.equal(rule.approval.byReviewer, true);
    assert.equal(rule.approval.by, OWNER);
    assert.equal(reviews(model), 1);
    assert.match(lastRequest(model), /Operators send records too/, "the reviewer reads the owner's message");
  });
});
