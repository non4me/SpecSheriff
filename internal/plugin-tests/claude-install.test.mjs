// The tests install the plugin for Claude Code with the commands given in its guide, start Claude Code sessions with the
// plugin, and remove the plugin with the commands given in its guide.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { keepRealConfig } from "./harness/profile.mjs";
import { claude, git } from "./harness/agent.mjs";
import { publishRelease } from "./harness/release.mjs";
import { guideCommands, initProject, installPlugin, pluginData, pluginRoot } from "./harness/install.mjs";
import { must, sheriff, startSession, withStandIns } from "./harness/setup.mjs";

keepRealConfig();

const globalConfig = async (profile, key) => (await git(profile, profile.dir, "config", "--global", "--get", key)).stdout.trim();

test("the guide's commands install the plugin from the branch release, and a session start in a project set up by sheriff init turns its git hooks on and keeps the tools in the plugin's data directory", async () => {
  await withStandIns({ agent: [] }, async (profile, github) => {
    await publishRelease(profile, github);
    await installPlugin(profile);
    const project = await initProject(profile);
    const r = await claude(profile, project, ["-p", "hello", "--output-format", "json"]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal((await git(profile, project, "config", "core.hooksPath")).stdout.trim(), ".githooks");
    const data = pluginData(profile);
    assert.equal(readFileSync(join(data, "release"), "utf8"), readFileSync(join(pluginRoot(profile), "node_modules", "specsheriff", "release"), "utf8"));
    assert.equal(await globalConfig(profile, "specsheriff.claudePluginData"), data.replaceAll("\\", "/"));
  });
});

test("where the user gives all three of the reviewer's settings as the plugin's options, a session start writes them into the git configuration and records that the user has been asked", async () => {
  await withStandIns({ agent: [] }, async (profile, github) => {
    await publishRelease(profile, github);
    await installPlugin(profile, { options: true });
    const r = await claude(profile, profile.dir, ["-p", "hello", "--output-format", "json"]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(await globalConfig(profile, "specsheriff.review.claudeModel"), "opus");
    assert.equal(await globalConfig(profile, "specsheriff.review.claudeFallbackModel"), "sonnet");
    assert.equal(await globalConfig(profile, "specsheriff.review.claudeEffort"), "high");
    assert.equal(await globalConfig(profile, "specsheriff.review.claudeAsked"), "true");
  });
});

test("a session start writes into the git configuration a model outside the option's list that the user wrote in Claude Code's settings file, where the marketplace's name contains a dot", async () => {
  await withStandIns({ agent: [] }, async (profile, github) => {
    const marketplace = "specsheriff.market";
    await publishRelease(profile, github, {
      change: (dir) => {
        const file = join(dir, ".claude-plugin", "marketplace.json");
        writeFileSync(file, readFileSync(file, "utf8").replace('"name": "specsheriff-marketplace"', `"name": "${marketplace}"`));
      },
    });
    await installPlugin(profile, { options: true, id: `specsheriff@${marketplace}` });
    const settings = join(profile.claude, "settings.json");
    const written = JSON.parse(readFileSync(settings, "utf8"));
    written.pluginConfigs[`specsheriff@${marketplace}`].options.claudeModel = "claude-opus-4-1";
    writeFileSync(settings, JSON.stringify(written, null, 2));
    const dir = join(profile.dir, "elsewhere");
    mkdirSync(dir);
    const r = await claude(profile, dir, ["-p", "hello", "--output-format", "json"]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(await globalConfig(profile, "specsheriff.review.claudeModel"), "claude-opus-4-1");
    assert.equal(await globalConfig(profile, "specsheriff.claudePluginData"), pluginData(profile, marketplace).replaceAll("\\", "/"));
  });
});

test("after sheriff remove, the guide's commands remove the plugin and its tools from the machine, and in another project set up by sheriff init a commit passes, the git hook says that no check of SpecSheriff ran, and the git hooks stay turned on", async () => {
  await withStandIns({ agent: [] }, async (profile, github) => {
    await publishRelease(profile, github);
    await installPlugin(profile);
    const project = await initProject(profile);
    const other = await initProject(profile, "other");
    await startSession(profile, project);
    await must(sheriff(profile, project, "remove"), "sheriff remove");
    await must(git(profile, project, "add", "-A"), "git add");
    await must(git(profile, project, "commit", "-q", "-m", "SpecSheriff taken out"), "git commit");
    const uninstall = guideCommands().filter((c) => c[1] === "uninstall");
    assert.ok(uninstall.length > 0, "the guide gives no command that removes the plugin");
    for (const args of uninstall) await must(claude(profile, project, args), `claude ${args.join(" ")}`);
    assert.equal(existsSync(pluginData(profile)), false);
    assert.equal((await git(profile, project, "status", "--porcelain", "--untracked-files=all")).stdout, "");
    writeFileSync(join(other, "notes.txt"), "What the team decided.\n");
    await must(git(profile, other, "add", "-A"), "git add");
    const commit = await git(profile, other, "commit", "-q", "-m", "Notes: what the team decided");
    assert.equal(commit.status, 0, commit.stdout + commit.stderr);
    assert.match(commit.stderr, /sheriff: no check of SpecSheriff ran: the hook found no plugin's SpecSheriff tools/);
    assert.equal((await git(profile, other, "config", "core.hooksPath")).stdout.trim(), ".githooks");
  });
});
