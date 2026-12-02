// Makes a release of SpecSheriff, as internal/release.md describes. It computes the versions of the project and of its
// parts from what changed since the previous release. It writes each version into the file where its part keeps it,
// writes the changelog entry, and commits these changes on main. A commit on the `release` branch then adds the built
// tools to the plugin for Claude Code. That commit also adds the built skills, hooks and tools to the plugin for Codex
// CLI. It is tagged with the project's version and pushed with main in one atomic push.
import { execFileSync, execSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { entry, levels, nextVersions, since, withEntry } from "./versions.mjs";

const USAGE = "npm run release -- [--major] [--notes <file>] [--dry-run]";
let major = false;
let dryRun = false;
let notes = null;
for (let i = 2; i < process.argv.length; i++) {
  const arg = process.argv[i];
  if (arg === "--major") major = true;
  else if (arg === "--dry-run") dryRun = true;
  else if (arg === "--notes" && process.argv[i + 1]) notes = process.argv[++i];
  else throw new Error(`a release computes its versions and takes only the options --major, --notes <file> and --dry-run: ${USAGE}`);
}
const run = (command, args, env = process.env) => execFileSync(command, args, { encoding: "utf8", env, stdio: ["ignore", "pipe", "inherit"] }).trim();
const git = (...args) => run("git", args);
// On Windows npm is a `.cmd` script, so it has to be run through the shell. The versions it is handed are computed,
// never typed in by a person.
const npm = (command) => execSync(`npm ${command}`, { stdio: ["ignore", "ignore", "inherit"] });

if (git("rev-parse", "--abbrev-ref", "HEAD") !== "main") throw new Error("a release is made from main");
if (git("status", "--porcelain")) throw new Error("the working tree is not clean");

// The versions and the changelog entry, computed from what changed since the previous release.
const changed = since(process.cwd());
if (changed.drafts.length) throw new Error(`a release ships no rule that is a draft, and these rules are drafts: ${changed.drafts.join(", ")}`);
const raised = levels({ rules: changed.rules, paths: changed.paths, major });
if (!raised.project) throw new Error(`nothing changed since ${changed.tag}`);
const versions = nextVersions(changed.previous, raised);
const generated = entry({ versions, levels: raised, rules: changed.rules, commits: changed.commits, date: new Date().toISOString().slice(0, 10) });
const changelogEntry = notes ? readFileSync(notes, "utf8") : generated;
const named = `project ${versions.project}, guidelines ${versions.guidelines}, tools ${versions.tools}, plugin ${versions.plugin}`;
if (dryRun) {
  console.log(`${named}\n\n${changelogEntry}`);
  process.exit(0);
}
// A major version needs the owner's agreement to the text of its changelog entry, so the release stops and leaves the
// generated entry as a draft.
if (raised.project === "major" && !notes) {
  const draft = join(resolve(git("rev-parse", "--git-dir")), "specsheriff", `release-notes-${versions.project}.md`);
  mkdirSync(dirname(draft), { recursive: true });
  writeFileSync(draft, generated);
  console.log(`${named}\nThe changelog's entry for a major version is agreed with the owner first. The generated entry is in ${draft}; once the owner agrees to its text, run the release again with --notes <file>.`);
  process.exit(0);
}
if (git("tag", "--list", `v${versions.project}`)) throw new Error(`v${versions.project} is already released`);

// A release carries out every rule it states: the check of implementation (s-6fw72j65jkqrfpf) reports nothing.
npm("run build -w specsheriff-tools");
const checked = spawnSync(process.execPath, ["skills/tools/dist/cli.js", "binding"], { encoding: "utf8" });
if (checked.status !== 0) throw new Error(`sheriff binding refuses:\n${checked.stdout}${checked.stderr}`);
const unimplemented = checked.stdout.split("\n").filter((l) => l.includes("reported: not implemented"));
if (unimplemented.length) throw new Error(`a release carries out every rule it states, and these are not implemented:\n${unimplemented.join("\n")}`);

// The skills of both plugins are tested before the versions are written, so that a failure does not use up a version
// number. The scores of the live run of tier 3 go into the release commit's message.
const { testSkillsHere } = await import("../internal/skill-evals/test-skills.mjs");
const { summary: skillTests } = await testSkillsHere(process.cwd());

// Each part's version is written into the file where the part keeps it. The project's version and the guidelines'
// version are written into the root package.json and package-lock.json. The tag's name is written into the guide's
// recipe for CI, which clones the tools at that tag. Finally, the changelog entry is written.
npm(`version ${versions.tools} -w specsheriff-tools --no-git-tag-version`);
for (const [path, pattern, written] of [
  ["skills/claude-code/.claude-plugin/plugin.json", /"version": "[^"]*"/, `"version": "${versions.plugin}"`],
  ["skills/codex/.codex-plugin/plugin.json", /"version": "[^"]*"/, `"version": "${versions.plugin}"`],
  ["skills/pytest-specsheriff/pyproject.toml", /^version = "[^"]*"/m, `version = "${versions.tools}"`],
  ["skills/claude-code/README.md", /--branch v\d+\.\d+\.\d+ /, `--branch v${versions.project} `],
]) {
  const text = readFileSync(path, "utf8");
  if (!pattern.test(text)) throw new Error(`${path} names no version where the release writes it`);
  writeFileSync(path, text.replace(pattern, () => written));
}
const writeJson = (path, change) => {
  const data = JSON.parse(readFileSync(path, "utf8"));
  change(data);
  writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`);
};
writeJson("package.json", (p) => Object.assign(p, { version: versions.project, guidelinesVersion: versions.guidelines }));
writeJson("package-lock.json", (l) => {
  l.version = versions.project;
  l.packages[""].version = versions.project;
});
writeFileSync("CHANGELOG.md", withEntry(existsSync("CHANGELOG.md") ? readFileSync("CHANGELOG.md", "utf8") : null, changelogEntry));
git("add", "-A");
const partVersions = `Guidelines ${versions.guidelines}, tools ${versions.tools}, plugin ${versions.plugin}.`;
git("commit", "-qm", `Release: ${versions.project}`, "-m", partVersions);

// The release commit: main's tree with what the build lays out in the two plugins added, on top of main
// and of the release before.
npm("run build -w specsheriff-tools");
const env = { ...process.env, GIT_INDEX_FILE: join(mkdtempSync(join(tmpdir(), "release-")), "index") };
run("git", ["read-tree", "HEAD"], env);
run("git", ["add", "-f", "skills/claude-code/tools", "skills/codex/skills", "skills/codex/hooks", "skills/codex/tools"], env);
const tree = run("git", ["write-tree"], env);
const previous = git("ls-remote", "origin", "refs/heads/release").split(/\s/)[0];
if (previous) git("fetch", "-q", "origin", "release");
const commit = git("commit-tree", tree, "-p", "HEAD", ...(previous ? ["-p", previous] : []), "-m", `Release ${versions.project}: the plugins for Claude Code and Codex CLI with what the build lays out in them`, "-m", partVersions, "-m", skillTests);
git("tag", `v${versions.project}`, commit);
git("branch", "-f", "release", commit);
execFileSync("git", ["push", "--atomic", "origin", "main", "release", `v${versions.project}`], { stdio: "inherit" });
