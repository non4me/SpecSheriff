// End-to-end tests of scripts/release.mjs, scripts/release-files.mjs and scripts/release-publish.mjs. Each test of release.mjs runs
// the script in a temporary git repository that holds the files of every part and has a previous release. Together, these tests check
// the versions that the script computes and the cases in which the script refuses to make a release. Each test of
// release-files.mjs writes a release's versions into a temporary directory laid out like this repository's root. The tests of
// release-publish.mjs publish a release to a bare repository that stands in for GitHub, with a function that stands in for the npm registry.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("./release.mjs", import.meta.url));
/** A sid built by repeating one character of the sid alphabet, so that this file contains no literal sid. */
const sid = (c) => `s-${c.repeat(15)}`;
const rule = (c, title, status = "approved") => ({ sid: sid(c), location: "", kind: "TextRule", title, status, text: `${title}.`, refs: [] });
const specFile = (nodes) => ({ schemaVersion: 1, scope: "_guidelines", section: "", nodes });

function git(dir, ...args) {
  const r = spawnSync("git", args, { cwd: dir, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
}
function write(dir, path, content) {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), typeof content === "string" ? content : `${JSON.stringify(content, null, 2)}\n`);
}
const commitAll = (dir, message) => { git(dir, "add", "-A"); git(dir, "commit", "-qm", message); };

/** Writes a release's versions, commits `Release: <version>` on main, and tags a release commit made on top of it. */
function release(dir, version) {
  for (const path of ["skills/tools/package.json", "skills/claude-code/.claude-plugin/plugin.json", "skills/codex/.codex-plugin/plugin.json"]) {
    write(dir, path, { ...JSON.parse(readFileSync(join(dir, path), "utf8")), version });
  }
  write(dir, "skills/pytest-specsheriff/pyproject.toml", `[project]\nname = "pytest-specsheriff"\nversion = "${version}"\n`);
  commitAll(dir, `Release: ${version}`);
  const commit = git(dir, "commit-tree", "HEAD^{tree}", "-p", "HEAD", "-m", `Release ${version}`);
  git(dir, "tag", `v${version}`, commit);
}

/** A repository with the files of every part on main, released as 0.9.0 unless `tagged` is false. */
function repository(t, { tagged = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "release-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.email", "release@example.com");
  git(dir, "config", "user.name", "Release");
  git(dir, "config", "core.autocrlf", "false");
  git(dir, "config", "core.hooksPath", join(dir, ".git", "no-hooks"));
  write(dir, "package.json", { name: "SpecSheriff", private: true });
  write(dir, "specs/_guidelines/spec.json", specFile([rule("2", "A rule of the base")]));
  write(dir, "specs/_guidelines/tools.json", specFile([]));
  write(dir, "skills/tools/package.json", { name: "specsheriff-tools", version: "0.9.0" });
  write(dir, "skills/claude-code/.claude-plugin/plugin.json", { name: "specsheriff", version: "0.9.0" });
  write(dir, "skills/codex/.codex-plugin/plugin.json", { name: "specsheriff", version: "0.9.0" });
  write(dir, "skills/codex/README.md", "The guide.\n");
  write(dir, "docs/README.md", "The docs.\n");
  if (tagged) release(dir, "0.9.0");
  else commitAll(dir, "The first commit");
  return dir;
}

const run = (dir, ...args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd: dir, encoding: "utf8" });

test("a changed rule gives minor versions", (t) => {
  const dir = repository(t);
  write(dir, "specs/_guidelines/spec.json", specFile([{ ...rule("2", "A rule of the base"), text: "A rule of the base, reworded." }]));
  commitAll(dir, "SpecSheriff guidelines: a rule reworded");
  const r = run(dir, "--dry-run");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.split("\n")[0], "project 0.10.0, guidelines 0.10.0, tools 0.10.0, plugin 0.10.0");
  assert.ok(r.stdout.includes("## [0.10.0] - "));
  assert.ok(r.stdout.includes("- A rule of the base"));
  assert.equal(git(dir, "status", "--porcelain"), "");
});

test("a file that belongs to the plugin gives the plugin and the project a patch", (t) => {
  const dir = repository(t);
  write(dir, "skills/codex/README.md", "The guide, corrected.\n");
  commitAll(dir, "Guides: a sentence corrected");
  const r = run(dir, "--dry-run");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.split("\n")[0], "project 0.9.1, guidelines 0.9.0, tools 0.9.0, plugin 0.9.1");
});

