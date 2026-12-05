# Changelog

The versions of the project and of each of its parts follow [Semantic Versioning 2.0.0](https://semver.org/spec/v2.0.0.html), and this file follows [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/).

## [1.0.0] - 2026-12-04

Guidelines 1.0.0 · Tools 1.0.0 · Plugin 1.0.0

The first stable release of SpecSheriff. From this release on, a new major version means that the guidelines have
changed in a way that is incompatible with the previous release. Since release 0.9.0, one rule of the guidelines' base, `spec.json`,
and five rules of the appendix of the tools have changed. None of these changes requires a project that uses 0.9.0 to
change anything.

### Guidelines 1.0.0

#### Changed
- The rule "Configuring extensions" now requires the procedure that sets a repository up to record, on behalf of the
  owner who sets the repository up, the choice of each extension that the appendix of the tools names as chosen by
  default. The procedure records such a choice only where the repository's configuration contains no entry for that
  extension yet. It tells the owner how to withdraw each choice that it records.
- The rule "Setting a repository up and taking SpecSheriff out of it" names the Views extension as the only
  extension chosen by default. `sheriff init` records the choice of that extension on behalf of whoever sets the
  repository up, provided that `project.json` names that person as an owner of the specification and that
  `sheriff.config.json` contains no entry for that extension yet. Where it records that choice, `sheriff init` says
  so and names `sheriff view` and the command that withdraws the choice.
- The rule "The plugin for Claude Code" now requires each option for a setting of the reviewer to offer a list of
  values that begins with the setting's default. Previously, only the option's description named its default.
- The rule "The settings of each runner when a session starts" now requires the hook that runs when a session
  starts to name each setting of the reviewer whose value differs from its default, once for each runner on each
  machine. The hook has the agent tell the user how to reset each such setting to its default. The hook also
  records in the user's git configuration that the user has been asked about these settings. It does so in any
  repository, provided that the user has set every setting of the reviewer's runner `claude` in the plugin's
  options.
- The rule "The hooks" now lists, among the steps of the hook that runs when a session starts, the step in which
  the hook names each setting of the reviewer whose value differs from its default.
- The rule "The skill `spec-init`" now requires `spec-init` in the plugin for Claude Code to do, before it runs
  `sheriff init`, what the plugin's hook does when a session starts. `spec-init` therefore now updates
  the copy of the SpecSheriff tools that the plugin keeps on the machine, and records the path to that copy. It also
  writes into the user's git configuration the reviewer's settings that the user has set in the plugin's options.
  Where the user has set all three of the reviewer's settings, it also records in that configuration that the user
  has been asked about them.

#### Removed
- The 1,124 decisions recorded in the nodes of the guidelines. They remain in the git history. Removing them
  changed neither the wording of any rule nor its approval, and a new decision is still recorded in the node that
  it concerns.

### Tools 1.0.0

Carries Guidelines 1.0.0.

#### Changed
- `sheriff init` now chooses the Views extension, under the conditions that the rule "Setting a repository up and
  taking SpecSheriff out of it" states, so that `sheriff view` can show the specification as soon as a repository
  is set up. It also does so when it runs again in a repository that was set up with an earlier release. Once
  `sheriff init` has chosen the extension, `sheriff settings extension views off` withdraws the choice.
- The grammars that the tools parse code with are now shipped compressed with Brotli. The largest of them, the SQL
  grammar, now takes up 0.49 MiB instead of 12.75 MiB.
- In each plugin, esbuild now bundles the tools into 10 files, which replace 559 files from npm packages. Neither
  plugin contains a `node_modules` folder any longer. One of the 10 files, `LICENSES.txt`, holds the licences of
  the bundled packages. The npm package of the tools is unchanged.

#### Added
- The second line of the file `tools/release` in each plugin gives the versions of the project, the guidelines, the
  tools and the plugins. The two plugins share one version.

#### Fixed
- `sheriff review` reported that the reviewer had run with a setting at its default value even when the reviewer's CLI was not
  found and no review had run. It now reports this only when the CLI is found.

### Plugin 1.0.0

Carries Tools 1.0.0.

#### Added
- The manifest of the plugin for Claude Code declares `api.anthropic.com` as the host that the plugin contacts.
  The reviewer runs the user's `claude` command, and by default that command sends each commit it reviews to this
  host.
- The guide to the plugin for Claude Code gives example prompts and describes what the plugin runs, sends and
  fetches.
- The guide to the plugin for Claude Code also says where to get support. It names the plugin id to use in the guide's commands when the
  plugin has been installed from a marketplace other than SpecSheriff's own, such as Anthropic's plugin directory.
- `SECURITY.md` says how to report a vulnerability privately, through GitHub.
- The hook that runs when a session starts now names each setting of the reviewer whose value differs from its
  default. It does so in the first session on a machine in a project that uses SpecSheriff, once for each of the
  reviewer's runners. The agent then tells the user how to reset each such setting to its default.

#### Changed
- `spec-remove` offers to uninstall the plugin for Claude Code using the id that `claude plugin list` shows for it. The
  command it offers therefore also works for a plugin installed from a marketplace other than SpecSheriff's own.
  `spec-remove` warns that uninstalling the plugin removes it from every other project that uses SpecSheriff on the
  same machine, and runs the command only if the user agrees.
- In the plugin for Claude Code, the list of values of each of the two options for the reviewer's models contains
  the aliases of the families of Claude models and the full name of the newest model of each family. Previously, the
  user had to type the name of each model. The description of each of these two options says where to write the
  name of a model that is not in the list.

#### Fixed
- In the guides to both plugins, sentences that could be read in two ways have been rewritten.
- The dialog in which Claude Code asks for the plugin's options opened the list of the reviewer's reasoning effort
  levels with `low` selected. A user who saved the options without changing them therefore stored `low` instead of
  the default `high`. The list of values of each of the reviewer's settings now begins with that setting's default:
  `opus`, `sonnet` or `high`.
- A user who installed the plugin for Claude Code during a session and set a project up in the same session was
  asked again for the reviewer's settings, which the user had already set in the plugin's options. In that case, no
  SpecSheriff check ran on the commit of the files that `sheriff init` wrote, because the git hooks found no copy of
  the SpecSheriff tools on the machine. Now, before it runs `sheriff init`, `spec-init` copies the SpecSheriff tools
  to where the git hooks find them. It also writes the reviewer's settings from the plugin's options into the user's
  git configuration, as the hook that runs when a session starts does.
- A user who had set all three of the reviewer's settings in the options of the plugin for Claude Code was still
  asked by `spec-init` to confirm them. Now, where the user has set all three, both the hook that runs when a session
  starts and the command that `spec-init` runs before `sheriff init` record in the user's git configuration that the
  user has been asked about these settings. `spec-init` then asks nothing about them.

### Other files

- `README.md` has been rewritten. It states what SpecSheriff is, the problem it solves and its principles, and it
  refers the reader to the SpecSheriff website for the details.
- `docs/principles.md` states a new principle: the specification is the single source of truth.
- The new command `npm run release` makes a release. It computes the version of the project and of each of its parts
  from what has changed since the previous release, writes the release's entry in this changelog and tags the
  release.
- `docs/research/landscape.md`, the survey of the tools and methods that already exist, now classifies OpenSpec and
  Tessl as spec-anchored. It now also says that in Spec Kit, each team chooses whether the specification of a
  feature is maintained.
- In `docs/README.md`, the section "The approach" now cites the rules that state what it claims.
- The promotional materials, such as the SpecSheriff logo, the pictures and the articles, have been moved to a private
  repository. The SpecSheriff website is built from that repository and from this one.

The releases before 1.0.0 are the tags v0.1.0 to v0.9.0 and have no entries in this file.
