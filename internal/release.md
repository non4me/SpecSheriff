# How SpecSheriff is released, and which plugin this repository runs

What only this repository does: it is where the SpecSheriff guidelines are written and the plugin for
Claude Code is built, so it builds the plugin from its working tree and releases it. Nothing here is a
rule of the SpecSheriff guidelines, and no other project needs any of it.

## The layout

- `skills/tools/` — the SpecSheriff tools: their source, tests, the descriptions of languages,
  the git hooks' scripts in `hooks/`, the template of the hook `sheriff init` writes in `assets/`, and
  in `assets/earlier/` each text an earlier release of `sheriff init` wrote, which it replaces and
  `sheriff remove` takes out. A release that changes the git hook or an agent's hooks or declarations
  first adds the text that it replaces to that folder, under the name `<kind>-<the release that first wrote it>`: `githook-…`,
  `claude-<key>-…` for a declaration, `codex-<event>-…` for an entry in `.codex/hooks.json`.
  `npm run build -w specsheriff-tools` compiles them into `dist/`, copies the SpecSheriff guidelines and
  their schema into `guidelines/`, writes into `map/` the licence notices of the libraries that the map's web page
  carries. `npm install` at the root runs the build.

  The build then lays all of it out as the npm package `specsheriff` in `skills/tools/npm/package/`. Beside `dist/` is the file `release`, whose
  first line gives the version of the tools and the time of the build. The npm package also contains, in `skills/`,
  the skills that the MCP server gives an agent without a SpecSheriff plugin, and, in `vendor/`, the files that the tools need from other packages.
  `skills/tools/scripts/skills.mjs` writes `skills/` from the skills of the plugin for Claude Code. `skills/tools/scripts/vendor.mjs` writes `vendor/`, with the licence of each of those packages in
  `vendor/LICENSES.txt`. The npm package's `README.md` is made from `skills/tools/npm/README.md`. The build packs the npm package into the
  tarball `skills/tools/npm/tarball/specsheriff-<version>.tgz`. Git ignores the npm package and the tarball on `main`.

  Neither plugin contains the SpecSheriff tools. On the user's machine, they are installed from the npm registry
  (s-9acdarufnkp3wkk). At each plugin's root the build writes:
  - `package.json` and `package-lock.json`, which name the npm package `specsheriff` at its exact version, with the checksum of the tarball;
  - `agent`, which names the plugin's agent;
  - `guidelines/`, the wording of the guidelines that the plugin has the agent follow (s-fx3fej4vcdsuyxu).

  In this repository the build also puts the npm package into each plugin's `node_modules/`, and into `tools/` of the plugin for Codex CLI, as an
  installation does, so that the tests can run the plugins. Git ignores all three folders.
- `skills/claude-code/` — the plugin for Claude Code: its manifest, the skills, `hooks/hooks.json` and
  the scripts it names, the manifests and the declarations of hooks for Cursor, Grok Build and Antigravity, as well as `agent`, `guidelines/`, `package.json` and `package-lock.json`. `.gitignore` keeps these last four out
  of `main`, and only a release commits them. The build makes the skills and the hook
  scripts of the plugin for Codex CLI from those of this plugin.
- `skills/codex/` — the plugin for Codex CLI: its manifest `.codex-plugin/plugin.json`, its guide and licence. The build writes the following into it, all of which are kept out of `main` and committed only by a release:
  - `skills/`, each skill of the plugin for Claude Code, adapted for Codex by the overlays in
    `skills/tools/scripts/skills.mjs`, each of which must find the text that it replaces exactly once;
  - `hooks/`, the scripts that the skills and the agent's hooks for Codex call;
  - `agent` and `guidelines/`;
  - `assets/`, the plugin's icon;
  - `package.json` and `package-lock.json`.
- `.claude-plugin/marketplace.json` and `.agents/plugins/marketplace.json` — the marketplace, for
  Claude Code and for Codex CLI, each listing its plugin by its relative path.
- `skills/pytest-specsheriff/` — the plugin for pytest, installed by pip from the branch `release`.

## This repository runs the released plugin

`.claude/settings.json` holds what `sheriff init` writes, as in any project: the declaration of the
marketplace that Claude Code reads from the branch `release`. So the agent's hooks and the git hooks
check this repository with the tools of the latest release. A change to `skills/tools/src/` is checked
by `npm test` and by the plugin tests that each release runs. The change reaches those hooks with the release that
contains it. For a check made by hand, `npx sheriff` runs the latest build of the working tree.

