// End-to-end tests of scripts/release.mjs and scripts/release-files.mjs. Each test of release.mjs runs the script in a
// temporary git repository that holds the files of every part and has a previous release. Together, these tests check
// the versions that the script computes and the cases in which the script refuses to make a release. Each test of
// release-files.mjs writes a release's versions into a temporary directory laid out like this repository's root.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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

test("the built release file of each plugin names the version of the project and of each part", () => {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const json = (path) => JSON.parse(readFileSync(join(root, path), "utf8"));
  const project = json("package.json");
  const named = `project ${project.version}, guidelines ${project.guidelinesVersion}, tools ${json("skills/tools/package.json").version}, plugin ${json("skills/claude-code/.claude-plugin/plugin.json").version}`;
  for (const plugin of ["claude-code", "codex"]) {
    const [first, second] = readFileSync(join(root, "skills", plugin, "tools", "release"), "utf8").split("\n");
    assert.match(first, /^\d+\.\d+\.\d+ built \S+$/, plugin);
    assert.equal(second, named, plugin);
  }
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
  for (const harness of ["cursor", "grok"]) write(dir, `skills/claude-code/.${harness}-plugin/plugin.json`, { name: "specsheriff", version: "0.9.0" });
  write(dir, "skills/codex/.codex-plugin/plugin.json", { name: "specsheriff", version: "0.9.0" });
  write(dir, "skills/pytest-specsheriff/pyproject.toml", `[project]\nname = "pytest-specsheriff"\nversion = "0.9.0"\n`);
  write(dir, "skills/claude-code/README.md", "git clone --depth 1 --branch v0.9.0 https://example.com/SpecSheriff\n");
  return dir;
}
const read = (dir, path) => readFileSync(join(dir, path), "utf8");
const versionIn = (dir, path) => JSON.parse(read(dir, path)).version;

test("a release that does not raise the tools' version writes every other version and the changelog", async (t) => {
  const { writeVersions } = await import("./release-files.mjs");
  const dir = workspace(t);
  writeVersions(dir, { project: "0.9.1", guidelines: "0.9.0", tools: "0.9.0", plugin: "0.9.1" }, "## [0.9.1] - 2026-12-02\n\nThe entry.\n");
  assert.equal(versionIn(dir, "skills/tools/package.json"), "0.9.0");
  for (const harness of ["claude", "cursor", "grok"]) assert.equal(versionIn(dir, `skills/claude-code/.${harness}-plugin/plugin.json`), "0.9.1", harness);
  assert.equal(versionIn(dir, "skills/codex/.codex-plugin/plugin.json"), "0.9.1");
  assert.equal(versionIn(dir, "package.json"), "0.9.1");
  assert.equal(JSON.parse(read(dir, "package.json")).guidelinesVersion, "0.9.0");
  assert.equal(versionIn(dir, "package-lock.json"), "0.9.1");
  assert.equal(JSON.parse(read(dir, "package-lock.json")).packages[""].version, "0.9.1");
  assert.ok(read(dir, "skills/claude-code/README.md").includes("--branch v0.9.1 "));
  assert.ok(read(dir, "CHANGELOG.md").includes("## [0.9.1] - 2026-12-02\n\nThe entry.\n"));
});

test("a release that raises the tools' version writes it into their package, the lock and the plugin for pytest", async (t) => {
  const { writeVersions } = await import("./release-files.mjs");
  const dir = workspace(t);
  writeVersions(dir, { project: "0.10.0", guidelines: "0.10.0", tools: "0.10.0", plugin: "0.10.0" }, "## [0.10.0] - 2026-12-02\n\nThe entry.\n");
  assert.equal(versionIn(dir, "skills/tools/package.json"), "0.10.0");
  assert.equal(JSON.parse(read(dir, "package-lock.json")).packages["skills/tools"].version, "0.10.0");
  assert.match(read(dir, "skills/pytest-specsheriff/pyproject.toml"), /^version = "0\.10\.0"$/m);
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
  assert.ok(r.stderr.includes("git push --atomic origin main release v0.9.1"));
});

test("a previous release whose tag is on origin does not stop the release", (t) => {
  const dir = repository(t);
  const origin = mkdtempSync(join(tmpdir(), "origin-"));
  t.after(() => rmSync(origin, { recursive: true, force: true }));
  git(origin, "init", "-q", "--bare");
  git(dir, "remote", "add", "origin", origin);
  git(dir, "push", "-q", "origin", "main", "v0.9.0");
  write(dir, "skills/codex/README.md", "The guide, corrected.\n");
  commitAll(dir, "Guides: a sentence corrected");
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
  // On main, as in this repository, git ignores what the build writes into the plugins.
  write(dir, ".gitignore", "skills/claude-code/tools/\nskills/claude-code/package.json\nskills/claude-code/package-lock.json\nskills/codex/skills/\nskills/codex/hooks/\nskills/codex/tools/\nskills/codex/assets/\nskills/codex/package.json\nskills/codex/package-lock.json\n");
  commitAll(dir, "Guides: a sentence corrected");
  write(dir, "CHANGELOG.md", "# Changelog\n");
  commitAll(dir, "Release: 0.9.1");
  return { dir, origin };
}
const BUILT = [
  "skills/claude-code/tools/sheriff.js", "skills/claude-code/package.json", "skills/claude-code/package-lock.json",
  "skills/codex/skills/spec/SKILL.md", "skills/codex/hooks/hooks.json", "skills/codex/tools/sheriff.js", "skills/codex/assets/specsheriff.svg", "skills/codex/package.json", "skills/codex/package-lock.json",
];
const build = (dir) => () => { for (const path of BUILT) write(dir, path, `built ${path}\n`); };
const MESSAGE = ["Release 0.9.1: the plugins", "Guidelines 0.9.0, tools 0.9.0, plugin 0.9.1."];

test("the release runs the plugin tests on its tag before it pushes, and pushes main, the release commit and the tag once they pass", async (t) => {
  const { publish } = await import("./release-publish.mjs");
  const { dir, origin } = readyToPublish(t);
  const main = git(dir, "rev-parse", "main");
  const seen = [];
  publish({ root: dir, version: "0.9.1", message: MESSAGE, build: build(dir), pluginTests: (tag) => {
    seen.push({ tag, here: git(dir, "rev-parse", `${tag}^{commit}`), release: git(dir, "rev-parse", "release"), onOrigin: git(dir, "ls-remote", "origin", `refs/tags/${tag}`) });
    return 0;
  } });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].tag, "v0.9.1");
  assert.equal(seen[0].release, seen[0].here);
  assert.equal(seen[0].onOrigin, "");
  const released = git(origin, "rev-parse", "v0.9.1^{commit}");
  assert.equal(released, seen[0].here);
  assert.equal(git(origin, "rev-parse", "release"), released);
  assert.equal(git(origin, "rev-parse", "main"), main);
  assert.deepEqual(git(origin, "rev-list", "--parents", "-n", "1", released).split(" ").slice(1), [main, git(origin, "rev-parse", "v0.9.0^{commit}")]);
  for (const path of BUILT) assert.equal(git(origin, "show", `${released}:${path}`), `built ${path}`);
});

test("after the push, the release writes the ZIP of the plugin for Codex CLI from its tag, with the plugin's root at the root of the archive", async (t) => {
  const { publish } = await import("./release-publish.mjs");
  const { dir } = readyToPublish(t);
  const zip = publish({ root: dir, version: "0.9.1", message: MESSAGE, build: build(dir), pluginTests: () => 0 });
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
  for (const path of [".codex-plugin/plugin.json", "assets/specsheriff.svg", "skills/spec/SKILL.md", "tools/sheriff.js"]) assert.ok(names.includes(path), `the archive lacks ${path}`);
  assert.deepEqual(names.filter((name) => name.startsWith("skills/codex/")), []);
});

test("a failure of the plugin tests pushes nothing and names the commands that undo the release", async (t) => {
  const { publish } = await import("./release-publish.mjs");
  const { dir, origin } = readyToPublish(t);
  const before = git(origin, "for-each-ref");
  assert.throws(() => publish({ root: dir, version: "0.9.1", message: MESSAGE, build: build(dir), pluginTests: () => 1 }), (error) => {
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
