# The method

SpecSheriff is a method of spec-anchored development: the specification is kept for the life of the
system, and the code is held to it, change by change. This page gives the method whole; its links
lead to each part in full.

## The problem

Coding agents write plausible code quickly. Nobody can then say which requirement a given line
serves, a decision taken a month ago is undone in passing by a refactoring nobody asked for, and
review cannot keep up with what is generated. A specification written in prose beside the code does
not help for long: nothing holds the code to it, and it decays without anyone noticing.

## The approach

The specification is a set of small rules, each a node with a permanent identifier, its sid, and with
its reason kept apart from what it requires (§s-dmdnz4cvhcjnweu, §s-9spq78kdwsxr759,
§s-dpe5kcz4eamv39g). A rule is implemented only once one of its owners has approved its wording, and a
changed wording is a draft again until one of them approves it (§s-5ah25f6gy99panq,
§s-67vekyup7y8smap, §s-utvqbypzhmgndug). At an agent's request, an independent reviewer approves a node on an
owner's behalf. It does so only where the node states nothing beyond what the owner has already decided or approved, or
where the agent wrote a node of the technical appendix while implementing an approved rule (§s-t5uw8zfxzhfdg86). The agent reports each such
approval to that owner.

Every change goes in one direction: the rule first, then its test, then the code (§s-4gk82vt7zhzp4jt,
§s-rah8b37kytb682y). Every test carries the SpecTag `@spec <sid>` of the rule it is written from, and every symbol
of the code carries the SpecTag of the rule it implements (§s-rah8b37kytb682y, §s-kgbzk2ph9e6jfb4), so that what a
change touches is traced exactly, and an agent is given the rules that bear on its task rather than
the whole specification.

Checks that give the same result for the same change hold the chain of rule, test and code together. The agent's hooks run them
on each edit that the agent makes. The git hooks run them at every commit, as the last checks on each machine
that can refuse the commit (§s-83ev4wwesbwnhnp, §s-jau82aq9juv9zzh). An independent reviewer makes the judgements that no such check can make (§s-m4h279nbaqkpa3t). It is given
only the change, the commit's message, the task file with the step that the commit carries out, and the rules that bear on the commit. It opens the
project's files itself where the SpecSheriff tools can limit it to the files that git tracks (§s-nyh9yk22ba6g77q). It judges the following:
- on every commit, other than a merge commit, that carries out a step of a task, whether the commit does everything that the step calls for and makes no
  other change to the code, and whether its code does only what its rules say;
- on every such commit, whether tests check every part of the step's rules that the commit implements, and still check
  what they checked before;
- on every commit, other than a merge commit, that adds or changes a SpecTag, whether the SpecTag is correct. A SpecTag that names a rule is correct
  if the code that it binds implements that rule, or if the test that it binds checks that rule. A SpecTag that marks code
  as technical is correct if that code is technical and the SpecTag says what the technology in use requires of the code;
- on every commit that adds or changes a comment in the code, whether the comment is consistent with
  the code and with its rules;
- on a commit whose message states that a rule's implementation needs no change, whether that is true;
- on a commit that approves a node of the technical appendix, whether the node refines the rules of the
  base specification that it implements and contradicts none of them;
- on a push that completes a task, whether the task as a whole is accomplished (§s-3bupkra3tg7wd6c). For this judgement, the
  reviewer is given the task file, with the changes that the commits of the task made to it, the messages of these commits and
  the wording of the rules that the task file and these messages name (§s-4uatwmdqxdvef94).

A finding about a comment is only a warning. Where the reviewer refuses a commit or a push, it names the rule and, where the
problem lies in a particular piece of code, the line.

The base specification names no technology; a technical appendix beside it says how the system is
built, so that the same rules can be implemented again on another stack (§s-5x737t9nee4zgaa,
§s-vj7ercem526zd6v). And a rule is written according to a doctrine whose every item comes from a way in which
requirements were found to decay without anyone noticing — a count in prose that goes stale, a general word without
its object, a rule bound to a name rather than to a property (§s-s5s83353kfzt2mf).

## The principles

Each principle is stated in full in [the principles document](principles.md):

