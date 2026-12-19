// The test measures how long the plugin for Claude Code takes to run on a large project. It times four steps: the session
// startup, the hook that runs after an edit, `sheriff view` and the git hooks that run on a commit. Each step has a limit
// of about three times the time it took on a Windows machine when this test was written.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { keepRealConfig } from "./harness/profile.mjs";
import { claude, git } from "./harness/agent.mjs";
import { publishRelease } from "./harness/release.mjs";
import { initProject, installPlugin } from "./harness/install.mjs";
import { makeBigProject } from "./harness/big-spec.mjs";
import { must, sheriff, startSession, withStandIns } from "./harness/setup.mjs";

keepRealConfig();

/** The limits in milliseconds. Each is about three times the time stated in the comment on its line or above it. */
const LIMITS = {
  // 5.8 s. That time includes the first run of the SpecSheriff tools in the project, since the checks of the repository's
  // setup run sheriff validate. That first run populates the tools' cache.
  sessionStart: 18000,
  edit: 15000, // 4.5 s for the session with the edit, including the startup of Claude Code
  view: 5000, // 1.5 s
  commit: 27000, // 9 s
};

/** Runs `step` and returns its result together with the time it took, in milliseconds. */
async function timed(step) {
  const start = Date.now();
  const result = await step();
  return { result, ms: Date.now() - start };
}

/** Stops the viewer that `sheriff view` started in `dir`, if the viewer wrote the file that holds its process ID. */
function stopViewer(dir) {
  try {
    process.kill(JSON.parse(readFileSync(join(dir, ".git", "specsheriff", "viewer", "server"), "utf8")).pid);
  } catch {}
}

test("on a project of 2,700 nodes and 900 commits, the session startup, the hook that runs after an edit, sheriff view and the git hooks that run on a commit each finish within their limits", async (t) => {
  const scenario = { agent: [] };
  await withStandIns(scenario, async (profile, github) => {
    await publishRelease(profile, github);
    await installPlugin(profile);
    const dir = await initProject(profile);
    const { file } = await makeBigProject(profile, dir);
    try {
      const start = await timed(() => startSession(profile, dir));
      assert.ok(start.ms < LIMITS.sessionStart, `the session startup took ${start.ms} ms`);

      const old = /"text": "(The system keeps record 0\.0\.2 [^"]*)"/.exec(readFileSync(file, "utf8"))[1];
      scenario.agent.push(
        { tool: "Read", input: { file_path: file } },
        { tool: "Edit", input: { file_path: file, old_string: old, new_string: `${old} A user can see it.` } },
        { text: "done" },
      );
      const edit = await timed(() => must(claude(profile, dir, ["-p", "edit the rule", "--output-format", "json", "--permission-mode", "acceptEdits"]), "claude -p"));
      assert.ok(readFileSync(file, "utf8").includes("A user can see it."), "the edit was not made");
      assert.ok(edit.ms < LIMITS.edit, `the session with the edit and the hook after it took ${edit.ms} ms`);

      const view = await timed(() => sheriff(profile, dir, "view"));
      assert.equal(view.result.status, 0, view.result.stdout + view.result.stderr);
      assert.match(view.result.stdout, /Specification viewer: http:\/\/127\.0\.0\.1:\d+\//);
      assert.ok(view.ms < LIMITS.view, `sheriff view took ${view.ms} ms`);

      await must(git(profile, dir, "add", "-A"), "git add");
      const commit = await timed(() => git(profile, dir, "commit", "-q", "-m", "Specification: record 0.0.2 shown to a user"));
      assert.equal(commit.result.status, 0, commit.result.stdout + commit.result.stderr);
      assert.ok(commit.ms < LIMITS.commit, `the commit took ${commit.ms} ms`);
      t.diagnostic(`session startup ${start.ms} ms, edit ${edit.ms} ms, view ${view.ms} ms, commit ${commit.ms} ms`);
    } finally {
      stopViewer(dir);
    }
  });
});
