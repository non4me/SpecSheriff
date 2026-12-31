---
name: spec
description: The guidelines that say how this project's specification is kept and implemented. Load this skill before writing or changing a node of the specification, before writing or changing code or a test that a SpecTag binds, or is to bind, to a node, before changing how the project uses SpecSheriff, such as which extensions of the guidelines it has chosen, and before answering a question about how the project keeps and implements its specification.
---

# spec

`sheriff` here is the command of the SpecSheriff tools installed in this plugin's root:
`node "${CLAUDE_PLUGIN_ROOT}/hooks/sheriff.mjs"`.

If the path in that command begins with `$`, your harness has not filled it in. In that case, put the path
to the plugin's root in place of `$`, the braces after it and the name inside them. Do the same in every
other command of this skill, and change nothing else in the commands. Derive that path from the path of
this file, `<plugin>/skills/<skill>/SKILL.md`, in which `<plugin>` is the plugin's root.

Before you first do a kind of work in a session, do the following, in this order:
1. Run `sheriff guide --for <kind>[,<kind>...]` once, with all the kinds of work that you are about to do, and
   read everything it prints. It prints in full the rules of the guidelines that this work needs, and the titles
   of the other rules.
2. From the printed titles, choose every other node that bears on the work at hand. Print these nodes with
   `sheriff guide <sid>...`, and read them.

Do both again after your context has been compacted.

The kinds of work are:
- `planning`: planning a change to the system's code and writing its task file;
- `nodes`: writing or changing a node of the specification;
- `tests`: writing or changing a test;
- `code`: writing or changing any other code of the system;
- `commit`: making a commit;
- `approval`: having a node approved, or withdrawing a node's approval;
- `settings`: in a repository that is already set up for SpecSheriff, changing how the project uses SpecSheriff,
  such as which extensions of the guidelines it has chosen or which checks of its own it runs.

To answer a question about how the project keeps and implements its specification, run `sheriff guide --for` with
the kinds of work that the question concerns. Where the question concerns none of them, run `sheriff guide` without
arguments, which prints all the guidelines that the project follows, and read what bears on the question.

The printed titles include those of nodes of the appendix of the tools. The appendix describes how the
SpecSheriff tools implement the guidelines, for example what their commands and hooks do and what form a SpecTag
takes. Before you do anything that a node of the appendix describes, print the node with `sheriff guide <sid>`
and follow it.

Where the text of any node leaves you unsure what the node requires, print the node with
`sheriff show <sid>`, which also shows the links to it from other nodes.

Whenever you are about to change the system's code in a way that requires a task file under the guidelines, do
the following, in this order:
1. Look for a task file, `sheriff.task.md`, at the root of the repository. If it belongs to the task at hand, go
   on to item 6 and start with the first step that is not marked as done. If it belongs to another task, ask the user
   whether to finish that task first or to abandon it and delete its task file in a commit of its own.
2. If there is no task file, write one, before you write any test or code. The node s-x29efvyv77tv3qc describes
   its form. Where the change is one more step of a task whose task file has been deleted, bring that file back
   from the repository's history instead, and add the step to it.
3. Compare the steps with each requirement of each rule that the task implements, and add to a step each
   requirement that no step implements. Where the task is not to implement a requirement, do one of the following:
   - propose to an owner of the rule that the rule be divided, so that the task implements in full the rule that
     contains what the task needs;
   - where the rule's contents belong together in one node, and the requirement depends on something that the
     system does not have yet and that the rule itself does not ask for, add a todo to the rule, and name in the
     task file the part that the task leaves out.
4. Check each boundary between two steps. Each step is one thing that the system does or knows, which can be
   understood, tested and reviewed on its own. All of its tests and all of its code can be written without
   anything that a later step adds, and no later step completes or rewrites it. Move each boundary that breaks
   any of these conditions. The size of a step, the number of its rules and the files that its code is in never
   decide where a boundary lies. A change that only prepares the code for a later step is a step of its own.
5. For each step, run `sheriff step <number>`, decide which nodes the step takes into account, and name them on the
   step's line `Takes into account:`. Write `Takes into account: none` only once you have made this decision, even
   though `sheriff binding` refuses the task file until then.
6. Carry out the steps one at a time. For each step, first run `sheriff step` and read everything it prints. Where
   another node in the list of linked nodes bears on the step, read that node too and name it in the task file. Run
   the command again if your context is compacted before the step is done. Then write the tests and then the code,
   mark the step as done in the task file, and make the commit. While the specification is approved, that commit also
   contains the approval of each rule that this step is the first to implement.
7. Once every step is marked as done, delete the task file in a commit of its own.

Whenever you are about to write or change the tests of a rule, do the following, in this order:
1. Write out, in the session, a list of every requirement that the rule states, including each condition,
   each exception, each case, each value and each limit. Give a word that narrows a requirement, such as
   "latest" or "only", an entry of its own on the list.
2. Add to each requirement on the list a way in which the code could break that requirement and no other.
3. Write the tests so that at least one of them fails for each listed way in which the code could break a
   requirement.
4. Go through the list again. For each requirement, name the test that fails if the code breaks it, and write
   a test for each requirement that has none. The only exceptions are a part of the rule that a later step
   of the same task is to implement and a part that the task file names as left out.
5. Go through everything that is checked by the tests whose SpecTag names the rule, and find the words of the
   rule that state it. Where there are no such words, move the check to a test of the rule that states it.
   Where no rule states it, remove the check, or have a rule changed first.

Where you have another agent write or change the tests, give these steps to that agent.

To work on a node with its owners, use the skill `spec-review`. To bring a project's existing documents
into the specification, use the skill `spec-adopt`.
