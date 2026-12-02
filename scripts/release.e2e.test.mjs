// End-to-end tests of scripts/release.mjs. Each test runs the script in a temporary git repository with the files of
// every part and a previous release. The test checks the versions that the script computes and the cases in which the
// script refuses to make a release.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("./release.mjs", import.meta.url));
/** A sid built from one character of the sid alphabet, so that this file contains no literal sid. */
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