test("the release with the highest version is the base", (t) => {
  const dir = repository(t);
  write(dir, "docs/README.md", "The docs, longer.\n");
  commitAll(dir, "Docs: a paragraph added");
  release(dir, "0.10.0");
  write(dir, "skills/codex/README.md", "The guide, corrected.\n");
  commitAll(dir, "Guides: a sentence corrected");
  const r = run(dir, "--dry-run");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.split("\n")[0], "project 0.10.1, guidelines 0.10.0, tools 0.10.0, plugin 0.10.1");
  assert.ok(!r.stdout.includes("Docs: a paragraph added"));
});

test("a repository with no release tag stops the release", (t) => {
  const dir = repository(t, { tagged: false });
  const r = run(dir, "--dry-run");
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /no release tag v<major>\.<minor>\.<patch>/);
});

test("a release with nothing changed since the previous one stops", (t) => {
  const dir = repository(t);
  const r = run(dir, "--dry-run");
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /nothing changed since v0\.9\.0/);
});

test("a draft rule stops the release, named by its sid", (t) => {
  const dir = repository(t);
  write(dir, "specs/_guidelines/spec.json", specFile([rule("2", "A rule of the base"), rule("3", "A new rule", "draft")]));
  commitAll(dir, "SpecSheriff guidelines: a rule drafted");
  const r = run(dir, "--dry-run");
  assert.notEqual(r.status, 0);
  assert.ok(r.stderr.includes(sid("3")));
});

test("a version named on the command line is refused, with the options named", (t) => {
  const dir = repository(t);
  const r = run(dir, "1.0.0");
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /--major.*--notes.*--dry-run/s);
});

test("a major version without notes writes the generated entry as a draft and changes nothing", (t) => {
  const dir = repository(t);
  write(dir, "docs/README.md", "The docs, longer.\n");
  commitAll(dir, "Docs: a paragraph added");
  const r = run(dir, "--major");
  assert.equal(r.status, 0, r.stderr);
  const draft = join(dir, ".git", "specsheriff", "release-notes-1.0.0.md");
  assert.ok(existsSync(draft));
  assert.ok(readFileSync(draft, "utf8").startsWith("## [1.0.0] - "));
  assert.ok(r.stdout.includes("release-notes-1.0.0.md"));
  assert.equal(git(dir, "status", "--porcelain"), "");
  assert.deepEqual(git(dir, "tag", "--list"), "v0.9.0");
});

test("the file release of the built npm package names the versions of the SpecSheriff tools and of the guidelines", () => {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const json = (path) => JSON.parse(readFileSync(join(root, path), "utf8"));
  const tools = json("skills/tools/package.json").version;
  const [first, second] = readFileSync(join(root, "skills/tools/npm/package/release"), "utf8").split("\n");
  assert.match(first, /^\d+\.\d+\.\d+ built \S+$/);
  assert.equal(first.split(" ")[0], tools);
  assert.equal(second, `guidelines ${json("package.json").guidelinesVersion}, tools ${tools}`);
});

/** The checksum of the file at `path`, as a package-lock.json states it. */
const checksum = (path) => `sha512-${createHash("sha512").update(readFileSync(path)).digest("base64")}`;

