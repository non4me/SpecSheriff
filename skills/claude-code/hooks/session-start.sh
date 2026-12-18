#!/bin/sh
# When a session starts: the plugin for Claude Code copies the SpecSheriff tools it carries into its data
# directory, where the git hooks find them, unless the copy there is of the same or a higher release, and writes
# the reviewer's settings the user gave as its options
# where the git hooks read them, recording that the user has been asked about them where the user gave every
# one of them; the plugin for Codex CLI keeps no copy, its tools standing in Codex's
# cache. A repository taking the method has its git hooks turned on, a Node.js that is missing or older than
# the version that the SpecSheriff tools need named, with an offer to install Node.js where it is missing, each
# hook that git skips or that an earlier release of sheriff init wrote named, the reviewer's settings the user has not confirmed asked for
# once on each machine, and those that differ from their defaults named once on each machine. The plugin is
# the directory Claude Code names, or for Codex the one above this script. With --plugin-only, as the skill
# spec-init runs it, only the plugin's own work is done: the copy of the tools and the options. A value that
# begins with ${ is one Claude Code left unfilled in the skill's text, and counts as not given.
plugin="${CLAUDE_PLUGIN_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
tools="$plugin/tools"
data="${CLAUDE_PLUGIN_DATA:-}"
case $data in '${'*) data= ;; esac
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
# The copy is made only where the data directory holds none or holds one of an earlier release. A session of an
# earlier release, such as one in a Claude Code process started before the plugin was updated, then never takes the
# git hooks of every project back to that release.
if [ -n "$data" ] && { [ ! -f "$data/release" ] || newer "$(sed -n '1s/ .*//p' "$tools/release")" "$(sed -n '1s/ .*//p' "$data/release")"; }; then
  mkdir -p "$(dirname "$data")" && rm -rf "$data.new.$$" && cp -R "$tools" "$data.new.$$" && rm -rf "$data" && mv "$data.new.$$" "$data" || exit 1
fi
# The path of the data directory, in the user's git configuration, where the git hooks find it whatever their environment.
if [ -n "$data" ] && [ "$(git config --global --get specsheriff.claudePluginData)" != "$data" ]; then
  git config --global specsheriff.claudePluginData "$data"
fi
# The settings of the runner claude that the user set in the plugin's options in Claude Code, in any repository,
# wherever the user's git configuration lacks one or holds another value.
# Claude Code passes no value that is outside the option's list, such as the name of a model that the user wrote in
# Claude Code's settings file. That value is read from pluginConfigs in the file, under the plugin's id (s-zbetn7hsz4cp2xn).
# The name of the data directory gives the id's marketplace, as specsheriff-<marketplace>, with each character other
# than a letter, a digit, _ or - replaced by -. So an id that names the marketplace exactly is taken first, and
# otherwise an id whose marketplace reads the same once those characters are replaced.
written() {
  [ -n "$data" ] || return 0
  base=${data##*/}
  base=${base##*\\}
  node -e '
    const [file, market, key] = process.argv.slice(1);
    try {
      const configs = JSON.parse(require("fs").readFileSync(file, "utf8")).pluginConfigs ?? {};
      const ids = Object.keys(configs).filter((id) => id.startsWith("specsheriff@"));
      const id = ids.find((id) => id === "specsheriff@" + market) ?? ids.find((id) => id.slice(12).replace(/[^A-Za-z0-9_-]/g, "-") === market);
      const value = configs[id]?.options?.[key];
      if (typeof value === "string") process.stdout.write(value);
    } catch {}' "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/settings.json" "${base#specsheriff-}" "$1" 2>/dev/null
}
given=0
for key in claudeModel claudeFallbackModel claudeEffort; do
  eval "value=\${CLAUDE_PLUGIN_OPTION_$(printf %s "$key" | tr '[:lower:]' '[:upper:]'):-}"
  case $value in '' | '${'*) value=$(written "$key") ;; esac
  case $value in '' | '${'*) continue ;; esac
  given=$((given + 1))
  [ "$(git config --global --get "specsheriff.review.$key")" = "$value" ] || git config --global "specsheriff.review.$key" "$value"
done
# Claude Code's dialog has asked the user about every setting the user gave there, so where the user gave all
# three, the agent is not to ask about them again.
if [ "$given" = 3 ] && [ "$(git config --global --get specsheriff.review.claudeAsked)" != true ]; then
  git config --global specsheriff.review.claudeAsked true
fi
[ "${1:-}" = --plugin-only ] && exit 0
root=$(git -C "${CLAUDE_PROJECT_DIR:-.}" rev-parse --show-toplevel 2>/dev/null) || exit 0
[ -f "$root/sheriff.config.json" ] || exit 0
path=$(git -C "$root" config core.hooksPath)
if [ -z "$path" ]; then
  git -C "$root" config core.hooksPath .githooks && echo "SpecSheriff: the git hooks are turned on: core.hooksPath is .githooks"
elif [ "$path" != ".githooks" ]; then
  echo "SpecSheriff: core.hooksPath is $path, not .githooks, so the git hooks sheriff init writes do not run"
