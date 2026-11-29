---
name: spec
description: The guidelines this project's specification is kept and implemented by. Load it before writing or changing a node under specs/, a test, or code bound to the specification, and before answering how the specification works here.
---

# spec

`sheriff` here is the command of the SpecSheriff tools this plugin carries:
`node "<plugin>/tools/dist/cli.js"`, `<plugin>` being the directory
of this plugin, which holds this skill as `<plugin>/skills/<skill>/SKILL.md`.

Run `sheriff guide` and read everything it prints before you do anything else. It prints the guidelines
as they are now:
- the SpecSheriff guidelines, which every project shares;
- the extensions of the guidelines that this project has chosen;
- this project's own guidelines.

First, `sheriff guide` prints how many nodes the guidelines and each other part of the project's
specification contain, counted when the command runs. Then it prints each node of the guidelines listed
above with its wording and its outgoing links. Follow
these guidelines.

After the guidelines, `sheriff guide` lists the nodes of the appendix of the tools. The appendix describes
how the SpecSheriff tools implement the guidelines. For example, it describes what their commands and hooks
do and what form a SpecTag takes. Before you do anything that a node in that list describes, print the node with
`sheriff show <sid>` and follow it too.

This skill holds nothing of the guidelines itself, so that it can never say less than they do, or
something else.

Where a rule's text leaves you unsure what it requires, `sheriff show <sid>` prints it with every
link it makes and receives. To work with the specification's owners on a node, use the skill
`spec-review`; to bring the project's existing documents into the specification, `spec-adopt`.
