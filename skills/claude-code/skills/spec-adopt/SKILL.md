---
name: spec-adopt
description: Turning a project's existing documents — a specification, requirements, design notes — into nodes of the specification, and binding its existing code and tests to the rules with SpecTags. Use when a project that already has documents or code adopts SpecSheriff.
---

# spec-adopt

The existing documents become nodes first, exactly as they are worded, and are reworded only in the
review with the owner. A document rewritten while it is being brought in can lose content without anyone
noticing. Agents follow the instruction files for agents in every session, so those files are kept.
`sheriff` here is the command that runs the SpecSheriff tools installed in this
plugin's root: `node "${CLAUDE_PLUGIN_ROOT}/hooks/sheriff.mjs"`.

If the path in that command begins with `$`, your harness has not filled it in. In that case, put the path
to the plugin's root in place of `$`, the braces after it and the name inside them. Do the same in every
other command of this skill, and change nothing else in the commands. Derive that path from the path of
this file, `<plugin>/skills/<skill>/SKILL.md`, in which `<plugin>` is the plugin's root.

Before the steps below, load the skill `spec`. Where the repository has no `sheriff.config.json`, use the skill
`spec-init` before you load `spec`.

## The steps

1. Ask the owner which directory of the repository holds the project's current documentation.
2. Ask the owner whether agents read any other file as instructions, besides the instruction files for agents
   that the appendix of the tools lists (s-z9f8jwrp7w9vp4z). Add a glob pattern for each such file under the
   key `instructionFiles` in `sheriff.config.json`.
3. List every file in that directory, at any depth, with its first heading and the part of the
   specification where you propose to place it: the contracts section, the base specification or one of
   its domains, the technical appendix, or the project's own guidelines. Point out each file that is not
   readable as text. Instead of proposing a part for an instruction file for agents, mark the file as an
   instruction file for agents.
4. Ask the owner which of the listed files to bring in, other than the instruction files for agents, and
   into which parts.
5. Turn each file that the owner has chosen into nodes, in the part that the owner has chosen for it. Use the specification file that the appendix of the tools names for that part
   (s-zefk589ykh37b8u). Where the appendix names a directory for that part, create a new file in that
   directory, named after the file that is brought in. How a file becomes nodes is described below.
6. Run `sheriff reindex`, which gives each new node its sid and its location.
7. Wherever a node, the code, the tests or the rest of the documentation refers, by number, identifier or
   heading, to a place in a file that has been turned into nodes, replace the reference with a citation
   `§<sid>` of the node that now holds that place's content. Give each citing node a link to the cited node: `cites`, or
   the type that says how the two relate. `sheriff validate` and `sheriff citations` find the references
   that remain.
8. Once every file that the owner has chosen has been turned into nodes and
   `sheriff validate` passes, delete those files in the commit that adds the nodes.
9. Use the skill `spec-doctor`. With this skill, the owner decides what to do with each rule about the system in
   the instruction files for agents, and with each instruction in those files that contradicts the guidelines.
10. Go over the nodes with the owner, using the skill `spec-review`, and propose to do the following:
    - remove each term that no rule needs or that only repeats the ordinary meaning of a word
      (s-3eeu92qk9ka94db);
    - rename every remaining term whose name is an ordinary word (s-jgyd9v56kkhd66e);
    - cite, in each definition of a term, the other terms that the definition mentions (s-m6vd3ghvmh4qymx),
      and reword the definitions whose citations would then form a circle (s-nr9zss5n8eggdwz).
11. Once the rules of a part are approved, bind to those rules the code that implements them and the tests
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
that node only as far as the refusal requires, in one or more of these ways:
- add a title or a link;
- change the title of a section;
- shorten the name of a term (s-ru4x9b95ct2nx95);
- replace a citation that closes a circle of definitions (s-nr9zss5n8eggdwz) with the name of the cited term,
  and remove the matching `cites` link;
- move the node.

List each change so that it can be reviewed with the owner in step 10.

## Code and tests

Where some of the system's code, other than technical code (s-2jcmb9xe9d64t2t), implements no rule, show that code to the
owner, who decides whether a rule is missing or the code should be removed.

Once SpecTags bind all of the system's code, its tests included, tell the owner that the specification
can be approved with the skill `spec-settings`.
