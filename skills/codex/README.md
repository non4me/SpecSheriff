# SpecSheriff for Codex CLI

The plugin `specsheriff` brings the method into a project worked on with Codex CLI: the skills an
agent uses, the SpecSheriff guidelines, and the SpecSheriff tools with their command `sheriff`.
The agent's hooks that check every edit live in the project, where `spec-init` writes them; the git
hooks that `spec-init` sets up check every commit, whether the agent or a person makes it. [The overview of the
method](../../docs/README.md) says what the method is and why it exists. The skills, the checks and what the checks
refuse are those of the plugin for Claude Code, whose [guide](../claude-code/README.md) describes them;
this guide says what differs for Codex.

## What it needs

- Codex CLI 0.166 or later.
- git, with your email in `git config user.email`: the tools identify the specification's owner by it.
- Node.js 22.11 or later on the `PATH`, and `sh`, which Git for Windows provides. When `spec-init`
  runs, and when a session starts in a repository set up with `spec-init`, once you have trusted the
  repository's hooks, the agent tells you when Node.js is missing or older than 22.11. If it is missing, the agent
  gives you a command that installs the latest LTS release of Node.js. You run that command in your own terminal.
  The guide to the plugin for Claude Code says what that command downloads,
  under [What it fetches](../claude-code/README.md#what-it-fetches). With a version of Node.js older than 22.11,
  the git hooks run none of SpecSheriff's checks and say so when you commit and when you push. In a
  repository set up with `spec-init`, if Node.js cannot run `sheriff hook` at all, every edit that the
  agent makes with `apply_patch` is refused, and so is every shell command that it runs.
- npm, which comes with Node.js, and access to the npm registry. The plugin installs the SpecSheriff tools from there,
  as the guide to the plugin for Claude Code says under
  [What it fetches](../claude-code/README.md#what-it-fetches). They are installed into the directory of the
  plugin's release in Codex's cache. `spec-init` installs them, and so does the start of a session in a repository set up with
  `spec-init`. If they cannot be installed, the agent tells you why. Until they are installed, every edit that the
  agent makes with `apply_patch` in such a repository is refused, and so is every shell command that it runs.
- A minute of patience in the first session after you install the plugin, and in the first session after each new
  release. During such a session, Codex replaces the directory of the plugin's release, and the SpecSheriff tools in that directory
  are lost. The first edit or shell command after that is refused, and the hook that refuses it installs them again in
  the background. The agent is told to wait a minute and then try again.

## Installing it

```sh
codex plugin marketplace add non4me/SpecSheriff@release
codex plugin add specsheriff@specsheriff-marketplace
```

The `release` branch holds only releases, so a plugin installed from it never contains work in progress on `main`.
`sheriff init` declares no plugin in a project's configuration for Codex, so each person working on a project
installs the plugin on their machine.

## Setting a project up: the skill `spec-init`

**When.** Once, when a repository adopts the method, before anything is written into its
specification. Ask the agent to set the repository up for SpecSheriff.

**What it asks.** First, whether to run `sheriff init --agent codex`, the command that sets the project up. The question
tells you what the command would write, which git hooks of the repository would stop running, and that Codex would
run the agent's hooks. If you do not agree, the agent stops before anything in the repository has changed. The agent then
asks where the system's code and its tests live and which command runs the tests. It also asks for the reviewer's
settings, unless you have already been asked about them on this machine.

**What it changes.** `sheriff init --agent codex` writes the git hooks into `.githooks/` and turns
them on; writes the agent's hooks for Codex into `.codex/hooks.json`, beside any hook already there;
writes `sheriff.config.json`; and writes `specs/_guidelines/project.json`, which names you as the
specification's owner. `project.json` contains one draft rule, "When the tests run", which says that the
tests run before every push. The git hook `pre-push` applies that rule only once an owner has approved
it. The specification itself is a draft until an owner approves it with `sheriff settings` or the skill
`spec-settings`. The owner is shown the problems that the checks find. Where they find any, the approval is
recorded only once the owner confirms it.

`sheriff init --agent codex` also writes SpecSheriff's block of instructions into `AGENTS.override.md` at the
repository's root where that file contains any text, and into `AGENTS.md` at the root otherwise. It creates
`AGENTS.md` where that file is missing. The block is three lines between two markers. It says that `specs/`
contains the specification, which is the single source of truth about the system, and it tells every agent to load
the skill `spec` before writing or changing code, a test or a node. `sheriff init` appends the block at the end of the file
and leaves the rest of the file as it is.

`sheriff init --agent codex` also chooses the Views extension on your behalf, so that `sheriff view` can show you the
specification immediately. It does so only where all of the following are true:
- `sheriff.config.json` is missing or is a file that the SpecSheriff tools accept;
- `sheriff.config.json` contains no entry for the Views extension yet;
- `project.json` names you as an owner of the specification.

To withdraw the choice, run `sheriff settings extension views off`, or ask the agent to do so. Withdrawing it adds an
entry for the Views extension to `sheriff.config.json`, so the choice stays withdrawn when `sheriff init` runs again.

`sheriff init --agent codex` replaces each git hook and each entry in `.codex/hooks.json` that an
earlier release of SpecSheriff wrote, and names each one. It leaves unchanged, and names, any other git hook
or entry in `.codex/hooks.json` that differs from what it would write. It also leaves unchanged, and names, a
`.codex/hooks.json` that is not valid JSON. Commit what `sheriff init` wrote, or ask the agent to do so. Codex's sandbox prevents any write to `.codex/` or to git's index, so the agent asks your
permission to work outside the sandbox when it runs `sheriff init` and when it makes a commit.

**The agent's hooks.** One runs when a session starts, one before an edit made with `apply_patch`, one after such an
edit or a shell command, and one before a shell command. Each hook does nothing but look for this plugin in Codex's
cache and call the plugin's script. Codex asks you once to trust the project. Codex runs a hook only after you have
trusted that hook in `/hooks`. Until then, Codex skips the hook, and each time Codex starts it prints a warning that
tells you to open `/hooks`. You trust each hook once. You need to trust a hook again only if `sheriff init` from a later
release has changed that hook in `.codex/hooks.json` since you trusted it. A hook that `sheriff init` adds must be
trusted too, just as the hook that release 0.8.0 added had to be trusted. That hook runs before a shell command. Where
the plugin is not installed, the hooks do nothing. On Windows, Codex runs a shell command in PowerShell, so the hook that
runs before a shell command parses the command as PowerShell. On other operating systems, the hook parses the command as
Bash.

**For everyone else.** A teammate who clones the repository installs the plugin, opens Codex in the repository
and trusts the project and its hooks. The hook that runs when a session starts turns the git hooks on in the first
session that starts after the teammate has trusted that hook.

## Moving between Claude Code and Codex

A project set up for one agent is set up for the other by running `spec-init` in the other agent: the git hooks
are the same, and each agent's own declarations are added alongside the other agent's. Where a machine has
both plugins, the git hooks run the tools of the newer release. The reviewer of each commit and of each task is run by
the agent whose plugin supplies the tools that the git hooks run. The reviewer that judges a request for approval is run by the agent
that sends the request. In both cases, that agent's CLI must be installed on the machine. If it is not, the reviewer is
run by the first of these that is installed: Claude Code, Codex CLI, Antigravity CLI, Gemini CLI, Qwen Code. `review.runner` in `sheriff.config.json` can name
one agent for both reviewers, with the value `claude`, `codex`, `agy`, `gemini` or `qwen`.

## The reviewer

A task is a change that is planned in steps in the task file, `sheriff.task.md`, and its last commit deletes this file. At each commit that
marks a step in the task file as done, the commit-msg hook asks an independent reviewer whether the commit carries out that step: whether it does
everything that the step calls for and makes no other change to the code, whether its code does only what its rules say, and whether tests check
everything that the commit implements. The reviewer also judges each SpecTag and each comment that a commit adds or changes, whether or not the
commit marks a step. It does not judge the SpecTags of a merge commit.
A commit that marks a step is judged more narrowly if the log of refusals on your machine holds an earlier refusal of a commit that marked the same
step, and no other commit has been made since. The reviewer then judges only whether each finding of the latest refusal has been resolved, what has changed since that refusal, and
each statement in the message that a rule's implementation needs no change.
On a push that sends the last commit of a task, the pre-push hook asks the reviewer whether the task as a
whole is accomplished. With this plugin, both hooks run `codex exec` in a temporary folder, with a
Codex home made for the run. That home contains only a copy of your sign-in credentials. None of your settings,
instructions, skills or hooks reach the reviewer.

The reviewer opens the code and the tests itself, in a copy of the files that git tracks. `sheriff review`, which both hooks run, makes the copy in the temporary folder in which `codex exec` runs, and deletes it
after the review. The reviewer opens the files with shell commands, which Codex runs in its sandbox. There, a command can read only the copy and the
files of the operating system. It cannot write to any file or reach the network. Before each review, `sheriff review` checks that the sandbox enforces
these limits on reading and writing. If it does not, the reviewer is given the text of the code and of the tests instead, and its shell commands are turned off.

If Codex refreshes the copy of your sign-in credentials during the run, `sheriff review` overwrites your own credentials with it, so that
you stay signed in to Codex. If your credentials have changed in the meantime, it leaves them as they are.
The reviewer is also given the environment variables `CODEX_API_KEY` and `CODEX_ACCESS_TOKEN`, whichever of them you
have set. With them, it can sign in with your API key or access token if Codex keeps no sign-in credentials for you.

The agent can also ask the reviewer to approve nodes on your behalf, with `sheriff request-approval`, in the cases
that the SpecSheriff guidelines list. That command runs `codex exec` and handles your credentials as `sheriff review`
does. `sheriff request-approval` does not look for decisions in Codex sessions, so it
cannot find a decision that you made in a Codex session. The skill `spec-review` therefore tells the agent never to rest a
request on a decision that you made in a Codex session. Where the agent wrote or
changed a node to carry out a decision that you made in a Codex session, you approve the node yourself, with
`sheriff approve`.

The reviewer, and the reader of instruction files for agents that `sheriff doctor --read` runs in the same way, are
given what the guide to the plugin for Claude Code lists for each of them under the heading [What it
sends](../claude-code/README.md#what-it-sends). Codex sends all of this to OpenAI, under the account to which your
sign-in credentials belong and at your expense. The reviewer is also given every `OPENAI_*` variable of the environment
in which you make the commit or the push. Where one of them, such as `OPENAI_BASE_URL`, points Codex to an endpoint other than OpenAI's, Codex
sends all of this to that endpoint instead. The reviewer's Codex home contains none of your settings, so a model provider that you have
configured only in them is not used for the review.

The skills work in your session, with the model and the reasoning effort you choose there. The
reviewer runs outside it, at your expense, with the settings in your git configuration:

| Setting | Default |
|---|---|
| `specsheriff.review.codexModel` | empty: the model Codex chooses for your account |
| `specsheriff.review.codexEffort` | `high` |

Codex does not ask you for any settings when it installs a plugin, so the first session in a project that
adopts the method asks you once, through the agent, and records your answers. `spec-init` asks only
about the settings that the first session did not ask about. A setting you have not confirmed falls back to its
default, and every review that runs with such a setting names the setting and says how to confirm it, for
example with `git config --global specsheriff.review.codexEffort high`. Once on each machine, in the first
session in a project that adopts the method, the plugin's hook also names each of these settings whose value
differs from its default. The agent then tells you the `git config --global` command that resets each of them
to its default.

## Privacy

SpecSheriff collects no data about you or your project, and its authors receive nothing. The reviewer sends a commit, a task
or a request only so that a model can judge it. That model is an OpenAI model, or Claude where Claude Code runs the reviewer, or the model
that Antigravity CLI, Gemini CLI or Qwen Code uses where that agent runs the reviewer. The program that runs the reviewer saves no record of
the review session on your machine. The SpecSheriff tools keep the findings of each refusal by the reviewer in a log on your machine,
`.git/specsheriff/refusals.jsonl`, which is never committed. OpenAI keeps
what Codex CLI sends for as long as the terms that apply to your OpenAI account say. Where an `OPENAI_*` variable
points Codex to an endpoint other than OpenAI's, the provider of that endpoint keeps what Codex CLI sends. Anthropic
keeps what Claude Code sends for as long as the terms that apply to your account say. Google keeps what Antigravity CLI and Gemini CLI send for
as long as the terms that apply to your Google account say. How long the provider that you have chosen in Qwen Code keeps what Qwen Code sends depends on that provider's terms.

The SpecSheriff tools read the email address that git holds for you, `git config user.email`, when you approve a node
or set up a repository with `spec-init`. They write it into the files of the specification in your repository. There,
the address shows who approved a node, and names an owner of the project's own guidelines. The address leaves your
machine only as part of the changes that the reviewer sends.

## Checking the setup: the skill `spec-doctor`

Ask the agent to check the repository's setup when you suspect that SpecSheriff no longer checks the repository,
or when the hook that runs when a session starts reports that a check of the setup fails. The skill `spec-doctor`
has the agent run `sheriff doctor --read`. That command runs the checks of the repository's setup, and has the reader
of instruction files for agents read each line of `AGENTS.md` and the other instruction files for agents that has
been added or changed since the last check. Where running `sheriff init --agent codex` again would make a failing
check pass, the agent asks you whether to run it, and runs it once if you agree. The agent then goes over the reader's items with you, one at a time, and changes only what you
agree to. The guide to the plugin for Claude Code describes
[the skill](../claude-code/README.md#spec-doctor--checking-the-setup-and-the-instruction-files-for-agents) in full.

## Taking SpecSheriff out: the skill `spec-remove`

`sheriff remove` takes out of the repository everything that `sheriff init` writes, whichever agent it was written for, and keeps
`specs/`. The skill `spec-remove` then offers to remove the plugin from the machine:

```sh
codex plugin remove specsheriff@specsheriff-marketplace
```

Where the plugin was installed from another marketplace, such as OpenAI's plugin directory, write the name of that
marketplace after `@` in the command above. That name is the name of the folder in `~/.codex/plugins/cache/` that
holds `specsheriff/`.

Removing the plugin alone does not cause any hook to fail: the agent's hooks do nothing without it, and
a git hook that finds no SpecSheriff tools still runs the project's own tools, lets the commit through
unless one of them fails, and says that no SpecSheriff check ran; the hooks stay on.

## `sheriff` in a terminal

The skills and the hooks run `sheriff` on their own. In a terminal, you run it from the plugin in Codex's cache. In
the command below, `<marketplace>` is the name of the marketplace from which the plugin was installed, and
`<version>` is the installed version:

```sh
node ~/.codex/plugins/cache/<marketplace>/specsheriff/<version>/hooks/sheriff.mjs <command>
```

## Updates

When a session starts, Codex installs the latest release in the background if it is not installed yet.
`codex plugin marketplace upgrade specsheriff-marketplace` installs that release immediately. Codex keeps only the
most recently installed version.

As of 1.11.0, the agent's hooks for Codex and the git hooks look for the plugin under every marketplace in Codex's
cache. So they also find a copy installed from OpenAI's plugin directory. The hooks that `sheriff init` wrote into a
project before 1.11.0 look for the plugin only under `specsheriff-marketplace`. If you installed the plugin from another
marketplace, run the skill `spec-init` again in each such project. Then commit the changes that the skill makes. Until
then, the agent's hooks in such a project do nothing. The git hooks of such a project still find the SpecSheriff tools
of the plugin for Claude Code, if that plugin is installed on the machine. Otherwise they run none of SpecSheriff's
checks.

As of 1.3.0, each file of the specification and of its archive states version 2 of its structure in the key
`schemaVersion`. Run `sheriff reindex` once after the upgrade to 1.3.0, and commit what it changes before you commit
anything else. Until the files are converted, every command of the SpecSheriff tools that reads the specification
refuses to run on a file that states version 1, except `sheriff reindex` and `sheriff settings extension <name> off`,
both of which convert the files. As a result, the git hooks refuse every commit and the agent's hooks refuse every edit. Everyone who commits to the repository needs release 1.3.0 or later of the plugin before they
pull the commit that contains the converted files. The git hooks of earlier releases refuse every commit once a file states
version 2, since their `sheriff validate` refuses such a file.

As of 1.1.0, when the independent reviewer approves a node on an owner's behalf, the node's `approval` contains the
key `byReviewer`, set to `true`. Everyone who commits to the repository needs release 1.1.0 or later of the plugin
before the first such approval reaches them. The tools of earlier releases refuse an `approval` that contains
`byReviewer`.

As of 1.0.0, `sheriff init` chooses the Views extension under the conditions listed in "Setting a project up: the skill `spec-init`".
It also does so when it runs again in a project that was set up with an earlier release. So `sheriff init` chooses that
extension in your project if you run `spec-init` again after upgrading to 1.0.0. Once `sheriff init` has chosen the extension,
`sheriff settings extension views off` withdraws the choice.

As of 0.9.0, the `approval` of a node also contains the key `updatedAt`: the time at which the approval was last changed, by
`sheriff approve` or, as of 1.1.0, by `sheriff request-approval`. That is the time of the withdrawal if the approval was withdrawn, and the time of the approval otherwise. An approval
that an earlier release recorded has no `updatedAt` until it is next changed. Everyone who commits to the repository needs
release 0.9.0 or later of the plugin before the first approval that such a release records reaches them, since the tools of earlier
releases refuse an `approval` that contains `updatedAt`.

As of 0.8.0, each approval is kept in the node that it approves, in the node's `approval` field, and no
longer in `specs/_approvals.jsonl`. Everyone who commits to the repository needs release 0.8.0 of the plugin before
the commit that moves the approvals reaches them, since the tools of earlier releases refuse a node that holds an
`approval`.

Run `sheriff reindex` once after the upgrade, and commit what it changes before you commit anything else. Until it
has been run, the checks refuse every approved node, because they find no approval in the nodes. Where the repository
holds `specs/_approvals.jsonl`, the run does the following:
- it copies an approval into the `approval` field of each node that has none yet: the last approval of the node's
  current wording that the file records or, where the file records none, the last approval that the file records
  for the node;
- it removes the file, and with it the file's lines for a sid that no node holds, such as the sid of a removed node;
- it removes the line in `.gitattributes` that tells git to merge the file with the union merge driver, and removes
  `.gitattributes` where nothing else is left in it.

The run names each file that it changes, for you to commit.

As of 0.8.0, the agent's hooks for Codex include a hook that runs before a shell command. Codex CLI cannot ask you to
confirm a command, so the hook refuses any command that the agent runs if the command's text contains a call to
`sheriff approve` that approves a node, and you run the command yourself. The hook does not see a call to `sheriff approve` that a script
makes when the command runs the script. The skill `spec-review` therefore tells the agent to write the call in the
text of the command itself. A withdrawal, `sheriff approve --withdraw`, is not refused, since anyone may withdraw
an approval. Ask the agent to set the repository up again, through `spec-init`, so that `sheriff init --agent codex`
adds that hook to `.codex/hooks.json`.

As of 0.7.0, `sheriff reindex` rewrites what an earlier release wrote, and names each file that it
rewrites, for you to commit. It makes these changes:
- the node kind `rule` becomes `TextRule`, and `domain` becomes `header`;
- the `rationale` key becomes `reason`;
- `declaredIn`, which says where a list is declared, becomes `jsonSchema` or `valueList`;
- the rule in `project.json` that set the specification's approval status becomes an entry in
  `sheriff.config.json`;
- where `project.json` is then left with no rule on when the tests run, a draft of such a rule is
  added to `project.json`;
- each link of type `supersedes` is removed;
- a domain's header loses its `code` field, which said where the domain's code is;
- in the `ratio` of a link, `N` becomes `*`;
- `@spec ` is put before each sid that opens a test's name without it.

Where the specification contains a node of a kind that an extension adds, such as a domain's header,
and the project has not chosen that extension, `sheriff reindex` writes nothing and
names the extension. An owner chooses it with `sheriff settings` or the skill `spec-settings`, and
`sheriff reindex` is run again.

A rule keeps its approval. Every node of the kind `term` becomes a draft. The reason is that an
approval now covers a node's kind, while an approval that an earlier release recorded does not.

The meaning of these nodes has not changed, but one of their owners must approve them
again. You run `sheriff approve` yourself, since the plugin's hook stops the agent from running it. The independent
reviewer cannot approve them on your behalf. Each of their approvals was recorded before an approval covered a
node's kind, so the fingerprint recorded in it matches no wording that the node has ever had.

Four commands are renamed: `sheriff message` is now `sheriff commit-message`, `sheriff model` is
`sheriff json`, `sheriff export` is `sheriff markdown`, and `sheriff render` is `sheriff map`.
`sheriff markdown` and `sheriff map` run only where the project has chosen the Views extension. An
owner changes the specification's approval status, its `strict` flag and the chosen extensions with
`sheriff settings`, or through the skill `spec-settings`. A project's own check that reads `sheriff json` must from then on
read `reason` and the new names of the kinds of node. Ask the agent to run `spec-init` again: `sheriff init --agent codex`
replaces the git hooks that an earlier release wrote.

As of 0.6.0, a node's approval status is `draft` or `approved`, a section or a domain's header may name several `owners`, and
`sheriff approve` replaces `sheriff confirm`. The first `sheriff reindex` run with 0.6.0 rewrites what an
earlier release wrote — `""` and `checked`, `owner`, `specs/_confirmations.jsonl` — and keeps every
approval; it names each file it writes, for you to commit. A project's own check that reads `owner`
from `sheriff json` must from then on read `owners`, a list.

## Support

Ask a question, or report a problem that is not a vulnerability, by opening [an issue in the SpecSheriff
repository](https://github.com/non4me/SpecSheriff/issues) on GitHub.

Report a vulnerability privately, through [GitHub's private vulnerability
reporting](https://github.com/non4me/SpecSheriff/security/advisories/new). Only the maintainers can read such a report.
[The security policy](https://github.com/non4me/SpecSheriff/blob/main/SECURITY.md) says what a useful report includes.
