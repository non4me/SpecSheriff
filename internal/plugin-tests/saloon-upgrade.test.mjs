// Upgrading the worked example, the saloon, to the release under test, as the plugin's guide says.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { keepRealConfig } from "./harness/profile.mjs";
import { git, run } from "./harness/agent.mjs";
import { publishRelease, ROOT } from "./harness/release.mjs";
import { installPlugin } from "./harness/install.mjs";
import { must, sheriff, startSession, withStandIns } from "./harness/setup.mjs";

keepRealConfig();

/**
 * The saloon's commit that `saloon.json` names: the saloon as it stood after its upgrade to the previous release. The test
 * clones the saloon from a local clone and checks out that commit, so that the test needs no network access. The environment variable
 * `PLUGIN_TESTS_SALOON` holds the path to that clone. If the variable is not set, the test looks for the clone in the
 * folder `specsheriff-saloon` next to this repository.
 */
const SALOON = JSON.parse(readFileSync(join(ROOT, "internal", "plugin-tests", "saloon.json"), "utf8"));
const SOURCE = process.env.PLUGIN_TESTS_SALOON ?? join(ROOT, "..", "specsheriff-saloon");

/** Runs a command line in the operating system's shell, in `dir`, as `sheriff` runs the project's `testCommand`. */
function shell(dir, line, env) {
  const [program, ...args] = process.platform === "win32" ? ["cmd.exe", "/d", "/s", "/c", line] : ["sh", "-c", line];
  return run(program, args, { cwd: dir, env });
}

/** The status of each node in the node files under `dir/specs`, keyed by sid. */
function statuses(dir) {
  const found = new Map();
  const walk = (nodes) => {
    for (const node of nodes ?? []) {
      found.set(node.sid, node.status);
      walk(node.children);
    }
  };
  const read = (folder) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) read(path);
      else if (entry.name.endsWith(".json")) walk(JSON.parse(readFileSync(path, "utf8")).nodes);
    }
  };
  read(join(dir, "specs"));
  return found;
}

test("the saloon upgraded to the release under test: sheriff reindex keeps every approval, a commit passes the git hooks, and the saloon's tests pass", async () => {
  const known = await run("git", ["-C", SOURCE, "cat-file", "-e", `${SALOON.commit}^{commit}`], { env: process.env });
  assert.equal(known.status, 0, `the clone of the saloon at ${SOURCE} has no commit ${SALOON.commit}: clone ${SALOON.repository} there, or fetch it, or set PLUGIN_TESTS_SALOON`);
  await withStandIns({ agent: [] }, async (profile, github) => {
    await publishRelease(profile, github);
    await installPlugin(profile);
    const saloon = join(profile.dir, "saloon");
    await must(git(profile, profile.dir, "clone", "-q", "--no-checkout", SOURCE, saloon), "git clone");
    await must(git(profile, saloon, "checkout", "-q", "-B", "main", SALOON.commit), "git checkout");

    // The saloon's generator and the saloon's tests need the saloon's dependencies installed. npm installs them from npm's
    // cache on this machine.
    const npmEnv = { ...profile.env, npm_config_cache: execSync("npm config get cache", { encoding: "utf8" }).trim() };
    await must(shell(saloon, "npm ci --offline --no-audit --no-fund", npmEnv), "npm ci");
    await startSession(profile, saloon);

    // The notes on upgrading in the plugin's guide say to run `sheriff reindex` once, after the plugin is updated to a new
    // release. They also say to commit the files that it rewrites before committing anything else.
    const before = statuses(saloon);
    await must(sheriff(profile, saloon, "reindex"), "sheriff reindex");
    const after = statuses(saloon);
    const approved = [...before].filter(([, status]) => status === "approved").map(([sid]) => sid);
    assert.ok(approved.length > 0);
    assert.deepEqual(approved.filter((sid) => after.get(sid) !== "approved"), [], "no note on upgrading since the saloon's release says that a node becomes a draft");
    await must(git(profile, saloon, "add", "-A"), "git add");
    if ((await git(profile, saloon, "status", "--porcelain")).stdout.trim()) {
      const converted = await git(profile, saloon, "commit", "-q", "-m", "Specification: the files that sheriff reindex rewrote after the upgrade");
      assert.equal(converted.status, 0, converted.stderr);
    }

    writeFileSync(join(saloon, "notes.txt"), "A file that no check reads.\n");
    await must(git(profile, saloon, "add", "notes.txt"), "git add");
    const commit = await git(profile, saloon, "commit", "-q", "-m", "Notes: a file that no check reads");
    assert.equal(commit.status, 0, commit.stderr);
    assert.ok(existsSync(join(saloon, "node_modules")));

    const config = JSON.parse(readFileSync(join(saloon, "sheriff.config.json"), "utf8"));
    const tests = await shell(saloon, config.testCommand, npmEnv);
    assert.equal(tests.status, 0, tests.stdout + tests.stderr);
  });
});