fi
# A Node.js that is missing or older than the version that the SpecSheriff tools need, named for the user, with an offer
# to install Node.js where it is missing (s-3pn9jcjwsuhs649).
sh "$tools/install-node.sh" --check
# A git hook not executable is skipped where files keep that bit: named, with how to make it executable on
# every system, the file and the index left to the author. The project's own tools in .githooks/<hook>.d/ are run
# by the interpreter their first line names, so they need no such bit and are not named.
filemode=$(git -C "$root" config --bool core.fileMode)
git -C "$root" ls-files -s -- .githooks | while read -r mode object stage file; do
  case $file in .githooks/*/*) continue ;; esac
  if [ "$mode" != 100755 ] || { [ "$filemode" != false ] && [ ! -x "$root/$file" ]; }; then
    echo "SpecSheriff: the git hook $file is not executable, so git skips it where files keep that bit: chmod +x $file && git update-index --chmod=+x $file, then commit it"
  fi
done
# A hook an earlier release of sheriff init wrote keeps that release's lookup until sheriff init replaces it.
for earlier in "$tools"/assets/earlier/githook-*; do
  [ -f "$earlier" ] || continue
  for hook in pre-commit commit-msg pre-push; do
    if [ -f "$root/.githooks/$hook" ] && tr -d '\r' < "$root/.githooks/$hook" | cmp -s - "$earlier"; then
      echo "SpecSheriff: the git hook .githooks/$hook holds what an earlier release of sheriff init wrote; sheriff init replaces it"
    fi
  done
done
for earlier in "$tools"/assets/earlier/codex-*; do
  [ -f "$earlier" ] && [ -f "$root/.codex/hooks.json" ] || continue
  if grep -qF -- "$(sed -n 's/.*"command": *"\(.*\)".*/\1/p' "$earlier" | head -n 1)" "$root/.codex/hooks.json"; then
    echo "SpecSheriff: .codex/hooks.json holds a hook an earlier release of sheriff init wrote, $(basename "$earlier"); sheriff init replaces it"
  fi
done
# The runner sheriff review would take at a commit here: the project's review.runner, or the agent of the
# tools the git hooks take, those of the higher release where both plugins keep theirs, as the git hooks
# sheriff init writes find them.
runner=$(cd "$root" && node -e "try { process.stdout.write(String(require('./sheriff.config.json').review?.runner ?? '')) } catch {}" 2>/dev/null)
if [ -z "$runner" ]; then
  codex=${CODEX_HOME:-$HOME/.codex}
  case $codex in *\\*) codex=$(printf '%s' "$codex" | tr '\\' /) ;; esac
  recorded=$(git config --global --get specsheriff.claudePluginData 2>/dev/null)
  case $recorded in *\\*) recorded=$(printf '%s' "$recorded" | tr '\\' /) ;; esac
  found= version=
  for dir in ${recorded:+"$recorded"} \
    "${CLAUDE_CODE_PLUGIN_CACHE_DIR:-${CLAUDE_CONFIG_DIR:-$HOME/.claude}/plugins}/data/specsheriff-specsheriff-marketplace" \
    "$codex"/plugins/cache/specsheriff-marketplace/specsheriff/*/tools; do
    [ -f "$dir/release" ] || continue
    release=$(sed -n '1s/ .*//p' "$dir/release")
    if [ -z "$found" ] || newer "$release" "$version"; then found=$dir version=$release; fi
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
if [ "$(git config --get "specsheriff.review.${runner}Asked")" != true ]; then
  lacking=$(printf '%s\n' "$defaults" | tr '|' '\n' | while IFS='=' read -r key value; do
    git config --get "specsheriff.review.$key" >/dev/null && continue
    if [ -z "$value" ]; then echo "  specsheriff.review.$key: default empty, the model Codex chooses for the signed-in account"
    else echo "  specsheriff.review.$key: default $value"; fi
  done)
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
if [ "$(git config --get "specsheriff.review.${runner}ComparedWithDefaults")" != true ]; then
  differing=$(printf '%s\n' "$defaults" | tr '|' '\n' | while IFS='=' read -r key default; do
    value=$(git config --get "specsheriff.review.$key") || continue
    [ "$value" = "$default" ] && continue
    if [ -z "$default" ]; then echo "  specsheriff.review.$key is $value, and its default is empty, the model Codex chooses for the signed-in account: git config --global specsheriff.review.$key \"\""
    else echo "  specsheriff.review.$key is $value, and its default is $default: git config --global specsheriff.review.$key $default"; fi
  done)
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
# Each chosen extension of the guidelines that the installed SpecSheriff plugin does not deliver, with what can be done about it (s-eajb9dhnynmz77u).
node "$tools/dist/missing-extensions.js" "$root" 2>/dev/null
# The viewer of the specification: started where the settings turn that on, and told about this session (s-8hp4kz9xthqc6u8).
node "$tools/dist/viewer-session.js" start "$root" 2>/dev/null
exit 0
