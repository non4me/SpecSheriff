#!/bin/sh
# Before an agent's shell command, in a repository taking the method: sheriff hook before-command chooses the permission decision
# for the command, if any, and answers in the hook protocol of the agent that the file agent of the plugin's tools names
# (s-gp5r2hrv4bdjpyu). A command whose text contains a call to git with arguments that tell it to bypass the git hooks is denied
# (s-jgn5784wyv78tg7), and a command that approves a node with sheriff approve runs only once the user decides (s-bv6sfnm7q65pwk2).
# Where sheriff hook cannot start, or exits with a code that the protocol does not specify for any answer, the command is denied,
# with the error as the reason (s-zgt989rnrc9nvhj). The plugin is the directory Claude Code names, or for Codex the one above
# this script.
plugin="${CLAUDE_PLUGIN_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
root=$(git rev-parse --show-toplevel 2>/dev/null) || exit 0
[ -f "$root/sheriff.config.json" ] || exit 0
agent=$(cat "$plugin/tools/agent" 2>/dev/null)
# The text of $1 as the inside of a JSON string: each backslash and quotation mark escaped, each line break written as \n, and
# every other control character dropped.
json() {
  printf '%s' "$1" | tr -d '\000-\011\013-\037' | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' | awk 'NR > 1 { printf "\\n" } { printf "%s", $0 }'
}
# sheriff hook writes its standard output straight through; its standard error is kept, as the error.
exec 3>&1
error=$(node "$plugin/tools/dist/cli.js" hook before-command --agent "$agent" 2>&1 1>&3 3>&-)
code=$?
exec 3>&-
[ "$code" -eq 0 ] && exit 0
# Claude Code and Codex CLI both read a denial of a shell command as this JSON on standard output.
reason="sheriff hook could not judge the shell command, which is therefore refused: ${error:-exit code $code}"
printf '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"%s"}}' "$(json "$reason")"
exit 0