test("a build given the tarball of an earlier release makes plugins that install that very tarball", (t) => {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), "release-build-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const left = new Set(["node_modules", "npm", "test"].map((name) => join(root, "skills/tools", name)).concat(["claude-code", "codex"].map((plugin) => join(root, "skills", plugin, "node_modules"))));
  for (const path of ["skills/tools", "skills/claude-code", "skills/codex", "specs", "package.json", "package-lock.json", "LICENSE", ".github"]) {
    cpSync(join(root, path), join(dir, path), { recursive: true, filter: (from) => !left.has(from) });
  }
  mkdirSync(join(dir, "skills/tools/npm"));
  cpSync(join(root, "skills/tools/npm/README.md"), join(dir, "skills/tools/npm/README.md"));
  symlinkSync(join(root, "node_modules"), join(dir, "node_modules"), "junction");
  const [name] = readdirSync(join(root, "skills/tools/npm/tarball"));
  const earlier = join(dir, name);
  cpSync(join(root, "skills/tools/npm/tarball", name), earlier);
  const built = spawnSync(process.execPath, ["skills/tools/scripts/copy-assets.mjs"], { cwd: dir, encoding: "utf8", env: { ...process.env, SPECSHERIFF_TARBALL: earlier } });
  assert.equal(built.status, 0, built.stderr);
  assert.deepEqual(readdirSync(join(dir, "skills/tools/npm/tarball")), [name]);
  assert.equal(checksum(join(dir, "skills/tools/npm/tarball", name)), checksum(earlier));
  const release = (path) => readFileSync(join(path, "release"), "utf8");
  for (const plugin of ["claude-code", "codex"]) {
    const { packages } = JSON.parse(readFileSync(join(dir, "skills", plugin, "package-lock.json"), "utf8"));
    assert.equal(packages["node_modules/specsheriff"].integrity, checksum(earlier), plugin);
    assert.equal(release(join(dir, "skills", plugin, "node_modules/specsheriff")), release(join(root, "skills/tools/npm/package")), plugin);
  }
});

test("a build given the tarball of another version of the SpecSheriff tools stops", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "release-build-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  write(dir, "specsheriff-0.0.1.tgz", "");
  const root = fileURLToPath(new URL("..", import.meta.url));
  const built = spawnSync(process.execPath, [join(root, "skills/tools/scripts/copy-assets.mjs")], { encoding: "utf8", env: { ...process.env, SPECSHERIFF_TARBALL: join(dir, "specsheriff-0.0.1.tgz") } });
  assert.notEqual(built.status, 0);
  assert.match(built.stderr, /specsheriff-0\.0\.1\.tgz is not the tarball of version /);
});

/** A temporary directory laid out like this repository's root, with every file into which a release writes a version. */
function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), "release-files-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  write(dir, "package.json", { name: "SpecSheriff", version: "0.9.0", guidelinesVersion: "0.9.0", private: true, workspaces: ["skills/tools"] });
  write(dir, "package-lock.json", {
    name: "SpecSheriff", version: "0.9.0", lockfileVersion: 3, requires: true,
    packages: {
      "": { name: "SpecSheriff", version: "0.9.0", workspaces: ["skills/tools"] },
      "node_modules/specsheriff-tools": { resolved: "skills/tools", link: true },
      "skills/tools": { name: "specsheriff-tools", version: "0.9.0" },
    },
  });
  write(dir, "skills/tools/package.json", { name: "specsheriff-tools", version: "0.9.0" });
  write(dir, "skills/claude-code/.claude-plugin/plugin.json", { name: "specsheriff", version: "0.9.0" });
  for (const harness of ["cursor", "grok", "antigravity"]) write(dir, `skills/claude-code/.${harness}-plugin/plugin.json`, { name: "specsheriff", version: "0.9.0" });
  write(dir, "skills/codex/.codex-plugin/plugin.json", { name: "specsheriff", version: "0.9.0" });
  write(dir, "skills/pytest-specsheriff/pyproject.toml", `[project]\nname = "pytest-specsheriff"\nversion = "0.9.0"\n`);
  write(dir, "skills/claude-code/README.md", "npm install --ignore-scripts specsheriff@0.9.0\n");
  return dir;
}
const read = (dir, path) => readFileSync(join(dir, path), "utf8");
const versionIn = (dir, path) => JSON.parse(read(dir, path)).version;

test("a release that does not raise the tools' version writes every other version and the changelog", async (t) => {
  const { writeVersions } = await import("./release-files.mjs");
  const dir = workspace(t);
  writeVersions(dir, { project: "0.9.1", guidelines: "0.9.0", tools: "0.9.0", plugin: "0.9.1" }, "## [0.9.1] - 2026-12-02\n\nThe entry.\n");
  assert.equal(versionIn(dir, "skills/tools/package.json"), "0.9.0");
  for (const harness of ["claude", "cursor", "grok", "antigravity"]) assert.equal(versionIn(dir, `skills/claude-code/.${harness}-plugin/plugin.json`), "0.9.1", harness);
  assert.equal(versionIn(dir, "skills/codex/.codex-plugin/plugin.json"), "0.9.1");
  assert.equal(versionIn(dir, "package.json"), "0.9.1");
  assert.equal(JSON.parse(read(dir, "package.json")).guidelinesVersion, "0.9.0");
  assert.equal(versionIn(dir, "package-lock.json"), "0.9.1");
  assert.equal(JSON.parse(read(dir, "package-lock.json")).packages[""].version, "0.9.1");
  assert.equal(read(dir, "skills/claude-code/README.md"), "npm install --ignore-scripts specsheriff@0.9.0\n");
  assert.ok(read(dir, "CHANGELOG.md").includes("## [0.9.1] - 2026-12-02\n\nThe entry.\n"));
});