On every machine, Claude Code reads the marketplace `specsheriff-marketplace` from the branch
`release`, and no working tree is declared as the marketplace's source. Claude Code keeps only one marketplace of any given
name per user, and the git hooks of every repository on a machine run the copy of the tools in the
plugin's data directory. The unreleased tools of a working tree declared as the source would therefore
run in every project on the machine.

A release that changes the structure of a file of the specification raises the version of that structure
(§s-w4dgedsxjrq9fdh). The `const` value of `schemaVersion` goes up by one in both `section-file.schema.json` and
`archive-file.schema.json`, and `sheriff reindex` is changed so that it converts a file written in any earlier version of the structure to the new one.
`npm run release` stops if the structure that any of the schemas defines has changed since the previous release while that
value has stayed the same.

A release that changes the structure of a file of the specification needs a plan, made before work on the release starts, for how the hooks
of this repository will check the work on it. Once the files of this repository's specification state the new version of the structure, the released plugin that this repository runs refuses
to run on them. The agent's hooks that the plugin declares refuse every edit, and the git hooks that the plugin enables refuse every commit, until the new release is
installed. Up to and including release 1.2.0, the version of the structure was never raised, although the structure changed. The tools of release 0.7.0
were once run on this repository's specification as it stood at release 0.8.0. They changed the status of 358 approved
nodes to draft, because they could not read the approvals that release 0.8.0 had moved into the nodes.

The SpecSheriff tools treat a clone of this repository as the repository where the SpecSheriff guidelines are written only while the
environment variable `SPECSHERIFF_GUIDELINES_REPO` is set to the path of the clone's root (§s-zefk589ykh37b8u). Otherwise,
`sheriff validate` treats the guidelines and their schema as copies of the files that the plugin delivers, and rejects each of those files.
On this machine, the variable is set among the user's Windows environment variables and in `.claude/settings.local.json`.

Codex CLI installs a plugin from a marketplace on disk as it would from GitHub, copying it into its
cache, so the working tree is tried in Codex after a build by a Codex home of its own holding a copy
of the user's sign-in:

```sh
export CODEX_HOME=<an empty folder>; cp ~/.codex/auth.json "$CODEX_HOME"/
codex plugin marketplace add D:/SpecSheriff
codex plugin add specsheriff@specsheriff-marketplace
```

and `codex plugin remove` then `codex plugin add` again after the next build. Codex runs a project's
hooks only in a project its `config.toml` trusts, `[projects.'<path>'] trust_level = "trusted"`, and
`codex exec --dangerously-bypass-hook-trust` runs them without each hook being trusted.

## A release

`npm run release` on a clean `main` makes a release. It takes no version number: it computes the version of the project
and of each of its parts from what has changed since the previous release. Its options are given after `--`, as in `npm
run release -- --dry-run`:

- `--dry-run` prints the versions and the changelog entry that the release would write, and changes nothing.
- `--major` gives every version a major version bump. It is used only when the owner decides that a change to the
  guidelines is incompatible with the previous release.
- `--notes <file>` names a file that contains the changelog entry for a major version, as rewritten by the agent from
  the generated entry. It is accepted only together with `--major`.
- `--finish` completes a release that stopped after it had been tagged and had passed the plugin tests, as the section "An interrupted
  release" describes. No other option can be given with it.

### The parts and their versions

| Part | Its files | Where its version is written |
|---|---|---|
| The guidelines | `specs/_guidelines/spec.json`, `specs/_guidelines/tools.json`, `specs/_guidelines/extensions/`, `specs/_schema/` | the field `guidelinesVersion` of the root `package.json` |
| The tools | `skills/tools/`, `skills/pytest-specsheriff/`, the root `package-lock.json` | `skills/tools/package.json`, the root `package-lock.json` and `skills/pytest-specsheriff/pyproject.toml` |
| The plugins | `skills/claude-code/`, `skills/codex/`, `.claude-plugin/`, `.agents/plugins/` | `plugin.json` in `.claude-plugin/`, `.cursor-plugin/`, `.grok-plugin/` and `.antigravity-plugin/` of `skills/claude-code/`, and `skills/codex/.codex-plugin/plugin.json` |
| The project | every file | the field `version` of the root `package.json` and of the root `package-lock.json` |

