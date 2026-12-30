# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this repository is

SpecSheriff is a method of spec-anchored development, and this repository is upstream of what a project installs
from it: the npm package `specsheriff`, which contains the SpecSheriff tools, and the plugins for Claude Code and for Codex CLI. Each plugin
contains the skills and the wording of the SpecSheriff guidelines, and installs the SpecSheriff tools from that npm package. The worked example, the saloon, is a repository of its own,
`non4me/specsheriff-saloon`, which this one links to. `npm install` at the root builds the tools in
`skills/tools/`, links `sheriff`, lays out the npm package in `skills/tools/npm/package/` and packs its tarball into `skills/tools/npm/tarball/`.
It then writes into both plugins the wording of the guidelines and the files that name the npm package and the tarball's checksum, and copies the skills and
hook scripts of the plugin for Claude Code into `skills/codex/`. On `main`, git ignores all these files, and only the `release` branch
contains the tarball and the files written into the plugins. `npm test` builds
the tools again and runs their unit and end-to-end tests and those of `skills/pytest-specsheriff/`
(Python 3.10 or later with pytest). This repository is checked by its own tools. Only one thing tells them that it is the
repository where the SpecSheriff guidelines are written: the environment variable `SPECSHERIFF_GUIDELINES_REPO`, whose value is
the path to this repository's root (§s-zefk589ykh37b8u). Because the tools treat this repository as the one where the SpecSheriff guidelines are written, the nodes of the
SpecSheriff guidelines are approved by the
owners named in `specs/_guidelines/project.json`. Each node's approval is recorded in the node itself (§s-v4qus7raqnwzneb). `.githooks/`, `.claude/settings.json`
and the block of instructions at the end of this file contain what `sheriff init` writes, as in any project. A test fails if any of them
differs from what `sheriff init` writes. `internal/release.md`
describes how a release is made and which release of the plugin this repository runs: the latest, as in any other project. A
change to `skills/tools/src/` is checked by `npm test`, and again by the checks that are run before a release is published.
The change reaches the agent's hooks and the git hooks in this repository only after the release that contains it has been
published. Never report that a check has run when it has not.

The principles the method rests on, as the owner states them, are below. Weigh every decision and
proposal against them first; one that contradicts a principle is raised with the owner, never carried
out quietly.

@docs/principles.md

Decisions are never kept in a document of their own: a decision on a rule goes into that rule's
`meta.decisions`, and any other decision only into the commit message.

`specs/_guidelines/` holds the SpecSheriff guidelines — the method's own specification, normative for
all work in this repository:

- `spec.json` — the base: what is held, what is checked, when, and what a failure costs.
- `tools.json` — the appendix of the tools: how the SpecSheriff tools carry out the base — file
  layout, commands, hooks, the table showing how each check is made, the syntax of the SpecTag, the reviewer's
  runner, how an approval is recorded. It is the specification the tools are built from.

What a project installs (tools, skills, guidelines, example) is licensed under Apache 2.0, and `docs/` under
CC BY 4.0. The promotional material is kept in the private repository `non4me/specsheriff-site-content`: the mark,
the pictures, the style guide, the articles and the brief for the SpecSheriff website. None of it is kept here, except
`.github/coin-dark.svg`, the image of the mark that `README.md` shows. The mark is a sheriff's badge. No open licence
covers it.

## The node files

A file is `{schemaVersion, scope, section, nodes}`, its nodes nested in a tree through `children`; its structure
is defined in `specs/_schema/` (§s-eferktypcj7njt5). A node holds:

- `sid` — permanent, `s-` plus 15 characters from `23456789abcdefghjkmnpqrstuvwxyz`; the only way to
  cite a node, anywhere. A node written without a sid is given one by `sheriff reindex`.
- `location` — the node's path in the specification, computed from its position in the tree. Nothing cites it, and
  nobody writes it: `sheriff reindex` does.
- `kind` (`section`, which holds rules and states no requirement of its own; `TextRule`; `term`; or `header`,
  a domain's header), `title`, `status` (`"draft"` or `"approved"`; the status of a section or a header is derived from
  the nodes under it), `text` (what must hold), `reason` (why, kept apart from the requirement), `list`
  (`of`, `members`, and `jsonSchema` or `valueList`, which say where the list is declared), `owners` on a section or a header, `refs`, and `meta`, which holds `decisions` (`date`, `problem`, `ruling`, `type`), `todos`, `comments`,
  `readBefore`, `code` and `tests`. On a rule of the guidelines, `readBefore` lists the kinds of work that need the rule
  (§s-zxdnncgwhhvp5ys). `code` and `tests` list the code and the tests bound to the node and must agree with the SpecTags on
  the code and on the tests (§s-rwqzepmrt77rv35).
- `refs` — typed outgoing links `{type, to}`, written by hand, and incoming ones `{type, from}`,
  built by `sheriff reindex`. The types and their meanings are given in §s-sn6au3vcr9uy5pm.

A file is formatted exactly as `JSON.stringify(data, null, 2) + "\n"` writes it, with LF line endings and the existing key order;
`sheriff reindex` rewrites a file into that format.

## Editing the specification

