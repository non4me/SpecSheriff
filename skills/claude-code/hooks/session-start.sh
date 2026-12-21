#!/bin/sh
# When a session starts: where Node.js meets the version that the SpecSheriff tools need, the packages that they need
# are installed at the plugin's root wherever it lacks any of them. Once they are installed, the plugin for Claude Code
# copies the SpecSheriff tools it carries into its data directory, with those packages, where the git hooks find them,
# unless the copy there is of the same or a higher release. It writes the reviewer's settings the user gave as its options
# where the git hooks read them, recording that the user has been asked about them where the user gave every
# one of them; the plugin for Codex CLI keeps no copy, its tools standing in Codex's
# cache. A repository taking the method has its git hooks turned on, a Node.js that is missing or older than
# the version that the SpecSheriff tools need named, with the command that installs Node.js where it is missing, a failed
# installation of the packages explained, the checks
# of the repository's setup made and each fault they find named, the reviewer's settings the user has not confirmed asked for
# once on each machine, and those that differ from their defaults named once on each machine. The plugin is
# the directory Claude Code names, or for Codex the one above this script. With --plugin-only, as the skill
# spec-init runs it, only the plugin's own work is done: the packages, the copy of the tools and the options. A path to the data
# directory that begins with ${ is one Claude Code left unfilled in the skill's text, and counts as not given.
# Each command stands on its own line, and the output of a command is assigned to a variable before it is used, so
# that the Claude plugin directory can read every command that the script runs.
plugin=${CLAUDE_PLUGIN_ROOT:-}
if [ -z "$plugin" ]; then
  here=$(dirname "$0")
  plugin=$(cd "$here/.." && pwd)
fi
tools=$plugin/tools
data=${CLAUDE_PLUGIN_DATA:-}
case $data in [$]{*) data= ;; esac
# Whether the version $1 is higher than the version $2, the two compared as semantic versions, number by number.
newer() {
  a=$1 b=$2
  while [ -n "$a$b" ]; do
    x=${a%%.*} y=${b%%.*}
    x=${x%%[!0-9]*} y=${y%%[!0-9]*}
    [ "${x:-0}" -gt "${y:-0}" ] && return 0
    [ "${x:-0}" -lt "${y:-0}" ] && return 1
    case $a in *.*) a=${a#*.} ;; *) a= ;; esac
    case $b in *.*) b=${b#*.} ;; *) b= ;; esac
  done
  return 1
}
# Whether Node.js is missing or older than the version that the SpecSheriff tools need (s-3pn9jcjwsuhs649). The user is told
# only in a repository that uses the method, below.
notice=$(sh "$tools/check-node.sh")
# The packages that the SpecSheriff tools need, installed into node_modules/ at the plugin's root wherever that root lacks any
# of them at the version that its package-lock.json names, only where Node.js meets that version (s-9acdarufnkp3wkk). The
# reason why they could not be installed is kept for the agent, which is told it only in a repository that uses the method.
installed=no
failure=
if [ -z "$notice" ]; then
  failure=$(node "$plugin/hooks/packages.mjs" "$plugin")
  [ $? -eq 0 ] && installed=yes
fi
# The copy is made only once the packages are installed, with the packages in node_modules/ beside the copy's dist/, and
# only where the data directory holds no copy or one of an earlier release (s-4mej6ccn7xu3d3p). A session of an
# earlier release, such as one in a Claude Code process started before the plugin was updated, then never takes the
# git hooks of every project back to that release.
# The path of the data directory is then recorded in the user's git configuration, where the git hooks find it whatever
# their environment.
if [ -n "$data" ]; then
  copy=$installed
  if [ "$copy" = yes ] && [ -f "$data/release" ]; then
    carried=$(sed -n '1s/ .*//p' "$tools/release")
    kept=$(sed -n '1s/ .*//p' "$data/release")
    newer "$carried" "$kept" || copy=no
  fi
  if [ "$copy" = yes ]; then
    parent=$(dirname "$data")
    mkdir -p "$parent" && rm -rf "$data.new.$$" && cp -R "$tools" "$data.new.$$" && cp -R "$plugin/node_modules" "$data.new.$$/node_modules" && rm -rf "$data" && mv "$data.new.$$" "$data" || exit 1
  fi
  known=$(git config --global --get specsheriff.claudePluginData)
  [ "$known" = "$data" ] || git config --global specsheriff.claudePluginData "$data"
