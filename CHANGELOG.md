# Changelog

The versions of the project and of each of its parts follow [Semantic Versioning 2.0.0](https://semver.org/spec/v2.0.0.html), and this file follows [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/).

## [1.15.0] - 2026-12-28

Guidelines 1.15.0 · Tools 1.15.0 · Plugin 1.15.0

### Guidelines 1.15.0

#### Added
- The log of the reviewer's refusals
- The analysis of the reviewer's refusals

### Tools 1.15.0

Carries Guidelines 1.15.0.

#### Added
- The file that holds the log
- The command `sheriff refusals`
- Findings awaiting analysis at the start of a session

#### Changed
- The commands that `sheriff` accepts
- The hooks
- Running the tests before a push
- The skill `spec-init`
- The skill `spec-doctor`
- The hook protocol of Copilot
- The skills in the npm package
- The project's plugin file for OpenCode or Pi
- The skills of the plugin for OpenCode and Pi

#### Fixed
- SpecSheriff documentation: the guide to the plugin for Claude Code no longer gives a command that installs SpecSheriff's code from a branch or a tag

### Plugin 1.15.0

Carries Tools 1.15.0.

#### Fixed
- SpecSheriff documentation: the guides to the plugins no longer contain six statements that the tools contradict

### Other files

- SpecSheriff documentation: the README says how to return to an older version of the plugin for Claude Code

## [1.14.0] - 2026-12-28

Guidelines 1.14.0 · Tools 1.14.0 · Plugin 1.14.0

### Guidelines 1.14.0

#### Changed
- What the reviewer is given
- An agent's request for an approval on an owner's behalf

#### Fixed
- SpecSheriff guidelines: a todo on what holds in a harness without hooks

### Tools 1.14.0

Carries Guidelines 1.14.0.

#### Added
- The settings of the runner `claude` in the plugin's options
- A runner's setting that differs from its default
- The runner `agy`
- The runner `gemini`
- The runner `qwen`
- The messages typed into Antigravity CLI
- The messages typed into Gemini CLI or Qwen Code
- The messages of a session in Antigravity CLI
- The messages of a session in Gemini CLI or Qwen Code
- The record of a session in OpenCode or Pi
- The hook protocol of Antigravity
- The hook protocol of OpenCode and Pi
- The hook protocol of Gemini CLI
- The hook protocol of Qwen Code
- How the agent's hooks start in Antigravity
- Time limits of the agent's hooks in Antigravity, Gemini CLI and Qwen Code
- The plugin for OpenCode and Pi
- The project's plugin file for OpenCode or Pi
- The skills of the plugin for OpenCode and Pi
- The project's hook file for Gemini CLI or Qwen Code
- The project's skill files for Gemini CLI or Qwen Code

#### Changed
- Instruction files for agents
- The commands that `sheriff` accepts
- Checking a repository's setup on request
- Setting a repository up and taking SpecSheriff out of it
- SpecSheriff's block of instructions
- The checks of a repository's setup
- How long the `sheriff view` process runs
- The hooks
- Asking the user to confirm a runner's settings
- Node.js missing or too old when a session starts
- An edit judged before it is made
- Which runner runs the reviewer
- How a runner is started
- The settings of each runner
- An agent's command that records an owner's own approval
- Finding the owner's message
- The messages that the reviewer of a request is given
- A git hook runs the SpecSheriff tools that are kept on the machine
- The plugin for Claude Code
- The plugin for Codex CLI
- How a SpecSheriff plugin gets the SpecSheriff tools
- The skill `spec-init`
- The skill `spec-doctor`
- The simple commands in an agent's shell command
- The core command of the agent's hooks
- The hook protocol of Claude Code
- How the plugin for Claude Code starts the agent's hooks
- The project that a tool of the MCP server reads
- The skills that the MCP server gives an agent
- What the npm package holds
- The npm package in place of a SpecSheriff plugin
- The npm package's copy of the SpecSheriff tools
- How the npm package turns the git hooks on

#### Removed
- How the plugin for Claude Code declares the MCP server
- How the plugin for Codex CLI declares the MCP server
- How a SpecSheriff plugin starts the MCP server

#### Fixed
- SpecSheriff tools: in Antigravity, `sheriff hook` judges exactly the edit that Antigravity will make
- Plugin tests and guides: the plugin for Claude Code is tested in Antigravity CLI, and the guides say how to install it there
- SpecSheriff tools: the check of a Codex patch no longer ignores the indentation of the line that a header names
- SpecSheriff tools: the check of a Codex patch looks for lines marked `*** End of File` only at the end of the file
- SpecSheriff tools: the check for approval commands now recognises the command `sheriff install`
- SpecSheriff documentation: the guides say how to use SpecSheriff in OpenCode, Pi and Kilo Code, and the plugin tests run OpenCode 1, OpenCode 2 and Pi
- SpecSheriff tools: Codex CLI, run as the independent reviewer, no longer reads AGENTS.md files above its working directory
- SpecSheriff documentation: the guides say how to use SpecSheriff in Gemini CLI and Qwen Code, and the plugin tests run both programs
- SpecSheriff tools: the tests of the project's plugin files for OpenCode and Pi now also pass on Node.js 22.11
- SpecSheriff tools: when `sheriff request-approval` cannot find the owner's message, the reason it gives now names Gemini CLI and Qwen Code too
- SpecSheriff plugins: the lists of models for the reviewer in the options of the plugin for Claude Code now contain Claude Opus 5.6 and Claude Sonnet 5.6
- SpecSheriff documentation: the guides now say correctly what the setup leaves on the machine and which agents refuse an approval command

### Plugin 1.14.0

Carries Tools 1.14.0.

### Other files

- Skill evals: the live run installs the packages of SkillEvaluator's verifier before it copies the neutral project into the image
- README: it names the harnesses that run the plugin, and presents the npm package `specsheriff` for other coding agents

## [1.13.0] - 2026-12-25

Guidelines 1.13.0 · Tools 1.13.0 · Plugin 1.13.0

### Guidelines 1.13.0

#### Added
- When a term is defined
- The definition of a term
- Circular definitions
- Naming: A term's name and ordinary words
- Naming: The length of a term's name
- The main table of checks: The name of every term of the specification has one or two words
- The main table of checks: The citations of other terms in the definitions of terms never lead from one term through others back to the same term

#### Changed
- A term defined in a domain
- What an extension of the guidelines is
- Configuring extensions
- How a project uses the SpecSheriff guidelines and their extensions
- What a link is
- Links between terms
- How a ratio is written
- The goal, the reader and the scope
- Naming
- Naming: Coined names
- Words that take their meaning from the specification
- The main table of checks
- The main table of checks: Terms of the specification are linked to one another only by links of type `cites`, `term-relation` or `uses`, of which `term-relation` and `uses` are reserved for terms
- The main table of checks: The installed release of the SpecSheriff tools includes every extension that the project has chosen

### Tools 1.13.0

Carries Guidelines 1.13.0.

#### Added
- The length of a term's name
- Circular definitions of terms
- A proposed term
- The wording of the guidelines in a SpecSheriff plugin
- The tools of the MCP server
- What the MCP server declares about its tools
- How the MCP server tells an agent which tool to call
- The project that a tool of the MCP server reads
- Long answers from the MCP server
- How the plugin for Claude Code declares the MCP server
- How the plugin for Codex CLI declares the MCP server
- How a SpecSheriff plugin starts the MCP server
- The skills that the MCP server gives an agent
- The skills that the MCP server gives a harness
- Printing a node together with the nodes linked to it
- What the npm package holds
- The npm package in place of a SpecSheriff plugin
- The commands of the npm package
- How a harness starts the MCP server from the npm package
- The npm package's copy of the SpecSheriff tools
- How the npm package turns the git hooks on
- The skills in the npm package

#### Changed
- Where the files are
- The commands that `sheriff` accepts
- The version of the structure of a file
- Checking a repository's setup on request
- The checks of a repository's setup
- How long the `sheriff view` process runs
- How a node is written in Markdown
- The hooks
- A chosen extension that the plugin does not deliver, when a session starts
- The settings of each runner when a session starts
- Node.js missing or too old when a session starts
- The command that installs Node.js
- The chosen extensions and the installed plugin
- Terms defined in a domain
- Links between terms
- The SpecTags the tests carry
- A node's location outside the specification
- An edit judged before it is made
- Which runner runs the reviewer
- An agent's command that records an owner's own approval
- A git hook runs the SpecSheriff tools that are kept on the machine
- The plugin for Claude Code
- The plugin for Codex CLI
- How a SpecSheriff plugin gets the SpecSheriff tools
- A proposed name
- The skill `spec-adopt`
- The skill `spec-init`
- The nodes in the files of the SpecSheriff tools
- The core command of the agent's hooks
- The refusal while the SpecSheriff tools are missing

#### Fixed
- SpecSheriff tools: sheriff review now follows the rule on the reviewer's verdict in two more cases
- SpecSheriff tools: the commit reviewer can judge a commit that approves many nodes of the technical appendix
- SpecSheriff tools: where the reviewer's run fails, the refusal states the reason that the runner's CLI reports
- SpecSheriff tools: a commit that only removes code bound to no rule is no longer sent to the reviewer
- SpecSheriff tools: the viewer now hands over only to the latest of the later releases
- SpecSheriff tools: the MCP server finds the root of a repository without running git
- SpecSheriff tools: the MCP server's `check` tool runs nothing in a repository that git refuses to work in
- SpecSheriff tools: the MCP server no longer reports the results of checks that it has not run
- SpecSheriff tools: the npm package turns the git hooks on only in the repository in which the harness works
- SpecSheriff tools: sheriff guide no longer says that the plugin delivers the extensions that the project has not chosen
- SpecSheriff tools: a test of the npm package no longer fails when it reads the copy at the moment when the copy is replaced
- SpecSheriff tools: the map's web page carries the licence notice of every library whose code it contains, and its outline nests and orders the nodes as the specification requires

### Plugin 1.13.0

Carries Tools 1.13.0.

#### Fixed
- Plugin tests: the marketplace of the plugin for Codex CLI is upgraded before the packages are installed

### Other files

- Release tests: the test of the ZIP of the plugin for Codex CLI no longer depends on the time at which the ZIP is made
- Release script: the npm package `specsheriff` is published before the plugins that install it
- Skill evals: the live run installs the npm package `specsheriff` into the plugin while the Docker image is being built

## [1.12.0] - 2026-12-23

Guidelines 1.12.0 · Tools 1.12.0 · Plugin 1.12.0

### Guidelines 1.12.0

#### Changed
- An agent's edit is checked before it is made
- An agent's request for an approval on an owner's behalf

### Tools 1.12.0

Carries Guidelines 1.12.0.

#### Added
- An edit to a file outside the repository
- The core command of the agent's hooks
- A hook whose core command fails
- The refusal while the packages are missing
- The hook protocol of Claude Code
- The hook protocol of Codex CLI
- The hook protocol of Copilot
- The hook protocol of Cursor
- The hook protocol of Grok Build
- How the plugin for Claude Code starts the agent's hooks

#### Changed
- The commands that `sheriff` accepts
- The hooks
- The settings of each runner when a session starts
- Node.js missing or too old when a session starts
- The agent's hook after an edit
- The chosen extensions and the installed plugin
- An edit judged before it is made
- An agent's command that records an owner's own approval
- The reviewer's verdict on a request
- A git hook runs the SpecSheriff tools that a plugin keeps on the machine
- The plugin for Claude Code
- The packages that the SpecSheriff tools need
- The skill `spec-init`
- The agent's hooks for Codex CLI
- The simple commands in an agent's shell command
- An agent's command that bypasses the git hooks

#### Fixed
- SpecSheriff plugins and tools: on Windows, a git.exe in a project no longer runs in place of git
- SpecSheriff tools: sheriff hook before-edit lets through a patch to a file on another drive
- SpecSheriff tools: sheriff hook before-edit judges an edit to a file in the repository whatever path names the file
- SpecSheriff tools: sheriff hook before-edit judges every file that the plugin does not deliver
- Tests of the SpecSheriff tools: the stand-in for another version of Node.js also works where tsx is loaded

### Plugin 1.12.0

Carries Tools 1.12.0.

#### Fixed
- CLAUDE.md and guides of the plugins: the agent's hooks run sheriff hook, which refuses every shell command where it cannot run

### Other files

- Plugin tests: the plugin for Claude Code is tested in GitHub Copilot CLI
- Plugin tests: the plugin for Claude Code is tested in the real Grok Build
- Plugin tests: the time-limit test runs on its own, before the other tests

## [1.11.0] - 2026-12-21

Guidelines 1.11.0 · Tools 1.11.0 · Plugin 1.11.0

### Guidelines 1.11.0

Rules of the appendix of the tools changed; they are listed under Tools.

#### Fixed
- SpecSheriff guidelines: a todo for supporting Go and Java, through an extension for each language
- SpecSheriff guidelines: a todo on the rule for spec-init, to state in which cases spec-init stops

### Tools 1.11.0

Carries Guidelines 1.11.0.

#### Added
- The packages that the SpecSheriff tools need

#### Changed
- The checks of a repository's setup
- The hooks
- How two versions of code are compared
- A git hook runs the SpecSheriff tools that a plugin keeps on the machine
- The plugin for Claude Code
- The plugin for Codex CLI
- The skill `spec-init`
- The agent's hooks for Codex CLI

#### Fixed
- SpecSheriff plugins: the plugin for Codex CLI meets the requirements of OpenAI's plugin directory, and the release builds a ZIP file of the plugin
- SpecSheriff tools: the comment on sheriff remove no longer says that it removes only exact copies
- SpecSheriff tools: they need Node.js 22.11 or later, the first LTS release of the oldest LTS line that is still supported
- SpecSheriff tools: minimatch 11.0.19, which fixes two advisories affecting minimatch 10

### Plugin 1.11.0

Carries Tools 1.11.0.

#### Fixed
- Guide for Codex CLI: what changes in release 1.11.0 for a project whose plugin came from another marketplace
- Guide to the plugin for Claude Code: the recipe for CI installs the packages that the SpecSheriff tools need

### Other files

- Release script and release guide: a release checks the engines field of the SpecSheriff tools against the schedule of Node.js
- Plugin tests: the plugin under test installs its packages from npm, as a plugin installed by a user does

## [1.10.1] - 2026-12-20

Guidelines 1.10.0 · Tools 1.10.0 · Plugin 1.10.1

### Plugin 1.10.1

#### Fixed
- SpecSheriff plugins: the manifest of the plugin for Claude Code gives it the display name SpecSheriff and links to its site and its privacy policy
- SpecSheriff plugins: the guide for Claude Code says where the reviewer sends data when the runner is `codex`
- SpecSheriff plugins: the guide for Claude Code says that the SpecSheriff tools store the user's email address

### Other files

- Changelog: the entry of release 1.10.0 is reworded where its readers misread it
- Plugin tests: the update test gives the release under test higher version numbers of the SpecSheriff tools and the plugin than those of the installed release

## [1.10.0] - 2026-12-20

Guidelines 1.10.0 · Tools 1.10.0 · Plugin 1.10.0

### Guidelines 1.10.0

#### Changed
- General words

### Tools 1.10.0

Carries Guidelines 1.10.0.

#### Changed
- The hooks
- Node.js missing or too old when a session starts
- The command that installs Node.js
- The skill `spec-init`

#### Fixed
- SpecSheriff tools: the test of spec-init checks how spec-init offers the settings of the runner `claude`
- SpecSheriff tools: the command that installs nvm downloads nvm's install script into a new directory that only the user can access
- SpecSheriff plugins: the session-start hook is written so that the validator of Anthropic's plugin directory can read each of the hook's commands

### Plugin 1.10.0

Carries Tools 1.10.0.

#### Fixed
- SpecSheriff plugins: the guide for Claude Code links to the project's repository on GitHub, and the guides for Claude Code and for Codex CLI read more naturally
- SpecSheriff plugins: the manifest of the plugin for Claude Code no longer declares network hosts
- SpecSheriff plugins: the session-start hook runs only code that the hook itself contains

### Other files

- Skill tests: the test case for the rule on general words checks only the parts of a node that the rule covers
- Skill tests: the runs with the plugin start in the project in the state in which `sheriff init` leaves it. The runs without the plugin start in a project without SpecSheriff's instructions

## [1.9.0] - 2026-12-19

Guidelines 1.9.0 · Tools 1.9.0 · Plugin 1.9.0

### Guidelines 1.9.0

Rules of the appendix of the tools changed; they are listed under Tools.

#### Fixed
- SpecSheriff guidelines: a todo on the example in the rule about what is generated from the nodes

### Tools 1.9.0

Carries Guidelines 1.9.0.

#### Added
- Instruction files for agents
- Checking a repository's setup on request
- SpecSheriff's block of instructions
- The checks of a repository's setup
- The snapshot of the instruction files
- The reader of instruction files for agents
- The skill `spec-doctor`

#### Changed
- Project-wide settings
- The commands that `sheriff` accepts
- The hooks
- Turning the git hooks on when a session starts
- A git hook runs the SpecSheriff tools that a plugin keeps on the machine
- The skills of the SpecSheriff plugins
- The skill `spec-adopt`

#### Fixed
- SpecSheriff tools: the tests of the rule about project-wide settings check each of its requirements
- SpecSheriff tools: the list of instruction files for agents
- SpecSheriff tools: sheriff init writes SpecSheriff's block of instructions, and sheriff remove takes it out
- SpecSheriff tools: the snapshot of the instruction files
- SpecSheriff tools: the specification in the last commit is read with a single git cat-file call

### Plugin 1.9.0

Carries Tools 1.9.0.

#### Fixed
- SpecSheriff plugins: the guides describe sheriff doctor, spec-doctor and SpecSheriff's block of instructions

### Other files

- Skill tests: the release skips tier 2 when NVIDIA Build's embedding service is unavailable
- Skill tests: before tier 2, the release step sends one short request to check that NVIDIA Build's embedding service is available
- Plugin tests: the limits of the scale test are measured again, because the session startup now runs sheriff validate

## [1.8.0] - 2026-12-18

Guidelines 1.8.0 · Tools 1.8.0 · Plugin 1.8.0

### Guidelines 1.8.0

Rules of the appendix of the tools changed; they are listed under Tools.

### Tools 1.8.0

Carries Guidelines 1.8.0.

#### Added
- Node.js missing or too old when a session starts
- The Node.js installer

#### Changed
- The hooks
- The skill `spec-init`

#### Fixed
- SpecSheriff tools: match glob patterns with minimatch instead of Node's path.matchesGlob
- SpecSheriff tools: the session-start hook and spec-init check the version of Node.js, and each plugin contains an installer of Node.js
- SpecSheriff tools: they run on Node.js 18.19 or later, and every release runs their tests on Node.js 18.19

### Plugin 1.8.0

Carries Tools 1.8.0.

#### Fixed
- SpecSheriff plugins: the guides describe the Node.js check, the Node.js installer and the tests that the reviewer is given

## [1.7.0] - 2026-12-18

Guidelines 1.7.0 · Tools 1.7.0 · Plugin 1.7.0

### Guidelines 1.7.0

#### Added
- The main table of checks: Where a commit changes the system's code outside the files generated from the specification, the tests of each rule to which that code is bound before or after the commit, including the tests bound to the rule through a chain of `implements` links, check everything that the rule requires

#### Changed
- What the independent reviewer judges
- The main table of checks
- What the reviewer is given

### Tools 1.7.0

Carries Guidelines 1.7.0.

#### Added
- The judgement on the tests of a rule

#### Changed
- The review of a commit
- The reviewer's verdict
- A git hook runs the SpecSheriff tools that a plugin keeps on the machine

### Plugin 1.7.0

Carries Tools 1.7.0.

## [1.6.0] - 2026-12-17

Guidelines 1.6.0 · Tools 1.6.0 · Plugin 1.6.0

### Guidelines 1.6.0

#### Added
- An agent's command that bypasses the git hooks

#### Changed
- When the checks run

### Tools 1.6.0

Carries Guidelines 1.6.0.

#### Added
- The simple commands in an agent's shell command
- An agent's command that bypasses the git hooks

#### Changed
- The hooks
- An agent's command that records an owner's own approval
- The agent's hooks for Codex CLI

#### Fixed
- SpecSheriff tools: the hook that runs before a shell command refuses a command that tells git to bypass the git hooks
- SpecSheriff tools: a node's last approved wording is read from the latest commit that holds it, without reading older commits
- SpecSheriff tools: sheriff init and sheriff remove name each declaration in an agent's settings that they replace or leave unchanged

### Plugin 1.6.0

Carries Tools 1.6.0.

#### Fixed
- SpecSheriff plugins: the guides describe the refusal of a command that tells git to bypass the git hooks
- SpecSheriff plugins: the guides say where Codex sends a commit for review, which files the hooks rewrite, and what the CI recipe needs

### Other files

- Skill tests: the background run of tier 3 no longer opens console windows on Windows
- Skill tests: the tier 3 error now names the exit status of tier3.py or the signal that ended it

## [1.5.0] - 2026-12-13

Guidelines 1.5.0 · Tools 1.5.0 · Plugin 1.5.0

### Guidelines 1.5.0

Rules of the appendix of the tools changed; they are listed under Tools.

### Tools 1.5.0

Carries Guidelines 1.5.0.

#### Added
- How the `sheriff view` process starts programs

#### Changed
- Serving the viewer
- The skill `spec-remove`

### Plugin 1.5.0

Carries Tools 1.5.0.

## [1.4.0] - 2026-12-13

Guidelines 1.4.0 · Tools 1.4.0 · Plugin 1.4.0

### Guidelines 1.4.0

#### Changed
- Links between domains
- What the sections share is agreed in the contracts section

### Tools 1.4.0

Carries Guidelines 1.4.0.

#### Added
- The messages that the reviewer of a request is given

#### Changed
- Finding the owner's message
- The reviewer's verdict on a request

#### Fixed
- SpecSheriff tools: the background `sheriff view` process starts git with the `windowsHide` option, so that git does not hang on Windows
- SpecSheriff tools: the shared function through which the SpecSheriff tools run git starts git with the `windowsHide` option
- SpecSheriff tools: `sheriff view` waits for the port of the process that it starts while that process is running
- Plugin tests: approvals in a project that uses the plugin for Claude Code, run in interactive Claude Code sessions
- SpecSheriff tools: what a command reads from git's history is cached for the commands that run after it
- Plugin for Claude Code: the guide's commands remove the plugin from the project's scope too
- Plugin tests: the harness reads Claude Code's screen through a terminal emulator
- Plugin for Claude Code: five statements of the guide corrected after an outside check

### Plugin 1.4.0

Carries Tools 1.4.0.

#### Fixed
- SpecSheriff plugins: commas around "as of 1.3.0" in the guide for Claude Code
- SpecSheriff plugins: two statements in the guide for Claude Code corrected before release 1.4.0, after a check by an outside agent
- Plugin for Claude Code: the guide's commands for installing a new release immediately

### Other files

- Plugin tests: the harness that runs Claude Code and Codex CLI against a scripted stand-in for the model
- Plugin tests: installing the plugin for Claude Code as its guide describes, starting a session, and the hooks that run around an edit
- Plugin tests: commits in a project that uses the plugin for Claude Code, the commit reviewer and the plugin guide's recipe for CI
- Plugin tests: updating the plugin for Claude Code from the previous release with the guide's commands
- Plugin tests: upgrading the saloon to the release under test
- Plugin tests: a test that times the plugin for Claude Code on a large project
- Plugin tests: the plugin for Codex CLI, from its installation to its removal
- Plugin tests: the suite runs in parallel on this machine and in a Linux container
- Plugin tests: two comments in the terminal helper reworded
- Skill tests: tier 3 runs separately from the release, keyed by what it tests
- Release guide: the plugin tests replace the rehearsal, and tier 3 runs separately
- Release tests: a comment reworded to match the release guide

## [1.3.0] - 2026-12-12

Guidelines 1.3.0 · Tools 1.3.0 · Plugin 1.3.0

### Guidelines 1.3.0

#### Added
- Where an entity's lifecycle is described
- How a project stops using the Domains extension
- How a project stops using the Views extension
- How a project stops using an extension
- The table that says how a project stops using an extension
- How a project stops using an extension removed from the guidelines

#### Changed
- An extension that a node depends on stays chosen
- A project's own code generators
- The order in which tools and checks run on a commit and on a push
- Code generated from approved wordings

#### Removed
- RecordType
- What a RecordType contains
- Types and RuntimeChecks are generated from the RecordTypes
- A RecordType is a rule
- Data records conform to their RecordType
- Guaranteed fields
- RecordType variants
- One source for the values of a field with `enum`
- Sids of the nodes of a project's own kind as a field's values
- Gathered values are written beside their field
- What a RecordType may refer to
- Names of the parts of the base specification as a field's values
- The table of checks of the RecordType extension
- The table of checks of the RecordType extension: RecordType names are unique across the specification, regardless of letter case
- The table of checks of the RecordType extension: Every RecordType is declared in the base specification
- The table of checks of the RecordType extension: A field with `identifierOf` refers to a RecordType that names one of its own fields as the field identifying its data records
- The table of checks of the RecordType extension: Every chain of identifiers, followed from one identifying field to the next, ends in a field without `identifierOf`
- The table of checks of the RecordType extension: Each `$ref` within a RecordType, at any depth, names a RecordType
- The table of checks of the RecordType extension: The top level of the `schema` of each RecordType other than a RecordType variant holds `"type": "object"`
- The table of checks of the RecordType extension: A RecordType variant has a `refines` link to the RecordType to whose fields it adds its own
- The table of checks of the RecordType extension: A RecordType variant is declared in the same section of the base specification as its RecordType
- The table of checks of the RecordType extension: A RecordType variant adds at least one field
- The table of checks of the RecordType extension: The name of each field that a RecordType variant adds differs from the name of every field that its RecordType declares or takes through `refines` from another RecordType
- The table of checks of the RecordType extension: The top level of a RecordType variant's `schema` holds neither `additionalProperties` nor `unevaluatedProperties`
- The table of checks of the RecordType extension: The top level of the `schema` of a RecordType that has RecordType variants holds no `additionalProperties`
- The table of checks of the RecordType extension: A RecordType variant names values only for the fields that select a variant of its RecordType, exactly one value for each of those fields
- The table of checks of the RecordType extension: Each value that a RecordType variant names for a field is in the `enum` of that field
- The table of checks of the RecordType extension: Each variant of one RecordType corresponds to its own combination of values
- The table of checks of the RecordType extension: Each value of a field with `enum` is declared once, not counting the values gathered beside the field
- The table of checks of the RecordType extension: Every field with `enum` holds at least one value from its source
- The table of checks of the RecordType extension: A field whose values are sids of nodes of one of the project's own kinds names a kind that exists
- The table of checks of the RecordType extension: The values gathered beside a field are exactly what their source produces
- The table of checks of the RecordType extension: In the types of its fields and through `refines`, a RecordType refers only to the RecordTypes of the part of the system that outputs its data and to the fragments of a format that are declared in the contracts section
- The table of checks of the RecordType extension: A fragment of a format refers only to other fragments of a format

#### Fixed
- SpecSheriff guidelines: the English of a todo on the rule on where an entity's lifecycle is described corrected
- SpecSheriff guidelines: a new todo on the rule on the plugin for Codex CLI, and a reworded todo on the rule on the code outside any symbol
- SpecSheriff guidelines: the rule on the fingerprint of a node's wording records the owner's decision on the RecordTypes approved under release 1.2.0

### Tools 1.3.0

Carries Guidelines 1.3.0.

#### Added
- The version of the structure of a file
- The uses of an extension in a project
- The questions that `sheriff settings` asks when it withdraws the choice of an extension
- How an owner answers the questions about withdrawing the choice of an extension
- The removal manifest of an extension
- What `sheriff settings` declares as the project's own when it withdraws the choice of an extension
- The links to an extension's nodes
- Taking over an extension's generator
- Converting the domains of a project that stops using the Domains extension
- What git ignores, in a directory where the SpecSheriff tools run checks
- A chosen extension that the plugin does not deliver, when a session starts
- The options of the plugin for Claude Code
- How a project declares the plugin for Claude Code

#### Changed
- Where the files are
- Project-wide settings
- The commands that `sheriff` accepts
- What `sheriff reindex` writes
- What `sheriff reindex` changes in what an earlier release wrote
- What `sheriff types` generates
- How a project's own code generator is run
- The settings that only an owner of the specification changes
- Approving the specification
- Withdrawing the choice of an extension
- Setting a repository up and taking SpecSheriff out of it
- How a node is written in Markdown
- The hooks
- The pre-commit hook
- The settings of each runner when a session starts
- The agent's hook after an edit
- How the schema of the specification is composed
- The chosen extensions and the installed plugin
- Validation against the schema before a command works on the files
- Duplicate sids and terms
- Citations and the links that match them
- Values built from other nodes
- A section with a rule in it
- `exempts` links
- Generated copies checked against their nodes
- An edit judged before it is made
- The form of a SpecTag
- SpecTags in a file whose language is described
- The fingerprint of a node's wording
- An agent's command that records an owner's own approval
- The plugin for Claude Code
- The plugin for Codex CLI
- The skill `spec-settings`

#### Removed
- A RecordType that refers to a RecordType outside its part of the system
- What a `$ref` within a RecordType names
- What a RecordType variant must agree with
- `"type": "object"` in a RecordType's `schema`
- An identifier followed to its end
- Where the values of a field with `enum` are collected from
- Fields with `enum` that `sheriff validate` accepts
- The meta-schema of a RecordType's `schema`
- Where the types and RuntimeChecks generated from the RecordTypes are written
- The validator of the RuntimeChecks
- What is generated from a RecordType
- A RecordType that its variants refine
- The type that the schema of a field gives

#### Fixed
- SpecSheriff tools: every command that reads the specification checks the version of the structure of each file before it reads the file
- SpecSheriff guidelines and tools: the version of the structure of a file of the specification is raised from 1 to 2
- SpecSheriff tools' tests: two comments name the extension's rule that the fixture's rule implements
- SpecSheriff tools: `sheriff settings` writes each node's lists of code and tests when it withdraws the project's choice of an extension
- SpecSheriff guidelines and the tests of the SpecSheriff tools: corrections to the English that EngStickler's readers found in the rules on how a project stops using an extension
- SpecSheriff tools: a command searches the history only once for the commit that added each approval
- SpecSheriff tools: the plugin no longer keeps the removal manifest or the generator of the RecordType extension
- SpecSheriff tools, plugins and guidelines: corrections to the English that EngStickler's readers found before the push

### Plugin 1.3.0

Carries Tools 1.3.0.

#### Fixed
- SpecSheriff plugins and CLAUDE.md: the guides no longer mention the RecordType extension
- SpecSheriff plugins: the guides say what a project must do when it upgrades to 1.3.0
- SpecSheriff plugin for Claude Code: its guide says what the hook that runs before a shell command does with `sheriff approve` in the `bypassPermissions` permission mode
- SpecSheriff plugins: the guides say how a project leaves the RecordType extension when it upgrades to 1.3.0
- SpecSheriff plugins: the guides say when the command by which a project leaves the RecordType extension refuses the default answer, and which approvals the git hooks require before they accept the commit
- SpecSheriff plugins: the guides no longer say how a project stops using the RecordType extension
- SpecSheriff plugins: three statements in the guides corrected before release 1.3.0, after a check by an outside agent

### Other files

- Release guide: the section on checking the first releases that `npm run release` makes is removed
- Release guide and CLAUDE.md: this repository runs the released plugin, not the plugin in its own working tree
- CLAUDE.md: the English of the paragraph about which release of the plugin this repository runs corrected
- Release script and release guide: a release that changes the structure of a file of the specification must raise the version of that structure
- CLAUDE.md: the paragraph on citations cites the nodes that state its rules

## [1.2.0] - 2026-12-07

Guidelines 1.2.0 · Tools 1.2.0 · Plugin 1.2.0

### Guidelines 1.2.0

Rules of the appendix of the tools changed; they are listed under Tools.

### Tools 1.2.0

Carries Guidelines 1.2.0.

#### Changed
- The plugin for Claude Code

### Plugin 1.2.0

Carries Tools 1.2.0.

#### Fixed
- SpecSheriff plugins: two statements in both guides corrected after a check by an outside agent before release 1.2.0

### Other files

- Release guide: Claude Code shows the plugin's options when the plugin is installed in a session
- Release guide: three phrases about the plugin's options in step 3 are reworded

## [1.1.0] - 2026-12-07

Guidelines 1.1.0 · Tools 1.1.0 · Plugin 1.1.0

### Guidelines 1.1.0

#### Added
- An agent's request for an approval on an owner's behalf

#### Changed
- The approval status
- What a draft means
- When the status is approved
- Who approves a node
- What the independent reviewer approves on an owner's behalf
- What the independent reviewer judges
- The main table of checks: A node of the technical appendix that is approved in a commit and has an `implements` link to a rule of the base specification refines the rules of the base specification that it implements.
- When the checks run
- What the reviewer is given
- The specification's approval status
- The specification's strict flag
- An agent's command that records an owner's own approval

#### Fixed
- SpecSheriff guidelines: a todo on the words the rules use for a section's approval status
- SpecSheriff guidelines: the todo on the rule "When the status is approved" is reworded
- SpecSheriff guidelines: the todo on the rule "When the status is approved" names the two rules to be reworded
- SpecSheriff guidelines: the owner approves three of the rules about the approval status
- SpecSheriff guidelines: the owner's ruling that the transcripts are not protected is recorded in rule 27.7
- SpecSheriff guidelines: the owner's approval of the check that a node of the technical appendix refines the base specification
- SpecSheriff guidelines: the owner's ruling that `sheriff` keeps its behaviour when given no command or an unknown word

### Tools 1.1.0

Carries Guidelines 1.1.0.

#### Added
- Asking the independent reviewer for an approval
- Finding the owner's message
- The reviewer's verdict on a request
- The nodes in the files of a SpecSheriff plugin

#### Changed
- The commands that `sheriff` accepts
- Turning the `strict` flag on
- Setting a repository up and taking SpecSheriff out of it
- The hooks
- The settings of each runner when a session starts
- An approved node with no approval in force
- Who an added approval names
- An edit judged before it is made
- The judgement on a node of the technical appendix that a commit approves
- Which runner runs the reviewer
- How a runner is started
- The settings of each runner
- How an approval is recorded
- Approving a node
- An agent's command that records an owner's own approval
- The plugin for Claude Code
- Recording an approval
- The skill `spec-init`

#### Fixed
- SpecSheriff guidelines and tools: the English that EngStickler flagged before the push of release 1.0.0 is corrected
- SpecSheriff tools: an approval that the independent reviewer gave is marked with `byReviewer`
- SpecSheriff tools: a new module finds, in Claude Code's transcripts, the owner's message that a request for an approval quotes
- SpecSheriff tools: `sheriff guard` judges an edit to a file in a folder whose name begins with two dots
- SpecSheriff tools: the checks that `sheriff request-approval` makes before it runs the independent reviewer
- SpecSheriff tools: the independent reviewer is no longer given a node's approval as part of the node's wording
- SpecSheriff tools: the English in comments, test names and a decision recorded on rule 27.7 corrected
- SpecSheriff tools: `sheriff request-approval` runs the independent reviewer and records each approval that the reviewer gives
- SpecSheriff tools: the refusal of an edit to a node's approval by `sheriff guard` names `sheriff request-approval`
- SpecSheriff tools: tests showing that only `sheriff approve` makes the hook before a shell command ask the user, and that the commit's reviewer judges an approval given by the independent reviewer
- SpecSheriff tools: Claude Code's confirmation prompt before `sheriff approve` no longer says that an agent may approve a node on an owner's behalf
- SpecSheriff plugins: the skill `spec-review` has the agent ask the independent reviewer for every approval on an owner's behalf
- SpecSheriff tools: `sheriff request-approval` tells the reviewer to list each node exactly once
- SpecSheriff plugins: the Codex copy of `spec-review` no longer names another agent, and four phrases in the guides are clearer
- SpecSheriff tools: `sheriff settings status approved --confirm` shows what the checks before an approval find
- SpecSheriff tools: a JavaScript or TypeScript test marked with `fails` or `failing` counts as expected to fail
- SpecSheriff plugins: the session-start hook writes the reviewer's model even where it is not in the option's list of values
- SpecSheriff plugins: the session-start hook finds the reviewer's model where the marketplace's name contains a dot
- SpecSheriff plugins and tools: texts reworded after EngStickler's readers found them ambiguous

### Plugin 1.1.0

Carries Tools 1.1.0.

#### Fixed
- SpecSheriff plugins: the guides say what `sheriff request-approval` sends and what it cannot find in Codex CLI
- SpecSheriff plugins: four statements in the guides corrected after the second outside check
- SpecSheriff plugins: the guide says who approves a rule that the user requests, and `spec-init` writes an empty default
- SpecSheriff plugins: five statements in the guides corrected after the third check by an agent from outside the release
- SpecSheriff plugins: six statements in the guides corrected after the fourth check by an agent that took no part in making the release
- SpecSheriff plugins: the guide for Claude Code tells each teammate to install the plugin in each clone
- SpecSheriff plugins: four false statements in the guides corrected after two independent checks

### Other files

- README: the project's slogan is "No code without a rule"
- Principles: an approval on an owner's behalf is given only by the independent reviewer, at an agent's request
- README: the opening speaks of "the tools" and of "related rules"
- Principles: the independent reviewer also approves a change that carries out an owner's decision

## [1.0.0] - 2026-12-04

Guidelines 1.0.0 · Tools 1.0.0 · Plugin 1.0.0

The first stable release of SpecSheriff. From this release on, a new major version means that the guidelines have
changed in a way that is incompatible with the previous release. Since release 0.9.0, one rule of the guidelines' base, `spec.json`,
and five rules of the appendix of the tools have changed. None of these changes requires a project that uses 0.9.0 to
change anything.

### Guidelines 1.0.0

#### Changed
- The rule "Configuring extensions" now requires the procedure that sets a repository up to record, on behalf of the
  owner who sets the repository up, the choice of each extension that the appendix of the tools names as chosen by
  default. The procedure records such a choice only where the repository's configuration contains no entry for that
  extension yet. It tells the owner how to withdraw each choice that it records.
- The rule "Setting a repository up and taking SpecSheriff out of it" names the Views extension as the only
  extension chosen by default. `sheriff init` records the choice of that extension on behalf of whoever sets the
  repository up, provided that `project.json` names that person as an owner of the specification and that
  `sheriff.config.json` contains no entry for that extension yet. Where it records that choice, `sheriff init` says
  so and names `sheriff view` and the command that withdraws the choice.
- The rule "The plugin for Claude Code" now requires each option for a setting of the reviewer to offer a list of
  values that begins with the setting's default. Previously, only the option's description named its default.
- The rule "The settings of each runner when a session starts" now requires the hook that runs when a session
  starts to name each setting of the reviewer whose value differs from its default, once for each runner on each
  machine. The hook has the agent tell the user how to reset each such setting to its default. The hook also
  records in the user's git configuration that the user has been asked about these settings. It does so in any
  repository, provided that the user has set every setting of the reviewer's runner `claude` in the plugin's
  options.
- The rule "The hooks" now lists, among the steps of the hook that runs when a session starts, the step in which
  the hook names each setting of the reviewer whose value differs from its default.
- The rule "The skill `spec-init`" now requires `spec-init` in the plugin for Claude Code to do, before it runs
  `sheriff init`, what the plugin's hook does when a session starts. `spec-init` therefore now updates
  the copy of the SpecSheriff tools that the plugin keeps on the machine, and records the path to that copy. It also
  writes into the user's git configuration the reviewer's settings that the user has set in the plugin's options.
  Where the user has set all three of the reviewer's settings, it also records in that configuration that the user
  has been asked about them.

#### Removed
- The 1,124 decisions recorded in the nodes of the guidelines. They remain in the git history. Removing them
  changed neither the wording of any rule nor its approval, and a new decision is still recorded in the node that
  it concerns.

### Tools 1.0.0

Carries Guidelines 1.0.0.

#### Changed
- `sheriff init` now chooses the Views extension, under the conditions that the rule "Setting a repository up and
  taking SpecSheriff out of it" states, so that `sheriff view` can show the specification as soon as a repository
  is set up. It also does so when it runs again in a repository that was set up with an earlier release. Once
  `sheriff init` has chosen the extension, `sheriff settings extension views off` withdraws the choice.
- The grammars that the tools parse code with are now shipped compressed with Brotli. The largest of them, the SQL
  grammar, now takes up 0.49 MiB instead of 12.75 MiB.
- In each plugin, esbuild now bundles the tools into 10 files, which replace 559 files from npm packages. Neither
  plugin contains a `node_modules` folder any longer. One of the 10 files, `LICENSES.txt`, holds the licences of
  the bundled packages. The npm package of the tools is unchanged.

#### Added
- The second line of the file `tools/release` in each plugin gives the versions of the project, the guidelines, the
  tools and the plugins. The two plugins share one version.

#### Fixed
- `sheriff review` reported that the reviewer had run with a setting at its default value even when the reviewer's CLI was not
  found and no review had run. It now reports this only when the CLI is found.

### Plugin 1.0.0

Carries Tools 1.0.0.

#### Added
- The manifest of the plugin for Claude Code declares `api.anthropic.com` as the host that the plugin contacts.
  The reviewer runs the user's `claude` command, and by default that command sends each commit it reviews to this
  host.
- The guide to the plugin for Claude Code gives example prompts and describes what the plugin runs, sends and
  fetches.
- The guide to the plugin for Claude Code also says where to get support. It names the plugin id to use in the guide's commands when the
  plugin has been installed from a marketplace other than SpecSheriff's own, such as Anthropic's plugin directory.
- `SECURITY.md` says how to report a vulnerability privately, through GitHub.
- The hook that runs when a session starts now names each setting of the reviewer whose value differs from its
  default. It does so in the first session on a machine in a project that uses SpecSheriff, once for each of the
  reviewer's runners. The agent then tells the user how to reset each such setting to its default.

#### Changed
- `spec-remove` offers to uninstall the plugin for Claude Code using the id that `claude plugin list` shows for it. The
  command it offers therefore also works for a plugin installed from a marketplace other than SpecSheriff's own.
  `spec-remove` warns that uninstalling the plugin removes it from every other project that uses SpecSheriff on the
  same machine, and runs the command only if the user agrees.
- In the plugin for Claude Code, the list of values of each of the two options for the reviewer's models contains
  the aliases of the families of Claude models and the full name of the newest model of each family. Previously, the
  user had to type the name of each model. The description of each of these two options says where to write the
  name of a model that is not in the list.

#### Fixed
- In the guides to both plugins, sentences that could be read in two ways have been rewritten.
- The dialog in which Claude Code asks for the plugin's options opened the list of the reviewer's reasoning effort
  levels with `low` selected. A user who saved the options without changing them therefore stored `low` instead of
  the default `high`. The list of values of each of the reviewer's settings now begins with that setting's default:
  `opus`, `sonnet` or `high`.
- A user who installed the plugin for Claude Code during a session and set a project up in the same session was
  asked again for the reviewer's settings, which the user had already set in the plugin's options. In that case, no
  SpecSheriff check ran on the commit of the files that `sheriff init` wrote, because the git hooks found no copy of
  the SpecSheriff tools on the machine. Now, before it runs `sheriff init`, `spec-init` copies the SpecSheriff tools
  to where the git hooks find them. It also writes the reviewer's settings from the plugin's options into the user's
  git configuration, as the hook that runs when a session starts does.
- A user who had set all three of the reviewer's settings in the options of the plugin for Claude Code was still
  asked by `spec-init` to confirm them. Now, where the user has set all three, both the hook that runs when a session
  starts and the command that `spec-init` runs before `sheriff init` record in the user's git configuration that the
  user has been asked about these settings. `spec-init` then asks nothing about them.

### Other files

- `README.md` has been rewritten. It states what SpecSheriff is, the problem it solves and its principles, and it
  refers the reader to the SpecSheriff website for the details.
- `docs/principles.md` states a new principle: the specification is the single source of truth.
- The new command `npm run release` makes a release. It computes the version of the project and of each of its parts
  from what has changed since the previous release, writes the release's entry in this changelog and tags the
  release.
- `docs/research/landscape.md`, the survey of the tools and methods that already exist, now classifies OpenSpec and
  Tessl as spec-anchored. It now also says that in Spec Kit, each team chooses whether the specification of a
  feature is maintained.
- In `docs/README.md`, the section "The approach" now cites the rules that state what it claims.
- The promotional materials, such as the SpecSheriff logo, the pictures and the articles, have been moved to a private
  repository. The SpecSheriff website is built from that repository and from this one.

The releases before 1.0.0 are the tags v0.1.0 to v0.9.0 and have no entries in this file.
