# SpecSheriff's plugin for pytest

With this plugin, each test of a Python project declares the rule of the specification that the test is written from. The
test declares the rule's SpecTag with the mark `@pytest.mark.spec("@spec s-…")`, which the plugin registers. The plugin
also puts a test's SpecTag at the start of the test's name in the test run report.

## Installing it

The plugin needs Python 3.10 or later and pytest 8 or later. Install it in the project's test environment from the branch
`release`, which contains only releases:

```sh
pip install "pytest-specsheriff @ git+https://github.com/non4me/SpecSheriff@release#subdirectory=skills/pytest-specsheriff"
```

The same command with `--upgrade` installs a later release.

To set up the project itself for SpecSheriff, use one of the following:
- [the plugin for Claude Code](../claude-code/README.md);
- [the plugin for Codex CLI](../codex/README.md);
- [the npm package `specsheriff`](../tools/npm/README.md).