test("a release that raises the tools' version writes it into their package, the lock, the plugin for pytest and the guide's recipe for CI", async (t) => {
  const { writeVersions } = await import("./release-files.mjs");
  const dir = workspace(t);
  writeVersions(dir, { project: "0.10.0", guidelines: "0.10.0", tools: "0.10.0", plugin: "0.10.0" }, "## [0.10.0] - 2026-12-02\n\nThe entry.\n");
  assert.equal(versionIn(dir, "skills/tools/package.json"), "0.10.0");
  assert.equal(JSON.parse(read(dir, "package-lock.json")).packages["skills/tools"].version, "0.10.0");
  assert.match(read(dir, "skills/pytest-specsheriff/pyproject.toml"), /^version = "0\.10\.0"$/m);
  assert.equal(read(dir, "skills/claude-code/README.md"), "npm install --ignore-scripts specsheriff@0.10.0\n");
});

test("a file moved from the plugins to a folder under no part gives the plugins a patch", (t) => {
  const dir = repository(t);
  mkdirSync(join(dir, "internal"));
  git(dir, "mv", "skills/codex/README.md", "internal/README.md");
  commitAll(dir, "Guides: the Codex guide moved");
  const r = run(dir, "--dry-run");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.split("\n")[0], "project 0.9.1, guidelines 0.9.0, tools 0.9.0, plugin 0.9.1");
});

test("a file of the plugins whose name has non-ASCII characters gives the plugins a patch", (t) => {
  const dir = repository(t);
  write(dir, "skills/codex/Руководство.md", "Руководство.\n");
  commitAll(dir, "Guides: a guide in Russian");
  const r = run(dir, "--dry-run");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.split("\n")[0], "project 0.9.1, guidelines 0.9.0, tools 0.9.0, plugin 0.9.1");
});

test("the root package-lock.json belongs to the tools, since it pins the versions of the packages that the plugins ship", (t) => {
  const dir = repository(t);
  write(dir, "package-lock.json", { name: "SpecSheriff", lockfileVersion: 3, packages: { "node_modules/ajv": { version: "8.17.2" } } });
  commitAll(dir, "Build: ajv updated");
  const r = run(dir, "--dry-run");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.split("\n")[0], "project 0.9.1, guidelines 0.9.0, tools 0.9.1, plugin 0.9.1");
});

test("a merge commit is left out of the changelog, and the commits it merges are listed", (t) => {
  const dir = repository(t);
  git(dir, "checkout", "-q", "-b", "side");
  write(dir, "docs/README.md", "The docs, longer.\n");
  commitAll(dir, "Docs: a paragraph added");
  git(dir, "checkout", "-q", "main");
  git(dir, "merge", "-q", "--no-ff", "-m", "Merge branch 'side'", "side");
  const r = run(dir, "--dry-run");
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes("- Docs: a paragraph added"));
  assert.ok(!r.stdout.includes("Merge branch"));
});

test("a release tag whose commit `Release: <version>` is not in the history of main stops the release, saying how to delete the tag", (t) => {
  const dir = repository(t);
  git(dir, "checkout", "-q", "-b", "other");
  write(dir, "docs/README.md", "Written elsewhere.\n");
  commitAll(dir, "Docs: written elsewhere");
  release(dir, "0.10.0");
  git(dir, "checkout", "-q", "main");
  write(dir, "skills/codex/README.md", "The guide, corrected.\n");
  commitAll(dir, "Guides: a sentence corrected");
  const r = run(dir, "--dry-run");
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /v0\.10\.0/);
  assert.ok(r.stderr.includes("git tag -d v0.10.0"));
});

