// The release under test, published on the stand-in for GitHub. The profile's git configuration redirects every github.com
// URL to the stand-in. The guides' commands therefore run unchanged, and the project settings that `sheriff init` writes
// work unchanged.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { git } from "./agent.mjs";
import { startForge } from "./forge.mjs";

/** The root of this repository. */
export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

/** The files that the build writes into the two plugins and that a release commit adds to the tree of `main`, as `scripts/release.mjs` adds them. */
const BUILT = ["skills/claude-code/tools", "skills/codex/skills", "skills/codex/hooks", "skills/codex/tools"];

async function must(pending) {
  const r = await pending;
  if (r.status !== 0) throw new Error(`git failed:\n${r.stdout}${r.stderr}`);
  return r;
}

/**
 * Starts the stand-in for GitHub for a profile and redirects every github.com URL to it. Returns the running stand-in and
 * the folder of its bare repositories, in which the repository `owner/name` is stored as `owner/name.git`.
 */
export async function startGitHub(profile) {
  const folder = join(profile.dir, "forge");
  mkdirSync(folder, { recursive: true });
  const forge = await startForge(folder);
  for (const from of ["https://github.com/", "git@github.com:", "ssh://git@github.com/"]) {
    await must(git(profile, profile.dir, "config", "--global", "--add", `url.${forge.url}/.insteadOf`, from));
  }
  return { ...forge, folder };
}

/**
 * The tag of the release that came before the release under test. If the environment variable `PLUGIN_TESTS_RELEASE`
 * names the release under test, it is the tag of the release before that one. If the variable is not set, it is the tag of
 * this repository's latest release.
 */
export function previousRelease() {
  const tags = execFileSync("git", ["tag", "--list", "v*", "--sort=-v:refname"], { cwd: ROOT, encoding: "utf8", windowsHide: true }).split(/\r?\n/).filter(Boolean);
  const under = process.env.PLUGIN_TESTS_RELEASE;
  if (!under) return tags[0];
  const at = tags.indexOf(under);
  if (at < 0 || at === tags.length - 1) throw new Error(`no release of this repository comes before ${under}`);
  return tags[at + 1];
}

/**
 * Publishes a release on the branch `release` of `non4me/SpecSheriff` on the stand-in for GitHub.
 * - With `ref`, the release is the commit of this repository that `ref` names. `ref` can be, for example, the tag of an
 *   earlier release.
 * - Without `ref`, the release is the commit that the environment variable `PLUGIN_TESTS_RELEASE` names, if the variable
 *   is set, and otherwise HEAD with the plugins' built files from the working tree.
 * An optional function `change(dir)` is called with the release's folder before the release's files are committed, and
 * can change them, for example to rename the marketplace of the plugin for Claude Code. Each name in `tags` becomes a tag
 * on the release's commit.
 */
export async function publishRelease(profile, github, { ref = process.env.PLUGIN_TESTS_RELEASE, change, tags = [] } = {}) {
  const owner = join(github.folder, "non4me");
  mkdirSync(owner, { recursive: true });
  const bare = join(owner, "SpecSheriff.git");
  if (!existsSync(bare)) await must(git(profile, owner, "init", "-q", "--bare", "SpecSheriff.git"));
  const src = join(profile.dir, `release-${Date.now()}`);
  // The release is made in a clone of this repository, so that this repository's own git hooks never run on what the test
  // commits and pushes.
  await must(git(profile, profile.dir, "clone", "-q", "--shared", ROOT, src));
  if (ref) await must(git(profile, src, "checkout", "-q", "--detach", ref));
  else for (const path of BUILT) cpSync(join(ROOT, path), join(src, path), { recursive: true });
  if (change) await change(src);
  if (!ref || change) {
    await must(git(profile, src, "add", "-A"));
    if (!ref) await must(git(profile, src, "add", "-f", ...BUILT));
    await must(git(profile, src, "commit", "-q", "--allow-empty", "-m", "The release under test"));
  }
  await must(git(profile, src, "push", "-q", "-f", bare, "HEAD:refs/heads/release", ...tags.map((tag) => `HEAD:refs/tags/${tag}`)));
  return bare;
}
