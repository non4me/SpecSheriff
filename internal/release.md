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
  their schema into `guidelines/`, compresses the grammars with Brotli into `grammars/`, then lays all of it out in each
  plugin as `tools/`. In `tools/`, `dist/` contains the tools bundled by esbuild with the packages they need at runtime, and
  `dist/LICENSES.txt` contains the licences of those packages. Beside `dist/` are `release`, the version and the time
  of the build, and `agent`, naming the plugin's agent. `npm install` at the root runs the build.
- `skills/claude-code/` — the plugin for Claude Code: its manifest, the skills, `hooks/hooks.json` and
  the scripts it names, and `tools/`, which `.gitignore` keeps out of `main` and only a release
  commits. Its skills and its hooks' scripts are the source of the plugin for Codex CLI's too.
- `skills/codex/` — the plugin for Codex CLI: its manifest `.codex-plugin/plugin.json`, its guide and
  licence. The build writes its `skills/`, each skill of the plugin for Claude Code with what Codex
  needs of its own (the overlays in `skills/tools/scripts/copy-assets.mjs`, each of which must find
  its text once), its `hooks/`, the scripts the agent's hooks for Codex call, and its `tools/`; all
  three are kept out of `main` and committed by a release.
- `.claude-plugin/marketplace.json` and `.agents/plugins/marketplace.json` — the marketplace, for
  Claude Code and for Codex CLI, each listing its plugin by its relative path.
- `skills/pytest-specsheriff/` — the plugin for pytest, installed by pip from the branch `release`.

## This repository runs the released plugin

`.claude/settings.json` holds what `sheriff init` writes, as in any project: the declaration of the
marketplace that Claude Code reads from the branch `release`. So the agent's hooks and the git hooks
check this repository with the tools of the latest release. A change to `skills/tools/src/` is checked
by `npm test` and by the check before a release. The change reaches those hooks with the release that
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

### The parts and their versions

| Part | Its files | Where its version is written |
|---|---|---|
| The guidelines | `specs/_guidelines/spec.json`, `specs/_guidelines/tools.json`, `specs/_guidelines/extensions/`, `specs/_schema/` | the field `guidelinesVersion` of the root `package.json` |
| The tools | `skills/tools/`, `skills/pytest-specsheriff/`, the root `package-lock.json` | `skills/tools/package.json`, the root `package-lock.json` and `skills/pytest-specsheriff/pyproject.toml` |
| The plugins | `skills/claude-code/`, `skills/codex/`, `.claude-plugin/`, `.agents/plugins/` | `skills/claude-code/.claude-plugin/plugin.json` and `skills/codex/.codex-plugin/plugin.json` |
| The project | every file | the field `version` of the root `package.json` and of the root `package-lock.json` |

The npm package of the tools and the plugin for pytest share one version, since they are released together. The plugins
for Claude Code and for Codex CLI share one version, since they are built from one source. A file that belongs to no
part, such as a file in `docs/` or `README.md`, affects only the project's version. The root `package-lock.json` belongs
to the tools, since it pins the versions of the packages that the build copies into the plugins. A moved file counts as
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
- The plugins' version gets at least the bump that the tools' version gets, since the plugins contain the tools. If a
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
- The last commit on `main` is a commit `Release: <version>` whose release was never tagged, or the newest release tag
  has not been pushed to `origin`. Either is left behind by a release that stopped partway, as the section "An
  interrupted release" describes.
- The changelog entry contains a sid or the number of a node. Outside `specs/`, `sheriff citations` refuses the number
  of a node, and it refuses a sid once the node that the sid names is removed.

### The steps of a release

`npm run release` takes these steps:

1. It computes the versions and the changelog entry. With `--dry-run`, it prints them and stops. For a major version
   without `--notes`, it writes the generated entry to a file and stops, as the section "A major version" describes.
2. It builds the tools and runs `sheriff binding`. It stops if `sheriff binding` reports an error or reports an
   approved rule that is not implemented (s-6fw72j65jkqrfpf). Every rule of the guidelines that a release ships must
   be implemented.