test("a release that stopped after its commit `Release: <version>` stops the next release until that commit is removed", (t) => {
  const dir = repository(t);
  write(dir, "docs/README.md", "The docs, longer.\n");
  commitAll(dir, "Docs: a paragraph added");
  write(dir, "CHANGELOG.md", "# Changelog\n");
  commitAll(dir, "Release: 0.9.1");
  const r = run(dir, "--dry-run");
  assert.notEqual(r.status, 0);
  assert.ok(r.stderr.includes("Release: 0.9.1"));
  assert.ok(r.stderr.includes("git reset --hard HEAD^"));
});

test("a previous release whose tag is not on origin stops the release, saying how to finish its push", (t) => {
  const dir = repository(t);
  const origin = mkdtempSync(join(tmpdir(), "origin-"));
  t.after(() => rmSync(origin, { recursive: true, force: true }));
  git(origin, "init", "-q", "--bare");
  git(dir, "remote", "add", "origin", origin);
  git(dir, "push", "-q", "origin", "main", "v0.9.0");
  write(dir, "docs/README.md", "The docs, longer.\n");
  commitAll(dir, "Docs: a paragraph added");
  release(dir, "0.9.1");
  write(dir, "skills/codex/README.md", "The guide, corrected.\n");
  commitAll(dir, "Guides: a sentence corrected");
  const r = run(dir, "--dry-run");
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /v0\.9\.1 is tagged here but not on origin/);
  assert.ok(r.stderr.includes("npm run release -- --finish"));
});

test("a previous release that is on origin, with the branch release at its tag, does not stop the release, and one with that branch elsewhere does, saying how to finish it", (t) => {
  const dir = repository(t);
  const origin = mkdtempSync(join(tmpdir(), "origin-"));
  t.after(() => rmSync(origin, { recursive: true, force: true }));
  git(origin, "init", "-q", "--bare");
  git(dir, "remote", "add", "origin", origin);
  git(dir, "push", "-q", "origin", "main", "v0.9.0");
  write(dir, "skills/codex/README.md", "The guide, corrected.\n");
  commitAll(dir, "Guides: a sentence corrected");
  const unfinished = run(dir, "--dry-run");
  assert.notEqual(unfinished.status, 0);
  assert.match(unfinished.stderr, /the branch release on origin does not point to v0\.9\.0/);
  assert.ok(unfinished.stderr.includes("npm run release -- --finish"));
  git(dir, "push", "-q", "origin", "v0.9.0^{commit}:refs/heads/release");
  const r = run(dir, "--dry-run");
  assert.equal(r.status, 0, r.stderr);
});

/** The path of a file that holds the given notes, in a temporary directory outside the test's repository. The directory is removed after the test. */
function notesFile(t, text) {
  const dir = mkdtempSync(join(tmpdir(), "notes-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  write(dir, "notes.md", text);
  return join(dir, "notes.md");
}

test("--notes without --major is refused", (t) => {
  const dir = repository(t);
  write(dir, "docs/README.md", "The docs, longer.\n");
  commitAll(dir, "Docs: a paragraph added");
  const r = run(dir, "--dry-run", "--notes", notesFile(t, "## [0.9.1] - 2026-12-02\n\nThe entry.\n"));
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /--notes.*--major/);
});

test("notes that name a sid or the number of a node stop the release before anything is built", (t) => {
  const dir = repository(t);
  write(dir, "docs/README.md", "The docs, longer.\n");
  commitAll(dir, "Docs: a paragraph added");
  // The number of a node is built here, so that this file cites no node by its number.
  for (const named of [sid("4"), ["§", "3.2"].join("")]) {
    const r = run(dir, "--dry-run", "--major", "--notes", notesFile(t, `## [1.0.0] - 2026-12-02\n\nSee ${named}.\n`));
    assert.notEqual(r.status, 0, named);
    assert.ok(r.stderr.includes(named), named);
    assert.match(r.stderr, /sheriff citations/, named);
  }
});

test("notes that open with the heading of another version stop the release", (t) => {
  const dir = repository(t);
  write(dir, "docs/README.md", "The docs, longer.\n");
  commitAll(dir, "Docs: a paragraph added");
  const r = run(dir, "--dry-run", "--major", "--notes", notesFile(t, "## [2.0.0] - 2026-12-02\n\nThe entry.\n"));
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /## \[1\.0\.0\] - /);
});

test("notes with the version's heading are the entry, ending with one newline", (t) => {
  const dir = repository(t);
  write(dir, "docs/README.md", "The docs, longer.\n");
  commitAll(dir, "Docs: a paragraph added");
  const r = run(dir, "--dry-run", "--major", "--notes", notesFile(t, "## [1.0.0] - 2026-12-02\n\nThe rewritten entry."));
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.endsWith("## [1.0.0] - 2026-12-02\n\nThe rewritten entry.\n\n"));
});