The tools, the npm package `specsheriff`, which contains them, and the plugin for pytest share one version, since they are
released together. The plugins
for Claude Code and for Codex CLI share one version, since they are built from one source. A file that belongs to no
part, such as a file in `docs/` or `README.md`, affects only the project's version. The root `package-lock.json` belongs
to the tools, since it pins the versions of the packages whose files the build copies into the npm package. A moved file counts as
a change at its old path and at its new one. The build outputs that git ignores on `main` are never compared with the
previous release.

### How each version is raised

The previous release is the tag `v<major>.<minor>.<patch>` with the highest version. `npm run release` compares `HEAD`
with the first parent of the commit that this tag points to. That parent is the commit `Release: <version>` on `main`.
The versions written in that commit are raised as follows:

- The guidelines' version gets a major version bump when `--major` is given. Otherwise it gets a minor version bump if a
  rule of the guidelines was added, changed or removed. It gets a patch version bump if files that belong to the
  guidelines changed while none of their rules did.
- The tools' version gets at least the bump that the guidelines' version gets, since the tools' package contains a copy
  of the guidelines. If a file that belongs to the tools changed, the tools' version gets at least a patch version bump.
- The plugins' version gets at least the bump that the tools' version gets, since each plugin installs the tools at an exact version. If a
  file that belongs to the plugins changed, the plugins' version gets at least a patch version bump.
- The project's version gets the same bump as the part whose version is raised the most. If a file that
  belongs to no part changed, the project's version gets at least a patch version bump.

A rule is any node of the guidelines' files that is neither a section nor a header, including the nodes in the cells of
a table. The rules of the base, of the appendix of the tools and of the extensions all count as rules. Two wordings of a
rule are compared by their fingerprints (s-f5brvuuu6xmkj6t). A rule that was moved, or that was given new links or new
metadata, has therefore not changed. A version bump resets to zero the numbers after the one it raises, as Semantic
Versioning 2.0.0 requires.

`npm run release` stops before it changes anything in these cases:

- One or more rules of the guidelines are drafts. `npm run release` names each such rule. A release ships the guidelines
  to every project, and a draft is a rule that none of its owners has approved.
- Nothing has changed since the previous release.
- The structure that one of the schemas defines has changed since the previous release, while the `const` value of `schemaVersion`
  has stayed the same. Only the schemas of a file of the specification, of a file of the archive, of a node and of an
  extension of the guidelines are taken into account. A change to an annotation, such as `$comment`, `title` or `description`, does not count. `npm run release`
  also stops if the schema of a file of the specification and the schema of a file of the archive declare different
  versions of the structure.
- The history of `main` does not contain the commit `Release: <version>` of the newest release. A release is made from
  `main`, so the tag of that release was created by mistake. The error message names the command that deletes the tag.
- The last commit on `main` is a commit `Release: <version>` whose release was never tagged, the newest release tag
  has not been pushed to `origin`, or the branch `release` on `origin` does not point to that tag. Each of these states is left behind by a
  release that stopped partway, as the section "An interrupted release" describes.
- The changelog entry contains a sid or the number of a node. Outside `specs/`, `sheriff citations` refuses the number
  of a node, and it refuses a sid once the node that the sid names is removed.

### The lowest version of Node.js that the tools need

The `engines` field of `skills/tools/package.json` names the lowest version of Node.js on which the SpecSheriff tools
run. It names the first LTS release of the oldest LTS line that the Node.js project supports when a release of
SpecSheriff is made. A user who has any supported LTS release of Node.js thus needs no upgrade. To a user who has no
Node.js, `check-node.sh` offers a command that installs the latest LTS release. That user can then stay on that release
as long as possible (s-stpqhcxcs6svsvk).

The tests of the tools may fail on the first LTS release of the oldest supported LTS line. The field then names the
earliest later release of the same line on which the tests pass. The commit that changes the field says why.

Step 3 of a release checks the field. The release stops at that step if the field names any of these:
- a release of a line whose support has ended;
- a release of a newer line, while an older LTS line is still supported;
- a release of the oldest supported LTS line, published before that line's first LTS release.

