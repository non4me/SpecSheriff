// The last steps of a release, as internal/release.md describes: the release commit on the `release` branch, its tag,
// the plugin tests on that tag, and the push.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** The folders and files that the build writes into the two plugins, which git ignores on main. */
export const BUILT = [
  "skills/claude-code/tools", "skills/claude-code/package.json", "skills/claude-code/package-lock.json",
  "skills/codex/skills", "skills/codex/hooks", "skills/codex/tools", "skills/codex/assets", "skills/codex/package.json", "skills/codex/package-lock.json",
];

/**
 * Publishes the release of version `version` from the repository at `root`. The last commit on the branch `main` of
 * that repository has the message `Release: <version>`. The parameter `build` is a function that writes the built files
 * into the folders of the two plugins. The release commit contains the tree of the last commit on `main` and those
 * files. Its parents are the last commit on `main` and the previous release commit. The release commit gets the tag
 * v<version>, and the branch `release` is moved to it. The parameter `pluginTests` is a function that runs the plugin
 * tests on the tagged commit and returns their exit code. The branches `main` and `release` and the tag are pushed to
 * origin in one atomic push, only if the tests pass. If they fail, nothing is pushed, and the error message names the
 * commands that undo the release. After the push, the plugin for Codex CLI from the tagged commit is packed into a ZIP
 * file whose root is the plugin's root, for upload to OpenAI's plugin directory. The function returns the path to that file.
 */
export function publish({ root, version, message, build, pluginTests }) {
  const git = (args, env = process.env) => execFileSync("git", args, { cwd: root, encoding: "utf8", env, stdio: ["ignore", "pipe", "inherit"] }).trim();
  build();
  const index = mkdtempSync(join(tmpdir(), "release-"));
  let tree;
  try {
    const env = { ...process.env, GIT_INDEX_FILE: join(index, "index") };
    git(["read-tree", "HEAD"], env);
    git(["add", "-f", ...BUILT], env);
    tree = git(["write-tree"], env);
  } finally {
    rmSync(index, { recursive: true, force: true });
  }
  const previous = git(["ls-remote", "origin", "refs/heads/release"]).split(/\s/)[0];
  if (previous) git(["fetch", "-q", "origin", "release"]);
  const commit = git(["commit-tree", tree, "-p", "HEAD", ...(previous ? ["-p", previous] : []), ...message.flatMap((m) => ["-m", m])]);
  const tag = `v${version}`;
  git(["tag", tag, commit]);
  git(["branch", "-f", "release", commit]);
  if (pluginTests(tag) !== 0) {
    throw new Error(`the plugin tests failed on ${tag}, so nothing was pushed. To undo the release, run \`git tag -d ${tag}\`, \`git reset --hard HEAD^\` and \`git branch -f release origin/release\`. Then fix the defect and make the release again.`);
  }
  execFileSync("git", ["push", "--atomic", "origin", "main", "release", tag], { cwd: root, stdio: "inherit" });
  const zip = join(root, "dist", `specsheriff-codex-${version}.zip`);
  mkdirSync(join(root, "dist"), { recursive: true });
  git(["archive", "--format=zip", "-o", zip, `${tag}:skills/codex`]);
  return zip;
}
