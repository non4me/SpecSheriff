---
name: spec-doctor
description: Checking a repository's setup for SpecSheriff and going over its instruction files for agents with the user. Use when the user suspects that the SpecSheriff tools no longer check the repository, or when the user asks you to deal with a check of the repository's setup that the hook that runs when a session starts reports as failing.
---

# spec-doctor

`sheriff doctor` finds faults in a repository's setup and finds rules about the system in its instruction files for
agents, but changes nothing. Fixing a fault or moving a rule can need decisions that only the user can make, so with
this skill, you put those decisions to the user. `sheriff` here is the command of the SpecSheriff tools installed in this plugin's
root: `node "${CLAUDE_PLUGIN_ROOT}/hooks/sheriff.mjs"`.

If the path in that command begins with `$`, your harness has not filled it in. In that case, put the path
to the plugin's root in place of `$`, the braces after it and the name inside them. Do the same in every
other command of this skill, and change nothing else in the commands. Derive that path from the path of
this file, `<plugin>/skills/<skill>/SKILL.md`, in which `<plugin>` is the plugin's root.

Where the repository has no `sheriff.config.json`, use the skill `spec-init` instead of the steps below.

If the path to this file contains `.gemini/config/plugins/`, or `.gemini\config\plugins\` on Windows, you are
running in Antigravity. There, add the option `--agent antigravity` whenever you run `sheriff doctor` or
`sheriff init`.

## The steps

1. Run `sheriff doctor --read`. It runs the checks of the repository's setup and has the reader of instruction files
   for agents read each line of those files that has been added or changed since the snapshot of the instruction files
   was written. It prints the reader's answer as JSON to its standard output, and everything else to its standard
   error.
2. Where `sheriff doctor` says that running `sheriff init` again would fix a check that fails, run `sheriff init` once.
   Then run the checks of the repository's setup again with `sheriff doctor`. Where git's `core.hooksPath` names a
   directory other than `.githooks`, first tell the user that `sheriff init` would stop the git hooks in that
   directory from running. Run `sheriff init` only after the user agrees.
3. Tell the user about each check that still fails, and about any failure of the reader of instruction files for
   agents, as `sheriff doctor` reports them.
4. Go over the items in the reader's answer one at a time, with the user, as described below.
5. Once `sheriff doctor --read` has printed the reader's answer and every item in it has been resolved, run
   `sheriff doctor --snapshot`. Never run it earlier: an item that is not yet resolved would then never be reported
   again.

## The items in the reader's answer

Each item names an instruction file for agents, the first and the last line of the passage that the item covers, and
the item's category. Resolve each item according to its category:

- `rule`, a rule about the system: the user decides whether you move the item into the specification or leave it
  unchanged. To move it, offer the place that the reader of instruction files for agents proposed: the section or the
  domain's header whose sid the item names, or the new section that the reader proposes, with its part and its title.
  The user chooses a section, a domain's header or a new section. Write the item there word for word as the text of a
  draft rule, under a title that you give it. Run `sheriff reindex`, which gives the rule its sid. Then replace the
  item in the instruction file with a line that states the rule's title and cites the rule by its sid.
- `contradiction`, an instruction that contradicts the guidelines that the project follows: tell the user what
  following the instruction would break, as the reader of instruction files for agents reports it, and name the rule
  of the guidelines that it contradicts. The user decides whether you delete the instruction, reword it or leave it
  unchanged.
- `instruction`, an instruction to an agent that works on the project: leave it unchanged, and do not ask the user
  about it.