The check reads the schedule that the Node.js project publishes in its repository `nodejs/Release` on GitHub, and the list
of releases on nodejs.org. When an LTS line reaches the end of its support, the next release of SpecSheriff therefore
stops at that step until the field is raised.

### The steps of a release

`npm run release` takes these steps:

1. It computes the versions and the changelog entry. With `--dry-run`, it prints them and stops. For a major version
   without `--notes`, it writes the generated entry to a file and stops, as the section "A major version" describes.
2. It builds the tools and runs `sheriff binding`. It stops if `sheriff binding` reports an error or reports an
   approved rule that is not implemented (s-6fw72j65jkqrfpf). Every rule of the guidelines that a release ships must
   be implemented.
3. It checks the `engines` field in the `package.json` of the SpecSheriff tools, as the section "The lowest version of Node.js that the
   tools need" describes. It then runs the unit and end-to-end tests of the SpecSheriff tools on the lowest version of
   Node.js that this field allows. It downloads that version from nodejs.org into `.git/specsheriff/node/` and
   checks the archive against the SHA-256 checksum that nodejs.org publishes for it. That version cannot run
   TypeScript by itself, so every Node.js process that the tests start loads tsx, a loader that lets Node.js run TypeScript. That version of Node.js comes first on
   the tests' `PATH`, so the git hooks and the SpecSheriff tools that the tests start also run on it. It stops if a test fails. `node scripts/oldest-node.mjs` runs these tests at any time.
4. It runs tiers 1 and 2 of the skill tests on both plugins, as the section "Testing the skills" describes. It stops if
   a check of either tier fails or does not complete. When NVIDIA Build's embedding service is unavailable, it skips tier 2
   instead of stopping.
5. It writes each version into the files that the table above lists. It also writes the tools' version
   into the recipe for CI in `skills/claude-code/README.md`, the guide to the plugin for Claude Code. The recipe installs
   that version of the npm package `specsheriff` in a project's CI. The script then writes the changelog entry into
   `CHANGELOG.md`. It commits these changes on `main` as `Release: <project version>`, with the git hooks running, as
   they do for any other commit. The commit message names the versions of the guidelines, the tools and the plugins.
6. It builds the tools, the tarball of the npm package and the plugins. The npm registry never accepts a version twice. So, where the
   tools' version was not raised, the build takes the tarball from the previous release's tag, and the plugins install that tarball. The script then looks up the
   tools' version in the npm registry, and stops if the registry has that version with a different checksum.
7. It makes the release commit. Its tree is the tree of the commit made in step 5, with the files that the build writes into the plugins and the
   tarball added, as `BUILT` in `scripts/release-publish.mjs` lists them. Its parents are that commit and the
   last commit on the `release` branch, if there is one. Its message names the versions of the guidelines, the tools and the
   plugins. It also says which tiers of the skill tests passed and whether tier 2 was skipped.
8. It tags the release commit `v<project version>` and moves `release` to it.
9. It runs the plugin tests on the tagged release, as the section "Testing the plugins" describes. If they fail, it
   pushes nothing and stops, and its error message names the commands that undo the release.
10. It pushes `main` and the tag in one atomic push. The pre-push hook first runs the checks that SpecSheriff
    runs before a push. Pushing the tag makes GitHub Actions publish the npm package, as the section "The npm package" describes.
11. It asks the npm registry every 20 seconds, for at most 30 minutes, whether it has the npm package with the checksum that the plugins name.
    Once the registry has it, the script pushes `release`, and the pre-push hook runs its checks again. Users get the plugins from `release`, and a plugin
    cannot work until the npm package can be installed. So `release` is pushed last.
12. It packs the plugin for Codex CLI from the tagged release into the ZIP file
    `dist/specsheriff-codex-<project version>.zip`, whose root is the plugin's root. It prints the file's path. The owner
    uploads that file to OpenAI's plugin directory at https://platform.openai.com/plugins. `scripts/plugin-files.test.mjs`
    checks the plugin against the limits that the directory sets on a plugin's files and manifest.
13. It starts tier 3 of the skill tests in the background, as the section "Testing the skills" describes. It prints
    where the run will write its report and its log.

The `release` branch holds only releases, so a project's marketplace never reads the work in progress on `main`. Claude
Code offers the new release once the version in `plugin.json` has changed. When the marketplace's `autoUpdate` is on,
Claude Code installs the release in the background. Codex CLI installs it in the background when the next session starts.
The command `codex plugin marketplace upgrade` installs it immediately.

