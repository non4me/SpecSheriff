# SpecSheriff

SpecSheriff is a method of spec-anchored development: every piece of code implements a rule that its owner has approved.
This package brings SpecSheriff to an agent whose harness has no SpecSheriff plugin. It contains the command
`sheriff`, the SpecSheriff guidelines, SpecSheriff's skills and an MCP server that gives them to the agent.
[The overview of the method](https://github.com/non4me/SpecSheriff/blob/main/docs/README.md) says what the method is and why
it exists.

A SpecSheriff plugin also checks every edit that the agent makes. If your harness is one of the following, install its
plugin instead of this package:

- Claude Code, GitHub Copilot, Cursor, Grok Build or Antigravity:
  [the plugin for Claude Code](https://github.com/non4me/SpecSheriff/blob/release/skills/claude-code/README.md);
- Codex CLI: [the plugin for Codex CLI](https://github.com/non4me/SpecSheriff/blob/release/skills/codex/README.md).

## What it needs

- Node.js 22.11 or later and npm, which comes with Node.js.
- git, with your email in `git config user.email`. The SpecSheriff tools identify the specification's owner by it.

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
declaration of the plugin for Claude Code in `.claude/settings.json`. Then specify in `sheriff.config.json` where your system's
code and its tests are, and commit what the command wrote.

In a clone of a project that has already been set up, you do not need to run anything. The MCP server turns the git hooks on when
it starts.

## What the git hooks do

The git hooks check every commit, whether an agent or a person makes it. They refuse a commit whose specification, tests and
code do not agree with one another. An independent reviewer then judges what no script can judge. The reviewer runs under your account, through the first
of the following CLIs that is installed on the machine: the Claude Code CLI, the Codex CLI, Antigravity CLI. `review.runner` in
`sheriff.config.json` can name one of them for the whole project, with the value `claude`, `codex` or `agy`.

## What it changes on your machine

When `sheriff mcp` or `sheriff init` runs from this package, it does the following outside your project's files:

- it keeps a copy of the package, about 45 MB, in `~/.specsheriff/tools/`, where the git hooks find the SpecSheriff tools. A
  later version replaces the copy, and an earlier version leaves it as it is;
- it writes the path to that copy into your global git configuration, under the key `specsheriff.npmPluginData`.

`sheriff mcp` also sets `core.hooksPath` to `.githooks` in the git configuration of the repository in which your harness works. It
does so only if the root of that repository contains `sheriff.config.json` and `core.hooksPath` is not set. From then on, each commit in the
repository runs the git hooks of the project, and these also run the project's own tools. So open a repository in your harness
only if you trust it.

To undo everything that this package has set up, run `npx -y specsheriff@<version> remove` at the root of each project. The command
removes from the repository what `sheriff init` wrote, but keeps `specs/`. Then delete the folder `~/.specsheriff/tools/` and run
`git config --global --unset specsheriff.npmPluginData`.

## Privacy

SpecSheriff collects no data about you or your project, and its authors receive nothing. The SpecSheriff tools fetch
nothing from the network. The reviewer sends a commit to the provider of the model that judges it, through the Claude Code CLI, the
Codex CLI or Antigravity CLI.

## Support

Report a problem at https://github.com/non4me/SpecSheriff/issues.

## License

[Apache License 2.0](https://github.com/non4me/SpecSheriff/blob/main/LICENSE). The code in `vendor/` that comes from other
packages is under the licences of those packages, which are in `vendor/LICENSES.txt`.
