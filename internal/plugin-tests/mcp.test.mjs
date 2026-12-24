// The tests of the MCP server that each plugin declares. The declaration in the plugin for Claude Code is tested in three harnesses that
// read it: Claude Code, Copilot CLI and Grok Build. The declaration in the plugin for Codex CLI is tested in Codex CLI. In each of these
// harnesses, the agent calls the tool `show` of the MCP server.
import { test } from "node:test";
import assert from "node:assert/strict";
import { keepRealConfig } from "./harness/profile.mjs";
import { claude, codex } from "./harness/agent.mjs";
import { pluginRoot } from "./harness/install.mjs";
import * as copilotCli from "./harness/copilot.mjs";
import * as grokBuild from "./harness/grok.mjs";
import { projectWithRule, toolResults, withStandIns } from "./harness/setup.mjs";

keepRealConfig();

/** What the tool `show` returns for the rule that `projectWithRule` writes. */
const SHOWN = /The system keeps each record that a user sends\.[^]*A user relies on the record later\./;

test("in Claude Code, the agent gets a node from the plugin's MCP server without naming the project", async () => {
  const scenario = { agent: [] };
  await withStandIns(scenario, async (profile, github, model) => {
    const { dir, sid } = await projectWithRule(profile, github);
    // At first, Claude Code gives the agent only the names of the server's tools. The agent loads a tool with ToolSearch before it calls the tool.
    const tool = "mcp__plugin_specsheriff_specsheriff__show";
    scenario.agent.push({ tool: "ToolSearch", input: { query: `select:${tool}` } }, { tool, input: { node: sid } });
    const r = await claude(profile, dir, ["-p", "show the rule", "--dangerously-skip-permissions", "--output-format", "json"]);
    assert.equal(r.status, 0, r.stderr);
    assert.match(toolResults(model), SHOWN);
  });
});

test("in Copilot CLI, which starts the plugin's MCP server in the plugin's folder, the server asks the agent for the project, and the agent then gets the node", async () => {
  const scenario = { agent: [] };
  await withStandIns(scenario, async (profile, github, model) => {
    const { dir, sid } = await projectWithRule(profile, github);
    scenario.agent.push({ tool: "specsheriff-show", input: { node: sid } }, { tool: "specsheriff-show", input: { node: sid, project: dir } });
    const r = await copilotCli.copilot(profile, model, dir, pluginRoot(profile));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const [lost, shown] = copilotCli.toolOutputs(model);
    assert.match(lost, /pass the absolute path of the project's folder in the argument project/);
    assert.match(shown, SHOWN);
  });
});

test("in Grok Build, the agent gets a node from the plugin's MCP server without naming the project", async () => {
  const scenario = { agent: [] };
  await withStandIns(scenario, async (profile, github, model) => {
    const { dir, sid } = await projectWithRule(profile, github);
    await grokBuild.installInGrok(profile, model);
    scenario.agent.push({ tool: "CallMcpTool", input: { server: "specsheriff", toolName: "show", tool_name: "specsheriff__show", arguments: { node: sid } } });
    const r = await grokBuild.grok(profile, dir);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(grokBuild.toolOutputs(model)[0] ?? "", SHOWN);
  });
});

test("in Codex CLI, the agent gets a node from the plugin's MCP server without naming the project", async () => {
  const scenario = { agent: [] };
  await withStandIns(scenario, async (profile, github, model) => {
    const { dir, sid } = await projectWithRule(profile, github, { agent: "codex" });
    scenario.agent.push({ tool: "tool_search", input: { query: "specsheriff show a node" } }, { tool: "show", namespace: "mcp__specsheriff", input: { node: sid } });
    const r = await codex(profile, dir, ["exec", "--dangerously-bypass-approvals-and-sandbox", "--dangerously-bypass-hook-trust", "show the rule"]);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const [shown] = model.requests.flatMap((q) => (Array.isArray(q.body.input) ? q.body.input : [])).filter((i) => i.type === "function_call_output");
    assert.match(JSON.stringify(shown?.output ?? "").replaceAll("\\n", "\n"), SHOWN);
  });
});