### The tag of a version that Anthropic's directory has published

Anthropic's plugin directory reads the branch `release`, and checks each new version before it publishes that version. The
tag `v<version>` does not show whether the directory has accepted the version. So, once the directory has published a version,
the agent adds the tag `directory-v<version>` to the commit that has the tag `v<version>`, and pushes the new tag:

```sh
git tag directory-v<version> "v<version>^{commit}"
git push origin directory-v<version>
```

A user who has to return to an older version can then choose one that the directory has accepted. `README.md` says how to do so.

The name of the new tag does not begin with `v`. So `npm run release`, which looks for the newest release tag, ignores the new
tag, and pushing it does not start the workflow that publishes the npm package.

### The npm package

Pushing a release tag starts the workflow `.github/workflows/npm.yml` on GitHub Actions. The workflow publishes the tarball of the npm
package `specsheriff` that the tagged commit contains. It neither builds the npm package nor packs it, because the plugins name the
checksum of the tarball with which the plugin tests ran, and a new build would have a different checksum. The workflow
publishes nothing if the registry already has the tarball's version. That is the case after a release that left the tools'
version unchanged. If the workflow fails, it can be run again from its page on GitHub. Until it succeeds, users keep getting the previous
release.

The workflow runs no code from the repository or from a package, since it has permission to publish.

The repository stores no npm token. npm trusts the workflow itself. npm calls this trusted publishing. The owner sets
it up once, in the settings of the npm package on npmjs.com:

- as the trusted publisher, GitHub Actions with the user `non4me`, the repository `SpecSheriff` and the workflow `npm.yml`,
  allowed to run `npm publish`;
- under "Publishing access", "Require two-factor authentication and disallow tokens".

A new trusted publisher expires unless the workflow publishes a version within two days after the trusted publisher is set up. The current one
no longer expires, because the workflow published version 1.13.0 on 2026-12-25. If the trusted publisher ever has to be set up again, the owner does so just
before a release that raises the tools' version. Without a trusted publisher, the workflow fails, and the release stops at step 11.

The trusted publisher and "Publishing access" can be set only for a package that is already in the registry. So the owner published the first version, 1.12.1, by hand on
2026-12-24. npm accepted it, but at first the registry showed only npm's own placeholder, `0.0.0-stage`. Version 1.12.1 contains the tools from the commit
`bb5b9c59`, which was made after release 1.12.0. No release of the plugins has version 1.12.1.

A published version can never be replaced, and its number can never be used again. A broken version is therefore fixed by
the next release, and `npm deprecate specsheriff@<version> "<reason>"` warns everyone who installs the broken one. A prerelease
such as `1.13.0-beta.1` must never be published, because the git hooks would take it for a higher version than `1.13.0`.

`npm publish --dry-run` in `skills/tools/npm/package/` shows what would be published, and publishes nothing.

### The changelog

`CHANGELOG.md` follows Keep a Changelog 1.1.0, with the newest entry first. An entry opens with the project's version
and the date. Its next line names the versions of the guidelines, the tools and the plugins. Each of these parts whose
version was bumped gets a section of its own, unless the section would have nothing to list:

- The rules added, changed or removed are listed by their titles under Added, Changed and Removed. The rules of the base
  and of the extensions are listed in the section on the guidelines. The rules of the appendix of the tools are listed
  in the section on the tools. A rule in a table's cell has no title. It is named by the table's title followed by the
  text of the first cell of its row. Where the table's first column holds rules, the rule's own first sentence is used
  in place of that text.
- The tools contain a copy of the guidelines, and the plugins install the tools. The section on the tools says, for
  example, "Carries Guidelines 1.1.0." when the same release bumped the guidelines' version. The section on the plugins
  says, for example, "Carries Tools 1.1.0." when the same release bumped the tools' version.
- Under Fixed, each part's section lists the first line of each commit that changed no rule. Such a commit is listed
  once, in the section on the first part whose files it changed, where the parts are checked in this order: tools,
  plugins, guidelines. The tools and the plugins come first because a commit that changes the tools also rewrites the
  lists of code and tests in the guidelines' files.

