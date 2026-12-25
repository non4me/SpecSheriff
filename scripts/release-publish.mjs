// The last steps of a release, as internal/release.md describes: the release commit on the `release` branch, its tag,
// the plugin tests on that tag, the push of the tag, from which GitHub Actions publishes the npm package `specsheriff`, and the push of the
// branch `release`, from which users get the plugins.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

/** The folder that holds the tarball of the npm package `specsheriff`, whose checksum the package-lock.json of each plugin names. */
export const TARBALL = "skills/tools/npm/tarball";

/** The folders and files that the build writes into the two plugins, and the folder of the tarball. On main, git ignores all of them. */
export const BUILT = [
  "skills/claude-code/agent", "skills/claude-code/guidelines", "skills/claude-code/package.json", "skills/claude-code/package-lock.json",
  "skills/codex/agent", "skills/codex/guidelines", "skills/codex/package.json", "skills/codex/package-lock.json",
  "skills/codex/skills", "skills/codex/hooks", "skills/codex/assets",
  TARBALL,
];

const gitIn = (root) => (args, env = process.env) => execFileSync("git", args, { cwd: root, encoding: "utf8", env, maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "inherit"] }).trim();

/** The version and the checksum of the npm package `specsheriff` that the given text of a plugin's package-lock.json names. */
const installedBy = (lock) => JSON.parse(lock).packages["node_modules/specsheriff"];

/** The checksum of version `version` of the npm package `specsheriff` in the npm registry, or null where the registry lacks that version. */
export async function checksumOnNpm(version, registry = "https://registry.npmjs.org") {
  const answer = await fetch(`${registry}/specsheriff/${version}`);
  if (answer.status === 404) return null;
  if (!answer.ok) throw new Error(`the npm registry answered with status ${answer.status}`);
  return (await answer.json()).dist.integrity;
}

/**
 * Takes the tarball of the npm package `specsheriff` from the release with the tag `tag` and returns the path to a copy of it. The npm registry never
 * accepts a version twice, so a release that leaves the tools' version unchanged contains the tarball of the previous release.
 */
export function tarballOf(root, tag) {
  const path = gitIn(root)(["ls-tree", "-r", "--name-only", tag, "--", TARBALL]);
  if (!path) throw new Error(`${tag} contains no tarball of the npm package specsheriff in ${TARBALL}`);
  const copy = join(mkdtempSync(join(tmpdir(), "tarball-")), basename(path));
  writeFileSync(copy, execFileSync("git", ["show", `${tag}:${path}`], { cwd: root, maxBuffer: 1 << 28 }));
  return copy;
}

/**
 * Publishes the release of version `version` from the repository at `root`. The last commit on the branch `main` of
 * that repository has the message `Release: <version>`. The parameter `build` is a function that writes the built files
 * into the folders of the two plugins, and the tarball of the npm package. The release commit contains the tree of the last commit on `main` and those
 * files. Its parents are the last commit on `main` and the previous release commit. The release commit gets the tag
 * v<version>, and the branch `release` is moved to it. The parameter `pluginTests` is a function that runs the plugin
 * tests on the tagged commit and returns their exit code. If the tests fail, nothing is pushed, and the error message names the
 * commands that undo the release. If they pass, `finish` completes the release.
 *
 * The npm registry may have the version of the npm package that the plugins install. If the checksum there differs from the one in the plugins'
 * package-lock.json, npm would refuse to install the package, so the function stops before it makes the release commit.
 */
export async function publish({ root, version, message, build, pluginTests, ...registry }) {
  const git = gitIn(root);
  build();
  const tools = installedBy(readFileSync(join(root, "skills/claude-code/package-lock.json"), "utf8"));
  const published = await (registry.checksumOnNpm ?? checksumOnNpm)(tools.version);
  if (published && published !== tools.integrity) {
    throw new Error(`the npm registry has version ${tools.version} of specsheriff with another checksum, and it never accepts a version twice. Remove the commit of this release with \`git reset --hard HEAD^\`, and make the release with a higher version of the SpecSheriff tools.`);
  }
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
  return finish({ root, version, ...registry });
}

/**
 * Completes the release of version `version`, whose commit is tagged in the repository at `root` and has passed the plugin tests. The function can be
 * called again after a failure, since each of its steps does nothing where it has already been done:
 * - it pushes the tag and the commit `Release: <version>` on `main` to origin in one atomic push. GitHub Actions then publishes the npm package from the tag;
 * - it asks the npm registry every `every` milliseconds, for at most `within` milliseconds, whether it has the npm package that the plugins install, with the
 *   checksum that their package-lock.json names;
 * - only then does it push the branch `release`, from which users' plugins are updated, because a plugin cannot work until the npm package can be installed;
 * - it packs the plugin for Codex CLI from the tagged commit into a ZIP file whose root is the plugin's root, for upload to OpenAI's plugin directory.
 *
 * The function returns the path to the ZIP file.
 */
export async function finish({ root, version, checksumOnNpm: ask = checksumOnNpm, every = 20_000, within = 30 * 60_000 }) {
  const git = gitIn(root);
  const push = (...refs) => execFileSync("git", ["push", "--atomic", "origin", ...refs], { cwd: root, stdio: "inherit" });
  const tag = `v${version}`;
  if (!git(["ls-remote", "origin", `refs/tags/${tag}`])) push(`${tag}^1:refs/heads/main`, tag);
  const tools = installedBy(git(["show", `${tag}:skills/claude-code/package-lock.json`]));
  for (const end = Date.now() + within; ; await sleep(every)) {
    // The registry may fail to answer once, and the next attempt then asks it again.
    const found = await ask(tools.version).catch((error) => error);
    if (found === tools.integrity) break;
    if (typeof found === "string") throw new Error(`the npm registry has version ${tools.version} of specsheriff with a checksum other than the one that the plugins of ${tag} name, so these plugins could not install it. The branch release was not pushed. Make a new release with a higher version of the SpecSheriff tools.`);
    if (Date.now() > end) {
      throw new Error(`the npm registry does not have version ${tools.version} of specsheriff yet${found ? ` (${found.message})` : ""}, so the branch release was not pushed, and users still get the previous release. See why the workflow has not published the npm package: https://github.com/non4me/SpecSheriff/actions/workflows/npm.yml. Run the workflow again if it failed, then complete the release with npm run release -- --finish.`);
    }
  }
  push(`${tag}^{commit}:refs/heads/release`);
  const zip = join(root, "dist", `specsheriff-codex-${version}.zip`);
  mkdirSync(join(root, "dist"), { recursive: true });
  git(["archive", "--format=zip", "-o", zip, `${tag}:skills/codex`]);
  return zip;
}