fi
# The settings of the runner claude that the user set in the plugin's options in Claude Code, in any repository,
# wherever the user's git configuration lacks one or holds another value.
# Claude Code passes no value that is outside the option's list, such as the name of a model that the user wrote in
# Claude Code's settings file. That value is read from pluginConfigs in the file, under the plugin's id (s-zbetn7hsz4cp2xn).
# The name of the data directory gives the id's marketplace, as specsheriff-<marketplace>.
written() {
  [ -n "$data" ] || return 0
  base=${data##*/}
  base=${base##*\\}
  settings=${CLAUDE_CONFIG_DIR:-$HOME/.claude}/settings.json
  node "$plugin/hooks/settings.mjs" option "$settings" "${base#specsheriff-}" "$1" 2>/dev/null
}
given=0
for key in claudeModel claudeFallbackModel claudeEffort; do
  case $key in
    claudeModel) value=${CLAUDE_PLUGIN_OPTION_CLAUDEMODEL:-} ;;
    claudeFallbackModel) value=${CLAUDE_PLUGIN_OPTION_CLAUDEFALLBACKMODEL:-} ;;
    claudeEffort) value=${CLAUDE_PLUGIN_OPTION_CLAUDEEFFORT:-} ;;
  esac
  [ -n "$value" ] || value=$(written "$key")
  [ -n "$value" ] || continue
  given=$((given + 1))
  current=$(git config --global --get "specsheriff.review.$key")
  [ "$current" = "$value" ] || git config --global "specsheriff.review.$key" "$value"
done
# Claude Code's dialog has asked the user about every setting the user gave there, so where the user gave all
# three, the agent is not to ask about them again.
if [ "$given" = 3 ]; then
  asked=$(git config --global --get specsheriff.review.claudeAsked)
  [ "$asked" = true ] || git config --global specsheriff.review.claudeAsked true
fi
[ "${1:-}" = --plugin-only ] && exit 0
project=${CLAUDE_PROJECT_DIR:-.}
root=$(git -C "$project" rev-parse --show-toplevel 2>/dev/null) || exit 0
[ -f "$root/sheriff.config.json" ] || exit 0
# The git hooks turned on where git's core.hooksPath is unset, before the checks of the repository's setup (s-jgcveum8dwdnyzr).
hooks=$(git -C "$root" config core.hooksPath)
if [ -z "$hooks" ]; then
  git -C "$root" config core.hooksPath .githooks && echo "SpecSheriff: the git hooks are turned on: core.hooksPath is .githooks"
fi
# A Node.js that is missing or older than the version that the SpecSheriff tools need, named for the user, with the command
# that installs Node.js where it is missing (s-3pn9jcjwsuhs649).
[ -n "$notice" ] && printf '%s\n' "$notice"
# Where Node.js meets that version but the packages could not be installed, the agent tells the user what that means and
# why (s-9acdarufnkp3wkk).
if [ -z "$notice" ] && [ "$installed" != yes ]; then
  echo "SpecSheriff: the agent's hooks and skills cannot run the SpecSheriff tools of this release, because the packages that the SpecSheriff tools need could not be installed into $plugin. So the hooks that run before an edit and before a shell command refuse every edit and every shell command. Why: $failure"
  echo "Tell the user all of this, quoting why, and tell the user that this hook tries the installation again when each new session starts."