A commit that changed only files that belong to no part is listed under "Other files". The commits `Release: <version>`
and the merge commits are left out, and the commits that a merge brings in are listed. The sids are removed from the
first line of each commit, so that no entry contains a sid. `sheriff citations` refuses a sid outside `specs/` that
names no node (s-m8nmfsxkcfu7cjp). If an entry kept a sid, the sid of a rule that is later removed or archived would
make `sheriff citations` refuse every later commit.

### A major version

A major version is released only with a changelog entry that the agent has rewritten. The generated entry lists the
first line of each commit's message. A major version's entry must tell its reader what changed and what it means for the
reader's project. `npm run release -- --major` without `--notes` writes the generated entry to
`.git/specsheriff/release-notes-<version>.md`, prints that path and stops before it changes any file in the working tree or makes any commit. The agent rewrites
the entry, then runs `npm run release -- --major --notes <file>`, and the file's text becomes the release's changelog entry. The file opens with the entry's heading, `## [<version>] - <date>`, and `npm run release` stops if the heading
names a version other than the one that it computed.

### An interrupted release

How to recover from a release that stopped partway depends on the point at which it stopped:

- **Before the commit `Release: <version>`.** Step 5 of "The steps of a release" may already have
  changed the files that it writes. `git restore .` undoes the changes. If git does not track `CHANGELOG.md` yet, delete that file as well.
- **After the commit `Release: <version>` and before the tag.** `npm run release` refuses to start until
  `git reset --hard HEAD^` has removed that commit.
- **After the release was tagged, when the plugin tests failed.** Nothing has been pushed, and `npm run release` refuses to start while
  the tag exists locally but not on `origin`. To undo the release, run the three commands that the error message names:
  `git tag -d v<version>`, `git reset --hard HEAD^` and `git branch -f release origin/release`. Then fix the defect on
  `main` and make the release again. No version number is used up, since the tag was never pushed.
- **After the release was tagged, when the push of `main` and the tag failed.** `npm run release` refuses to start while the tag exists locally but not on
  `origin`. If the plugin tests passed, `npm run release -- --finish` takes steps 10 to 13. To undo
  the release instead, run `git tag -d v<version>`, `git reset --hard HEAD^` and `git branch -f release origin/release`.
- **After the push of `main` and the tag.** Either the npm registry did not get the npm package within 30 minutes, or the push of `release` failed. `npm run
  release` refuses to start while the branch `release` on `origin` does not point to the newest tag. If the workflow failed, fix the
  cause and run the workflow again from its page on GitHub. Then `npm run release -- --finish` completes the release. It repeats no step
  that has already been done.

If a changelog entry turns out to be wrong after the release is published, correct it with an ordinary commit to
`CHANGELOG.md`.

## Testing the skills

Every skill of both plugins is tested with NVIDIA's SkillEvaluator, pinned to version 1.0.1 and installed as a `uv` tool:
`uv tool install --python 3.13 "skillevaluator[all]==1.0.1"`. The skills are tested in three tiers. Every release runs
tiers 1 and 2, which `internal/skill-evals/test-skills.mjs` implements. Tier 3 runs separately from the release, and
`internal/skill-evals/live-run.mjs` implements it. The tests of both scripts run with `npm test`.

1. Tier 1 runs on each skill without a model: SkillEvaluator's static checks (`tier1 --no-llm`), and
   the check that Claude Code and Codex CLI each load the skill (`harness-check`). The scan for
   secrets in tier 1 needs `gitleaks` on the `PATH`.
2. Tier 2 runs on each skill. It uses embeddings from NVIDIA Build to look for skills that overlap so
   much that an agent could confuse them. It needs an NVIDIA Build API key. The release step specifies
   the embedding model, `nvidia/nemotron-3.5-embed-1b`, because NVIDIA Build has withdrawn the default
   model of SkillEvaluator 1.0.1.
3. Tier 3 is the live run. Claude Code in Docker works through each test case of
   `internal/skill-evals/cases.json` in three runs with the plugin for Claude Code, and in three runs
   without the plugin. An LLM judge scores each run.

