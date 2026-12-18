---
name: spec-init
description: Setting a repository up for SpecSheriff — its git hooks, the plugin declared for every clone, its settings and its own guidelines naming the owner. Use when a project takes up the method, before anything is written into its specification.
---

# spec-init

`sheriff` here is the command of the SpecSheriff tools this plugin carries:
`node "${CLAUDE_PLUGIN_ROOT}/tools/dist/cli.js"`.

First, run the following command with the Bash tool, exactly as it is written here. The command compares
the version of Node.js on the `PATH` with the version that the SpecSheriff tools need. The plugin's hook
makes the same comparison when a session starts.

```sh
sh "${CLAUDE_PLUGIN_ROOT}/tools/install-node.sh" --check
```

If the command prints nothing, continue with this skill. If it prints anything, do what its output says.
Then tell the user to run `spec-init` again from a new terminal once the version of Node.js that the
SpecSheriff tools need, or a later version, is installed. Stop there, without carrying out the other
steps of this skill.

Before step 1, run the following command with the Bash tool, exactly as it is written here. The command
does the work that the plugin's hook does in every repository when a session starts. If the plugin was
installed during this session, that hook has not run in this session. The command brings the plugin's
copy of the SpecSheriff tools up to date and records the path to that copy in the user's git
configuration. It also copies the reviewer's settings from the plugin's options into that configuration.
Where the user has set all three of the plugin's options, the command also records in that configuration
that the user has been asked about the reviewer's settings. Step 3 then does not ask the user about any
of them. Otherwise, unless the user has already been asked about the reviewer's settings, step 3 asks
about each of these settings that the user's git configuration still lacks. Claude Code
inserts the path to the plugin's data directory and the values of the plugin's options into the command before you read
it. Where Claude Code has left `${user_config.<option>}` in the command in place of an option's value, the command does
not write that text to the user's git configuration. Instead, it writes the value that the user set for that option in
Claude Code's user settings file, if the user set one there.

```sh
CLAUDE_PLUGIN_DATA='${CLAUDE_PLUGIN_DATA}' CLAUDE_PLUGIN_OPTION_CLAUDEMODEL='${user_config.claudeModel}' CLAUDE_PLUGIN_OPTION_CLAUDEFALLBACKMODEL='${user_config.claudeFallbackModel}' CLAUDE_PLUGIN_OPTION_CLAUDEEFFORT='${user_config.claudeEffort}' sh "${CLAUDE_PLUGIN_ROOT}/hooks/session-start.sh" --plugin-only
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