3. It tests the skills of both plugins, as the section "Testing the skills" describes. It stops if a test that can stop
   a release fails or does not complete.
4. It writes each version into the files that the table above lists. It writes the tag's name, `v<project version>`,
   into the guide's recipe for CI, in `skills/claude-code/README.md`. When the recipe runs in a project's CI, it clones
   the tools from the same release as the plugin that the project uses. `npm run release` writes the changelog entry
   into `CHANGELOG.md`. It commits these changes on `main` as `Release: <project version>`, with the git hooks running,
   as for any commit. The commit's message names the versions of the guidelines, the tools and the plugins.
5. It builds the tools. The build writes the file `tools/release` into each plugin. The file's first line is
   `<tools version> built <time>`. The git hooks and the hook that runs at the start of a session read that line. The
   second line names the versions of the project, the guidelines, the tools and the plugins.
6. It makes the release commit. Its tree is the tree of the commit made in step 4, with `skills/claude-code/tools/`,
   `skills/codex/skills/`, `skills/codex/hooks/` and `skills/codex/tools/` added. Its parents are that commit and the
   last commit on `release`, if there is one. Its message names the versions of the guidelines, the tools and the
   plugins, and contains the results of the skills' tests.
7. It tags the release commit `v<project version>` and moves `release` to it. It pushes `main`, `release` and the tag
   in one atomic push, and the pre-push hook runs the tests first.

The `release` branch holds only releases, so a project's marketplace never reads the work in progress on `main`. Claude
Code offers the new release once the version in `plugin.json` has changed. When the marketplace's `autoUpdate` is on,
Claude Code installs the release in the background. Codex CLI installs it when `codex plugin marketplace upgrade` is
run.

### The changelog

`CHANGELOG.md` follows Keep a Changelog 1.1.0, with the newest entry first. An entry opens with the project's version
and the date. Its next line names the versions of the guidelines, the tools and the plugins. Each of these parts whose
version was bumped gets a section of its own, unless the section would have nothing to list:

- The rules added, changed or removed are listed by their titles under Added, Changed and Removed. The rules of the base
  and of the extensions are listed in the section on the guidelines. The rules of the appendix of the tools are listed
  in the section on the tools. A rule in a table's cell has no title. It is named by the table's title followed by the
  text of the first cell of its row. Where the table's first column holds rules, the rule's own first sentence is used
  in place of that text.
- The tools contain a copy of the guidelines, and the plugins contain the tools. The section on the tools says, for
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

- **Before the commit `Release: <version>`.** The files that step 4 of "The steps of a release" writes may have
  changed. `git restore .` undoes the changes. If git does not track `CHANGELOG.md` yet, delete that file as well.
- **After the commit `Release: <version>` and before the tag.** `npm run release` refuses to start until
  `git reset --hard HEAD^` has removed that commit.
- **After the tag, when the push failed.** `npm run release` refuses to start until the tag is on `origin`.
  `git push --atomic origin main release v<version>` finishes the push. To abandon the release instead, run
  `git tag -d v<version>`, `git reset --hard HEAD^` and `git branch -f release origin/release`.

If a changelog entry turns out to be wrong after the release is published, correct it with an ordinary commit to
`CHANGELOG.md`.

## Testing the skills

The release script tests every skill of both plugins with NVIDIA's SkillEvaluator, exactly version
1.0.1, installed as a `uv` tool: `uv tool install --python 3.13 "skillevaluator[all]==1.0.1"`. This
step is implemented in `internal/skill-evals/test-skills.mjs`, and the step's tests run with `npm test`.
The step runs three tiers:

1. Tier 1 runs on each skill without a model: SkillEvaluator's static checks (`tier1 --no-llm`), and
   the check that Claude Code and Codex CLI each load the skill (`harness-check`). The scan for
   secrets in tier 1 needs `gitleaks` on the `PATH`.
2. Tier 2 runs on each skill. It uses embeddings from NVIDIA Build to look for skills that overlap so
   much that an agent could confuse them. It needs an NVIDIA Build API key. The release step specifies
   the embedding model, `nvidia/nemotron-3.5-embed-1b`, because NVIDIA Build has withdrawn the default
   model of SkillEvaluator 1.0.1.