A failure in tier 1 or tier 2 stops the release, and so does a check of either tier that does not
complete. Tier 2 has one exception: the release skips tier 2 and proceeds when NVIDIA Build's embedding service is
unavailable, because the service may stay down for an unknown length of time. Before tier 2, the release sends the
service one short request. When the request fails or gets no answer within 20 seconds, the release skips tier 2
immediately, because SkillEvaluator would otherwise retry its failed requests for several minutes. When SkillEvaluator reports an error
from its embedding provider while tier 2 is running, the release stops tier 2 and proceeds without the results of tier 2. The release commit's message says that
tier 2 was skipped. Only a check whose result is the same on every run is allowed to stop a release. The scores of
tier 3 differ from run to run, and a live run takes hours, so tier 3 runs separately from the release. A release can
therefore be published before the scores of its skills are known.

`npm run skill-evals` runs tier 3. It builds the tools and carries out the live run on the skills, the guidelines and
the test cases as they are at HEAD. It then prints each test case's mean score with and without the plugin, next to the
scores in the previous report. After the release has been pushed, `npm run release` starts tier 3 in the background in
the same way. The agent reports the scores to the owner once the run has finished.

The test cases of tier 3 run in a small neutral project, which `internal/skill-evals/setup-project.mjs`
sets up with the tools of the release under test. The runs with the plugin start in the project as `sheriff init`
leaves it, so that the checks of the repository's setup report no faults when a session starts. The runs without the
plugin start in a copy of that project that has neither the plugin's declarations in `.claude/settings.json` nor
SpecSheriff's block of instructions in CLAUDE.md. That block tells the agent to load a skill of the plugin, and an
agent without the plugin could not carry out that instruction. Each test case is adapted from an incident in this
repository's history, and names the rules of the SpecSheriff guidelines that its judge applies.
`internal/skill-evals/tier3.py` runs them with SkillEvaluator's Python interpreter. SkillEvaluator's command
line cannot load a plugin as Claude Code does, with the plugin's skills and hooks together. For this
reason, `tier3.py` calls the function in SkillEvaluator's code that loads a plugin in that way
(`evaluate_prepared_plugin` with `load="native"`).

A live run's report is kept in `~/.specsheriff/skill-evals/<key>/report.json`. The key is the first 16 hexadecimal
digits of the SHA-256 hash of the three object IDs that `git rev-parse HEAD:<path>` gives for `skills/claude-code/skills`,
`specs/_guidelines` and `internal/skill-evals/cases.json`. If a report with the same key exists, `npm run skill-evals` prints
that report's scores without running the test cases again, and the release does not start a run. The live run refuses to
start while any file under those three paths differs from its version at HEAD, so that a report always matches its key.
A run that the release starts writes its log beside the report, in `live-run.log`. The previous report, against which
the scores are compared, is the report for other versions that was written most recently.

The API keys and the OAuth token come from Windows user environment variables, and each tier is handed only
those that it needs:

| Variable | What it holds | Who uses it |
|---|---|---|
| `SKILLEVAL_NVIDIA_API_KEY` | an NVIDIA Build API key | tier 2 |
| `SKILLEVAL_CLAUDE_OAUTH_TOKEN` | an OAuth token for the owner's Claude subscription | the tier 3 agent |
| `SKILLEVAL_ANTHROPIC_API_KEY` | an Anthropic API key | the tier 3 judge |

## Testing the plugins

The plugin tests check both plugins as a user installs and uses them. `npm run release` runs them on the tagged release
before it pushes anything, so that only a release that has passed them reaches GitHub. A release that fails them uses
up no version number. `npm run plugin-tests` runs them at any time on HEAD, with the plugins' files built in the working
tree. With `PLUGIN_TESTS_RELEASE=<tag>`, they test the release that the tag names.

The tests are kept in `internal/plugin-tests/`. Each test drives a real agent. For Claude Code and Codex CLI, it is
the version installed on this machine. For Copilot CLI, Grok Build, Antigravity CLI, OpenCode, Pi, Gemini CLI and Qwen Code, it is the version that `copilot.json`,
`grok.json`, `antigravity.json` or `npm-programs.json` in `internal/plugin-tests/` names. Each test sets up the following for its agent:

- A profile of its own: its own configuration folder for the agent, its own home folder and its own global git
  configuration. No test reads or changes the configuration of the user who runs the tests.
- A stand-in for GitHub. The profile's git configuration redirects every github.com URL to it, so the guides' commands
  run unchanged and install the plugins from the release under test.
- A stand-in for the model. It answers each request as Anthropic's API, OpenAI's API or Google's Gemini API would, following the test's
  script, and it also gives the commit reviewer's verdict. No test reaches the network.

