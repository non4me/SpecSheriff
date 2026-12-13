#!/bin/sh
# Before an edit made with the file tools or with apply_patch, in a repository taking the method: sheriff
# guard judges it. Claude Code blocks the edit on exit code 2 and hands standard error to the agent;
# Codex blocks it on a denial written as JSON to standard output. The plugin is the directory Claude Code
# names, or for Codex the one above this script, and its tools name its agent.
plugin="${CLAUDE_PLUGIN_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
root=$(git rev-parse --show-toplevel 2>/dev/null) || exit 0
[ -f "$root/sheriff.config.json" ] || exit 0
cd "$root" || exit 0
reason=$(node "$plugin/tools/dist/cli.js" guard 2>&1)
code=$?
[ "$code" -eq 0 ] && exit 0
# sheriff guard refuses an edit with exit code 2. Any other code means that it could not start or stopped with an
# error, and the edit is refused all the same, with the error as the reason (s-st6td4mua9uqt9z).
[ "$code" -eq 2 ] || reason="sheriff guard could not judge the edit, which is therefore refused: ${reason:-exit code $code}"
if [ "$(cat "$plugin/tools/agent" 2>/dev/null)" = codex ]; then
  node -e 'process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: process.argv[1] } }))' "$reason" ||
    printf '%s' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"sheriff guard could not judge the edit, and Node.js could not run"}}'
  exit 0
fi
printf '%s\n' "$reason" >&2
exit 2