- [What SpecSheriff is for](principles.md#what-specsheriff-is-for): whatever a principle requires, a
  script checks or a skill carries out, so that nobody has to remember it.
- [The specification is the single source of truth](principles.md#the-specification-is-the-single-source-of-truth).
- [Three documents, changing at three rates](principles.md#three-documents-changing-at-three-rates):
  the guidelines, the base specification and the technical appendix.
- [The specification first, in one direction](principles.md#the-specification-first-in-one-direction):
  the rule, then its test, then the code.
- [Rule, test and code bound by the sid](principles.md#rule-test-and-code-bound-by-the-sid).
- [Deterministic checks hold every participant to the contract](principles.md#deterministic-checks-hold-every-participant-to-the-contract):
  at each edit an agent makes, at every commit and at every push, with an independent reviewer for the
  judgements that no check can make.
- [A rule is self-sufficient](principles.md#a-rule-is-self-sufficient): everything that bears on a
  rule is in its node.
- [Nothing unapproved is implemented](principles.md#nothing-unapproved-is-implemented): a rule
  waits for approval by one of its owners or, in the cases that the principle names, for approval
  given on an owner's behalf.

## How it differs from what exists

Each part of the method exists somewhere already, some of them for decades: permanent ids, links
and tags in code and tests in the traceability tools of regulated industries; a specification
written before the code, guiding an agent, in Spec Kit, Kiro and their kin; a sign-off tied to the
hash of the text, and a deterministic gate, in SpecGate; a model judging a pull request against its
ticket in Qodo, where it advises rather than refuses. No source found holds them together.
The survey, dated and with its sources, says what each shares with
SpecSheriff and what it lacks.

## The guidelines

The method's own specification is written as nodes, the way it asks a project's to be, and the tools
hold this repository to it. The base, [`spec.json`](../specs/_guidelines/spec.json), states what is
held, what is checked, when, and what a failure costs. The appendix of the
tools, [`tools.json`](../specs/_guidelines/tools.json), says how the SpecSheriff tools carry the base
out: where the files are, the commands, the agent's hooks and git's, how each check is made,
how the code and a test carry their SpecTag, who runs the reviewer and how an approval is recorded
(§s-a4rbry4hsu34hy8). A project takes both whole, with the skills that apply them and updated with
them, and keeps beside them guidelines of its own that refine them (§s-bsya3febm6u64ab). `sheriff guide` prints the
guidelines that a project follows and lists the nodes of the appendix. With `--for` and the kinds of work that an agent is about to
do, it prints in full only the rules that this work needs (§s-sq4dnnrap93jkgw). `sheriff step` prints what a step of a task needs
from the specification (§s-e723hhg6yfj8jmb), and `sheriff show <sid>` prints one node.

`sheriff mcp` runs an MCP server, through which an agent gets the same answers. MCP is the Model Context Protocol. The agent
can print the guidelines, or a node with the nodes linked to it, and can run the checks of the specification. A harness for
which there is no SpecSheriff plugin starts the server from the npm package `specsheriff`. The server then also gives the agent
the skills described below (§s-sy7wbwzt98jp2zt).

## The skills the method needs

Some of what the principles require no check can do: writing a rule well, putting it to its owner,
bringing in what a project already has. A skill carries each out, so that an agent does it the same
way every time.

- **spec** — the guidelines as they stand, printed by the tools rather than copied, for an agent about
  to write a node, a test or code. The agent reads the rules that this work needs, and works from the rules in force, not from memory.
- **spec-review** — working on the specification with its owners, one node at a time, shown whole: an
  approval then means the owner read the whole wording.
- **spec-adopt** — bringing a project's existing documents into nodes, walked whole, the owner agreeing
  where each goes: a project rarely starts from nothing.
- **spec-init** — laying out what the checks depend on: the git hooks, the plugin declared for every
  clone so that the agent's hooks and the skills come with it, the settings and the owner. A check
  nobody installed holds nothing.
- **spec-doctor** — finding why the checks no longer run in a repository, and finding the rules about the system
  that its instruction files for agents state outside the specification: a check that has stopped running catches
  nothing, and a rule kept outside the specification is a second source of truth.

How to use them, and which to take when, is the practitioner's guide, kept with the skills.

## Where the rest is

- The skills and the tools: [`skills/`](../skills/) — the plugin for Claude Code carrying the
  skills, the SpecSheriff guidelines and the SpecSheriff tools, and the tools' plugin for pytest.
- The worked example, a saloon in a frontier town: [its repository](https://github.com/non4me/specsheriff-saloon).
- The pictures that explain the method, and the articles: [the SpecSheriff website](https://specsheriff.com/).
