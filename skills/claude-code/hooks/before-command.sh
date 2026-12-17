#!/bin/sh
# Before an agent's shell command, in a repository taking the method: a command whose text contains a call to git with
# arguments that tell it to bypass the git hooks is denied (s-jgn5784wyv78tg7). A command that approves a node with sheriff
# approve runs only once the user decides (s-bv6sfnm7q65pwk2). Claude Code asks the user to confirm it, unless the session runs
# in the permission mode bypassPermissions. In that mode, and in Codex, which ignores a hook's ask, the command is denied. Each
# denial gives a reason that tells the agent to ask the user to run the command themselves. Any other command gets no
# permission decision.
# The plugin is the directory Claude Code names, or for Codex the one above this script, and its tools name its agent. The
# script is given the repository's root, whose settings say whether the strict flag is on.
plugin="${CLAUDE_PLUGIN_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
root=$(git rev-parse --show-toplevel 2>/dev/null) || exit 0
[ -f "$root/sheriff.config.json" ] || exit 0
exec node "$plugin/tools/dist/before-command.js" "$(cat "$plugin/tools/agent" 2>/dev/null)" "$root"
