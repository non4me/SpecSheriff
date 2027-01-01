# SpecSheriff for Claude Code

The plugin `specsheriff` brings the method into a project: the skills an agent uses, the
agent's hooks that check every edit, the SpecSheriff guidelines, and the SpecSheriff tools with
their command `sheriff`. The git hooks it sets up check every commit, whether the agent or a person
makes it. [The overview of the method](https://github.com/non4me/SpecSheriff/blob/main/docs/README.md) says what the
method is and why it exists. [The saloon](https://github.com/non4me/specsheriff-saloon) is a project that was set
up and built with SpecSheriff from the start.

## What it needs

- Claude Code. The plugin also works in GitHub Copilot, in Cursor 2.4 or later, in Grok Build and in Antigravity.
  [In Cursor, Grok Build and Antigravity](#in-cursor-grok-build-and-antigravity) says how each of the last three gets the plugin.
- git, with your email in `git config user.email`: the tools identify the specification's owner by it.
- Node.js 22.11 or later on the `PATH`. When a session starts in a repository set up with `spec-init`, and
  when `spec-init` runs, the agent tells you when Node.js is missing or older than 22.11. If it is missing, the
  agent gives you a command that installs the latest LTS release of Node.js. You run that command in your own
  terminal, and [What it fetches](#what-it-fetches) says what it downloads. With
  a version of Node.js older than 22.11, the git hooks run none of SpecSheriff's checks and say so when you commit and
  when you push. In a repository set up with `spec-init`, if Node.js cannot run `sheriff hook` at all, every
  edit that the agent makes with `Edit`, `MultiEdit` or `Write` is refused, and so is every shell command that it runs.
- npm, which comes with Node.js, and access to the npm registry. The plugin installs the SpecSheriff tools from there,
  as [What it fetches](#what-it-fetches) says. If the SpecSheriff tools cannot be installed, the agent tells you why. Until
  they are installed, in a repository set up with `spec-init`, every edit that the agent makes with `Edit`, `MultiEdit` or
  `Write` is refused, and so is every shell command that it runs.

## Installing it

```sh
claude plugin marketplace add non4me/SpecSheriff#release
claude plugin install specsheriff@specsheriff-marketplace
```

The `release` branch holds only releases, so a plugin installed from it never contains work in progress on `main`. In a
session, `/plugin` installs the plugin in the same way. When the plugin is installed from a private fork or mirror, git
must already be able to read the repository without asking you for anything: over SSH, with a key that `ssh-agent` holds
and with the repository's host already listed in `known_hosts`, or over HTTPS with a credential that git's credential
helper already stores. Background updates read the repository with the same key or credential. A token supplied in an
environment variable is used only where a credential helper reads it. The `gh` CLI's credential helper, for example,
reads `GH_TOKEN`.

Claude Code identifies a plugin by its name and the marketplace it was installed from. If you installed SpecSheriff
from a marketplace other than `specsheriff-marketplace`, `claude plugin list` shows the id that Claude Code gives it. Use that id in place of
`specsheriff@specsheriff-marketplace` in the commands in this guide.

### In Cursor, Grok Build and Antigravity

Cursor loads the plugins that Claude Code has installed on the same machine, so install the plugin in Claude Code with
the commands above.

Grok Build has its own command for installing the plugin:

```sh
grok plugin install 'non4me/SpecSheriff@release#skills/claude-code'
```

Antigravity also has its own command for installing the plugin:

```sh
agy plugin install https://github.com/non4me/SpecSheriff/tree/release/skills/claude-code
```

After installing the plugin, start a new session. In each of these three agents, the plugin's hooks perform the same checks as in
Claude Code. The settings that `spec-init` writes into a project install the plugin only in Claude Code. Each teammate who
uses Cursor, Grok Build or Antigravity therefore has to install the plugin as described here.

Note the following about Antigravity:
- Antigravity's documentation describes automatic updates only for plugins from the Antigravity Marketplace. To update SpecSheriff,
  run the command `agy plugin install` shown above again, and start a new session.
- Antigravity reads `AGENTS.md`, not `CLAUDE.md`. In Antigravity, `spec-init` therefore writes SpecSheriff's block of instructions into
  `AGENTS.md` at the repository's root. If your team uses both Claude Code and Antigravity, run `spec-init` once in each of them.
- Antigravity CLI can run the independent reviewer, so you need neither Claude Code nor Codex CLI. If you work only in the
  Antigravity app or in the Antigravity IDE, also install Antigravity CLI, because the git hooks start the reviewer through it.
  [The agent that runs the reviewer](#the-agent-that-runs-the-reviewer) says how the agent is chosen and what its settings are.
- `agy plugin uninstall specsheriff` removes the plugin from the machine.
- SpecSheriff is tested in Antigravity CLI. It has not been tested in the Antigravity app or in the Antigravity IDE.

## Example prompts

Ask the agent in your own words. For example:

- "Set this repository up for SpecSheriff." The agent sets the repository up with the skill `spec-init`,
  described below.
- "Turn the requirements in `docs/requirements.md` into rules of the specification." The agent turns that document into
  draft rules with the skill `spec-adopt`, then goes over them with you.
- "Check that SpecSheriff still checks this repository." The agent runs `sheriff doctor` with the skill
  `spec-doctor`, described below, and goes over its findings with you.
- "Add a rule: an account is locked for ten minutes after three wrong passwords in a row." The agent drafts the
  rule with the skill `spec-review`. It then asks you to approve the rule, or asks the independent reviewer to
  approve it on your behalf. The section on [`spec-review`](#spec-review--working-on-the-specification-with-its-owners)
  says when the agent asks you and when it asks the reviewer.
- "Implement the rule on locking an account." Once the rule is approved, the agent writes its tests first
  and then the code that makes them pass. It binds both to the rule with the SpecTag `@spec <sid>`.

## Setting a project up: the skill `spec-init`

**When.** Once, when a repository adopts the method, before anything is written into its
specification. Ask the agent to set the repository up for SpecSheriff.

**What it asks.** First, whether to run `sheriff init`, the command that sets the project up. The question tells you what
the command would write, which git hooks of the repository would stop running, and that the project would declare
the plugin. If you do not agree, the agent stops before anything in the repository has changed.

The agent then asks where the system's code lives, where its tests live, and which command runs the
tests. It also asks for the reviewer's settings, unless you have set them in the plugin's options or have
already been asked about them on this machine. The code and the tests are given as glob patterns, such as `src/**/*.ts` and `test/**/*.test.ts`: a
folder's name alone matches no file inside it. A file that neither pattern matches needs no SpecTag,
which is how the repository's own scripts and configuration stay exempt from SpecTags.

**What it changes.** In Claude Code, before it runs `sheriff init`, `spec-init` does two things that the plugin also does
when a session starts. `spec-init` copies the SpecSheriff tools to where the git hooks find them. `spec-init` also copies the
reviewer's settings from the plugin's options into your git configuration. So after you install the plugin during a
session, you can set a project up in the same session. The git hooks then check the commit that contains the
files that `sheriff init` writes.

In GitHub Copilot, Cursor, Grok Build and Antigravity, start a new session after you install the plugin, and set the project
up in the new session. In these agents, only the hook that runs when a session starts copies the SpecSheriff tools.

`sheriff init` writes the git hooks into `.githooks/` and turns them on;
declares the marketplace and the plugin in `.claude/settings.json`, with automatic updates on; writes `sheriff.config.json`; and writes `specs/_guidelines/project.json`, the project's own
guidelines, which name you as the specification's owner. `project.json` contains one draft rule, "When the
tests run", which says that the tests run before every push. The git hook `pre-push` applies that rule
only once an owner has approved it. The specification itself is a draft until an owner approves it with
`sheriff settings` or the skill `spec-settings`. The owner is shown the problems that the checks find. Where they
find any, the approval is recorded only once the owner confirms it.

`sheriff init` also writes SpecSheriff's block of instructions into the instruction file for agents that Claude Code
reads. That file is the first that exists, in this order: `CLAUDE.md` at the repository's root, `.claude/CLAUDE.md`
and `AGENTS.md` at the root. Where none of them exists, `sheriff init` creates `CLAUDE.md` at the root. The block is three
lines between two markers. It says that `specs/` contains the specification, which is the single source of truth
about the system, and it tells every agent to load the skill `spec` before writing or changing code, a test or a
node. `sheriff init` appends the block at the end of
the file and leaves the rest of the file as it is.

`sheriff init` also chooses the Views extension on your behalf, so that `sheriff view` can show you the
specification immediately (see "`sheriff` in a terminal" below). It does so only where all of the following are true:
- `sheriff.config.json` is missing or is a file that the SpecSheriff tools accept;
- `sheriff.config.json` contains no entry for the Views extension yet;
- `project.json` names you as an owner of the specification.

To withdraw the choice, run `sheriff settings extension views off`, or ask the agent to do so. Withdrawing it adds an
entry for the Views extension to `sheriff.config.json`, so the choice stays withdrawn when `sheriff init` runs again.

`sheriff init` replaces each git hook and each declaration that an earlier release of SpecSheriff
wrote, and names each one. It leaves unchanged, and names, any other git hook or
declaration that differs from what it would write. It also leaves unchanged, and names, a `.claude/settings.json` that is not valid JSON. Commit what `sheriff init` wrote, or ask the agent to do so. When a session starts, the
plugin names each git hook that an earlier release wrote, so that you know to run `spec-init` again.

**For everyone else.** When a teammate who clones the repository opens Claude Code in it and trusts the
folder, Claude Code adds the marketplace. Claude Code does not install the plugin automatically, so each
teammate installs it once on their machine, with the commands in "Installing it" above.

The first session after the plugin is installed copies the SpecSheriff tools to where the git hooks find
them and turns the hooks on. A git hook that finds no SpecSheriff
tools on the machine still runs the project's own tools, lets the commit through unless one of them
fails, and says that no SpecSheriff check ran; the hooks stay on.

## The reviewer's model and effort

The skills work in your session, with the model and the reasoning effort you choose there; the plugin sets
neither. Only the independent reviewer runs outside your session, and you pay for it. It runs on each commit
that gives it something to judge and on each push that completes a task, as [What the checks refuse](#what-the-checks-refuse) describes. It also runs when
the agent asks it, with `sheriff request-approval`, to approve nodes on your behalf. The reviewer does not run if the
checks that this command runs first leave no node to judge. When you enable the plugin, Claude Code asks you once
for the reviewer's settings, through the plugin's options. Each option is a list of values that begins with its default, so the dialog opens with
the defaults selected:

| Option | Default | Kept in your git configuration as |
|---|---|---|
| Reviewer's model | `opus` | `specsheriff.review.claudeModel` |
| Reviewer's fallback model | `sonnet` | `specsheriff.review.claudeFallbackModel` |
| Reviewer's reasoning effort | `high` | `specsheriff.review.claudeEffort` |

The list of values of each of the two options for a model contains the aliases `opus`, `sonnet`, `haiku` and `fable`, each of
which names the newest model of its family. It also contains the full name of the newest model of each family as of
the plugin's release. To use a model that is not in the list, write its name in `~/.claude/settings.json`
under `pluginConfigs` → `<plugin id>` (for example `specsheriff@specsheriff-marketplace`) → `options` →
`claudeModel` or `claudeFallbackModel`. If you save the options in the dialog again, the model selected in the list
replaces the model whose name you wrote.

`claude plugin install` in a terminal does not ask for any of these options. Pass them in the command, for example:

```sh
claude plugin install specsheriff@specsheriff-marketplace --config claudeModel=opus --config claudeFallbackModel=sonnet --config claudeEffort=high
```

or later in a session with `/plugin configure specsheriff@specsheriff-marketplace`. When a session
starts, the plugin writes the values that you have set into your global git configuration, where the git hooks read them.
`spec-init` also writes them before it sets a project up.
An option that you change in `/config` is written to your global git configuration when the next session starts. If you have set
all three options, the plugin also records there that you have been asked about these settings. The agent then does not
ask you about them again. Otherwise, the agent asks you once on each machine about each setting that you have not set.
It does so in the first session that you start on that machine in a project that has adopted the method.
A setting that you have neither set in the plugin's options nor confirmed when the agent asked falls back to its default, and every review that runs with such a setting
names the setting and says how to confirm it.

Once on each machine, in the first session in a project that adopts the method, the plugin's hook names each of
these settings whose value differs from its default. The agent then tells you how to reset each of them to its
default. You reset a setting that you set through the plugin's options by selecting its default there. The
selection takes effect when the next session starts. You reset any other setting with `git config --global`.

### The agent that runs the reviewer

The reviewer can be run by the CLI of any of these agents: Claude Code, Codex CLI, Antigravity CLI, Gemini CLI or Qwen Code. `review.runner` in
`sheriff.config.json` chooses one of them for the whole project, with the value `claude`, `codex`, `agy`, `gemini` or `qwen`. If the file
names none, the reviewer is run by the first of these CLIs that is installed on the machine:
1. the CLI of the agent whose plugin supplies the SpecSheriff tools that ask for the review: Claude Code for this plugin;
2. Claude Code;
3. Codex CLI;
4. Antigravity CLI;
5. Gemini CLI;
6. Qwen Code.

You must be signed in to the agent that runs the reviewer. The options described above are the settings of the reviewer when
Claude Code runs it. The reviewer has separate settings for each of the other agents, which are kept only in your git configuration:

| Setting | Default |
|---|---|
| `specsheriff.review.codexModel` | empty: the model that Codex chooses for your account |
| `specsheriff.review.codexEffort` | `high` |
| `specsheriff.review.agyModel` | empty: the model that Antigravity CLI chooses |
| `specsheriff.review.agyEffort` | `high` |
| `specsheriff.review.geminiModel` | `pro`: the most capable model that Gemini CLI offers |
| `specsheriff.review.geminiEffort` | empty: the reasoning effort that Gemini CLI chooses |
| `specsheriff.review.qwenModel` | empty: the model that you have chosen in Qwen Code |
| `specsheriff.review.qwenEffort` | empty: the reasoning effort that you have chosen in Qwen Code |

Once on each machine, the agent asks you about the settings of the agent that runs the reviewer, as described above.

Antigravity CLI runs the reviewer with a home directory made for the run and deleted after it. That directory contains only
the reviewer's instructions with the data to judge, the setting that names the provider of the reviewer's model, and copies of the files in which
Antigravity CLI and Google Cloud keep your sign-in credentials, if you have such files. On macOS it also contains a link to your keychains.
None of your other settings, instructions, skills or hooks reach the reviewer. If Antigravity CLI refreshes your credentials during
the run, SpecSheriff copies them back to the file in which Antigravity CLI keeps them, so that you stay signed in. If that file has changed in the
meantime, SpecSheriff leaves it as it is.

Gemini CLI and Qwen Code run the reviewer in the same way, each with a directory of its own, made for the run and deleted after it. That directory contains
only copies of the program's files that hold your sign-in credentials, the settings written for the run and, of your own settings, only the following:
- in Gemini CLI, the kind of sign-in;
- in Qwen Code, the choice of the model and its provider. The reviewer can therefore use a model from any provider that you have set up in Qwen Code, or a model that
  runs on your own machine.

## Moving between Claude Code and Codex CLI

The method has a plugin for each agent, and each plugin is installed and updated by the agent that it is made for.
The plugin for Codex CLI has [its own guide](https://github.com/non4me/SpecSheriff/blob/main/skills/codex/README.md).
A project set up for one agent is set up for the other by running `spec-init` in the other agent: the git hooks are the
same, and each agent's declarations are added alongside the other agent's. Where a machine has both plugins, the git
hooks run the tools of the newer release. The reviewer of each commit and of each task is run by the agent whose plugin supplies the tools
that the git hooks run. The reviewer that judges a
request for approval is run by the agent whose plugin sends the request. In both cases, that agent's CLI must be installed on the
machine. [The agent that runs the reviewer](#the-agent-that-runs-the-reviewer) says which agent runs the reviewer if it is not, and
how to choose one agent for the whole project.

## Taking SpecSheriff out: the skill `spec-remove`

`sheriff remove` removes from the repository everything that `sheriff init` writes, whichever agent it was written for:

- the git hooks and `core.hooksPath`;
- the declarations;
- the plugin files for OpenCode and Pi;
- the hook files and the skill files for Gemini CLI and Qwen Code;
- SpecSheriff's block of instructions in the instruction files for agents;
- the line in `.gitattributes` that releases before 0.8.0 wrote;
- `sheriff.config.json`.

It keeps `specs/`, which belongs to the
project. It also keeps each hook or declaration that differs from what `sheriff init` writes, and names each one. It stages
nothing, so commit the result, or ask the agent to do so. After `sheriff remove` has run, the agent offers to
remove the plugin from the machine with two commands, run in the repository's folder:

```sh
claude plugin uninstall specsheriff@specsheriff-marketplace --scope project
claude plugin uninstall specsheriff@specsheriff-marketplace
```

The first command removes the plugin from this project's scope. Claude Code installs it there when a session starts in
this project if the plugin is installed in the user scope. The second removes the plugin from the user scope. Any other project whose Claude Code settings
declare the plugin keeps the plugin installed in its own scope. The git hooks of such a project keep running the
SpecSheriff tools, because Claude Code deletes the plugin's data directory, which holds the tools, only when it removes
the plugin from its last scope.

Removing the plugin alone does not cause any hook to fail: a git hook that finds no SpecSheriff tools
lets the commit through, as above.

## The other skills

### `spec` — the guidelines as they stand

**When.** The agent loads it before any of the following:
- writing or changing a node;
- writing or changing code or a test that a SpecTag binds, or is to bind, to a node;
- changing how the project uses SpecSheriff, such as which extensions of the guidelines it has chosen;
- answering a question about how the project keeps and implements its specification.

Ask the agent about the guidelines, or about any rule, and it loads this skill.

**What it asks.** Nothing. Before the agent first does a kind of work in a session, such as writing a test or making a commit, it
runs `sheriff guide --for` with that kind of work. The command prints in full the rules that this work needs, and the titles of the
other rules. The rules come from the guidelines that the project follows: the SpecSheriff guidelines, each extension that the project
has chosen, and the project's own guidelines. The agent then uses `sheriff guide <sid>...` to print every other rule that bears on its
work, and each node of the appendix of the tools before it does what the node describes. That appendix describes how the
SpecSheriff tools implement the guidelines. The agent also prints, with `sheriff show <sid>`, any node whose text leaves it unsure what
the node requires.

Before each step of a task, the agent runs `sheriff step`. The command prints the step, the rules that the step implements and the
nodes that the step takes into account.

**What it changes.** Nothing.

### `spec-review` — working on the specification with its owners

**When.** Whenever a node is drafted, changed or shown to an owner, and whenever an owner reviews a
part of the specification. Ask for a new rule in your own words, and the agent drafts it using this skill.

**What it asks.** Whether you approve a node. It shows one node at a time, in full: its location, its
sid and the whole of its wording, with each changed passage in bold. Each message asks one question.
Before it shows you a node, another agent that did not write the node looks for what is wrong with it.
Each doubt that the checking agent has about what the node states is put to you as a separate question, with
the reason for that doubt.

**What it changes.** The node, written as a draft. When you approve it, `sheriff approve` records your approval
under your git email, with the time of the approval, and marks the node approved. A node is implemented only once approved.
The agent never approves a node itself. Some nodes you do not need to read: for example, a node that the agent
wrote or changed to carry out your decision, provided that the node's wording states only what you decided. For such a node, the agent asks the independent reviewer to
approve it on your behalf with `sheriff request-approval`. The guidelines list the cases in which the reviewer may do
so. The agent then shows you a table of the nodes that the reviewer approved. Where the reviewer refuses a node and
only you can remove the cause, the agent shows you the node with the reasons for the refusal.
Nobody approves a section or a domain's header: the status of each is derived from the nodes under it, and each is
approved once all of those nodes are. A decision is recorded in the node it concerns, and deferred work is recorded in
that node's todos.

### `spec-adopt` — bringing existing documents in

**When.** When a project adopts the method and already has a specification, requirements or design
notes.

**What it asks.** Where the documentation is, and whether agents read any other file as instructions, besides the
usual instruction files for agents, such as `AGENTS.md` and `CLAUDE.md`. It adds a pattern for each such file under
`instructionFiles` in `sheriff.config.json`. It lists every file in the documentation's directory, marks each file
that is not readable as text, and marks each instruction file for agents. Then it asks which of the other documents
to bring into the specification, and into which part of it: the base specification or one of its domains, the contracts
section, the technical appendix, or the project's own guidelines.

**What it changes.** It turns each document into draft nodes exactly as the document is worded. It
deletes the originals in the commit that adds the nodes, so that no second version of the rules
remains. It keeps the instruction files for agents, since agents follow them in every session, and, with the skill
`spec-doctor`, goes over them with you. Where the schema or `sheriff validate` refuses a node brought in this way,
`spec-adopt` changes the node only as far as the refusal requires, in one or more of these ways:
- it adds a title or a link;
- it changes the title of a section;
- it shortens the name of a term;
- it puts the name of the cited term in place of a citation that makes definitions circular;
- it moves the node.

Each such change is listed for you. `spec-adopt` replaces every citation by number or heading with a citation by sid. Then it goes over the nodes with you using `spec-review`, and once a part is
approved, binds its code and tests to its rules: a SpecTag on every symbol and on every test.

### `spec-doctor` — checking the setup and the instruction files for agents

**When.** When you suspect that SpecSheriff no longer checks the repository, or when the hook that runs when a
session starts reports that a check of the repository's setup fails. Ask the agent to check the repository's setup.

**What it asks.** The agent runs `sheriff doctor --read`. That command runs the checks of the repository's setup: for
example, whether git runs the hooks in `.githooks/`, whether those hooks are executable and up to date, and whether
`sheriff validate` accepts the specification. Where running `sheriff init` again would make a failing check pass, the
agent asks you whether to run it, just as `spec-init` does. If you agree, the agent runs `sheriff init` once.

`sheriff doctor --read` also starts a second agent, the reader of instruction files for agents. The reader reads each
line of `CLAUDE.md`, `AGENTS.md` and the other instruction files for agents that has been added or changed since the
last check. It is run in the same way as the reviewer, with the reviewer's model and reasoning effort, under your
account. It
sorts each item of those files into one of the three categories below, and the agent goes over the items with you,
one at a time:
- a rule about the system: you decide whether the agent moves it into the specification as a draft rule, word for
  word, in the place that you choose. The instruction file then cites the rule by its sid.
- an instruction that contradicts the guidelines: the agent tells you what following it would break, and you
  decide whether to delete it, reword it or leave it.
- an instruction to an agent, such as a command to run: it stays as it is, and the agent asks you nothing about it.

**What it changes.** Only what you agree to. Once every item has been resolved, `sheriff doctor --snapshot` records
the instruction files as they now are. The hook that runs when a session starts then reports any later change to
them.

## What the checks refuse

**At every edit the agent makes.** Before an edit made with `Edit`, `MultiEdit` or `Write`, `sheriff hook before-edit` judges it. It refuses:

- an edit that adds code whose rule has no test yet, since the test is written first;
- an edit that would leave a node approved with a wording that no approval records;
- an edit to a node's `approval`, or to the files `specs/_approvals.jsonl` and `specs/_confirmations.jsonl`
  which were used by releases before 0.8.0;
- an edit to an entry of the lists `approvalStatus`, `strict` and `extensions` in `sheriff.config.json`, which only
  an owner changes, with `sheriff settings`;
- every edit to a file in the repository, while the project has chosen an extension of the guidelines that the installed plugin lacks.

After an edit that changes a file, the specification is reindexed and the files generated from it are brought up to
date. Each of these steps runs only when it reads a file that has changed. The generated files are those of the project's own code generators and,
where the project has chosen the Views extension, the readable export and the map. Then `sheriff validate`, `binding`
and `citations` run, and the agent is shown what they refuse, and then fixes it.

**Before every shell command the agent runs.** The hook refuses a command whose text contains a call to git with any of
these arguments, which tell git to bypass the git hooks:

- `--no-verify`, quoted or abbreviated;
- the option `-n` of `git commit`;
- a change to `core.hooksPath`.

The reason that the hook gives tells the agent to ask you to run the command yourself. In Claude Code, the hook
parses a command given to the `PowerShell` tool as PowerShell, and any other command as Bash. In the other agents that run this
plugin, the hook parses every command as PowerShell on Windows and as Bash elsewhere. It does not see a bypass that a script makes. Nor does it see a bypass made through `git cherry-pick`, `git rebase`, `git commit-tree`,
an environment variable, a git alias, or a command passed as a string to another shell or to `eval`.

**At every commit, whoever makes it.**

- `pre-commit` checks the commit being made. First, the project's own tools that rewrite files are run,
  and then `sheriff types` writes the files that the project's own code generators generate. The project's other tools run
  next. Then `sheriff validate` checks the specification on its own. Once the specification passes the check of its keys and the
  validation against its schema, `sheriff binding` checks the specification against the code, and `sheriff citations` checks the citations
  outside the specification.
- `commit-msg` checks that the message of a commit that changes code names every rule to which a SpecTag binds the code that the commit
  adds or changes (`sheriff commit-message`). Then an independent reviewer makes the judgements
  that no check can make (`sheriff review`). The reviewer is Claude Code, Codex CLI, Antigravity CLI, Gemini CLI or Qwen Code. It is given
  the change and the rules that bear on it, and it reads the code and the tests in a copy of the files that git tracks. It cannot change your files.
  Where the commit marks a step in the task file as done, the reviewer is also given the task file, and judges whether the commit
  carries out that step: whether it does everything that the step calls for and makes no other change to the code, whether its code does what the rules say
  and nothing that they do not say, and whether tests check everything that the commit implements. On every commit, the reviewer judges
  whether each comment that the commit adds or changes agrees with the code and its rules. On every commit except a merge commit, it
  also judges whether each SpecTag that the commit adds or changes is correct.
  It also judges a commit message's statement that a rule's implementation needs no change, and a node
  of the technical appendix that the commit approves. A finding about a comment is only a warning.
  A commit that marks a step is judged more narrowly if the log of refusals on your machine holds an earlier refusal of a commit that marked the
  same step, and no other commit has been made since. The reviewer then judges only whether each finding of the latest refusal has been resolved, what has changed since that
  refusal, and each statement in the message that a rule's implementation needs no change.
- `pre-push` runs the project's own tools for that hook and then does the following, until one of these actions gives it a
  reason to refuse the push:
  - It compares the working tree with the commits to be tested, and refuses the push if they differ. It does this only where
    the project's own guidelines name a push as the moment at which the tests run.
  - It has the independent reviewer judge each task that the push completes (`sheriff review --task`). A task is a change that is
    planned in the task file, `sheriff.task.md`. The last commit of the task deletes this file. The reviewer judges whether the
    task has achieved what its task file says that it is to achieve, whether each rule that the task implements is implemented
    and tested in full, and whether the steps of the task are consistent with one another. The reviewer is not run again when you push the same
    commits to another branch.
  - It runs the tests with the command that `sheriff.config.json` names, where the project's own guidelines name a push as the
    moment at which the tests run.

  Where `pre-push` finds no reason to refuse the push but runs no tests, it says why for each ref that the push creates or updates. In the commit that the ref
  points to, one or both of these hold:
  - the specification is a draft;
  - the project's own guidelines do not name a push as the moment at which the tests run.

**What the most common refusals mean:**

| The refusal | What it means |
|---|---|
| `src/greet.js:1: greet carries no SpecTag that binds it` | Every symbol names the rule it implements by its SpecTag, `@spec <sid>`, in the comment above it, or says `@spec none` and why it implements none. |
| a test carries no SpecTag | A test opens its name with the SpecTag of the rule it is written from, `test("@spec <sid> …")`; in Python it carries the mark `@pytest.mark.spec("@spec <sid>")`. |
| a test carries the bare sid | This is the form that release 0.4.0 used: `sheriff reindex` adds the SpecTag to every such test. |
| a SpecTag names a draft node | Nothing unapproved is implemented: have the rule approved first. |
| a rule whose code changes has no test | Write the test first; it carries the rule's SpecTag. |
| the message names no node | In the commit message, name the sid of every rule to which a SpecTag binds the changed code. |
| `the task "Greetings": …` | The reviewer refused the push because the task is not accomplished. The message names what is missing. Bring the task file back with one more step, carry out the step, delete the file again and push. The reviewer then judges only two things: whether its findings have been resolved, and the changes made since the refusal. |
| the reviewer names a node and a line | The code does something that its rules do not state or that the step of the task does not call for, or it leaves out something that the rules or the step require. Change the code, or change the rule first, with its owner. `@spec none` on code that implements the system's logic is refused here. |
| an approved node has no approval in force for its current wording | Its wording changed after it was approved, or its approval was withdrawn. One of its owners approves it again. Where its approval was not withdrawn, the independent reviewer may approve it on an owner's behalf instead, in the cases that the guidelines list. Right after upgrading to 0.8.0, run `sheriff reindex` first, as the notes on 0.8.0 below say. |
| the `by` field of an entry in `approvalStatus`, `strict` or `extensions` names someone who is not an owner, or an earlier entry has been changed | Only an owner of the specification changes these settings, with `sheriff settings` or the skill `spec-settings`. Each change is a new entry at the end of the setting's list, and the earlier entries stay as they are. |

A refusal that concerns a file names the file, and in most cases the line. A refusal that concerns a
node names the node. `sheriff show <sid>` prints a node with its links.

## An approved rule is implemented

Every approved rule of the project's specification is implemented: a symbol carries its SpecTag, and
a test carries it too and passes. A SpecTag or a test bound to a rule of the technical appendix that
implements the rule counts as implementing the rule.

A rule that is not implemented in code, such as one that a process or a person follows, can be exempted from
implementation. A node of the project's own guidelines, `specs/_guidelines/project.json`, exempts it with an `exempts`
link to the rule. A link to a section exempts every rule under the section. The node's text cites, as `§<sid>`, the
rule or the section that the link points to, and gives the reason. The exemption holds only while that node
is approved.

While the specification is approved, `sheriff binding` refuses a commit that includes an approved rule
lacking such a symbol, such a test or both. The refusal says what the rule lacks. A test marked as skipped or
as expected to fail does not count. A commit includes a rule where it does any of the following:
- it approves the rule, including an approval given again after the rule's wording changed;
- it adds, changes or removes code or a test bound to the rule;
- it removes an `implements` link through which code or a test was bound to the rule;
- it ends the rule's exemption, or moves the rule out of `specs/tech/debt.json`, where the technical
  debt is kept.

## `sheriff` in a terminal

The skills and the agent's hooks run `sheriff` themselves. In a terminal, you run it from the copy
that the plugin keeps on the machine, in the directory that your git configuration names in
`specsheriff.claudePluginData`:

```sh
node "$(git config --global --get specsheriff.claudePluginData)/dist/cli.js" <command>
```

If you use the plugin only in GitHub Copilot, replace `specsheriff.claudePluginData` in the command above with
`specsheriff.copilotPluginData`. If you use the plugin only in Grok Build, put `specsheriff.grokPluginData` there instead. If you
use the plugin only in Antigravity, put `specsheriff.antigravityPluginData` there.

An alias can shorten that command to `sheriff <command>`. `sheriff show <sid>` prints a node with its links. With `--outgoing`,
it also prints the nodes to which that node links, and with `--incoming`, the nodes that link to it.
`sheriff binding` prints what the code and the tests lack, `sheriff approve <sid>` records an owner's approval, and
`sheriff request-approval <sid>... --decision <file> | --implements <sid> | --replacement` asks the independent
reviewer to approve nodes on an owner's behalf, in the case named by the chosen option. Where an owner has approved a node's
current wording without the reviewer and that approval is in force, `sheriff request-approval` only marks the node approved.

`sheriff guide` prints the guidelines that the project follows. With `--for` and one or more kinds of work, such as
`sheriff guide --for tests,code`, it prints in full only the rules that this work needs, and the titles of the others.
`sheriff guide <sid>...` prints the nodes with the given sids.

`sheriff step` prints what an agent reads before it carries out the next step of the task file:

- the step;
- the rules that the step implements;
- the nodes that the step takes into account;
- the titles of the other nodes linked with these rules.

`sheriff step 2` prints the same for the second step of the task file.

Where the project has chosen the Views or the Domains extension, `sheriff view` starts the viewer of
the specification in the background and prints its address. The viewer is a web page that is redrawn
after each change to the specification. It is served at `http://127.0.0.1:5278/`, or on the first
free port from 5278 through 5297. You can also ask the agent to start the viewer. You do not need to stop
it: it runs as long as an agent's session that uses it, or the terminal in which you ran `sheriff view`, is running. Where
`sheriff.config.json` sets `"viewerAutostart": true`, every session of the agent starts the viewer.

## Updates

The settings that `sheriff init` writes into a project turn automatic updates on. Claude Code then installs a new release in the
background, no later than ten minutes after the first message of an interactive session. The running session
keeps the version it loaded. The next session runs the new release and copies its SpecSheriff tools to where the git
hooks find them, so the git hooks run the new release from then on. The two commands below install a
new release immediately. The first fetches the marketplace again, and the second installs the latest release that the marketplace lists:

```sh
claude plugin marketplace update specsheriff-marketplace
claude plugin update specsheriff@specsheriff-marketplace
```

When run on its own, `claude plugin update` reports that the plugin is already at the latest version as long as Claude Code's
copy of the marketplace lists no release newer than the installed one. That copy is fetched again by the first of the two
commands above, or by Claude Code itself when it updates the plugin automatically.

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

As of 0.8.0, before the agent runs a command whose text contains a call to `sheriff approve` that approves a node,
Claude Code asks you to confirm the command, since an owner's own approval of a node may be recorded only by that owner. Claude Code does not ask you to confirm a withdrawal, `sheriff approve --withdraw`, since
anyone may withdraw an approval. Claude Code's own permission settings still apply to `sheriff approve`. In a session whose permission mode is
`bypassPermissions`, Claude Code asks for no confirmation, so, as of 1.3.0, the hook that runs before a shell command
refuses such a command, and you run the command yourself.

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

The meaning of these nodes has not changed, but one of their owners must approve
them again. You approve them with `sheriff approve`, or ask the agent to run it, and Claude Code asks
you to confirm the command. In a session whose permission mode is `bypassPermissions`, the hook that runs before a
shell command refuses the agent's call, and you run the command yourself. The independent reviewer cannot approve
them on your behalf. Each of their approvals was recorded before an approval covered a node's kind, so the
fingerprint recorded in it matches no wording that the node has ever had.

Four commands are renamed: `sheriff message` is now `sheriff commit-message`, `sheriff model` is
`sheriff json`, `sheriff export` is `sheriff markdown`, and `sheriff render` is `sheriff map`.
`sheriff markdown` and `sheriff map` run only where the project has chosen the Views extension.
`sheriff map` writes the map into `specs/_map/`, and `sheriff reindex` removes `specs/_viewer/`, the
folder into which an earlier release wrote it. The new command `sheriff view` serves the viewer of
the specification where the project has chosen the Views extension, and the diagram of the domains where it has chosen the Domains extension. An
owner changes the specification's approval status, its `strict` flag and the chosen extensions with
`sheriff settings`, or through the skill `spec-settings`. A project's own check that reads `sheriff json` must from then on
read `reason` and the new names of the kinds of node. Ask the agent to run `spec-init` again: `sheriff init`
replaces the git hooks that an earlier release wrote.

As of 0.6.0, a node's approval status is `draft` or `approved`, a section or a domain's header may name several `owners`, and
`sheriff approve` replaces `sheriff confirm`. The first `sheriff reindex` run with 0.6.0 rewrites what an
earlier release wrote — `""` and `checked`, `owner`, `specs/_confirmations.jsonl` — and keeps every
approval; it names each file it writes, for you to commit. A project's own check that reads `owner`
from `sheriff json` must from then on read `owners`, a list.

## What the plugin runs, sends and fetches

Everything the plugin does happens on your machine, with one exception. The independent reviewer sends Claude
the changes that a commit makes, what Claude needs to judge a task on a push, the project's files that Claude opens to judge the commit or the task, and what Claude needs to judge an agent's request to approve nodes on your behalf.
It sends them through Claude Code and under your account. Where `review.runner` in the project's `sheriff.config.json`
is set to `codex`, the reviewer sends the same data to OpenAI instead, through Codex CLI and under the account with
which you signed in to Codex CLI. Where it is set to `agy`, the reviewer sends the data to Google, through Antigravity CLI and
under the account with which you signed in to Antigravity. Where it is set to `gemini`, the reviewer sends the data to Google, through Gemini CLI and
under the account with which you signed in to Gemini CLI. Where it is set to `qwen`, the reviewer sends the data to the provider of the model that you
have chosen in Qwen Code. One of these agents also runs the reviewer where the file names no
runner and Claude Code is not installed on the machine, as [The agent that runs the reviewer](#the-agent-that-runs-the-reviewer)
says. If Node.js is missing, the agent gives you a command that installs it. That command downloads Node.js when you run it, as [What it fetches](#what-it-fetches) says.

### What it runs

- **The agent's hooks.** The plugin registers four hooks with Claude Code. Each runs the SpecSheriff tools with
  Node.js. They run when a session starts, before an edit made with `Edit`, `MultiEdit` or
  `Write`, after such an edit or a shell command, and before a shell command. The plugin registers the same four hooks
  with Cursor, Grok Build and Antigravity, for each agent's own tools that edit files and run shell commands. [What the checks
  refuse](#what-the-checks-refuse) says what each hook checks. The hook that runs when a session starts also runs
  the checks of the repository's setup, as `sheriff doctor` does, and has the agent tell you about each check that
  fails. If findings that led the independent reviewer to refuse something have no recorded cause yet, the same hook asks
  the agent to look for their causes. The agent explains each cause to you and proposes corrective actions for it. You choose
  one of these actions or none. The hook that runs before a shell command lets a
  command whose text contains a call to `sheriff approve` that approves a node run only after you confirm the
  command. In Cursor, in Antigravity and in a Claude Code session whose permission mode is
  `bypassPermissions`, the hook instead refuses such a command, because it could run there without your confirmation. The reason that the hook gives tells the agent to ask you to run the
  command yourself. While the specification's strict flag is off, the reason also names `sheriff request-approval`, except in Cursor.
  With that command, the agent asks the independent reviewer to approve the node on your behalf. The hook does not see a call
  to `sheriff approve` that a script makes when the command runs the script.
  The skill `spec-review` therefore tells the agent to write the call in the text of the command itself. The same hook
  refuses a command whose text tells git to bypass the git hooks, as [What the checks refuse](#what-the-checks-refuse)
  says.
- **The git hooks.** In a repository set up with `spec-init`, on every commit and every push, git runs the hooks
  that `sheriff init` writes into `.githooks/`. Each hook runs the project's own tools from `.githooks/<hook>.d/`.
  `pre-commit` and `commit-msg` also run the checks of SpecSheriff, and `commit-msg` runs the reviewer. `pre-push` runs the
  reviewer on each task that the push completes. It also runs the
  project's tests, with the command that you gave to `spec-init`. It runs them only after an owner has approved both the
  specification and the rule "When the tests run" of the project's own guidelines.
- **The viewer of the specification.** It is a web server that listens only on `127.0.0.1`, so only your own
  machine can reach it. It runs only when you or the agent start it, or in every session where
  `sheriff.config.json` sets `"viewerAutostart": true`.
- **The skills.** They have the agent run `sheriff` and `git` in your session. `spec-init` also tells the agent to run
  `sh check-node.sh`, which compares the version of Node.js on the `PATH` with the version that the
  SpecSheriff tools need. Claude Code asks your permission for each such command unless your settings allow it.
- **Node.js.** If Node.js is missing, the agent gives you a command that installs it. You run that command in your
  own terminal, and the plugin installs nothing itself. The section [What it fetches](#what-it-fetches) says what that
  command downloads.

Besides what `spec-init` writes into the repository, the plugin writes the following:
- the files of the specification, the files generated from it and some test files. After an edit or a shell command
  in a repository set up with `spec-init`, the agent's hooks run the commands below, each only when a file that it reads
  has changed since the hooks last ran their checks:
  - `sheriff reindex`, which rewrites the files of the specification into their canonical form. It also rewrites the
    test files that hold a test in the form that release 0.4.0 used. In that form, a sid without `@spec` opens the
    test's name or stands in its pytest mark. `sheriff reindex` puts `@spec` before each such sid. It reads the files of the specification, `sheriff.config.json` and the files in which it looks for
    SpecTags.
  - `sheriff types`, which reads the specification, `sheriff.config.json` and the project's own code generators;
  - where the project has chosen the Views extension, `sheriff markdown` and `sheriff map`, which read the
    specification and `sheriff.config.json`.

  Each of `sheriff types`, `sheriff markdown` and `sheriff map` rewrites the files that it generates. The pre-commit
  hook also runs `sheriff types` on a copy of what is staged. The hook copies each file that `sheriff types` writes
  in that copy into the working tree, for you to stage. Where the project has chosen the Views extension, the pre-commit hook also runs
  `sheriff markdown` and `sheriff map` in the working tree.
- files in the repository's git directory. The agent's hooks record, in `.git/sheriff-noted.json` and
  `.git/sheriff-snapshot.json`, the state that the project's files were in when the hooks last checked them. In
  `.git/specsheriff/viewer/`, the viewer records the port and the process ID of its server, and the agent sessions that
  use it. In `.git/specsheriff/history.json`, the SpecSheriff tools keep what they have read from the git history, and
  later commands take it from that file instead of from git. The snapshot of the instruction files for agents,
  `.git/specsheriff/instruction-files.json`, contains their text outside SpecSheriff's block of instructions, so that
  a later change to that text is reported. In `.git/specsheriff/refusals.jsonl`, the SpecSheriff tools keep the log of the
  reviewer's refusals: the findings of each refusal, and the causes and the corrective actions that the agent records with
  `sheriff refusals`. The log is never committed.
- a copy of the plugin's SpecSheriff tools, in the data directory that Claude Code gives the plugin, where the git hooks
  find them. GitHub Copilot, Grok Build and Antigravity each give the plugin a data directory of their own, which holds a copy too. In
  Cursor, the plugin uses the data directory that Claude Code gives it;
- in Grok Build, the message for the agent from the hook that runs when a session starts. The message is kept in the
  plugin's data directory until a later hook of that session hands it to the agent. A message that no hook has handed over
  is deleted after a week;
- keys under `specsheriff.` in your global git configuration, which contain:
  - the path to the plugin's copy of the SpecSheriff tools;
  - the reviewer's settings, once you have set them;
  - a record of the fact that you have been asked about the reviewer's settings and told which of them differ from
    their defaults;
- `core.hooksPath` in the repository's own git configuration, set to `.githooks` to turn the git hooks on.

### What it sends

On each commit that gives the reviewer something to judge, as [What the checks refuse](#what-the-checks-refuse)
describes, `sheriff review` runs your `claude` command, the CLI of Claude Code. It runs Claude Code with
no MCP servers, none of your settings files and no saved session, and gives it only the following:
- the reviewer's instructions;
- the commit message;
- where the commit marks a step in the task file as done: the task file, that step, and the wording of each node that the step names
  on its `Rules:` and `Takes into account:` lines;
- if the log of refusals on your machine holds an earlier refusal of a commit that marked the same step, and no other commit has been
  made since:
  - each finding of the latest refusal;
  - the differences between the files of the refused commit and those of the new one, except in the files generated from the
    specification;
- the wording of each rule that the commit message names;
- the wording of each rule to which a SpecTag binds code or a test that the commit adds, changes or removes;
- the wording of each rule to which a SpecTag binds code or a test described by a comment that the commit adds or changes;
- the comments that the commit adds or changes;
- for each rule whose implementation, as the commit message states, needs no change: the rule's wording before
  and after the commit;
- for each node of the technical appendix that the commit approves: its wording, and the rules of the base
  specification that bear on it;
- the commit's diff, in which each file that the commit changes and that is generated from the specification is
  listed by name only;
- the path, the line numbers and the SpecTags of each piece of code and of each test that the reviewer needs for its judgements:
  - the code and the tests that the commit adds or changes;
  - the code described by each comment that the commit adds or changes;
  - where the commit marks a step in the task file as done, for each rule that the step implements and for each rule to which a
    SpecTag binds a test that the commit changes or removes: all the tests bound to that rule, directly or through
    `implements` links, including those that the commit does not change;
  - for each rule whose implementation, as the commit message states, needs no change: the code and the tests bound to
    the rule, including those that the commit does not change.

On each push that completes a task, `sheriff review` runs your `claude` command in the same way, once for each such task. It gives
the command only the following:
- the reviewer's instructions for a task;
- the task file, `sheriff.task.md`, as it was just before the last commit of the task deleted it;
- each change that a commit of the task made to the task file;
- the message of each commit of the task;
- the wording of each node that the task file or one of these messages names;
- the path of each file that the commits of the task add, change or remove, except the files generated from the specification;
- the paths, the line numbers and the SpecTags of all the code and all the tests that are bound, directly or through
  `implements` links, to each rule that the task implements;
- if the reviewer has refused the task before:
  - each finding of the latest refusal;
  - the changes made by each commit since that refusal, except changes to the task file and to the files generated from the
    specification.

The reviewer opens the code and the tests itself, in a copy of your project's files. `sheriff review` makes the copy in a temporary folder
and deletes it after the review. The copy contains the files that git tracks, except those named `GEMINI.md`. For the review of a commit, it contains
them as they are staged, and for the review of a task, as the pushed commit contains them. During the review,
the only tools that Claude Code has are `Read`, `Grep`, `Glob` and the one with which it gives its answer. With the first three, it can open any file in the copy, and
no other file on your machine. Claude Code also sends whatever it reads in the copy.

When the agent asks the reviewer to approve nodes on your behalf, `sheriff request-approval` also runs your `claude`
command, but with no copy of your files and no tools to open them. It gives the command only the following:
- the reviewer's instructions for such a request;
- the request, with the wording of each node that it names;
- where the request rests on a decision of yours:
  - your message that the request quotes;
  - the agent's messages to you between the quoted message and your message before it;
  - what you and the agent wrote to each other after the quoted message;
  - each message that reached the session through a channel, such as a Telegram chat, after the quoted message,
    with its sender;
- where the agent, while implementing a rule of the base specification, wrote or changed a node of the technical
  appendix: that rule, and the other rules of the base specification that bear on the node;
- where the request rests on a decision of yours or on a replacement in a node's wording that leaves its meaning unchanged: the wording of
  each node at its last approval.

`sheriff request-approval` reads the messages listed above from the records of the project's sessions:
- Claude Code: the transcripts under `projects` in its configuration directory;
- Antigravity CLI: the file `history.jsonl`, which records what you type, and the transcripts under `brain`, both in
  `~/.gemini/antigravity-cli`;
- Gemini CLI: the files `logs.json`, which record what you type, and the transcripts, both under `~/.gemini/tmp`;
- Qwen Code: the files `logs.json` under `~/.qwen/tmp`, which record what you type, and the transcripts under `~/.qwen/projects`;
- OpenCode and Pi: the records that [the plugin for OpenCode and Pi](https://github.com/non4me/SpecSheriff/blob/release/skills/tools/npm/README.md#in-opencode-and-pi)
  keeps in `~/.specsheriff/sessions`.

`sheriff request-approval` cannot find a decision that you typed into another agent, into the Antigravity app or into the Antigravity IDE. In that case, you approve the node yourself, with
`sheriff approve`.

`sheriff doctor --read`, whether you or the agent runs it, runs your `claude` command as `sheriff request-approval` does, and
gives that command only the following:
- the instructions of the reader of instruction files for agents;
- the text of each instruction file for agents outside SpecSheriff's block of instructions, with the file's path, the
  number of each line, and a mark on each line that has been added or changed;
- the guidelines that the project follows, as `sheriff guide` prints them;
- the sid, the location and the title of each section of the base specification and of the technical appendix, and
  of each domain's header.

Claude Code sends all of this to Anthropic, under your account and at your expense. You may select another provider of
the model, such as Amazon Bedrock or Google Vertex AI, by setting Claude Code's environment variables in the
environment in which you commit. Claude Code then sends all of this to that provider instead. The reviewer reads none of your
settings files, so a provider that you set only in a settings file is not used for the review.

Where another agent runs the reviewer, each of the three `sheriff` commands above runs that agent's CLI instead of
`claude` and gives it the same data, with one exception. Antigravity CLI is given no copy of your files. For the review of a commit or of a task, it is given the
text of each piece of code and of each test in the lists above instead. The same holds for Codex CLI if its sandbox cannot restrict the model's shell commands to
reading the copy and the files of the operating system. `sheriff review` checks this before each review.

Codex CLI sends the data to OpenAI. Antigravity CLI sends the data to Google, under the account with which
you signed in to Antigravity and at your expense. Where the environment variable `GOOGLE_GEMINI_BASE_URL` names a different address
for the Gemini API, and Antigravity CLI is set to use that API, the data goes to that address instead. Gemini CLI also sends the data to that address if you
use Gemini CLI with an API key. In every other case, Gemini CLI sends the data to Google, under the account with which you signed in to Gemini CLI. Qwen Code sends the data to the provider of the model that you have chosen in Qwen Code.

The plugin sends nothing else, and SpecSheriff has no online service that receives data from it.

### What it fetches

The SpecSheriff tools are the npm package `specsheriff`, which comes from the npm registry, `registry.npmjs.org`. The plugin's
`package-lock.json` names the exact version of the package and the checksum of its archive, and npm refuses an archive with any
other checksum. The package depends on no other package and has no installation scripts. It contains the files that the tools need
from web-tree-sitter, ajv, minimatch, d3, markmap-view, `@modelcontextprotocol/server` and the grammars with which the tools
parse code. The licences of these packages are in the package's `vendor/LICENSES.txt`. The plugin itself contains the text of every
guideline that the agent reads, in `guidelines/`. The SpecSheriff tools themselves fetch nothing from the network.

Claude Code installs the npm package when it installs or updates the plugin. If the package is missing, the hook that runs when a session
starts installs it with `npm ci --ignore-scripts`, which runs no script of any package. `spec-init` installs it in the same way.
So does a hook that runs before or after an edit or a shell command in a repository set up with `spec-init`, if the hook cannot do
its work because the package is missing. That hook installs it in the background.

If Node.js is missing, the agent gives you a command that
installs it. That command fetches the following, and only when you run it. On Windows, it uses winget to install the
package `OpenJS.NodeJS.LTS`, which winget downloads. On macOS and Linux, it downloads, from `raw.githubusercontent.com`,
the install script of the nvm release that is named in the plugin's `hooks/check-node.sh`. It runs that script only if
the script's SHA-256 checksum matches the checksum stored in `check-node.sh`. That script then downloads nvm from
GitHub, and nvm downloads the latest LTS release of Node.js from nodejs.org. Claude Code fetches the plugin from the `release`
branch of `non4me/SpecSheriff` on GitHub. It also fetches each update from there automatically, because the
project's settings declare the marketplace `specsheriff-marketplace` with automatic updates on, as
[Updates](#updates) says.

### Privacy

SpecSheriff collects no data about you or your project, and its authors receive nothing. The reviewer sends a
commit, a task or a request only so that a model can judge it. That model is Claude, or an OpenAI model where Codex CLI runs the reviewer, or the model
that Antigravity CLI, Gemini CLI or Qwen Code uses where that agent runs the reviewer. The program that runs the reviewer saves no record of
the review session on your machine. The SpecSheriff tools keep the findings of each refusal by the reviewer in a log on your machine,
`.git/specsheriff/refusals.jsonl`, which is never committed. Anthropic keeps what Claude Code sends for as long as
the terms that apply to your account say. Where the model's provider is not Anthropic, that provider keeps what Claude Code sends.
OpenAI keeps what Codex CLI sends for as long as the terms that apply to your OpenAI account say. Google keeps what Antigravity CLI and Gemini CLI
send for as long as the terms that apply to your Google account say. How long the provider that you have chosen in Qwen Code keeps what Qwen Code sends depends on that provider's terms.

The SpecSheriff tools read the email address that git holds for you, `git config user.email`, when you approve a node
or set up a repository with `spec-init`. They write it into the files of the specification in your repository. There,
the address shows who approved a node, and names an owner of the project's own guidelines. The address leaves your
machine only as part of the changes that the reviewer sends.

## The plugin for pytest

Each test of a Python project declares its SpecTag with the mark `@pytest.mark.spec("@spec s-…")`. The plugin for
pytest registers that mark. It also puts a test's SpecTag at the start of the test's name in the test run report. [The
guide to the plugin for pytest](https://github.com/non4me/SpecSheriff/blob/release/skills/pytest-specsheriff/README.md)
says how to install the plugin in the project's test environment and how to upgrade it.

## Running the checks in CI

The git hooks are in force on every machine where the plugin is installed. A team that needs the same
checks to apply to a branch, whatever machine it came from, runs the same hooks in CI, reading the whole
branch as the commit being made:

```sh
npm install --prefix "$RUNNER_TEMP/specsheriff" --ignore-scripts specsheriff@1.15.0
hooks="$RUNNER_TEMP/specsheriff/node_modules/specsheriff/hooks"
base=$(git merge-base HEAD origin/main)
git log --format=%B "$base..HEAD" > "$RUNNER_TEMP/message"
git reset --soft "$base"
sh "$hooks/pre-commit"
sh "$hooks/commit-msg" "$RUNNER_TEMP/message"
sh -c "$(node -p "require('./sheriff.config.json').testCommand")"
```

The recipe's first line installs the SpecSheriff tools from the npm registry, at the exact version that it names.
Change that version when the project moves to a newer release of SpecSheriff. The CI job's checkout of the project must
contain the history of both the branch and `main`. The recipe combines the branch's commit messages into one commit
message. The job must install the CLI of [the agent that runs the reviewer](#the-agent-that-runs-the-reviewer) and sign
in to it. The recipe's last line runs the command given in `testCommand` in `sheriff.config.json`: leave that line out if
the file has no `testCommand`.

## Support

Ask a question, or report a problem that is not a vulnerability, by opening [an issue in the SpecSheriff
repository](https://github.com/non4me/SpecSheriff/issues) on GitHub.

Report a vulnerability privately, through [GitHub's private vulnerability
reporting](https://github.com/non4me/SpecSheriff/security/advisories/new). Only the maintainers can read such a report.
[The security policy](https://github.com/non4me/SpecSheriff/blob/main/SECURITY.md) says what a useful report includes.
