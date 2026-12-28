---
name: spec-remove
description: Taking SpecSheriff out of a repository, the reverse of spec-init — its git hooks, the agent's hooks for Codex and its settings — leaving its specification as it is. Use when a project is to stop using SpecSheriff.
---

# spec-remove

`sheriff` here is the command of the SpecSheriff tools installed in this plugin's root:
`node "<plugin>/hooks/sheriff.mjs"`, `<plugin>` being the directory
of this plugin, which holds this skill as `<plugin>/skills/<skill>/SKILL.md`.

1. Run `sheriff remove` at the root of the repository and report what it prints: each hook and
   each declaration of the plugin removed, each one left as it was because it differs from what `sheriff init`
   writes, and `specs/` and `sheriff.bindings.json`, which stay because they belong to the project.
   Running it again changes nothing.
2. Offer to remove the plugin from this machine as well, with `codex plugin remove specsheriff@<marketplace>`,
   and run that command only if the user agrees. `<marketplace>` is the name of the marketplace from which the
   plugin was installed. That name is the name of the folder that holds `specsheriff/` in `plugins/cache/` of Codex's
   home, `$CODEX_HOME` or `~/.codex`. It is `specsheriff-marketplace`, unless the plugin was installed from another
   marketplace, such as OpenAI's plugin directory. The plugin is installed for the user, not only for this project,
   so uninstalling it also takes it away from every other project that uses SpecSheriff on this machine.
