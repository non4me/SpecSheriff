---
name: spec-adopt
description: Bringing a project's existing documents — a specification, requirements, design notes — into the specification's nodes, and its code and tests under the checks. Use when a project takes up this method with documents or code it already has.
---

# spec-adopt

The existing documents become nodes first, exactly as they read; only then are they gone over with
the owner. Rewriting while importing loses what nobody notices was lost. Load the skill `spec` first.

## Before you start

The skill `spec-init` has set the repository up: the git hooks, the agent's hooks for
Codex, `sheriff.config.json` naming where the system's code and its tests live, and
`specs/_guidelines/project.json` naming the owner. `sheriff` here is the command of the SpecSheriff
tools this plugin carries: `node "<plugin>/tools/dist/cli.js"`, `<plugin>` being the directory
of this plugin, which holds this skill as `<plugin>/skills/<skill>/SKILL.md`.

## 1. Ask where the documentation is

Ask the owner for the directory that holds the project's current documentation. Walk it
recursively and list every document in it — markdown and text — with its first heading, and the part
of the specification you would bring each into: a domain, contracts, the technical appendix, or
the project's own guidelines, the directories it stands in suggesting which. Put the list to the
owner; they may leave a document out or move it to another part. Then import what they agreed, as
step 2 says. Once every document is in the nodes and `sheriff validate` passes, the originals are
deleted in the same commit: kept beside the nodes, they would be a second version of the rules.

## 2. Import verbatim

Read each document the owner agreed, whole. Then write it into nodes, one part of the specification per file as the
appendix of the tools lays them out — a domain under `specs/<domain>/` opening with its header,
what the domains share under `specs/contracts/`:

- a heading becomes a section, its preamble the section's text;
- a numbered requirement becomes a rule, its continuation paragraphs, tables and code blocks part
  of its text; a reason the document gives for it becomes its `reason`;
- every word stays as the document has it, and nothing is dropped, merged or reordered;
- every status is `""`, and no node gets a sid or a location by hand.

Run `sheriff reindex`: it gives every node its sid and its location.

## 3. Move every citation onto a sid

Wherever a document cited another place by its number or its heading, cite the node by its sid,
`§<sid>`, and give the node the link: `cites`, or the type that says how the two bear on each other.
Do the same in the code, the tests and the other documents. `sheriff validate` and
`sheriff citations` find what is left.

## 4. Go over it with the owner

By the skill `spec-review`, one node at a time, one part at a time. This is where the wording is
brought to the guidelines' section on how a rule is written, a rule too broad is split, a rule that
states the obvious goes — each change shown, each node approved by one of its owners.

## 5. Bind the code and the tests

Once a part's rules are approved, `sheriff binding` shows what its code and tests lack: a SpecTag
on every symbol, naming the node it implements or saying it implements none and why; the SpecTag of
the node each test is written from, opening its name or in its mark; the lists of code and tests in the nodes' metadata. Code that implements no rule at all is
a question for the owner — a rule is missing, or the code should go — never a SpecTag chosen because
it is near.

Once every symbol in the system's code and every test carries a SpecTag, the specification is ready
to be approved. One of its owners approves it with the skill `spec-settings`, which runs
`sheriff settings status approved`. While the specification is a draft, no commit is refused because
a symbol or a test that it does not change carries no SpecTag.
