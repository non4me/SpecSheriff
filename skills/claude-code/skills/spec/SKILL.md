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

Whenever you are about to write or change the tests of a rule, do the following, in this order:
1. Write out, in the session, a list of every requirement that the rule states, including each condition,
   each exception, each case, each value and each limit. Give a word that narrows a requirement, such as
   "latest" or "only", an entry of its own on the list.
2. Add to each requirement on the list a way in which the code could break that requirement and no other.
3. Write the tests so that at least one of them fails for each listed way in which the code could break a
   requirement.
4. Go through the list again. For each requirement, name the test that fails if the code breaks it, and write
   a test for each requirement that has none. The only exception is a part of the rule that the task file
   names as left out.
5. Go through everything that is checked by the tests whose SpecTag names the rule, and find the words of the
   rule that state it. Where there are no such words, move the check to a test of the rule that states it.
   Where no rule states it, remove the check, or have a rule changed first.

Where you have another agent write or change the tests, give these steps to that agent.

To work on a node with its owners, use the skill `spec-review`. To bring a project's existing documents
into the specification, use the skill `spec-adopt`.
