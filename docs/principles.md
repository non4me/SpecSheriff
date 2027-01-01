# Principles

The principles SpecSheriff rests on. Every rule of the guidelines, every tool and every proposal is
weighed against them: one that contradicts a principle is wrong, unless the principle is changed
first.

## What SpecSheriff is for

SpecSheriff offers the skills and the scripts that guarantee that work follows the paradigm of
spec-anchored development. They also make working this way as easy as it can be: whatever a principle
below requires, a script checks or a skill carries out, so that nobody has to remember it.

## The specification is the single source of truth

Only the specification determines what the system must do. The code, the tests and the documentation of the
project conform to the specification. Where they differ from it, the error lies in them, not in the specification.

## Three documents, changing at three rates

The specification of a project that uses SpecSheriff consists of three documents. The guidelines say how
the specification is kept and implemented; they hardly change over the project's life. Whatever in
the guidelines prescribes how the system is organised belongs in their extensions. A project uses
an extension only if it chooses to. The base
specification says what the system does, as rules linked to one another; it changes only when the
business logic or the system's core functionality does. The technical appendix says how the system
is built; it changes most often, since debugging a defect usually changes the appendix, and rules specific to
the implementation, such as those of a user interface, are refined there.

## The specification first, in one direction

Every change follows the same course. The specification changes first, in individual rules, each with its
permanent identifier, the sid. Then a task file is written, which says what the change is to achieve and by
which steps. A change planned in this way is a task. Each of its steps is carried out in one commit: first the
tests of the step's rules are written, and then the code that makes them pass. Never the reverse: wanting the
code to behave differently is a reason to change a rule.

## Rule, test and code bound by the sid

A rule knows the code that implements it and the tests written from it. That code and each of those tests are
bound to the rule by a SpecTag naming it by its sid. The sid also links rules to one another,
so that what a change touches is traced exactly, and the context given to a person or an agent consists of the
rules that bear on the task rather than the whole specification.

## Deterministic checks hold every participant to the contract

Checks that produce the same result for the same change hold the chain of rule, test and code together:

- hooks in the agent's harness run on each edit the agent makes, and make sure that a rule is written before
  its tests and its tests before its code;
- git hooks run on every commit and on every push. They are the last checks on each participant's machine that
  can refuse the commit or the push, whoever made the change.

One check also depends on who makes the commit. Where a commit changes the system's code and marks no step of
the task file as done, the check refuses an agent's commit. It refuses a person's commit only while the
specification's strict flag is on, and otherwise only warns the person. That flag is a setting that an owner
of the specification uses to make the project's checks stricter. A merge and a push are checked as well,
because they may carry such a commit from a machine without the git hooks. They are refused only if the flag
was on in the project as that commit left it and has not been turned off since. Otherwise, whoever merges or
pushes is only warned.

A team that needs the git hooks' checks to apply to everyone also runs them in CI.

An independent reviewer makes the judgements that are not deterministic:

- for every commit that carries out a step of a task: whether the commit does everything that the task file says is to
  be done in that step and makes no other change to the code, whether its code does only what its rules say, and
  whether tests check every part of the step's rules that the commit implements and still check what they checked
  before;
- for every commit, other than a merge commit, that adds or changes a SpecTag: whether the code that the SpecTag binds
  implements the rule that the SpecTag names, whether the test that it binds checks that rule or, where the SpecTag marks
  code as technical, whether that code is technical;
- for every commit that adds or changes a comment in the code: whether each such comment is consistent with the
  code that it describes and with the rules that this code implements;
- for a commit whose message states that a rule's implementation needs no change: whether that statement is
  true;
- for a commit in which a node of the technical appendix is approved, if the node implements a rule of the base
  specification: whether the node refines the rules of the base specification that it implements and contradicts
  no rule of the base specification;
- for every push that completes a task: whether the task is accomplished. A task is accomplished if it has
  achieved what the task file says that it is to achieve, if its steps are consistent with one another, and if
  each rule that it implements is implemented in full and has tests that check everything that the rule requires.
  The only exception is a part of a rule that the rules on tasks allow the task to leave out;
- for every request by an agent to have nodes approved on behalf of one of their owners: whether each node that the
  request names falls under one of the cases listed in the principle "Nothing unapproved is implemented".

A finding that the reviewer makes about a comment that a commit adds or changes is only a warning: the reviewer
does not refuse a commit because of such a finding.

## A rule is self-sufficient

Everything that bears on a rule is in its node and can be seen at a glance: its text and its reason, the
links it makes and the links the rest of the specification makes to it, the decisions taken on it,
the work on it that has been deferred, and comments, with an open problem marked as such.

## Nothing unapproved is implemented

Anyone may change or add a rule. A rule is implemented only after one of its owners has approved it,
having understood it and judged it legitimate. A change to a rule's wording makes the rule a draft again
until one of its owners approves the new wording.

An owner who approves a node records that approval by a means that no agent can influence: a command that the owner
runs, or a confirmation that an agent's harness asks the owner for. The independent reviewer may also approve a node
on behalf of one of its owners, at the request of an agent that this owner is working with, but only in the
following cases:

- the agent wrote or changed the node to carry out a decision that this owner made while working with an agent on
  the project, and what the agent wrote or changed in the node's wording states only what that decision settles;
- the node belongs to the technical appendix, implements an approved rule of the base specification, and was
  written or changed by the requesting agent while the agent was implementing that rule;
- the node's wording has changed since its last approval, and the changes leave the node's meaning unchanged.

The reviewer reads the owner's decision in the owner's own words, as recorded during the session by the agent's
harness or by SpecSheriff code that runs in the harness. An approval that the reviewer gives is marked as given
by the reviewer. The reviewer approves a node on an owner's behalf only
while the specification's strict flag is off. The agent that
requested such an approval reports it to the owner on whose behalf the node was approved.

The specification has one or more default owners. A domain or any section may name its own owners, and a
rule's owners are those named by the nearest section or domain above it that names owners.
