#!/bin/sh
# After an agent's edit or shell command, in a repository taking the method: the session is recorded for the viewer of the
# specification (s-8hp4kz9xthqc6u8), and sheriff hook after-edit then runs the checks and answers in the hook protocol of the agent
# that the file agent of the plugin's tools names (s-gp5r2hrv4bdjpyu, s-hcmpjmwtgfwzncu). Where sheriff hook cannot start, or exits
# with a code that the protocol does not specify for any answer, the agent is handed the error all the same (s-zgt989rnrc9nvhj).
# Claude Code shows the agent the standard error of a hook that exits with code 2; Codex gives the agent the reason of a block
# written as JSON to standard output. The plugin is the directory Claude Code names, or for Codex the one above this script.
plugin="${CLAUDE_PLUGIN_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
root=$(git rev-parse --show-toplevel 2>/dev/null) || exit 0
[ -f "$root/sheriff.config.json" ] || exit 0
agent=$(cat "$plugin/tools/agent" 2>/dev/null)
# The session is recorded whatever the checks find; it reads the hook's input, which sheriff hook after-edit does not need.
node "$plugin/tools/dist/viewer-session.js" join "$root" 2>/dev/null
# The text of $1 as the inside of a JSON string: each backslash and quotation mark escaped, each line break written as \n, and
# every other control character dropped.
json() {
  printf '%s' "$1" | tr -d '\000-\011\013-\037' | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' | awk 'NR > 1 { printf "\\n" } { printf "%s", $0 }'
}
# sheriff hook writes its standard output straight through; its standard error is kept, as what is handed to the agent or as the error.
exec 3>&1
error=$(node "$plugin/tools/dist/cli.js" hook after-edit --agent "$agent" 2>&1 1>&3 3>&- </dev/null)
code=$?
exec 3>&-
[ "$code" -eq 0 ] && exit 0
if [ "$agent" != codex ] && [ "$code" -eq 2 ]; then
  printf '%s\n' "$error" >&2
  exit 2
fi
reason="sheriff hook could not run the checks after the edit or the shell command: ${error:-exit code $code}"
if [ "$agent" = codex ]; then
  printf '{"decision":"block","reason":"%s"}' "$(json "$reason")"
  exit 0
fi
printf '%s\n' "$reason" >&2
exit 2