3. Tier 3 is the live run. Claude Code in Docker works through each test case of
   `internal/skill-evals/cases.json` in three runs with the plugin for Claude Code, and in three runs
   without the plugin. An LLM judge scores each run. Tier 3 runs only if
   `skills/claude-code/skills/` or `specs/_guidelines/` has changed since the last release's tag.

A failure in tier 1 or tier 2 stops the release, and so does a check of either tier that does not
complete. Only a check whose result is the same on every run is allowed to stop a release, so the scores of
tier 3 do not stop it. They go into the release commit's message, each next to the same test
case's score at the previous release. The owner reads them before agreeing to publish the release. A live run that produces no
report stops the release.

The test cases of tier 3 run in a small neutral project, which `internal/skill-evals/setup-project.mjs`
sets up with the tools of the release under test. Each test case is adapted from an incident in this
repository's history, and names the rules of the SpecSheriff guidelines that its judge applies.
`internal/skill-evals/tier3.py` runs them with SkillEvaluator's Python interpreter. SkillEvaluator's command
line cannot load a plugin as Claude Code does, with the plugin's skills and hooks together. For this
reason, `tier3.py` calls the function in SkillEvaluator's code that loads a plugin in that way
(`evaluate_prepared_plugin` with `load="native"`).

A live run takes hours, so its report is kept in `~/.specsheriff/skill-evals/<commit>/report.json`.
The release reuses the report that its rehearsal, described in "Checking a release before it is
published", made for the same commit of `main`.

The keys come from Windows user environment variables, and each tier is handed only the keys it
needs:

| Variable | What it holds | Who uses it |
|---|---|---|
| `SKILLEVAL_NVIDIA_API_KEY` | an NVIDIA Build API key | tier 2 |
| `SKILLEVAL_CLAUDE_OAUTH_TOKEN` | an OAuth token for the owner's Claude subscription | the tier 3 agent |
| `SKILLEVAL_ANTHROPIC_API_KEY` | an Anthropic API key | the tier 3 judge |

## Checking a release before it is published

A release is rehearsed before it is published, so that what reaches GitHub is what was tried and a
fault costs no version number:

1. A bare clone of this repository stands in for GitHub. It holds the tags of the earlier releases, and a release stops
   if the newest of them is not on `origin`. In a clone of this repository with `main` checked out and with that bare
   repository as its `origin`, `npm run release` is run with no change to the script and with the options that the real
   release will use.
2. A clean machine — here, WSL, with Node, Claude Code and uv installed in the user's home directory — serves
   the stand-in over smart HTTP, using `git http-backend` behind a CGI server. Claude Code does not
   accept a `file://` marketplace, and it makes shallow clones, which git's dumb HTTP protocol cannot
   serve. In an empty project there, the marketplace is added with
   `claude plugin marketplace add "<url>#release" --scope local`, since a marketplace that a settings file
   declares takes effect only after the user accepts the trust dialog of an interactive session. Claude Code then clones
   the plugin into its cache as it would clone it from GitHub, whereas in this repository Claude Code
   loads the plugin from the working tree. `"autoUpdate": true` is added next to the declaration that
   the `marketplace add` command wrote into the project's `.claude/settings.local.json`. The declaration in
   `.claude/settings.json`, which `spec-init` writes in step 3, also contains that setting. In Claude
   Code 2.1.332, a local declaration without that setting replaces the project's declaration entirely,
   and the second release made in step 3 would then never reach the project.
