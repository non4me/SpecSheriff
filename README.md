<p align="center">
  <img src=".github/coin-dark.svg" alt="SpecSheriff — no code without a rule" width="220">
</p>

# SpecSheriff

**No code without a rule**

SpecSheriff is a method of spec-anchored development, together with the skills and the tools that make
coding agents follow it. Each project maintains its specification for the life of its system. Code is written only to implement related rules,
each approved by one of its owners. Every edit an agent makes and every commit are checked against those rules.

## The problem it solves

Coding agents write plausible code quickly. Nobody can then say which requirement a given line
serves, a decision taken a month ago is undone in passing by a refactoring nobody asked for, and
review cannot keep up with what is generated. A specification written in prose beside the code does
not help for long: nothing holds the code to it, and it decays without anyone noticing.

SpecSheriff holds the code to the specification, change by change. Every rule has a permanent identifier, its sid.
Every test and every piece of code bears the sid of the rule it is written from. Through these sids, what a change
touches is traced exactly. Hooks check each edit an agent makes and every commit.
An independent reviewer refuses a commit that does not carry out its step of a task correctly, for example because its code
does something that the rules it implements do not state.
On a push that completes a task, the reviewer also judges whether the task as a whole is accomplished.

## The principles

- [The specification is the single source of truth](docs/principles.md#the-specification-is-the-single-source-of-truth).
- [Three main documents, each changing at its own rate](docs/principles.md#three-documents-changing-at-three-rates):
  - The guidelines are instructions for the agent. They describe the SpecSheriff method and change only occasionally, when
    updates to SpecSheriff are released.
  - The base specification is the central document of any project. It states what the system must do.
  - The technical appendix accompanies the base specification. It states how to build what the base specification
    requires. It also gives the necessary technical details, such as the technology stack.
- [Implementation in one direction](docs/principles.md#the-specification-first-in-one-direction): rule → test → code.
- [Deterministic checks hold every participant to the method](docs/principles.md#deterministic-checks-hold-every-participant-to-the-contract):
  - at each edit an agent makes;
  - at every commit;
  - an independent reviewer makes the judgements that no deterministic check can make.
- [A rule is self-sufficient](docs/principles.md#a-rule-is-self-sufficient): everything that bears on a
  rule is in its node.
- Rules are linked to one another and to the code: the method uses links of various types between rules, tests and
  code. In effect, these links form a graph within the specification. The graph shows the agent exactly what
  context bears on each task.
- [Nothing unapproved is implemented](docs/principles.md#nothing-unapproved-is-implemented): a rule is implemented
  only after it has been approved. The approval confirms that one of the rule's owners agrees with its text and its
  reason.

The details of the method are on [the SpecSheriff website](https://specsheriff.com/).

## Using it

```sh
claude plugin marketplace add non4me/SpecSheriff#release
claude plugin install specsheriff@specsheriff-marketplace
```

Then ask the agent, in your repository, to set it up for SpecSheriff. [The
guide](skills/claude-code/README.md) says when to take each skill, what it asks, what it changes, and
what each refusal of the checks means.

These commands install the plugin for Claude Code. GitHub Copilot, Cursor, Grok Build and Antigravity run the same
plugin. The plugin's guide says [how Cursor, Grok Build and Antigravity get it](skills/claude-code/README.md#in-cursor-grok-build-and-antigravity).
Codex CLI has [a plugin of its own](skills/codex/README.md).

OpenCode and Pi get their plugin from the npm package [`specsheriff`](https://www.npmjs.com/package/specsheriff). To set your
repository up, run this command at its root. For Pi, write `pi` in place of `opencode`:

```sh
npx -y specsheriff@latest init --agent opencode
```

[The package's guide](skills/tools/npm/README.md#in-opencode-and-pi) says what the command writes, what the plugin does, and how Kilo Code
can use the same plugin.

Gemini CLI and Qwen Code get SpecSheriff from the same npm package. Run the same command with `gemini` or `qwen` in place of `opencode`. The package's guide
says [what the command writes for them and how to allow the hooks to run](skills/tools/npm/README.md#in-gemini-cli-and-qwen-code).

For any other coding agent that supports the Model Context Protocol (MCP), the same npm package contains an MCP server that gives the
agent SpecSheriff's skills and tools. [The package's guide](skills/tools/npm/README.md#starting-the-mcp-server) says how to start the server.
In such an agent, nothing checks an edit before the edit is made, but the git hooks still check every commit.

### Returning to an older version

Every release has a tag `v<version>`. A release that Anthropic's plugin directory has checked and published also has the tag
`directory-v<version>`. To install the plugin for Claude Code from a tag, such as `directory-v1.13.0`, run these commands:

```sh
claude plugin marketplace remove specsheriff-marketplace
claude plugin marketplace add non4me/SpecSheriff#directory-v1.13.0
claude plugin install specsheriff@specsheriff-marketplace
```

The first command also uninstalls the plugin and deletes the options that you set for it. After the last command, the plugin
stays at the version that the tag names. To receive new releases again, run the same commands with `release` in place of the tag.

These commands affect only the machine on which you run them. If a newer release of SpecSheriff has added or changed files in
your project, such as SpecSheriff's git hooks, also revert the commits that contain those changes.

## License

What a project installs — the tools, the skills, the guidelines and the worked example — is licensed
under the [Apache License 2.0](LICENSE). What is read and shared — everything under `docs/` — is
licensed under [Creative Commons Attribution 4.0 International](LICENSE-docs): reuse it freely,
naming SpecSheriff and linking here. The mark, the sheriff's badge at the top of this page, is under neither licence.
Anyone may use it unchanged to refer to SpecSheriff, but nobody may change it or use it as the mark
of another product or project.