The SpecSheriff tools check every edit. The agent's hooks, which the plugin declares, run `sheriff hook before-edit` before an
edit made with the file-editing tools, and `sheriff hook before-command` before a shell command. After an edit that changes a file, they run `sheriff reindex`, `types`,
`validate`, `binding` and `citations`, and also `markdown` and `map` where the project has chosen the Views
extension, and report to the agent the problems that these commands find. The git hooks in `.githooks/`, which the plugin enables when
a session starts, check what is staged and the commit message. They also send the commit to the independent reviewer when it contains something for the reviewer to judge. `npx sheriff validate`, `binding`, `citations` and `show <sid>` can be run by hand, and
`npm test` runs the tools' tests.

- **Status.** Any change to a node's wording — title, text, reason, or the fields its kind adds,
  such as `list` — requires its status to be set to `draft`: `sheriff hook before-edit` refuses an edit that leaves the node
  approved. Changing a node's links, metadata or owners, or moving the node, leaves its status as it is
  (§s-5ah25f6gy99panq). Nobody approves a section or a domain's header: `sheriff reindex` derives their
  status from the nodes under them (§s-9kfdycuq34beqvs). A node is approved with `npx sheriff approve <sid>`
  (git supplies the approver's identity), and only after an owner has read it and agreed to it, never on your
  own judgement. You never approve a node on an owner's behalf yourself. In the cases that §s-t5uw8zfxzhfdg86
  lists, you run `npx sheriff request-approval` to ask the independent reviewer to approve the node, and you
  report, on a line of its own, each approval that the reviewer gives. The cases are:
  - you wrote or changed the node to carry out a decision that an owner made while working with you, and its
    wording states only what that decision settles (`--decision <file>`, the file holding the owner's message);
  - it is a node of the technical appendix that you wrote or changed while implementing an approved rule of the
    base specification, and it has an `implements` link to that rule (`--implements <sid>`);
  - the only change to its wording since its last approval is a replacement that leaves the meaning unchanged,
    such as a renamed term or path (`--replacement`).
- **Citations.** A node cites another node by writing `§<sid>`, in any field but its links and children. For every
  citation, the citing node must have an outgoing `cites` link to the cited node, unless another link type says how
  the two nodes relate (§s-cxtt6jvhqcey2k9). A node may have a `cites` link only to a node it cites (§s-sn6au3vcr9uy5pm). The
  matching incoming link in the cited node is built by `sheriff reindex` (§s-bpdqd9v72wg7vsz).
- **Decisions** are recorded in the `meta.decisions` field of the rule they concern, never in a separate document
  (§s-x4zcbk5ekebd9ua), and are restated with no trace of the private project the method was
  extracted from: nothing in this repository names that project or relies on it.
- **Removal.** A node that has ever been approved is moved, when it is removed, to the archive
  `specs/_archive/<name>.json`, with its `archived` field holding the date, the reason and the sid of the node
  that replaces it; a section, a domain's header and a node that was never approved are deleted
  (§s-f2b5zvc565s242f).
- **Where a rule goes.** How the SpecSheriff tools carry out a rule belongs in the appendix of the tools,
  each of whose rules implements a node of the base. The ban on naming a technology applies to a
  project's base specification and not to the guidelines (§s-a4rbry4hsu34hy8). Examples in the
  SpecSheriff guidelines name what any system has — a user, an operator, a record, a request — never
  anything from the saloon, the worked example.
- **How a rule is written** is the last section of `spec.json` — one language (English), a named
  subject, a reason that says why the rule exists, no count in prose, no phrase or sentence in capitals, a general word carrying its object. Read it before writing any node.

## Working with the owner

- The owner reviews nodes in groups, one page per group, and agrees to each group in one answer. Each node
  is shown in full, never in fragments. The owner's approval is the only thing that makes a node approved.
- A node changed only to carry out what the owner has already approved in another node is not shown to the owner again:
  the owner's agreement to that other node covers it. Run `npx sheriff request-approval --decision <file>` to ask the
  independent reviewer to approve the changed node. The file holds the message in which the owner agreed to
  that other node. Report the
  reviewer's approval in one line, naming the node that the owner agreed to.
- Files outside `specs/` — the docs, this file and the code — cite a node by its sid, never by its
  location; the tools reject a location cited outside the specification.
- Commit messages follow the pattern of the earlier commit messages: the part of the repository first, then what changed, in plain sentences
  ("SpecSheriff guidelines: …").

## When code is written

The tools are written in TypeScript for Node and parse code with tree-sitter. Their source is kept in
`skills/tools/` (the npm package providing `sheriff`) and `skills/pytest-specsheriff/` (the
plugin for pytest). In the worked example and any project adopting the SpecSheriff guidelines, every
symbol in the system's code carries the SpecTag `@spec <sid>` (or `@spec none <reason>`) in the
comment directly above it. There, a test carries the SpecTag of the node it is written from, at the start of its
name or in its pytest mark, and is written before the code it tests. There, a commit
that changes code names every approved node that its changed symbols implement. The exact syntax is in
`tools.json`. The repository's configuration, its own tools and their tests are not the system's code
and carry no SpecTags, because of where they are kept (§s-hheus6f395ynqvc). In this repository, though, the tools' own tests are not exempt from carrying SpecTags, by the owner's
choice (2026-10-28): each carries the SpecTag of the node it is written from, in `spec.json` or `tools.json`, and is
written before the code it tests, so that this repository follows the method it offers.

<!-- specsheriff:begin, rewritten by sheriff init -->
This project keeps its specification in `specs/`.
The specification is the single source of truth about the system, so a rule about the system is written there, never in this file.
Before writing or changing code, a test or a node of the specification, load the skill `spec` of the SpecSheriff plugin.
<!-- specsheriff:end -->
