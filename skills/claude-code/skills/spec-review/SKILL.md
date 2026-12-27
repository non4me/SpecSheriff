---
name: spec-review
description: How to work on the specification with its owners — drafting a node, showing it and getting it approved, one node at a time. Use whenever a node is drafted or changed, whenever a node is shown to an owner, and whenever you work with an owner who reviews a part of the specification.
---

# spec-review

A node is approved only by one of its owners or on an owner's behalf (s-67vekyup7y8smap). Load the skill
`spec` first. `sheriff` here is the command that runs the SpecSheriff tools installed in this plugin's root:
`node "${CLAUDE_PLUGIN_ROOT}/hooks/sheriff.mjs"`.

If the path in that command begins with `$`, your harness has not filled it in. In that case, put the path
to the plugin's root in place of `$`, the braces after it and the name inside them. Do the same in every
other command of this skill, and change nothing else in the commands. Derive that path from the path of
this file, `<plugin>/skills/<skill>/SKILL.md`, in which `<plugin>` is the plugin's root.

## Before a node is shown (s-5sv8d7uh259gkz2)

Before you show a node to an owner for approval, do the following, in this order:

1. Draft the node according to the guidelines' section on how a rule is written.
2. Compare the node with every rule on the same matter. Find where the node contradicts or repeats one
   of those rules, and what the node and those rules together leave uncovered.
3. Where one of the signs listed below appears in a sentence, a paragraph or the node, deal with that
   sentence, paragraph or node as the paragraph after the list directs.
4. Have the node checked by another agent, which did not write the node and is given the guidelines and
   the draft but none of your reasoning.
5. Act on each of the checking agent's findings where doing so would bring the node's wording into line
   with the guidelines.
6. Raise with an owner each doubt that the checking agent has about what the node states, as a separate
   question, together with the reason for that doubt.
7. Place the node in the narrowest section whose text covers what the node governs. Where several rules
   concern a matter that no section's text names, propose to the owners a new section for those rules.
8. Write the node to its file as a draft.

Each of the following is a sign that a sentence may state more than one thought, that a paragraph may
hold more than one main thought, or that a node may hold requirements that can be carried out separately:
- a sentence of more than 25 words;
- a semicolon;
- a remark in parentheses that adds a second thought;
- a paragraph of more than three sentences;
- a node with more than three requirements.

Rewrite the sentence, the paragraph or the node concerned, unless the sentence states one thought, the
paragraph holds one main thought with its qualifications and the reasoning it rests on, or the node holds
one requirement.

## A proposed name (s-27htacsbfafr6sy)

The principles for choosing a name are in the guidelines' rule on naming (s-9w3u3wn37wksyxd). Before you
propose a name for an entity, read every occurrence of the ordinary word for that entity in the
specification and the documentation, and count the occurrences in which the word means something other than
that entity.
Propose the name to the owners together with that count. Where the other sense appears in only a few
places, and those places are themselves loosely worded, propose instead to reword those places so that the ordinary word can
be kept as the entity's name.

This part does not apply to the name of a term in a project's specification. For such a name, follow the
next part.

## A proposed term (s-9pj7y7pbz3x5cx8)

Before you propose to define a term in a project's specification, read every occurrence, in the
specification and in the documentation, of each word or phrase used for the entity that the term would name.
Then do one of the following:
- Where the project's rules need to refer to the entity, and the entity is specific to the project
  (s-3eeu92qk9ka94db), propose a term. Give it a name that shows which entity is meant (s-jgyd9v56kkhd66e)
  and that has one or two words (s-ru4x9b95ct2nx95).
- In every other case, propose no term.

Show the owners the name of the proposed term, its definition (s-m6vd3ghvmh4qymx) and the rules that need the
term.

Do the same where you intend to rename a term. If the term is not needed, propose to remove it instead.

## How a node is shown (s-x23exz5n43avevw)

- Show one node at a time, in full: its location, its sid and the whole of the wording that an approval
  covers, with each changed passage in bold.
- After the node, write a short note on what changed and why, and name the other nodes that the change
  affects.
- When you show a node that nobody asked for, present it as your proposal and state the problem that it
  solves.
- Ask one question per message: either phrase a doubt about the node as a question, with the answer you recommend, or ask
  whether the owner approves the node.
- Show a node whose approval status is derived from the nodes under it, such as a section, only together
  with a node under it.
- Work on one part of the specification at a time. Once every node of a part is approved, read the whole
  part once more, looking for anything that is wrong only when read against the rest of the part.

## Recording an approval (s-4e6arzc3gk582z9)

Once an owner has read a node in full and agreed to the wording that the owner read, record the owner's
approval with `sheriff approve <sid>...`. Write the call to `sheriff approve` in the text of the shell command
itself, not in a script that the command runs. Name in that text every sid that the shell command passes to
`sheriff approve`. Claude Code asks the user to confirm the shell command before it runs. The user knows
what is being approved only from the text of the shell command (s-bv6sfnm7q65pwk2).

Never approve a node on an owner's behalf yourself. In the cases in which the rule on approvals on an owner's
behalf (s-t5uw8zfxzhfdg86) allows such an approval, run `sheriff request-approval` (s-tq39ewyqr8u2wnt) to
ask the independent reviewer to approve the node. Name the case that the nodes of your request fall under
by passing exactly one of these options:
- `--decision <file>`, for the nodes that you wrote or changed to carry out an owner's decision without
  showing the owner the final wording of those nodes. The file contains the owner's message that states the
  decision, quoted word for word. `sheriff request-approval` finds such a message only among those that the
  owner typed into Claude Code, Antigravity CLI, OpenCode, Pi, Gemini CLI or Qwen Code. Use this option only
  for a decision that the owner made in a session of one of these programs.
- `--implements <sid>`, for the nodes of the technical appendix that you wrote or changed while implementing
  the approved rule of the base specification that the sid names.
- `--replacement`, for the nodes whose wording changed only by a replacement that leaves their meaning
  unchanged, such as a renamed term or path.

Name in one request all the nodes that fall under the same case on the same basis, such as all the nodes
that carry out a single decision by the owner.

Show the owner a table of the nodes that the reviewer approved, with the case that each node falls under and
what its approval is based on. Where `sheriff request-approval` refuses a node that the request names, or the
reviewer refuses to approve a node, find the cause of the refusal:
- where the cause lies in the request, correct the request and request the approval again;
- where the cause is a statement in the node about something that the owner has not decided, and the node
  remains complete without that statement, remove the statement and request the approval again;
- otherwise, show the node to the owner with the reasons for the refusal.