The tests cover these cases:

- the plugin for Claude Code installed with the commands in its guide, and the start of a session, which turns the
  project's git hooks on and writes the reviewer's settings into the git configuration;
- the guard, and the checks that the agent's hook runs after an edit;
- commits: the git hooks, the commit reviewer and the recipe for CI in the guide for Claude Code;
- approvals given by the owner, and approvals that the reviewer gives at the agent's request;
- the update from the previous release to the release under test, made with the commands in the guide for Claude Code;
- a copy of the worked example upgraded to the release under test: every node keeps its approval, a commit passes the
  git hooks, and the worked example's tests pass;
- time limits for the start of a session, the checks after an edit, `sheriff view` and a commit, on a project of 2,700
  nodes and 900 commits;
- the plugin for Claude Code removed with the commands in its guide;
- the plugin for Codex CLI, from its installation to its removal;
- the plugin for Claude Code in Copilot CLI: what its hooks refuse and report, the data directory whose path the plugin records, and the commands of its skills;
- the plugin for Claude Code in Grok Build, installed with the command in the plugin's guide: what its hooks refuse and report, and
  the data directory whose path the plugin records;
- the plugin for Claude Code in Antigravity CLI, installed with the command in the plugin's guide: what its hooks refuse and report, and
  the data directory whose path the plugin records;
- the plugin for OpenCode and Pi in OpenCode 1, OpenCode 2 and Pi, in a project set up with the command in the guide of the npm package:
  how the project's plugin file installs the SpecSheriff tools from a stand-in for the npm registry, what the plugin refuses and reports, and
  that every edit is refused if the stand-in does not answer;
- the same for the hook files of Gemini CLI and Qwen Code, in each of the two programs;
- a project set up on Windows and cloned on Linux, where the git hooks refuse a commit of code without a SpecTag.

`internal/plugin-tests/run.mjs` runs the tests on this machine and in a Linux container. The time-limit test runs first, on one system at
a time. No other test runs alongside it, because the load would make every step that it measures slower. The other tests then run
on both systems at the same time. `run.mjs` builds the container's image from `internal/plugin-tests/Dockerfile`, with the
versions of Claude Code and Codex CLI installed on this machine and the versions of the other agents that `copilot.json`, `grok.json`, `antigravity.json` and `npm-programs.json` name. On this machine, the
tests put these other agents into this repository's `.git/specsheriff/` when they first need them. `grok.json` and `antigravity.json` each
also contain, for each system on which the tests run, the checksum of the file downloaded for its agent. The container has no network, and it mounts this
repository and a clone of the worked example read-only. The tests need Docker, Claude Code and Codex CLI on this machine.
They also need a clone of the worked example, in `../specsheriff-saloon` or in the folder that `PLUGIN_TESTS_SALOON` names.

`internal/plugin-tests/saloon.json` names the commit of the worked example from which the upgrade test starts, and that
commit uses the previous release. Once the worked example has been upgraded to a new release, `saloon.json` is changed
to name the worked example's new commit.

The plugin tests do not cover the following:

- how the screens of an interactive session look to a person, for example the plugin's options that `/plugin install`
  shows;
- the update that Claude Code installs in the background during an interactive session. Neither `claude -p` nor a short
  interactive session starts that update, so the update test immediately runs the commands in the guide for Claude Code
  that install a new release;
- what an agent does when it interprets a skill on its own, such as asking the user for the reviewer's settings in the
  first Codex session, since the stand-in for the model follows a script;
- the plugin for pytest installed with pip from the `release` branch;
- the plugins on macOS;
- the plugin for Claude Code in VS Code with Copilot, whose agent needs a Copilot licence;
- the plugin for Claude Code in Cursor, whose agent needs an account;
- the quality of the skills, which the skill tests measure.

The plugin tests run what the guides tell a user to run, but they do not check what the guides merely state. So, before
each release, an agent that took no part in making the release compares both guides, `skills/claude-code/README.md`
and `skills/codex/README.md`, with the tools and the SpecSheriff guidelines on `main`. It reports each statement of a
guide that contradicts the tools or the guidelines. The agent that makes the release checks each statement that the
other agent reports against the tools' code, and corrects the guide on `main` where the statement is false.
