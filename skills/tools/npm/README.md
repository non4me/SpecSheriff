# SpecSheriff

SpecSheriff is a method of spec-anchored development: every piece of code implements a rule that its owner has approved.
This package brings SpecSheriff to OpenCode, to Pi and to every coding agent for which there is no SpecSheriff plugin. It contains
the command `sheriff`, the SpecSheriff guidelines, SpecSheriff's skills, a plugin for OpenCode and Pi, and an MCP server that
gives the guidelines and the skills to any other agent.
[The overview of the method](https://github.com/non4me/SpecSheriff/blob/main/docs/README.md) says what the method is and why
it exists.

If you use one of the following coding agents, install its plugin instead of this package:

- Claude Code, GitHub Copilot, Cursor, Grok Build or Antigravity:
  [the plugin for Claude Code](https://github.com/non4me/SpecSheriff/blob/release/skills/claude-code/README.md);
- Codex CLI: [the plugin for Codex CLI](https://github.com/non4me/SpecSheriff/blob/release/skills/codex/README.md).

If you use OpenCode or Pi, follow [In OpenCode and Pi](#in-opencode-and-pi). In any other harness,
[start the MCP server](#starting-the-mcp-server). A plugin checks each edit before the agent makes it. The MCP server does not, but
the git hooks still check every commit.

## What it needs

- Node.js 22.11 or later and npm, which comes with Node.js.
- git, with your email in `git config user.email`. The SpecSheriff tools identify the specification's owner by it.

## In OpenCode and Pi

To set a project up for SpecSheriff, run this command once, at the root of the project's repository. For Pi, write `pi` in place of
`opencode`:

```sh
npx -y specsheriff@<version> init --agent opencode
```

[Setting a project up](#setting-a-project-up) says what the command writes and what you do next. Among the files that it writes is the project's plugin
file, `.opencode/plugins/specsheriff.js` or `.pi/extensions/specsheriff.js`. Commit it with the others, and then start OpenCode or Pi
again.

Each time OpenCode or Pi starts in the project, the plugin file loads the plugin for OpenCode and Pi. The plugin file names a version
of this package. If the machine has no copy of that version or a later one, the plugin file first installs that version from the npm registry. So your teammates do not need to run anything.

The plugin does the following:

- it refuses an edit or a shell command that breaks a rule of the SpecSheriff guidelines, and tells the agent why;
- after an edit or a shell command, it checks the specification, the code and the tests, and tells the agent what is wrong;
- it turns the project's git hooks on;
- it offers the agent SpecSheriff's skills;
- it records what you type, so that the independent reviewer can approve a rule on your behalf when your own words settle what the
  rule says. [What it changes on your machine](#what-it-changes-on-your-machine) says where the record is.

If the plugin cannot be loaded, for example because the npm registry does not answer, every edit and every shell command is refused. The agent then
tells you why. Once the problem is fixed, start OpenCode or Pi again.

Note the following:

- Pi loads the plugin only if you have trusted the project in Pi and start Pi in the project's root folder.
- On Linux, the first start of OpenCode 1 in the project can take about two minutes, because OpenCode installs packages of its own into
  `.opencode/`.
- The plugin records only what you type into the terminal interface of OpenCode or Pi. If you make a decision anywhere else, for example in
  OpenCode's desktop app, you approve the rule yourself, with the command that the agent gives you.
- To update SpecSheriff, run the command above with the new version, and commit the files that it changes.
- SpecSheriff is tested in the terminal, in OpenCode 1, OpenCode 2 and Pi. It has not been tested in OpenCode's desktop app or web interface.

Kilo Code, which is based on OpenCode, can load OpenCode's plugin file. Set the project up with `--agent opencode`, and add the file's path to
`kilo.json`:

```json
{
  "plugin": ["./.opencode/plugins/specsheriff.js"]
}
```

In Kilo Code, the plugin checks edits and shell commands as it does in OpenCode, with two differences:

- Kilo Code does not offer the agent the plugin's skills. Also [start the MCP server](#starting-the-mcp-server), which gives the agent the
  skills.
- The plugin does not record what you type, so you approve each rule yourself.

## Starting the MCP server

Your harness starts the MCP server with this command:

```sh
npx -y --fetch-retries=0 specsheriff@<version> mcp
```

Many harnesses read the command from a JSON file, in which it looks like this:

```json
{
  "mcpServers": {
    "specsheriff": {
      "command": "npx",
      "args": ["-y", "--fetch-retries=0", "specsheriff@<version>", "mcp"]
    }
  }
}
```

The documentation of your harness says where this JSON file is. Declare the server at project level, not at user level, so that
everyone who works on the project runs the same version.

The first time the MCP server starts, npm downloads the package. If a network error interrupts that download, the server does not start until the next session.

The MCP server gives the agent these tools:

- `show` returns one node of the specification, with a list of its links;
- `show_linked` returns a node together with the nodes linked to it;
- `guide` returns the guidelines that the project follows;
- `check` checks the specification, and the code and the tests bound to it;
- `skill` returns one of SpecSheriff's skills. Each skill tells the agent how to do one kind of work with SpecSheriff, such as
  setting a project up or going over the specification with its owners.

If your harness supports the Skills extension of MCP, it also lists SpecSheriff's skills together with its other skills.

## Setting a project up

Ask the agent to set the project up for SpecSheriff. It then follows the skill `spec-init`, which also asks you about the project's settings.

To set the project up yourself, run this command once, at the root of the project's repository:

```sh
npx -y specsheriff@<version> init
```

It writes the git hooks into `.githooks/` and turns them on. It also writes `sheriff.config.json`, the project's own
guidelines in `specs/_guidelines/project.json`, a short block of instructions for agents in `CLAUDE.md` or `AGENTS.md`, and the
declaration of the plugin for Claude Code in `.claude/settings.json`. With `--agent opencode` or `--agent pi`, it writes the project's plugin file
in place of that declaration. Then specify in `sheriff.config.json` where your system's
code and its tests are, and commit what the command wrote.

In a clone of a project that has already been set up, you do not need to run anything. The MCP server, or the plugin for OpenCode and
Pi, turns the git hooks on when it starts.

## What the git hooks do

The git hooks check every commit, whether an agent or a person makes it. They refuse a commit whose specification, tests and
code do not agree with one another. An independent reviewer then judges what no script can judge. The reviewer runs under your account, through the first
of the following CLIs that is installed on the machine: the Claude Code CLI, the Codex CLI, Antigravity CLI. `review.runner` in
`sheriff.config.json` can name one of them for the whole project, with the value `claude`, `codex` or `agy`.

## What it changes on your machine

When `sheriff mcp`, `sheriff init` or `sheriff install` runs from this package, it does the following outside your project's files. The plugin file for
OpenCode or Pi runs `sheriff install`.

- it keeps a copy of the package, about 11 MB, in `~/.specsheriff/tools/`, where the git hooks find the SpecSheriff tools. A
  later version replaces the copy, and an earlier version leaves it as it is;
- it writes the path to that copy into your global git configuration, under the key `specsheriff.npmPluginData`.

The plugin for OpenCode and Pi keeps a record of each session in `~/.specsheriff/sessions/`. The record contains the messages that you typed into
the terminal interface and the messages that the agent wrote to you. When OpenCode or Pi loads the plugin, the plugin deletes each record to
which nothing has been added for 30 days.

`sheriff mcp` and the plugin for OpenCode and Pi also set `core.hooksPath` to `.githooks` in the git configuration of the repository in which your harness works. They
do so only if the root of that repository contains `sheriff.config.json` and `core.hooksPath` is not set. From then on, each commit in the
repository runs the git hooks of the project, and these also run the project's own tools. So open a repository in your harness
only if you trust it.

To undo everything that this package has set up, run `npx -y specsheriff@<version> remove` at the root of each project. The command
removes from the repository what `sheriff init` wrote, but keeps `specs/`. Then delete the folders `~/.specsheriff/tools/` and
`~/.specsheriff/sessions/`, and run
`git config --global --unset specsheriff.npmPluginData`.

## Privacy

SpecSheriff collects no data about you or your project, and its authors receive nothing. The SpecSheriff tools fetch
nothing from the network. The plugin file for OpenCode or Pi downloads only this package, from the npm registry. The reviewer sends a commit to the provider of the model that judges it, through the Claude Code CLI, the
Codex CLI or Antigravity CLI. If the agent asks the reviewer to approve a rule on your behalf, the reviewer also sends the message in which you
made the decision, and the messages around it.

## Support

Report a problem at https://github.com/non4me/SpecSheriff/issues.

## License

[Apache License 2.0](https://github.com/non4me/SpecSheriff/blob/main/LICENSE). The code in `vendor/` that comes from other
packages is under the licences of those packages, which are in `vendor/LICENSES.txt`.
