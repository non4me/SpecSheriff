// The tests of the plugin for Codex CLI. They install the plugin with the commands given in its guide. In a project set up
// by `sheriff init --agent codex`, they check the plugin's hook that runs before an edit, the git hooks and the commit
// reviewer. Then they remove the plugin with the command given in its guide.
import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { keepRealConfig } from "./harness/profile.mjs";
import { codex, git } from "./harness/agent.mjs";
import { codexPluginRoot, guideCommands } from "./harness/install.mjs";
import { startOpenAi } from "./harness/openai.mjs";
import { must, projectWithRule, sheriff, withStandIns } from "./harness/setup.mjs";

keepRealConfig();

const SETTINGS = { code: ["src/**"], tests: ["test/**"], testCommand: "node --test" };

/**
 * A project set up for Codex CLI, with one approved rule and with its code in `src` and its tests in `test`. When Codex
 * first opens a project, it asks the user whether to trust the project. Here Codex trusts the project as if the user had
 * answered yes.
 */
async function project(profile, github) {
  const made = await projectWithRule(profile, github, { settings: SETTINGS, agent: "codex" });
  appendFileSync(join(profile.codex, "config.toml"), `\n[projects.'${made.dir}']\ntrust_level = "trusted"\n`);
  return made;
}

/**
 * Runs a Codex CLI session in `dir`, in which the agent performs the steps of the scenario given to the stand-in for the
 * model. Before Codex runs a hook of the project, a user has to trust the hook in `/hooks`. The tests have no interactive
 * session in which to do so, so `--dangerously-bypass-hook-trust` makes Codex run the hooks.
 */
const session = (profile, dir) => codex(profile, dir, ["exec", "--dangerously-bypass-approvals-and-sandbox", "--dangerously-bypass-hook-trust", "change the rule"]);

/** The outputs of the agent's tool calls that Codex sent to the stand-in for the model, joined into one string. */
const toolOutputs = (model) =>
  model.requests
    .flatMap((r) => (Array.isArray(r.body.input) ? r.body.input : []))
    .filter((i) => i.type === "function_call_output" || i.type === "custom_tool_call_output")
    .map((i) => (typeof i.output === "string" ? i.output : JSON.stringify(i.output)))
    .join("\n");

/** The number of requests for a commit review that the stand-in for the model received. Codex sends the JSON Schema of the reviewer's verdict with each such request. */
const reviews = (model) => model.requests.filter((r) => r.path === "/v1/responses" && r.body.text?.format?.schema).length;

test("the guide's commands install the plugin for Codex CLI, and the plugin's hook refuses an edit made with apply_patch that would leave an approved rule approved, and tells the agent why", async () => {
  const scenario = { agent: [], reviewer: [] };
  await withStandIns(scenario, async (profile, github, model) => {
    const { dir, file, sid } = await project(profile, github);
    assert.equal(readFileSync(join(codexPluginRoot(profile), "tools", "agent"), "utf8").trim(), "codex");
    const before = readFileSync(file, "utf8");
    const line = before.split("\n").find((l) => l.includes("The system keeps each record"));
    const patch = ["*** Begin Patch", "*** Update File: specs/base/records.json", "@@", `-${line}`, `+${line.replace("each", "every")}`, "*** End Patch"].join("\n");
    scenario.agent.push({ tool: "apply_patch", input: patch });
    const r = await session(profile, dir);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.ok(model.requests.some((q) => (q.body.tools ?? []).some((t) => t.name === "apply_patch")), "Codex offered the agent no apply_patch");
    assert.match(toolOutputs(model), new RegExp(`sheriff hook before-edit: specs/base/records\\.json: ${sid} \\(base/1\\.1\\) would stand approved over a wording for which no approval is in force`));
    assert.equal(readFileSync(file, "utf8"), before);
  });
});

test("in a project set up for Codex CLI, the git hooks refuse a commit of a function that carries no SpecTag, and let the commit through on the pass verdict of the commit reviewer, which runs through Codex CLI", async () => {
  await withStandIns({ agent: [], reviewer: [{ verdict: "pass", findings: [] }] }, async (profile, github, model) => {
    const openai = await startOpenAi(model.url, join(profile.dir, "openai"));
    try {
      Object.assign(profile.env, openai.env, { CODEX_API_KEY: "stand-in" });
      const { dir, sid } = await project(profile, github);
      const head = async () => (await git(profile, dir, "rev-parse", "HEAD")).stdout.trim();
      const before = await head();
      mkdirSync(join(dir, "src"));
      mkdirSync(join(dir, "test"));
      writeFileSync(join(dir, "test", "records.test.js"), `import { test } from "node:test";\nimport assert from "node:assert/strict";\nimport { keep } from "../src/records.js";\n\ntest("@spec ${sid} keeps each record that a user sends", () => {\n  const records = [];\n  keep(records, { id: 1 });\n  assert.deepEqual(records, [{ id: 1 }]);\n});\n`);
      const code = (tag) => writeFileSync(join(dir, "src", "records.js"), `${tag}export function keep(records, record) {\n  records.push(record);\n}\n`);
      const message = `Records: keep each record that a user sends\n\nImplements ${sid}.`;
      code("");
      await must(sheriff(profile, dir, "reindex"), "sheriff reindex");
      await must(git(profile, dir, "add", "-A"), "git add");
      const refused = await git(profile, dir, "commit", "-q", "-m", message);
      assert.notEqual(refused.status, 0);
      assert.match(refused.stdout + refused.stderr, /src\/records\.js:\d+: keep carries no SpecTag that binds it/);
      assert.equal(await head(), before);
      assert.equal(reviews(model), 0);
      code(`/** @spec ${sid} */\n`);
      await must(sheriff(profile, dir, "reindex"), "sheriff reindex");
      await must(git(profile, dir, "add", "-A"), "git add");
      const passed = await git(profile, dir, "commit", "-q", "-m", message);
      assert.equal(passed.status, 0, passed.stdout + passed.stderr);
      assert.notEqual(await head(), before);
      assert.equal(reviews(model), 1);
      assert.ok(openai.asked.includes("api.openai.com:443"), "the reviewer's Codex did not connect to OpenAI's API");
    } finally {
      await openai.close();
    }
  });
});

test("after the guide's command removes the plugin for Codex CLI, a commit passes, the git hook says that no check of SpecSheriff ran, and the git hooks stay turned on", async () => {
  await withStandIns({ agent: [] }, async (profile, github) => {
    const { dir } = await project(profile, github);
    const remove = guideCommands("codex").filter((c) => c[1] === "remove");
    assert.ok(remove.length > 0, "the guide gives no command that removes the plugin");
    for (const args of remove) await must(codex(profile, dir, args), `codex ${args.join(" ")}`);
    assert.equal(existsSync(join(profile.codex, "plugins", "cache", "specsheriff-marketplace", "specsheriff")), false);
    writeFileSync(join(dir, "notes.txt"), "What the team decided.\n");
    await must(git(profile, dir, "add", "-A"), "git add");
    const commit = await git(profile, dir, "commit", "-q", "-m", "Notes: what the team decided");
    assert.equal(commit.status, 0, commit.stdout + commit.stderr);
    assert.match(commit.stderr, /sheriff: no check of SpecSheriff ran: the hook found no plugin's SpecSheriff tools/);
    assert.equal((await git(profile, dir, "config", "core.hooksPath")).stdout.trim(), ".githooks");
  });
});
