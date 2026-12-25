// The release under test, published on the stand-in for GitHub. The profile's git configuration redirects every github.com
// URL to the stand-in. The guides' commands therefore run unchanged, and the project settings that `sheriff init` writes
// work unchanged.
import { execFileSync, execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { git } from "./agent.mjs";
import { startForge } from "./forge.mjs";
// The files that a release commit adds to the tree of `main`, among them the tarball of the npm package `specsheriff`.
import { BUILT, TARBALL } from "../../../scripts/release-publish.mjs";

/** The root of this repository. */
export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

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
 * Changes the SpecSheriff tools of the release in `dir`. The function `change(tools)` is called with the folder into which the
 * tarball of the npm package `specsheriff` is unpacked. The changed npm package is then packed into a new tarball, and each
 * plugin is made to name the version and the checksum of that tarball.
 */
export function changeTools(dir, change) {
  const folder = join(dir, TARBALL);
  const [earlier] = readdirSync(folder);
  // The name is relative, because the tar of Git for Windows takes the part of a path before a colon for the name of a machine.
  execFileSync("tar", ["-xzf", earlier], { cwd: folder, windowsHide: true });
  rmSync(join(folder, earlier));
  change(join(folder, "package"));
  const { version } = JSON.parse(readFileSync(join(folder, "package", "package.json"), "utf8"));
  execSync("npm pack ./package --ignore-scripts", { cwd: folder, stdio: "ignore", windowsHide: true });
  rmSync(join(folder, "package"), { recursive: true });
  const tarball = `specsheriff-${version}.tgz`;
  const integrity = `sha512-${createHash("sha512").update(readFileSync(join(folder, tarball))).digest("base64")}`;
  for (const plugin of ["claude-code", "codex"]) {
    const edit = (name, of) => {
      const file = join(dir, "skills", plugin, name);
      const data = JSON.parse(readFileSync(file, "utf8"));
      of(data);
      writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
    };
    edit("package.json", (manifest) => (manifest.dependencies.specsheriff = version));
    edit("package-lock.json", ({ packages }) => {
      packages[""].dependencies.specsheriff = version;
      Object.assign(packages["node_modules/specsheriff"], { version, resolved: `https://registry.npmjs.org/specsheriff/-/${tarball}`, integrity });
    });
  }
}

/**
 * Puts the tarball of the npm package `specsheriff` in the release in `dir` into npm's cache. npm looks for a tarball there by
 * its checksum before it asks the npm registry, which lacks a version that has not been published yet. A release up to 1.12.0
 * contains no tarball.
 */
function cacheTools(profile, dir) {
  const folder = join(dir, TARBALL);
  if (!existsSync(folder)) return;
  for (const name of readdirSync(folder)) execSync(`npm cache add "${join(folder, name)}"`, { cwd: profile.dir, env: profile.env, stdio: ["ignore", "ignore", "inherit"], windowsHide: true });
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
  cacheTools(profile, src);
  if (!ref || change) {
    await must(git(profile, src, "add", "-A"));
    if (!ref) await must(git(profile, src, "add", "-f", ...BUILT));
    await must(git(profile, src, "commit", "-q", "--allow-empty", "-m", "The release under test"));
  }
  await must(git(profile, src, "push", "-q", "-f", bare, "HEAD:refs/heads/release", ...tags.map((tag) => `HEAD:refs/tags/${tag}`)));
  return bare;
}
