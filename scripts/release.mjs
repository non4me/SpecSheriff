// Makes a release of SpecSheriff, as internal/release.md describes. It computes the versions of the project and of its
// parts from what changed since the previous release. It writes each version into the file where its part keeps it,
// writes the changelog entry, and commits these changes on main. A commit on the `release` branch then adds what the
// build writes into the two plugins, and the tarball of the npm package `specsheriff`, which contains the SpecSheriff tools. That
// commit is tagged with the project's version, and the plugin tests run on the tag. Only if they pass are the
// tag and main pushed, in one atomic push. GitHub Actions then publishes the tarball from the tag. Once the npm registry has it, this script pushes
// the branch `release`. After that, it starts tier 3 of the skill tests, the live run, in the background. With --finish, the script
// completes a release that stopped after the plugin tests had passed.
import { execFileSync, execSync, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { writeVersions } from "./release-files.mjs";
import { finish, publish, tarballOf } from "./release-publish.mjs";
import { entry, levels, nextVersions, since } from "./versions.mjs";

const USAGE = "npm run release -- [--major] [--notes <file>] [--dry-run], or npm run release -- --finish";
let major = false;
let dryRun = false;
let notes = null;
const finishing = process.argv.length === 3 && process.argv[2] === "--finish";
if (finishing) process.argv.pop();
for (let i = 2; i < process.argv.length; i++) {
  const arg = process.argv[i];
  if (arg === "--major") major = true;
  else if (arg === "--dry-run") dryRun = true;
  else if (arg === "--notes" && process.argv[i + 1]) notes = process.argv[++i];
  else throw new Error(`a release computes its versions and takes only the options --major, --notes <file> and --dry-run, or the option --finish alone: ${USAGE}`);
}
if (notes && !major) throw new Error(`--notes gives the changelog's entry of a major version, so it is used only with --major: ${USAGE}`);
const run = (command, args, env = process.env) => execFileSync(command, args, { encoding: "utf8", env, stdio: ["ignore", "pipe", "inherit"] }).trim();
const git = (...args) => run("git", args);
// On Windows, npm is a `.cmd` script, so it has to be run through the shell. Every npm command that this script runs
// is written in the script itself, so the shell receives no text from outside it.
const npm = (command, env = {}) => execSync(`npm ${command}`, { env: { ...process.env, ...env }, stdio: ["ignore", "ignore", "inherit"] });
/** What follows the last push: where the ZIP of the plugin for Codex CLI is, and the live run of the skills' test cases. The live run takes hours, so it runs in the background. */
async function afterPush(zip) {
  console.log(`The plugin for Codex CLI, ready for upload to OpenAI's plugin directory: ${zip}`);
  const { startLiveRun } = await import("../internal/skill-evals/live-run.mjs");
  console.log(startLiveRun({ root: process.cwd() }));
}

if (git("rev-parse", "--abbrev-ref", "HEAD") !== "main") throw new Error("a release is made from main");
if (git("status", "--porcelain")) throw new Error("the working tree is not clean");

// The versions and the changelog entry, computed from what changed since the previous release.
const changed = since(process.cwd());
if (finishing) {
  await afterPush(await finish({ root: process.cwd(), version: changed.tag.slice(1) }));
  process.exit(0);
}
// The tag of the previous release is on origin once that release has been pushed, and the branch release on origin points to the tag once users
// can get that release. A release stays unpushed when the plugin tests fail on it or when the push itself fails. The branch release stays behind
// when the npm registry does not get the npm package in time. A new release made on top of an unfinished one would publish both at once.
if (git("remote").split("\n").includes("origin")) {
  if (!git("ls-remote", "--tags", "origin", `refs/tags/${changed.tag}`)) {
    throw new Error(`${changed.tag} is tagged here but not on origin, which means that the release was not pushed. If the plugin tests passed on it, complete the release with npm run release -- --finish. Otherwise drop that release as internal/release.md says under "An interrupted release".`);
  }
  if (git("ls-remote", "origin", "refs/heads/release").split(/\s/)[0] !== git("rev-parse", `${changed.tag}^{commit}`)) {
    throw new Error(`the branch release on origin does not point to ${changed.tag}, which means that users do not get that release yet. Complete it with npm run release -- --finish.`);
  }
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

// The engines field of the SpecSheriff tools names the first LTS release of the oldest LTS line of Node.js that is
// still supported. The tools run on every version that the field allows, so their tests run on the lowest of those
// versions before this script writes the release's versions into the files.
const { checkEngines, testOnOldestNode } = await import("./oldest-node.mjs");
await checkEngines(process.cwd());
await testOnOldestNode(process.cwd());

// Tiers 1 and 2 test the skills of both plugins before the versions are written, so that a failure does not use up a
// version number. The line that says they passed goes into the message of the release commit that this script makes on
// the `release` branch.
const { testSkillsHere } = await import("../internal/skill-evals/test-skills.mjs");
const { summary: skillTests } = await testSkillsHere(process.cwd());

// Each part's version and the changelog entry are written into the files of the repository.
writeVersions(process.cwd(), versions, changelogEntry);
git("add", "-A");
const partVersions = `Guidelines ${versions.guidelines}, tools ${versions.tools}, plugin ${versions.plugin}.`;
git("commit", "-qm", `Release: ${versions.project}`, "-m", partVersions);

// The steps that publish the release: the release commit, its tag, the plugin tests of the tagged release on this
// machine and in the Linux container, the pushes, and the ZIP of the plugin for Codex CLI. A release that leaves the tools' version unchanged
// contains the tarball that the npm registry has.
const earlier = raised.tools ? {} : { SPECSHERIFF_TARBALL: tarballOf(process.cwd(), changed.tag) };
await afterPush(await publish({
  root: process.cwd(),
  version: versions.project,
  message: [`Release ${versions.project}: the plugins for Claude Code and Codex CLI with the files that the build writes into them`, partVersions, skillTests],
  build: () => npm("run build -w specsheriff-tools", earlier),
  pluginTests: (tag) => spawnSync(process.execPath, ["internal/plugin-tests/run.mjs"], { stdio: "inherit", env: { ...process.env, PLUGIN_TESTS_RELEASE: tag } }).status,
}));
