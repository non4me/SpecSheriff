// Updating the plugin for Claude Code from the previous release to the release under test, as the plugin's guide says.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { keepRealConfig } from "./harness/profile.mjs";
import { claude, git } from "./harness/agent.mjs";
import { previousRelease, publishRelease, ROOT } from "./harness/release.mjs";
import { initProject, installPlugin, pluginData, pluginRoot } from "./harness/install.mjs";
import { must, sheriff, startSession, withStandIns } from "./harness/setup.mjs";

keepRealConfig();

/** The line that the pre-commit hook of the release under test prints, so that the output of `git commit` shows which release's hook ran. */
const MARKER = "plugin tests: the pre-commit hook of the release under test";

/** The commands in the code block of the section "Updates" of the plugin's guide, which install a new release immediately. Each command is given as a list of its arguments, without the leading `claude`. */
function updateCommands() {
  const guide = readFileSync(join(ROOT, "skills", "claude-code", "README.md"), "utf8");
  const block = guide.slice(guide.indexOf("\n## Updates")).split("```")[1];
  return block.split(/\r?\n/).filter((line) => line.startsWith("claude ")).map((line) => line.trim().split(/\s+/).slice(1));
}

/** A version's numbers. */
const numbers = (version) => version.split(/[.+-]/).slice(0, 3).map(Number);

/**
 * Changes the release in `dir` so that it looks like a release that follows the release whose tag is `previous`:
 * - its plugin for Claude Code declares a version higher than that of `previous`, since Claude Code installs a release only if
 *   its version is higher than that of the installed release;
 * - its pre-commit hook prints `MARKER`.
 */
function followPrevious(dir, previous) {
  const file = join(dir, "skills", "claude-code", ".claude-plugin", "plugin.json");
  const plugin = JSON.parse(readFileSync(file, "utf8"));
  const [major, minor, patch] = numbers(previous.replace(/^v/, ""));
  const [m, n, p] = numbers(plugin.version);
  if (m < major || (m === major && (n < minor || (n === minor && p <= patch)))) plugin.version = `${major}.${minor}.${patch + 1}`;
  writeFileSync(file, JSON.stringify(plugin, null, 2) + "\n");
  const hook = join(dir, "skills", "claude-code", "tools", "hooks", "pre-commit");
  writeFileSync(hook, readFileSync(hook, "utf8").replace("#!/bin/sh\n", `#!/bin/sh\necho "${MARKER}" >&2\n`));
}

test("after the guide's commands that install a new release immediately, the next session runs the tools of the release under test, and so do the project's git hooks", async () => {
  await withStandIns({ agent: [] }, async (profile, github) => {
    const previous = previousRelease();
    await publishRelease(profile, github, { ref: previous });
    await installPlugin(profile);
    const project = await initProject(profile);
    await startSession(profile, project);
    const data = join(pluginData(profile), "release");
    const old = readFileSync(data, "utf8");

    await publishRelease(profile, github, { change: (dir) => followPrevious(dir, previous) });
    const commands = updateCommands();
    assert.equal(commands.length, 2);
    for (const args of commands) await must(claude(profile, profile.dir, args), `claude ${args.join(" ")}`);
    await startSession(profile, project);
    const now = readFileSync(data, "utf8");
    assert.notEqual(now, old, "the plugin's data directory has the tools of the release under test");
    assert.equal(now, readFileSync(join(pluginRoot(profile), "tools", "release"), "utf8"));

    // The notes on upgrading in the plugin's guide say to run `sheriff reindex` once, after the plugin is updated to a new
    // release. They also say to commit the files that it rewrites before committing anything else. If `sheriff reindex`
    // rewrites no files, there is nothing to commit.
    await must(sheriff(profile, project, "reindex"), "sheriff reindex");
    await must(git(profile, project, "add", "-A"), "git add");
    if ((await git(profile, project, "status", "--porcelain")).stdout.trim()) {
      const converted = await git(profile, project, "commit", "-q", "-m", "Specification: the files that sheriff reindex rewrote after the upgrade");
      assert.equal(converted.status, 0, converted.stderr);
    }

    writeFileSync(join(project, "notes.txt"), "A file that no check reads.\n");
    await must(git(profile, project, "add", "notes.txt"), "git add");
    const commit = await git(profile, project, "commit", "-q", "-m", "Notes: a file that no check reads");
    assert.match(commit.stderr, new RegExp(MARKER));
    assert.equal(commit.status, 0, commit.stderr);
  });
});
