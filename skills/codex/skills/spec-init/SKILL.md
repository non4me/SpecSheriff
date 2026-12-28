---
name: spec-init
description: Setting a repository up for SpecSheriff — its git hooks, the agent's hooks for Codex, its settings and its own guidelines naming the owner. Use when a project takes up the method, before anything is written into its specification.
---

# spec-init

`sheriff` here is the command of the SpecSheriff tools installed in this plugin's root:
`node "<plugin>/hooks/sheriff.mjs"`, `<plugin>` being the directory
of this plugin, which holds this skill as `<plugin>/skills/<skill>/SKILL.md`.

First, run the following command with the Bash tool, exactly as it is written here. The command compares
the version of Node.js on the `PATH` with the version that the SpecSheriff tools need. The plugin's hook
makes the same comparison when a session starts. If your shell finds no `sh`, which is common on Windows,
run `check-node.sh` with the `bin/sh.exe` that is in the folder where Git is installed. If you have no
Bash tool, run each command of this skill with the shell tool that you have.

```sh
sh "<plugin>/hooks/check-node.sh"
```

If the command prints nothing, continue with this skill. If it prints anything, do what its output says.
Then tell the user to run `spec-init` again from a new terminal once the version of Node.js that the
SpecSheriff tools need, or a later version, is installed. Stop there, without carrying out the other
steps of this skill.

Then run the following command with the Bash tool, exactly as it is written here. The command installs
the SpecSheriff tools into the plugin's root, if the root lacks them. The plugin's hook does the same when a
session starts. The command prints nothing once the SpecSheriff tools are installed.

```sh
node "<plugin>/hooks/packages.mjs" "<plugin>"
```

If the command prints anything, tell the user what it printed: that npm is missing, or the error that
npm reported. Then tell the user to run `spec-init` again once the problem is fixed. Stop there, without
carrying out the other steps of this skill.

1. Ask the user whether to run `sheriff init`. The question names the following:
   - the git hooks that `sheriff init` writes into `.githooks` and turns on;
   - each git hook of the repository that would then stop running. Those hooks are the files in the folder
     whose path `git rev-parse --git-path hooks` prints, except git's samples, whose names end in `.sample`.
     Where that folder is `.githooks`, no git hook would stop running;
   - the other files that `sheriff init` writes or changes: `sheriff.config.json` and
     `specs/_guidelines/project.json` where they are missing, and the instruction file for agents, such as
     `CLAUDE.md` or `AGENTS.md`, into which it writes SpecSheriff's block of instructions;
   - what your harness then installs, updates or runs, such as the plugin that `sheriff init` declares or the
     agent's hooks that it writes for your harness.

   Where you run `sheriff init` without the option `--agent`, it sets the project up for Claude Code. The
   question then also says the following:
   - `sheriff init` declares the marketplace `specsheriff-marketplace` and the plugin for Claude Code in
     `.claude/settings.json`;
   - Claude Code updates the plugin automatically on each machine where a user has installed it.

   Run `sheriff init --agent codex` at the root of the repository only after the user has agreed in reply to this question,
   even if your harness also shows a permission prompt for the command. The user's request to set the
   repository up is not that agreement. If the user does not agree, stop there, without carrying out the other
   steps of this skill.

   Report what `sheriff init` prints: each file written, each one replaced because an earlier release of
   SpecSheriff wrote it, each file left as it was because it differs from what `sheriff init` would write, and
   what is left to do. Running `sheriff init` again changes nothing.
2. Ask the owner for each of the following that `sheriff.config.json` lacks, and write each answer
   there: the glob patterns that match the files holding the system's code, under the key `code`, and
   the files holding its tests, under the key `tests`, such as `src/**/*.ts` and `test/**/*.test.ts`;
   and the command that runs the tests, under the key `testCommand`. A pattern that is only a folder's
   name matches none of the files inside that folder.
3. The independent reviewer runs on each commit in which it has something to judge, at the user's
   expense, with the settings that the user's git configuration holds for its runner. The runner is the
   agent's CLI that `sheriff review` starts for each review: `claude` is the Claude Code CLI, `codex` is the
   Codex CLI, `agy` is Antigravity CLI, `gemini` is Gemini CLI and `qwen` is Qwen Code.

   The runner is the one that `review.runner` in `sheriff.config.json` names. If the file names none, the
   runner is the first of `codex`, `claude`, `agy`, `gemini` and `qwen` whose CLI is installed on this
   machine, or `codex` if none of these CLIs is. Each runner has these settings:
   - `claude`: `specsheriff.review.claudeModel` (default `opus`), `specsheriff.review.claudeFallbackModel`
     (default `sonnet`) and `specsheriff.review.claudeEffort` (default `high`);
   - `codex`: `specsheriff.review.codexModel` (empty by default, which means the model that Codex
     chooses for the signed-in account) and `specsheriff.review.codexEffort` (default `high`);
   - `agy`: `specsheriff.review.agyModel` (empty by default, which means the model that Antigravity
     CLI chooses) and `specsheriff.review.agyEffort` (default `high`);
   - `gemini`: `specsheriff.review.geminiModel` (default `pro`, Gemini CLI's name for the most capable model that
     it offers) and `specsheriff.review.geminiEffort` (empty by default, which means the reasoning effort that
     Gemini CLI chooses);
   - `qwen`: `specsheriff.review.qwenModel` and `specsheriff.review.qwenEffort` (both empty by default, which
     means the model and the reasoning effort that the user has chosen in Qwen Code).

   A flag for each runner records that the user has been asked about its settings:
   `specsheriff.review.<runner>Asked`, in which `<runner>` is the runner's name, such as
   `specsheriff.review.claudeAsked`.

   Read each of that runner's settings and its flag with `git config --get`. If a setting is missing and the
   flag is not `true`, show the user the default of each missing setting and ask them to confirm it or name
   another. Write each value they give, including a default that they confirm, with
   `git config --global specsheriff.review.<setting> <value>`, and write nothing they have not given. If the
   user confirms an empty default, write it as an empty string, `""`. Then set the flag to `true` with
   `git config --global`. Until a setting is written, each review uses its default and says so.

To bring the project's existing documents into the specification, use the skill `spec-adopt`. To
approve the specification, or to change its other settings that only an owner changes, use the
skill `spec-settings`.