/**
 * A repository with release 0.9.0, whose branches `main` and `release` and tag v0.9.0 have been pushed to a bare
 * origin. Two commits are then made on main: one that corrects a guide, and `Release: 0.9.1`. In this state,
 * `npm run release` creates the release commit.
 */
function readyToPublish(t) {
  const dir = repository(t);
  const origin = mkdtempSync(join(tmpdir(), "origin-"));
  t.after(() => rmSync(origin, { recursive: true, force: true }));
  git(origin, "init", "-q", "--bare");
  git(dir, "remote", "add", "origin", origin);
  git(dir, "branch", "release", "v0.9.0");
  git(dir, "push", "-q", "origin", "main", "release", "v0.9.0");
  write(dir, "skills/codex/README.md", "The guide, corrected.\n");
  // On main, as in this repository, git ignores what the build writes.
  write(dir, ".gitignore", BUILT.map((path) => `/${path}\n`).join(""));
  commitAll(dir, "Guides: a sentence corrected");
  write(dir, "CHANGELOG.md", "# Changelog\n");
  commitAll(dir, "Release: 0.9.1");
  return { dir, origin };
}
const LOCKS = ["skills/claude-code/package-lock.json", "skills/codex/package-lock.json"];
const BUILT = [
  ...LOCKS,
  "skills/claude-code/agent", "skills/claude-code/guidelines/spec.json", "skills/claude-code/package.json",
  "skills/codex/agent", "skills/codex/guidelines/spec.json", "skills/codex/package.json",
  "skills/codex/skills/spec/SKILL.md", "skills/codex/hooks/hook.mjs", "skills/codex/assets/specsheriff.svg",
  "skills/tools/npm/tarball/specsheriff-0.9.0.tgz",
];
const CHECKSUM = "sha512-the checksum of the tarball";
const contentOf = (path) => (LOCKS.includes(path) ? `${JSON.stringify({ packages: { "node_modules/specsheriff": { version: "0.9.0", integrity: CHECKSUM } } }, null, 2)}\n` : `built ${path}\n`);
const build = (dir) => () => { for (const path of BUILT) write(dir, path, contentOf(path)); };
const MESSAGE = ["Release 0.9.1: the plugins", "Guidelines 0.9.0, tools 0.9.0, plugin 0.9.1."];
/** What each test of `publish` gives it. The npm registry has the npm package from the start, as after a release that left the tools' version unchanged. */
const given = (dir) => ({ root: dir, version: "0.9.1", message: MESSAGE, build: build(dir), pluginTests: () => 0, checksumOnNpm: async () => CHECKSUM, every: 1, within: 2000 });

test("the release runs the plugin tests on its tag before it pushes, then pushes main and the tag, and moves the branch release on origin only once the npm registry has the tarball", async (t) => {
  const { publish } = await import("./release-publish.mjs");
  const { dir, origin } = readyToPublish(t);
  const main = git(dir, "rev-parse", "main");
  const previous = git(origin, "rev-parse", "release");
  const tested = [];
  const asked = [];
  await publish({ ...given(dir), pluginTests: (tag) => {
    tested.push({ tag, here: git(dir, "rev-parse", `${tag}^{commit}`), release: git(dir, "rev-parse", "release"), onOrigin: git(dir, "ls-remote", "origin", `refs/tags/${tag}`) });
    return 0;
  }, checksumOnNpm: async (version) => {
    asked.push({ version, tested: tested.length, tag: git(origin, "tag", "--list", "v0.9.1"), main: git(origin, "rev-parse", "main"), release: git(origin, "rev-parse", "release") });
    if (asked.length === 3) throw new Error("the npm registry does not answer");
    return asked.length < 5 ? null : CHECKSUM;
  } });
  assert.equal(tested.length, 1);
  assert.equal(tested[0].tag, "v0.9.1");
  assert.equal(tested[0].release, tested[0].here);
  assert.equal(tested[0].onOrigin, "");
  // The registry is asked once before the plugin tests, and after them until it has the tarball, even where it once does not answer.
  assert.deepEqual(asked.map((a) => a.version), Array(5).fill("0.9.0"));
  assert.deepEqual(asked.map((a) => a.tested), [0, 1, 1, 1, 1]);
  for (const a of asked.slice(1)) assert.deepEqual([a.tag, a.main, a.release], ["v0.9.1", main, previous]);
  const released = git(origin, "rev-parse", "v0.9.1^{commit}");
  assert.equal(released, tested[0].here);
  assert.equal(git(origin, "rev-parse", "release"), released);
  assert.equal(git(origin, "rev-parse", "main"), main);
  assert.deepEqual(git(origin, "rev-list", "--parents", "-n", "1", released).split(" ").slice(1), [main, git(origin, "rev-parse", "v0.9.0^{commit}")]);
  for (const path of BUILT) assert.equal(git(origin, "show", `${released}:${path}`), contentOf(path).trim());
});

