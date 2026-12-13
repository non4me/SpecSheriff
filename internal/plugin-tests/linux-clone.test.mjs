// A project set up on Windows and cloned on Linux. Windows has no executable bit for files, so git on Windows stages a
// new file as not executable unless told otherwise. Git on Linux does not run a hook that is not executable. If the hooks
// of a project set up on Windows were committed as not executable, every commit in a clone on Linux would pass unchecked.
import { test } from "node:test";
import assert from "node:assert/strict";
import { keepRealConfig } from "./harness/profile.mjs";
import { git, run } from "./harness/agent.mjs";
import { ROOT } from "./harness/release.mjs";
import { must, projectWithRule, withStandIns } from "./harness/setup.mjs";

keepRealConfig();

const IMAGE = process.env.PLUGIN_TESTS_IMAGE;
const skip = process.platform !== "win32" ? "the project is set up on Windows" : !IMAGE ? "run.mjs builds the Linux image that this test needs" : false;

test("the git hooks refuse on Linux a commit of a function that has no SpecTag, in a clone of a project set up on Windows by sheriff init", { skip }, async () => {
  await withStandIns({ agent: [], reviewer: [] }, async (profile, github) => {
    const { dir } = await projectWithRule(profile, github, { settings: { code: ["src/**"], tests: ["test/**"], testCommand: "node --test" } });
    const index = await must(git(profile, dir, "ls-files", "-s", ".githooks"), "git ls-files");
    for (const line of index.stdout.trim().split("\n")) assert.match(line, /^100755 /, `the hook is committed as executable: ${line}`);
    const mount = (src, dst) => ["--mount", `type=bind,src=${src},dst=${dst},readonly`];
    const r = await run("docker", [
      "run", "--rm", "--network", "none", ...mount(ROOT, "/src"), ...mount(dir, "/project"), IMAGE,
      "node", "/src/internal/plugin-tests/harness/linux-clone.mjs", "/project",
    ], { cwd: ROOT, env: process.env, timeout: 600000 });
    assert.equal(r.status, 0, `the steps on Linux ran:\n${r.stdout}${r.stderr}`);
    const outcome = JSON.parse(r.stdout.trim().split("\n").at(-1));
    assert.equal(outcome.executable, true, "the clone's pre-commit hook is executable");
    assert.notEqual(outcome.status, 0, `the commit is refused:\n${outcome.output}`);
    assert.match(outcome.output, /src\/records\.js:\d+: keep carries no SpecTag that binds it/);
    assert.equal(outcome.committed, false);
  });
});
