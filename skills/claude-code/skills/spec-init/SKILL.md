---
name: spec-init
description: Setting a repository up for SpecSheriff — its git hooks, the plugin declared for every clone, its settings and its own guidelines naming the owner. Use when a project takes up the method, before anything is written into its specification.
---

# spec-init

`sheriff` here is the command of the SpecSheriff tools this plugin carries:
`node "${CLAUDE_PLUGIN_ROOT}/tools/dist/cli.js"`.

If the path in that command begins with `$`, your harness has not filled it in. In that case, put the path
to the plugin's root in place of `$`, the braces after it and the name inside them. Do the same in every
other command of this skill, and change nothing else in the commands. Derive that path from the path of
this file, `<plugin>/skills/<skill>/SKILL.md`, in which `<plugin>` is the plugin's root.

First, run the following command with the Bash tool, exactly as it is written here. The command compares
the version of Node.js on the `PATH` with the version that the SpecSheriff tools need. The plugin's hook
makes the same comparison when a session starts. If your shell finds no `sh`, which is common on Windows,
run `check-node.sh` with the `bin/sh.exe` that is in the folder where Git is installed. If you have no
Bash tool, run each command of this skill with the shell tool that you have.

```sh
sh "${CLAUDE_PLUGIN_ROOT}/tools/check-node.sh"
```

If the command prints nothing, continue with this skill. If it prints anything, do what its output says.
Then tell the user to run `spec-init` again from a new terminal once the version of Node.js that the
SpecSheriff tools need, or a later version, is installed. Stop there, without carrying out the other
steps of this skill.

Then run the following command with the Bash tool, exactly as it is written here. The command installs
the packages that the SpecSheriff tools need into the plugin's root, if the root lacks any of them.
The plugin's hook does the same when a session starts. The command prints nothing once the packages are installed.

```sh
node "${CLAUDE_PLUGIN_ROOT}/hooks/packages.mjs" "${CLAUDE_PLUGIN_ROOT}"
```

If the command prints anything, tell the user what it printed: that npm is missing, or the error that
npm reported. Then tell the user to run `spec-init` again once the problem is fixed. Stop there, without
carrying out the other steps of this skill.

Before step 1, look at the command just above step 1. If the value of `CLAUDE_PLUGIN_DATA` in it begins
with `$`, you are running in GitHub Copilot. Do not run that command there: the plugin's hook makes the
plugin's copy of the SpecSheriff tools when a session starts. Check that the hook has made it. Run
`git config --global --get specsheriff.copilotPluginData`, which prints the path to a directory, and look
there for the file `dist/cli.js`. If `git config` prints nothing or the file is missing, tell the user to
start a new Copilot session and to run `spec-init` again there. Then stop, without carrying out the other
steps of this skill. If the file is there, go on to step 1.

If the value of `CLAUDE_PLUGIN_DATA` does not begin with `$`, run the command just above step 1 with the
Bash tool, exactly as it is written here. The command does the work that the plugin's hook does in every
repository when a session starts. If the plugin was installed during this session, that hook has not run
in this session. The command brings the plugin's copy of the SpecSheriff tools up to date and records the
path to that copy in the user's git configuration. It also copies the reviewer's settings from the
plugin's options into that configuration. Where the user has set all three of the plugin's options, the
command also records in that configuration that the user has been asked about the reviewer's settings.
Step 3 then does not ask the user about any of them. Otherwise, unless the user has already been asked
about the reviewer's settings, step 3 asks about each of these settings that the user's git configuration
still lacks. Claude Code inserts the path to the plugin's data directory into the command before you read
it. The command reads the values of the plugin's options from Claude Code's settings file. Claude Code
writes them there when the user saves the options.

```sh
CLAUDE_PLUGIN_DATA='${CLAUDE_PLUGIN_DATA}' node "${CLAUDE_PLUGIN_ROOT}/hooks/hook.mjs" session-start --plugin-only
```

1. Run `sheriff init` at the root of the repository and report what it prints: each file written,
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
   runner, `claude`, the settings are `specsheriff.review.claudeModel` (default `opus`),
   `specsheriff.review.claudeFallbackModel` (default `sonnet`) and `specsheriff.review.claudeEffort`
   (default `high`), and the flag that records that the user has been asked about these settings is
   `specsheriff.review.claudeAsked`. Where `sheriff.config.json` names another runner as
   `review.runner`, use that runner's settings instead. Read each setting and the flag with `git config --get`. Where one
   is missing and the flag is not `true`, show the user the default of each missing setting and ask
   them to confirm it or name another. Write each value they give, including a default that they confirm, with
   `git config --global specsheriff.review.<setting> <value>`, and write nothing they have not given.
   Where the user confirms a default that is empty, write that default as an empty string, `""`.
   Then set the flag to `true` with `git config --global`. Until a setting is written, each review
   uses its default and says so. A setting that the user set as an option of this plugin must be changed
   in `/config`, since at the start of each session the plugin overwrites that setting in the git
   configuration with the option's value.

To bring the project's existing documents into the specification, use the skill `spec-adopt`. To
approve the specification, or to change its other settings that only an owner changes, use the
skill `spec-settings`.