test("where the npm registry has the version with another checksum, the release stops before its tag, with nothing pushed", async (t) => {
  const { publish } = await import("./release-publish.mjs");
  const { dir, origin } = readyToPublish(t);
  const before = git(origin, "for-each-ref");
  await assert.rejects(publish({ ...given(dir), checksumOnNpm: async () => "sha512-another" }), /the npm registry has version 0\.9\.0 of specsheriff with another checksum/);
  assert.equal(git(origin, "for-each-ref"), before);
  assert.equal(git(dir, "tag", "--list", "v0.9.1"), "");
});

test("where the npm registry does not get the tarball in time, the branch release on origin stays, the next release stops, and finishing the release completes it", async (t) => {
  const { finish, publish } = await import("./release-publish.mjs");
  const { dir, origin } = readyToPublish(t);
  const previous = git(origin, "rev-parse", "release");
  await assert.rejects(publish({ ...given(dir), checksumOnNpm: async () => null, within: 20 }), (error) => {
    assert.match(error.message, /the npm registry does not have version 0\.9\.0 of specsheriff yet/);
    assert.ok(error.message.includes("npm run release -- --finish"));
    return true;
  });
  assert.equal(git(origin, "tag", "--list", "v0.9.1"), "v0.9.1");
  assert.equal(git(origin, "rev-parse", "release"), previous);
  const r = run(dir, "--dry-run");
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /the branch release on origin does not point to v0\.9\.1/);
  // Work on main may go on before the release is finished.
  write(dir, "docs/README.md", "The docs, longer.\n");
  commitAll(dir, "Docs: a paragraph added");
  const zip = await finish({ root: dir, version: "0.9.1", checksumOnNpm: async () => CHECKSUM, every: 1, within: 2000 });
  assert.equal(git(origin, "rev-parse", "release"), git(dir, "rev-parse", "v0.9.1^{commit}"));
  assert.equal(git(origin, "rev-parse", "main"), git(dir, "rev-parse", "main^"));
  assert.ok(existsSync(zip));
});

test("a release whose push of main and the tag failed is finished with that push", async (t) => {
  const { finish, publish } = await import("./release-publish.mjs");
  const { dir, origin } = readyToPublish(t);
  write(origin, "hooks/pre-receive", "#!/bin/sh\nexit 1\n");
  spawnSync("chmod", ["+x", join(origin, "hooks/pre-receive")]);
  await assert.rejects(publish(given(dir)));
  assert.equal(git(origin, "tag", "--list", "v0.9.1"), "");
  rmSync(join(origin, "hooks/pre-receive"));
  await finish({ root: dir, version: "0.9.1", checksumOnNpm: async () => CHECKSUM });
  assert.equal(git(origin, "rev-parse", "main"), git(dir, "rev-parse", "main"));
  assert.equal(git(origin, "rev-parse", "release"), git(dir, "rev-parse", "v0.9.1^{commit}"));
});

