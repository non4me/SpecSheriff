---
name: spec-remove
description: Taking SpecSheriff out of a repository, the reverse of spec-init — its git hooks, the plugin declared for every clone and its settings — leaving its specification as it is. Use when a project is to stop using SpecSheriff.
---

# spec-remove

`sheriff` here is the command of the SpecSheriff tools installed in this plugin's root:
`node "${CLAUDE_PLUGIN_ROOT}/hooks/sheriff.mjs"`.

If the path in that command begins with `$`, your harness has not filled it in. In that case, put the path
to the plugin's root in place of `$`, the braces after it and the name inside them. Do the same in every
other command of this skill, and change nothing else in the commands. Derive that path from the path of
this file, `<plugin>/skills/<skill>/SKILL.md`, in which `<plugin>` is the plugin's root.

1. Run `sheriff remove` at the root of the repository and report what it prints: each hook and
   each declaration of the plugin removed, each one left as it was because it differs from what `sheriff init`
   writes, and `specs/` and `sheriff.bindings.json`, which stay because they belong to the project.
   Running it again changes nothing.
2. Also offer to remove the plugin from this machine. If the user agrees, run these commands at the root of
   the repository:
   - `claude plugin uninstall <id> --scope project`, which removes the plugin from this project's scope. Claude
     Code installs it there when a session starts in this project if the plugin is installed in the user scope;
   - `claude plugin uninstall <id>`, which removes the plugin from the user scope.

   `<id>` is the id that `claude plugin list` shows for the plugin `specsheriff`. That id is
   `specsheriff@specsheriff-marketplace`, unless the plugin was installed from another marketplace, such as
   Anthropic's plugin directory. Any other project whose Claude Code settings declare the plugin keeps the plugin
   installed in its own scope, and the git hooks of such a project keep running the SpecSheriff tools.

   In Antigravity, run `agy plugin uninstall specsheriff` instead of these commands. It removes the plugin for
   every project on this machine. You are running in Antigravity if the path to this file contains
   `.gemini/config/plugins/`, or `.gemini\config\plugins\` on Windows.
