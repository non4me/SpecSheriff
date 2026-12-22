#!/bin/sh
# What the command of each of the agent's hooks runs where Node.js cannot run hook.mjs, or where hook.mjs fails
# (s-u29jvhueah3b2cp): `sh without-node.sh <kind>`, with the same <kind> as hook.mjs. It acts only in a repository whose root
# contains sheriff.config.json. When a session starts, it turns the git hooks on (s-jgcveum8dwdnyzr) and, where
# Node.js is missing or too old, has the agent tell the user so (s-3pn9jcjwsuhs649). Before an edit, before a shell command and after either of
# them, it answers with an error (s-zgt989rnrc9nvhj), in the JSON that Claude Code and Codex CLI both read.
here=$(dirname "$0")
project=.
[ "$1" = session-start ] && project=${CLAUDE_PROJECT_DIR:-.}
root=$(git -C "$project" rev-parse --show-toplevel 2>/dev/null) || exit 0
[ -f "$root/sheriff.config.json" ] || exit 0
if [ "$1" = session-start ]; then
  hooks=$(git -C "$root" config core.hooksPath)
  if [ -z "$hooks" ]; then
    git -C "$root" config core.hooksPath .githooks && echo "SpecSheriff: the git hooks are turned on: core.hooksPath is .githooks"
  fi
  # Where the version of Node.js is not the cause, the harness shows the failure and what hook.mjs wrote to standard error.
  notice=$(sh "$here/../tools/check-node.sh")
  [ -n "$notice" ] || exit 1
  printf '%s\n' "$notice"
  exit 0
fi
if command -v node >/dev/null 2>&1; then why="the hook's script failed"; else why="Node.js is missing"; fi
case $1 in
  before-edit) what="judge the edit, which is therefore refused" ;;
  before-command) what="judge the shell command, which is therefore refused" ;;
  after-edit)
    printf '{"decision":"block","reason":"%s"}' "sheriff hook could not run the checks after the edit or the shell command: $why"
    exit 0 ;;
  *) exit 1 ;;
esac
printf '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"%s"}}' "sheriff hook could not $what: $why"