test("the checksum of a version comes from the npm registry, is null where the registry lacks the version, and any other answer is an error", async (t) => {
  const { checksumOnNpm } = await import("./release-publish.mjs");
  const server = createServer((request, response) => {
    if (request.url === "/specsheriff/0.9.0") response.end(JSON.stringify({ version: "0.9.0", dist: { integrity: CHECKSUM } }));
    else response.writeHead(request.url === "/specsheriff/0.9.1" ? 404 : 503).end("{}");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const registry = `http://127.0.0.1:${server.address().port}`;
  assert.equal(await checksumOnNpm("0.9.0", registry), CHECKSUM);
  assert.equal(await checksumOnNpm("0.9.1", registry), null);
  await assert.rejects(checksumOnNpm("0.9.2", registry), /503/);
});

test("a release that leaves the tools' version unchanged takes the tarball of the previous release, byte for byte", async (t) => {
  const { tarballOf } = await import("./release-publish.mjs");
  const dir = repository(t, { tagged: false });
  const bytes = Buffer.from([0x1f, 0x8b, 0x00, 0xff, 0x0d, 0x0a, 0x80]);
  mkdirSync(join(dir, "skills/tools/npm/tarball"), { recursive: true });
  writeFileSync(join(dir, "skills/tools/npm/tarball/specsheriff-0.9.0.tgz"), bytes);
  release(dir, "0.9.0");
  const path = tarballOf(dir, "v0.9.0");
  assert.match(path, /[\\/]specsheriff-0\.9\.0\.tgz$/);
  assert.deepEqual(readFileSync(path), bytes);
});

test("after the push, the release writes the ZIP of the plugin for Codex CLI from its tag, with the plugin's root at the root of the archive", async (t) => {
  const { publish } = await import("./release-publish.mjs");
  const { dir } = readyToPublish(t);
  const zip = await publish(given(dir));
  assert.equal(zip, join(dir, "dist", "specsheriff-codex-0.9.1.zip"));
  const expected = join(dir, "expected.zip");
  git(dir, "archive", "--format=zip", "-o", expected, "v0.9.1:skills/codex");
  // The name and the CRC-32 checksum of each of the archive's entries, read from its central directory: each record starts with the
  // signature 0x02014b50, holds the checksum at offset 16, the length of the name at offset 28 and the name at offset 46. The
  // archives are not compared byte by byte, since `git archive` writes into each entry the time at which it makes the archive.
  const entriesOf = (path) => {
    const bytes = readFileSync(path);
    const signature = Buffer.from([0x50, 0x4b, 0x01, 0x02]);
    const entries = [];
    for (let at = bytes.indexOf(signature); at >= 0; at = bytes.indexOf(signature, at + 46)) {
      entries.push({ name: bytes.toString("utf8", at + 46, at + 46 + bytes.readUInt16LE(at + 28)), checksum: bytes.readUInt32LE(at + 16) });
    }
    return entries;
  };
  const entries = entriesOf(zip);
  assert.deepEqual(entries, entriesOf(expected));
  const names = entries.map((entry) => entry.name);
  for (const path of [".codex-plugin/plugin.json", "agent", "assets/specsheriff.svg", "guidelines/spec.json", "hooks/hook.mjs", "package-lock.json", "skills/spec/SKILL.md"]) assert.ok(names.includes(path), `the archive lacks ${path}`);
  assert.deepEqual(names.filter((name) => name.startsWith("skills/codex/")), []);
});

test("a failure of the plugin tests pushes nothing and names the commands that undo the release", async (t) => {
  const { publish } = await import("./release-publish.mjs");
  const { dir, origin } = readyToPublish(t);
  const before = git(origin, "for-each-ref");
  await assert.rejects(publish({ ...given(dir), pluginTests: () => 1 }), (error) => {
    assert.match(error.message, /plugin tests failed on v0\.9\.1/);
    assert.equal(git(origin, "for-each-ref"), before);
    assert.ok(git(dir, "tag", "--list", "v0.9.1"));
    const r = run(dir, "--dry-run");
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /v0\.9\.1 is tagged here but not on origin/);
    // The commands that the error message names undo the release, after which the release can be made again.
    const commands = [...error.message.matchAll(/`git ([^`]+)`/g)].map((m) => m[1]);
    assert.deepEqual(commands, ["tag -d v0.9.1", "reset --hard HEAD^", "branch -f release origin/release"]);
    for (const command of commands) git(dir, ...command.split(" "));
    const again = run(dir, "--dry-run");
    assert.equal(again.status, 0, again.stderr);
    assert.equal(again.stdout.split("\n")[0], "project 0.9.1, guidelines 0.9.0, tools 0.9.0, plugin 0.9.1");
    return true;
  });
});
