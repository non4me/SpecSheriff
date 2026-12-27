// The tests of the plugin for OpenCode and Pi in OpenCode 1, OpenCode 2 and Pi, and of the hook files for Gemini CLI and Qwen Code in
// those two programs. A project is set up with the command that the guide of the npm package gives.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { keepRealConfig } from "./harness/profile.mjs";
import { git, run } from "./harness/agent.mjs";
import { copy, npx, PROGRAMS, session, startRegistry, told, toolOutputs } from "./harness/npm-programs.mjs";
import { must, withStandIns } from "./harness/setup.mjs";

keepRealConfig();

/**
 * Runs `body` with a project that `npx -y specsheriff@latest init` has set up for `program` and that contains one approved rule. By the time
 * `body` runs, the machine has no copy of the SpecSheriff tools, like the machine of a teammate who has just cloned the project.
 */
const inClone = (program, body) => {
  const scenario = { agent: [] };
  return withStandIns(scenario, async (profile, github, model) => {
    const registry = await startRegistry(profile);
    try {
      const dir = join(profile.dir, "project");
      mkdirSync(join(dir, "specs", "base"), { recursive: true });
      await must(git(profile, dir, "init", "-q"), "git init");
      await must(npx(profile, dir, "init", "--agent", PROGRAMS[program].agent), "npx specsheriff init");
      const config = join(dir, "sheriff.config.json");
      writeFileSync(config, JSON.stringify({ ...JSON.parse(readFileSync(config, "utf8")), code: ["src/**"], tests: ["test/**"] }, null, 2) + "\n");
      const file = join(dir, "specs", "base", "records.json");
      const rule = { kind: "TextRule", title: "A record is kept", status: "draft", text: "The system keeps each record that a user sends.", reason: "A user relies on the record later.", refs: [] };
      const nodes = [{ kind: "section", title: "Records", text: "What the system keeps.", refs: [], children: [rule] }];
      writeFileSync(file, JSON.stringify({ schemaVersion: 2, scope: "base", section: "records", nodes }, null, 2) + "\n");
      const sheriff = (...args) => must(run(process.execPath, [join(copy(profile), "dist", "cli.js"), ...args], { cwd: dir, env: profile.env }), `sheriff ${args[0]}`);
      await sheriff("reindex");
      const sid = JSON.parse(readFileSync(file, "utf8")).nodes[0].children[0].sid;
      await sheriff("approve", sid);
      await must(git(profile, dir, "add", "-A"), "git add");
      await must(git(profile, dir, "commit", "-q", "--no-verify", "-m", "Specification: the first rule"), "git commit");
      await must(git(profile, dir, "config", "--unset", "core.hooksPath"), "git config");
      await must(git(profile, dir, "config", "--global", "--unset", "specsheriff.npmPluginData"), "git config");
      rmSync(copy(profile), { recursive: true });
      await body({ profile, model, registry, scenario, dir, file, sid });
    } finally {
      await registry.close();
    }
  });
};

for (const [program, { agent, write, shell, path }] of Object.entries(PROGRAMS)) {
  const command = (text) => ({ tool: shell, input: { command: text, description: "run a command" } });

  test(`in ${program}, on a machine without the SpecSheriff tools, the project's plugin file or hook file installs them. An edit that would leave a changed rule approved and a command that approves a node are then refused, the agent is told why and gets what the checks find, and the git hooks are turned on`, async () => {
    await inClone(program, async ({ profile, model, scenario, dir, file, sid }) => {
      const before = readFileSync(file, "utf8");
      // The sid that names no node is assembled from parts. The SpecSheriff tools would reject this test file if its text
      // contained such a sid.
      const missing = "s-" + "z".repeat(15);
      const { schemaVersion } = JSON.parse(before);
      // The file's name comes after records.json, so that the new section does not change the locations of the nodes there.
      const draft = join(dir, "specs", "base", "times.json");
      const node = { kind: "TextRule", title: "A record is dated", status: "draft", text: `Each record has a date, as §${missing} says.`, reason: "A user sorts the records by date.", refs: [] };
      scenario.agent.push(
        { tool: write, input: { [path]: file, content: before.replace("keeps each record that a user sends", "keeps each record that a user or an operator sends") } },
        { tool: write, input: { [path]: draft, content: JSON.stringify({ schemaVersion, scope: "base", section: "times", nodes: [{ kind: "section", title: "Dates", text: "When a record was sent.", refs: [], children: [node] }] }, null, 2) + "\n" } },
        command(`npx sheriff approve ${sid}`),
        command("echo hello"),
      );
      const r = await session(program, profile, model, dir);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      const [edited, created, approved, greeted] = toolOutputs(model);
      assert.match(edited, new RegExp(`sheriff hook before-edit: specs/base/records\\.json: ${sid} .*would stand approved`));
      assert.equal(readFileSync(file, "utf8"), before);
      assert.ok(existsSync(draft), created);
      assert.match(created, new RegExp(`cites ${missing} but holds no link to it`));
      assert.match(approved, /This command records the approval of a node[^]*Ask the user to run it themselves/);
      assert.match(greeted, /hello/);
      assert.match(told(model), /These settings of its runner claude are not confirmed on this machine/);
      // Only the start of the session can have turned the git hooks on, and only the copy of the tools that was then installed can refuse the commit.
      rmSync(draft);
      mkdirSync(join(dir, "src"));
      writeFileSync(join(dir, "src", "records.js"), "export function keep(records, record) {\n  records.push(record);\n}\n");
      await must(git(profile, dir, "add", "-A"), "git add");
      const commit = await git(profile, dir, "commit", "-q", "-m", "Records: keep each record");
      assert.notEqual(commit.status, 0);
      assert.match(commit.stdout + commit.stderr, /src\/records\.js:\d+: keep carries no SpecTag that binds it/);
    });
  });

  test(`in ${program}, where the npm registry does not answer and the machine has no copy of the SpecSheriff tools, every edit and every shell command is refused, and the agent is told why`, async () => {
    await inClone(program, async ({ profile, model, registry, scenario, dir }) => {
      registry.down = true;
      rmSync(profile.env.npm_config_cache, { recursive: true });
      const notes = join(dir, "notes.txt");
      scenario.agent.push({ tool: write, input: { [path]: notes, content: "one\n" } }, command("echo hello"));
      const r = await session(program, profile, model, dir);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      const outputs = toolOutputs(model);
      assert.equal(outputs.length, 2);
      const version = registry.version.replaceAll(".", "\\.");
      const failure = new RegExp(`.*specsheriff@${version} install`);
      // A hook file installs the copy only when a session starts, so it gives the agent the registry's failure then, and refuses each call for want of the copy.
      if (["gemini", "qwen"].includes(agent)) {
        for (const output of outputs) assert.match(output, new RegExp(`SpecSheriff refuses this [^:]*: this machine has no copy of the SpecSheriff tools of version ${version} or later`));
        assert.match(told(model), new RegExp(`hook that runs when a session starts failed: ${failure.source}`));
      } else for (const output of outputs) assert.match(output, new RegExp(`its plugin could not be loaded: ${failure.source}`));
      assert.ok(!existsSync(notes));
    });
  });
}
