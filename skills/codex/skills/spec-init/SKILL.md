---
name: spec-init
description: Setting a repository up for SpecSheriff — its git hooks, the agent's hooks for Codex, its settings and its own guidelines naming the owner. Use when a project takes up the method, before anything is written into its specification.
---

# spec-init

`sheriff` here is the command of the SpecSheriff tools this plugin carries:
`node "<plugin>/tools/dist/cli.js"`, `<plugin>` being the directory
of this plugin, which holds this skill as `<plugin>/skills/<skill>/SKILL.md`.

First, run the following command with the Bash tool, exactly as it is written here. The command compares
the version of Node.js on the `PATH` with the version that the SpecSheriff tools need. The plugin's hook
makes the same comparison when a session starts. If your shell finds no `sh`, which is common on Windows,
run `check-node.sh` with the `bin/sh.exe` that is in the folder where Git is installed. If you have no
Bash tool, run each command of this skill with the shell tool that you have.

```sh
sh "<plugin>/tools/check-node.sh"
```

If the command prints nothing, continue with this skill. If it prints anything, do what its output says.
Then tell the user to run `spec-init` again from a new terminal once the version of Node.js that the
SpecSheriff tools need, or a later version, is installed. Stop there, without carrying out the other
steps of this skill.

Then run the following command with the Bash tool, exactly as it is written here. The command installs
the packages that the SpecSheriff tools need into the plugin's root, if the root lacks any of them.
The plugin's hook does the same when a session starts. The command prints nothing once the packages are installed.

```sh
node "<plugin>/hooks/packages.mjs" "<plugin>"
```

If the command prints anything, tell the user what it printed: that npm is missing, or the error that
npm reported. Then tell the user to run `spec-init` again once the problem is fixed. Stop there, without
carrying out the other steps of this skill.

1. Run `sheriff init --agent codex` at the root of the repository and report what it prints: each file written,
   each one replaced because an earlier release of SpecSheriff wrote it, each file left as it was
   because it differs from what `sheriff init` would write, and what is left to do. Running it again
   changes nothing.
2. Ask the owner for each of the following that `sheriff.config.json` lacks, and write each answer
   there: the glob patterns that match the files holding the system's code, under the key `code`, and
   the files holding its tests, under the key `tests`, such as `src/**/*.ts` and `test/**/*.test.ts`;
   and the command that runs the tests, under the key `testCommand`. A pattern that is only a folder's
   name matches none of the files inside that folder.
3. The independent reviewer runs on each commit in which it has something to judge, at the user's
   expense, with the settings that the user's git configuration holds for its runner. For this plugin's
   runner, `codex`, the settings are `specsheriff.review.codexModel` (default empty, the model Codex
   chooses for the signed-in account) and `specsheriff.review.codexEffort` (default `high`), and the
   flag that records that the user has been asked about these settings is
   `specsheriff.review.codexAsked`. Where `sheriff.config.json` names another runner as
   `review.runner`, use that runner's settings instead. Read each setting and the flag with `git config --get`. Where one
   is missing and the flag is not `true`, show the user the default of each missing setting and ask
   them to confirm it or name another. Write each value they give, including a default that they confirm, with
   `git config --global specsheriff.review.<setting> <value>`, and write nothing they have not given.
   Where the user confirms a default that is empty, write that default as an empty string, `""`.
   Then set the flag to `true` with `git config --global`. Until a setting is written, each review
   uses its default and says so.

To bring the project's existing documents into the specification, use the skill `spec-adopt`. To
approve the specification, or to change its other settings that only an owner changes, use the
skill `spec-settings`.