3. In that empty project, the plugin is installed and `spec-init` sets the project up in an interactive session. The
   agent and a person each make a commit, and a commit that fails a check of the git hooks is refused. The agent carries
   a rule from the owner's words through its test and its code to a commit. The guide's recipe for CI accepts a branch
   whose commits all passed the git hooks, and refuses a branch that contains a commit made with the hooks bypassed. The
   plugin for pytest is installed with pip from the `release` branch, together with the latest version of pytest. A
   second release is then made from a separate clone of the stand-in, after a commit in that clone that changes a file
   that belongs to the plugins, since a release stops when nothing has changed. That release must reach the project on
   the clean machine with no action by anyone, no later than ten minutes after the first message of an interactive session. The
   git hooks must run the tools of that release from the start of the next session. The plugin for Codex CLI is
   installed there from the stand-in with the commands in the guide for Codex CLI, with the stand-in's URL in place of
   GitHub's. A project is set up by that plugin's `spec-init` in an interactive Codex session, with the project and its
   hooks trusted. There, an edit that the guard refuses is blocked and the reason for the refusal is shown, a commit
   containing code without a SpecTag is refused, and the commit reviewer runs through Codex. Once `codex plugin remove`
   has run, and no tools of the plugin for Claude Code are on the machine either, a commit goes through with a notice
   that no SpecSheriff check ran, while the hooks stay enabled. For each of the two agents, the user is asked for the
   reviewer's settings once. Claude Code shows the plugin's options, through which the user gives those settings, when
   the plugin is installed with `/plugin install` in a session. `claude plugin install`, run in a terminal, does not
   show the options and says that they are not yet set. The hook that runs at the start of a Claude Code session writes
   into the user's global git configuration the values that the user set as the plugin's options. In the first Codex
   session in the project, the agent asks the user for those settings. A review that runs with an unconfirmed setting
   says that the setting is unconfirmed.
4. A project is also set up on Windows, by the `sheriff init` of the release in the stand-in, as
   `spec-init` runs it, and its setup committed there; cloned on the clean machine, with the plugin
   installed, a session started and a commit of code without a SpecTag made, the commit must be refused —
   git on Windows records no executable bit of its own, so only this shows that the hooks reach a
   clone able to run.
5. A copy of the worked example, cloned into a folder of its own, is upgraded to the release being
   rehearsed. The settings that the copy's specification needs are chosen with `sheriff settings`, then
   the release's `sheriff reindex` is run, and the changes are committed through the release's git hooks.
   The copy's tests are then run with the command that `testCommand` names in its `sheriff.config.json`.
   Code that the release's tools generate can fail when it is run, and only the tests show such a failure.
   The worked example was written for the previous release and uses every extension. This step therefore
   shows whether a project can upgrade to the new release. Every node must keep its approval, except a node
   that the guides say becomes a draft when a project upgrades. A refusal of the commit, or a test that
   fails, has one of two causes:
   - a fault in the release, which is fixed on `main`;
   - a change that the new release's rules require of the worked example, which is made in the worked
     example once the release is published.
6. An agent that took no part in making the release compares both guides, `skills/claude-code/README.md`
   and `skills/codex/README.md`, with the release's tools and the SpecSheriff guidelines. It reports each
   statement of a guide that contradicts the tools or the guidelines. Each statement it reports is
   checked against the tools' code, and the guide is corrected on `main` where the statement is false.
   The steps above run what the guides tell a user to run, but they do not check what the guides merely
   state.
7. Once every step has passed, the commits made in the rehearsal are fetched into this repository and
   pushed to GitHub as they are. `main` is pushed so that it points to the first parent of the release commit, and
   `release` and the tag `v<project version>` so that they point to the release commit. The marketplace declared in
   the project on the clean machine is then switched from the stand-in to GitHub by the commands in the guide for
   Claude Code. The plugin for Claude Code is installed in that project again, and one commit is made there.
8. When a step reveals a fault, the fault is fixed on `main`, and the stand-in for GitHub and the clones made from it
   are deleted. The rehearsal is then run again, repeating only the steps that the fix can affect. `npm run release`
   computes the versions again, taking the fix into account. No version number is used up, since the tags made in
   the rehearsal are deleted with the stand-in and its clones.

Every command run on the clean machine starts in a folder of its own, such as `cd ~`: a `wsl`
command starts in the Windows folder it is run from, and `claude plugin` commands run from this
repository rewrite its `.claude/settings.json` and `.claude/settings.local.json`.
