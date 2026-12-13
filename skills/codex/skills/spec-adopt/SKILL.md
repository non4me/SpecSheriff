---
name: spec-adopt
description: Turning a project's existing documents — a specification, requirements, design notes — into nodes of the specification, and binding its existing code and tests to the rules with SpecTags. Use when a project that already has documents or code adopts SpecSheriff.
---

# spec-adopt

The existing documents become nodes first, exactly as they are worded, and are reworded only in the
review with the owner. A document rewritten while it is brought in can lose content without anyone
noticing. Load the skill `spec` first. `sheriff` here is the command that runs the SpecSheriff tools this
plugin carries: `node "<plugin>/tools/dist/cli.js"`, `<plugin>` being the directory
of this plugin, which holds this skill as `<plugin>/skills/<skill>/SKILL.md`.

Where the repository has no `sheriff.config.json`, use the skill `spec-init` before the steps below.

## The steps

1. Ask the owner which directory of the repository holds the project's current documentation.
2. List every file in that directory, at any depth, with its first heading and the part of the
   specification where you propose to place it: the contracts section, the base specification or one of
   its domains, the technical appendix, or the project's own guidelines. Point out each file that is not
   readable as text.
3. Ask the owner which of the listed files to bring into which parts.
4. Turn each file that the owner has chosen into nodes, in the part that the owner has chosen for it. Use the specification file that the appendix of the tools names for that part
   (s-zefk589ykh37b8u), or, where it names a directory, a new file in that directory named after the file
   that is brought in. How a
   file becomes nodes is described below.
5. Run `sheriff reindex`, which gives each new node its sid and its location.
6. Wherever a node, the code, the tests or the rest of the documentation refers, by number, identifier or
   heading, to a place in a file that has been turned into nodes, replace the reference with a citation
   `§<sid>` of the node that now holds that place's content. Give each citing node a link to the cited node: `cites`, or
   the type that says how the two relate. `sheriff validate` and `sheriff citations` find the references
   that remain.
7. Once every file that the owner has chosen has been turned into nodes and
   `sheriff validate` passes, delete those files in the commit that adds the nodes.
8. Go over the nodes with the owner, using the skill `spec-review`.
9. Once the rules of a part are approved, bind to those rules the code that implements them and the tests
   written from them, guided by what `sheriff binding` reports as missing.

## How a file becomes nodes (s-qd9fprmeg8pe6n6)

- A heading that has a requirement or another heading under it becomes a section. The section's text is whatever
  the file holds under the heading before the first requirement or heading under it.
- A heading that has neither a requirement nor another heading under it becomes a rule, with that heading
  as its title and everything that the file holds under it as its text.
- Each requirement, numbered or otherwise identified, becomes a rule. The paragraphs, tables and code
  blocks that continue it become part of the rule's text.
- A reason that the file gives for a requirement, such as a paragraph headed "Rationale", becomes the rule's
  reason.
- Each definition of a word, such as an entry in a glossary, becomes a term in the contracts section.
- Every word stays as it is in the file, and nothing is dropped, merged or reordered, except that each
  definition of a word goes to the contracts section.
- Every new node is a draft.

Where the schema of the specification or `sheriff validate` refuses a node brought in from a file, change
that node only as far as the refusal requires: add a title or a link, change the title of a section, or move the
node. List each change so that it can be reviewed with the owner in step 8.

## Code and tests

Where some of the system's code, other than technical code (s-2jcmb9xe9d64t2t), implements no rule, show that code to the
owner, who decides whether a rule is missing or the code should be removed.

Once SpecTags bind all of the system's code, its tests included, tell the owner that the specification
can be approved with the skill `spec-settings`.
