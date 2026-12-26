# Security policy

## Reporting a vulnerability

Report a vulnerability in SpecSheriff privately, through GitHub's private vulnerability reporting. Open
[the form for a new report](https://github.com/non4me/SpecSheriff/security/advisories/new), or choose "Report a
vulnerability" on the repository's Security tab. Only the maintainers can read the report. Please report a
vulnerability only in this way, never in a public issue.

A useful report includes:
- the release of SpecSheriff that you use, and whether you use the plugin for Claude Code or the plugin for Codex CLI;
- what an attacker can do, and the steps to reproduce the vulnerability;
- your operating system, the version of Node.js, and the name and version of the coding agent that you use, such as Claude Code or
  Codex CLI.

## What this policy covers

- The SpecSheriff tools, with their command `sheriff`.
- The plugin for Claude Code and the plugin for Codex CLI, with their skills and hooks.
- The git hooks that `sheriff init` writes into a project.
- The plugin for pytest.

## Supported releases

A security fix is published only in a new release. The security advisory published for the vulnerability that the
fix addresses names that release.

- In a project set up for SpecSheriff, Claude Code automatically updates the plugin for Claude Code to each new release.
- The plugin for Codex CLI is upgraded with `codex plugin marketplace upgrade specsheriff-marketplace`.
- The plugin for pytest is upgraded with the command given in [the guide to the plugin for Claude
  Code](skills/claude-code/README.md#the-plugin-for-pytest).
