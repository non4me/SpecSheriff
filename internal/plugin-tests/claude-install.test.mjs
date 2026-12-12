// Installing the plugin for Claude Code as its guide says, and what a session start does with it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { keepRealConfig } from "./harness/profile.mjs";
import { claude, git } from "./harness/agent.mjs";
import { publishRelease } from "./harness/release.mjs";
import { initProject, installPlugin, pluginData, pluginRoot } from "./harness/install.mjs";
import { withStandIns } from "./harness/setup.mjs";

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
    assert.equal(readFileSync(join(data, "release"), "utf8"), readFileSync(join(pluginRoot(profile), "tools", "release"), "utf8"));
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