fi
# The checks of the repository's setup, made only where the packages are installed, which needs Node.js of that version, for
# the agent that the file agent of the plugin's SpecSheriff tools names, each fault named for the user (s-y8rg2exffxayph4).
agent=$(cat "$tools/agent" 2>/dev/null)
[ "$installed" = yes ] && node "$tools/dist/session-checks.js" "$root" "$agent" 2>/dev/null
# The runner sheriff review would take at a commit here: the project's review.runner, or the agent of the
# tools the git hooks take, those of the higher release where both plugins keep theirs, as the git hooks
# sheriff init writes find them.
runner=$(node "$plugin/hooks/settings.mjs" runner "$root/sheriff.config.json" 2>/dev/null)
if [ -z "$runner" ]; then
  codex=${CODEX_HOME:-$HOME/.codex}
  codex=$(printf '%s' "$codex" | tr '\\' /)
  recorded=$(git config --global --get specsheriff.claudePluginData 2>/dev/null)
  recorded=$(printf '%s' "$recorded" | tr '\\' /)
  cache=${CLAUDE_CODE_PLUGIN_CACHE_DIR:-${CLAUDE_CONFIG_DIR:-$HOME/.claude}/plugins}
  found= version=
  have=$(node -p process.versions.node 2>/dev/null)
  # Takes the set of SpecSheriff tools in $1, whose packages are installed in $2, where it can run as the git hooks judge it
  # and its release is the highest so far. A release earlier than 1.11.0 carries its packages in its own code.
  consider() {
    [ -f "$1/release" ] || return 0
    release=$(sed -n '1s/ .*//p' "$1/release")
    need=$(sed -n 's/.*"node": *">=\([0-9][0-9.]*\).*/\1/p' "$1/package.json" 2>/dev/null)
    [ -n "$have" ] || return 0
    newer "$need" "$have" && return 0
    newer 1.11.0 "$release" || [ -d "$2" ] || return 0
    if [ -z "$found" ] || newer "$release" "$version"; then found=$1 version=$release; fi
  }
  for dir in "$recorded" "$cache/data/specsheriff-specsheriff-marketplace"; do
    [ -n "$dir" ] && consider "$dir" "$dir/node_modules"
  done
  for dir in "$codex"/plugins/cache/*/specsheriff/*; do
    consider "$dir/tools" "$dir/node_modules"
  done
  runner=$(cat "${found:-$tools}/agent" 2>/dev/null)
fi
[ "$runner" = codex ] || runner=claude
# The default sheriff review takes for each setting of that runner.
if [ "$runner" = codex ]; then
  defaults="codexModel=|codexEffort=high"
else
  defaults="claudeModel=opus|claudeFallbackModel=sonnet|claudeEffort=high"
fi
# The settings of that runner the user's git configuration lacks, each with its default, asked for once on
# each machine; the hook writes none of them itself.
lacking_settings() {
  printf '%s\n' "$defaults" | tr '|' '\n' | while IFS='=' read -r key value; do
    git config --get "specsheriff.review.$key" >/dev/null && continue
    if [ -z "$value" ]; then
      echo "  specsheriff.review.$key: default empty, the model Codex chooses for the signed-in account"
    else
      echo "  specsheriff.review.$key: default $value"
    fi
  done
}
asked=$(git config --get "specsheriff.review.${runner}Asked")
if [ "$asked" != true ]; then
  lacking=$(lacking_settings)
  if [ -n "$lacking" ]; then
    echo "SpecSheriff: the independent reviewer runs at this user's cost, on each commit that gives it something to judge and when the agent asks it to approve nodes on this user's behalf. These settings of its runner $runner are not confirmed on this machine:"
    printf '%s\n' "$lacking"
    echo "Offer the user each default to confirm or replace, and write each value they answer, the default included, with git config --global specsheriff.review.<setting> <value>. Write nothing they have not answered; until they do, each review runs at the default and says so. This is asked once on this machine."
    git config --global "specsheriff.review.${runner}Asked" true
  fi
fi
# The settings of that runner whose value in the user's git configuration differs from its default, each named
# with its default and the git command that resets it, once on each machine. The hook resets none of them itself.
# The next session start writes an option of the plugin for Claude Code over the git configuration, so such a
# setting is reset in the plugin's options. A hook in Codex cannot see those options, so for the runner claude
# the agent is given both ways.
differing_settings() {
  printf '%s\n' "$defaults" | tr '|' '\n' | while IFS='=' read -r key default; do
    value=$(git config --get "specsheriff.review.$key") || continue
    [ "$value" = "$default" ] && continue
    if [ -z "$default" ]; then
      echo "  specsheriff.review.$key is $value, and its default is empty, the model Codex chooses for the signed-in account: git config --global specsheriff.review.$key \"\""
    else
      echo "  specsheriff.review.$key is $value, and its default is $default: git config --global specsheriff.review.$key $default"
    fi
  done
}
compared=$(git config --get "specsheriff.review.${runner}ComparedWithDefaults")
if [ "$compared" != true ]; then
  differing=$(differing_settings)
  if [ -n "$differing" ]; then
    echo "SpecSheriff: on this machine, these settings of the independent reviewer's runner $runner differ from their defaults:"
    printf '%s\n' "$differing"
    if [ "$runner" = claude ]; then
      echo "Tell the user how to reset each of them to its default. Where the user set a setting in the options of the plugin for Claude Code, the user selects its default in the plugin's options, which /plugin configure opens for the plugin's id, such as specsheriff@specsheriff-marketplace. The selection takes effect when the next session starts. Otherwise, the git config command above resets the setting. This is said once on this machine."
    else
      echo "Tell the user how to reset each of them to its default with the git config command above. This is said once on this machine."
    fi
  fi
  git config --global "specsheriff.review.${runner}ComparedWithDefaults" true
fi
# The rest runs the SpecSheriff tools, which need their packages.
[ "$installed" = yes ] || exit 0
# Each chosen extension of the guidelines that the installed SpecSheriff plugin does not deliver, with what can be done about it (s-eajb9dhnynmz77u).
node "$tools/dist/missing-extensions.js" "$root" 2>/dev/null
# The viewer of the specification: started where the settings turn that on, and told about this session (s-8hp4kz9xthqc6u8).
node "$tools/dist/viewer-session.js" start "$root" 2>/dev/null
exit 0
