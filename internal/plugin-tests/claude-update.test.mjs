// Updating the plugin for Claude Code from the previous release to the release under test, as the plugin's guide says.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { keepRealConfig } from "./harness/profile.mjs";
import { claude, git } from "./harness/agent.mjs";
import { changeTools, previousRelease, publishRelease, ROOT } from "./harness/release.mjs";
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

/** Whether version `a` is higher than version `b`, comparing their major, minor and patch numbers in that order. */
function higher(a, b) {
  const [x, y] = [numbers(a), numbers(b)];
  const at = x.findIndex((value, i) => value !== y[i]);
  return at >= 0 && x[at] > y[at];
}

/** The version produced by incrementing the patch number of `version`. */
const nextPatch = (version) => {
  const [major, minor, patch] = numbers(version);
  return `${major}.${minor}.${patch + 1}`;
};

/**
 * Changes the release in `dir` so that it looks like a release made after the release tagged `previous`:
 * - its plugin for Claude Code declares a version higher than that of `previous`. Claude Code installs a release only if the
 *   release's version is higher than that of the installed release.
 * - its SpecSheriff tools have a version higher than that of the tools of `previous`. At each session start, the plugin copies
 *   its tools into its data directory only if the copy already there has a lower version. A release that changes
 *   only the plugins keeps the version of the tools.
 * - its pre-commit hook prints `MARKER`.
 */
function followPrevious(dir, previous) {
  const file = join(dir, "skills", "claude-code", ".claude-plugin", "plugin.json");
  const plugin = JSON.parse(readFileSync(file, "utf8"));
  const before = previous.replace(/^v/, "");
  if (!higher(plugin.version, before)) plugin.version = nextPatch(before);
  writeFileSync(file, JSON.stringify(plugin, null, 2) + "\n");
  // The version of the tools in each release is the one in skills/tools/package.json.
  const kept = JSON.parse(execFileSync("git", ["show", `${previous}:skills/tools/package.json`], { cwd: ROOT, encoding: "utf8", windowsHide: true })).version;
  changeTools(dir, (tools) => {
    const manifest = join(tools, "package.json");
    const data = JSON.parse(readFileSync(manifest, "utf8"));
    if (!higher(data.version, kept)) {
      const release = join(tools, "release");
      writeFileSync(release, readFileSync(release, "utf8").replace(data.version, nextPatch(kept)));
      writeFileSync(manifest, JSON.stringify({ ...data, version: nextPatch(kept) }, null, 2) + "\n");
    }
    const hook = join(tools, "hooks", "pre-commit");
    writeFileSync(hook, readFileSync(hook, "utf8").replace("#!/bin/sh\n", `#!/bin/sh\necho "${MARKER}" >&2\n`));
  });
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
    const root = pluginRoot(profile);
    assert.equal(now, readFileSync(join(root, "node_modules", "specsheriff", "release"), "utf8"));
    assert.ok(!existsSync(join(root, "tools")), "the plugin contains no SpecSheriff tools of its own");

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
