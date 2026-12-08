// Makes a release of SpecSheriff, as internal/release.md describes. It computes the versions of the project and of its
// parts from what changed since the previous release. It writes each version into the file where its part keeps it,
// writes the changelog entry, and commits these changes on main. A commit on the `release` branch then adds the built
// tools to the plugin for Claude Code. That commit also adds the built skills, hooks and tools to the plugin for Codex
// CLI. That commit is tagged with the project's version and pushed with main in one atomic push.
import { execFileSync, execSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { writeVersions } from "./release-files.mjs";
import { entry, levels, nextVersions, since } from "./versions.mjs";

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
if (notes && !major) throw new Error(`--notes gives the changelog's entry of a major version, so it is used only with --major: ${USAGE}`);
const run = (command, args, env = process.env) => execFileSync(command, args, { encoding: "utf8", env, stdio: ["ignore", "pipe", "inherit"] }).trim();
const git = (...args) => run("git", args);
// On Windows, npm is a `.cmd` script, so it has to be run through the shell. Every npm command that this script runs
// is written in the script itself, so the shell receives no text from outside it.
const npm = (command) => execSync(`npm ${command}`, { stdio: ["ignore", "ignore", "inherit"] });

if (git("rev-parse", "--abbrev-ref", "HEAD") !== "main") throw new Error("a release is made from main");
if (git("status", "--porcelain")) throw new Error("the working tree is not clean");

// The versions and the changelog entry, computed from what changed since the previous release.
const changed = since(process.cwd());
// The tag of the previous release is on origin unless that release's push failed. If the push failed, a release made
// on top of the previous one would publish both releases at once.
if (git("remote").split("\n").includes("origin") && !git("ls-remote", "--tags", "origin", `refs/tags/${changed.tag}`)) {
  throw new Error(`${changed.tag} is tagged here but not on origin, which means that the push of that release failed. Finish it with git push --atomic origin main release ${changed.tag}, or drop that release as internal/release.md says under "An interrupted release".`);
}
if (changed.drafts.length) throw new Error(`a release ships no rule that is a draft, and these rules are drafts: ${changed.drafts.join(", ")}`);
// A release that changes the structure of a file of the specification must raise the version of that structure (s-w4dgedsxjrq9fdh).
if (changed.structure?.archive !== undefined) throw new Error(`specs/_schema/archive-file.schema.json declares version ${changed.structure.archive} of the structure, and specs/_schema/section-file.schema.json declares version ${changed.structure.version}: make both declare the same version`);
if (changed.structure) throw new Error(`the structure that the schema defines has changed since ${changed.tag}, in ${changed.structure.changed.join(", ")}, while the version of the structure has stayed ${changed.structure.version}: raise the const value of schemaVersion by one in specs/_schema/section-file.schema.json and specs/_schema/archive-file.schema.json, and make sheriff reindex convert a file written in any earlier version`);
const raised = levels({ rules: changed.rules, paths: changed.paths, major });
if (!raised.project) throw new Error(`nothing changed since ${changed.tag}`);
const versions = nextVersions(changed.previous, raised);
const generated = entry({ versions, levels: raised, rules: changed.rules, commits: changed.commits, date: new Date().toISOString().slice(0, 10) });
// The notes are made to end with a single newline, as the generated entry does.
const changelogEntry = notes ? readFileSync(notes, "utf8").replace(/\n*$/, "\n") : generated;
if (notes && !changelogEntry.startsWith(`## [${versions.project}] - `)) throw new Error(`the notes open with the heading of this release's entry: ## [${versions.project}] - <date>`);
// Outside specs/, sheriff citations refuses a sid that names no node, and it refuses the number of a node. A sid that
// names a node today names none once that node is removed, so the changelog entry must contain neither a sid nor the
// number of a node.
const cited = [...changelogEntry.matchAll(/s-[2-9a-hjkmnp-z]{15}(?![0-9a-z])|§\d[\d.]*/g)].map((m) => m[0].replace(/\.$/, ""));
if (cited.length) throw new Error(`the changelog's entry names ${cited.join(", ")}, and sheriff citations refuses a sid or the number of a node outside specs/`);
const named = `project ${versions.project}, guidelines ${versions.guidelines}, tools ${versions.tools}, plugin ${versions.plugin}`;
if (dryRun) {
  console.log(`${named}\n\n${changelogEntry}`);
  process.exit(0);
}
// The generated entry lists the first line of each commit's message. A major version's entry has to say what changed and
// what it means for a project that uses SpecSheriff. So `npm run release` writes the generated entry to a draft file and
// stops, and the agent rewrites the entry.
if (raised.project === "major" && !notes) {
  const draft = join(resolve(git("rev-parse", "--git-dir")), "specsheriff", `release-notes-${versions.project}.md`);
  mkdirSync(dirname(draft), { recursive: true });
  writeFileSync(draft, generated);
  console.log(`${named}\nThe changelog's entry for a major version is rewritten before the release. The generated entry is in ${draft}. Rewrite it, then run the release again with --notes <file>.`);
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
// number. The scores of tier 3, the live run that internal/release.md describes under "Testing the skills", go into the
// message of the release commit that this script makes on the `release` branch.
const { testSkillsHere } = await import("../internal/skill-evals/test-skills.mjs");
const { summary: skillTests } = await testSkillsHere(process.cwd());

// Each part's version and the changelog entry are written into the files of the repository.
writeVersions(process.cwd(), versions, changelogEntry);
git("add", "-A");
const partVersions = `Guidelines ${versions.guidelines}, tools ${versions.tools}, plugin ${versions.plugin}.`;
git("commit", "-qm", `Release: ${versions.project}`, "-m", partVersions);

// The release commit: main's tree plus the files that the build writes into the two plugins, with main and the
// previous release as its parents.
npm("run build -w specsheriff-tools");
const env = { ...process.env, GIT_INDEX_FILE: join(mkdtempSync(join(tmpdir(), "release-")), "index") };
run("git", ["read-tree", "HEAD"], env);
run("git", ["add", "-f", "skills/claude-code/tools", "skills/codex/skills", "skills/codex/hooks", "skills/codex/tools"], env);
const tree = run("git", ["write-tree"], env);
const previous = git("ls-remote", "origin", "refs/heads/release").split(/\s/)[0];
if (previous) git("fetch", "-q", "origin", "release");
const commit = git("commit-tree", tree, "-p", "HEAD", ...(previous ? ["-p", previous] : []), "-m", `Release ${versions.project}: the plugins for Claude Code and Codex CLI with the files that the build writes into them`, "-m", partVersions, "-m", skillTests);
git("tag", `v${versions.project}`, commit);
git("branch", "-f", "release", commit);
execFileSync("git", ["push", "--atomic", "origin", "main", "release", `v${versions.project}`], { stdio: "inherit" });
