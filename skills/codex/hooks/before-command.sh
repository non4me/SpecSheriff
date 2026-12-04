#!/bin/sh
# Before an agent's shell command, in a repository taking the method: a command that approves a node with sheriff approve runs
# only once the user decides (s-bv6sfnm7q65pwk2). Claude Code asks the user to confirm it. Codex, which ignores a hook's ask,
# is denied it, with a reason that asks the user to run it themselves. Any other command gets no permission decision. The
# plugin is the directory Claude Code names, or for Codex the one above this script, and its tools name its agent.
plugin="${CLAUDE_PLUGIN_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
root=$(git rev-parse --show-toplevel 2>/dev/null) || exit 0
[ -f "$root/sheriff.config.json" ] || exit 0
exec node "$plugin/tools/dist/before-command.js" "$(cat "$plugin/tools/agent" 2>/dev/null)"
