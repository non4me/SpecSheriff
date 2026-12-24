---
name: spec
description: The guidelines that say how this project's specification is kept and implemented. Load this skill before writing or changing a node of the specification, before writing or changing code or a test that a SpecTag binds, or is to bind, to a node, and before answering a question about how the project keeps and implements its specification.
---

# spec

`sheriff` here is the command of the SpecSheriff tools installed in this plugin's root:
`node "${CLAUDE_PLUGIN_ROOT}/hooks/sheriff.mjs"`.

If the path in that command begins with `$`, your harness has not filled it in. In that case, put the path
to the plugin's root in place of `$`, the braces after it and the name inside them. Do the same in every
other command of this skill, and change nothing else in the commands. Derive that path from the path of
this file, `<plugin>/skills/<skill>/SKILL.md`, in which `<plugin>` is the plugin's root.

Run `sheriff guide` and read everything it prints before you do anything else. It prints the guidelines
that the project follows:
- the SpecSheriff guidelines, which every project shares;
- the extensions of the guidelines that this project has chosen;
- this project's own guidelines.

After the guidelines, `sheriff guide` lists the nodes of the appendix of the tools. The appendix describes
how the SpecSheriff tools implement the guidelines, for example what their commands and hooks do and what
form a SpecTag takes. Before you do anything that a node in that list describes, print the node with
`sheriff show <sid>` and follow it.

Where the text of any node leaves you unsure what the node requires, print the node with
`sheriff show <sid>`, which also shows the links to it from other nodes.

To work on a node with its owners, use the skill `spec-review`. To bring a project's existing documents
into the specification, use the skill `spec-adopt`.
