#!/bin/sh
# What the command of each of the agent's hooks runs where Node.js cannot run hook.mjs, or where hook.mjs fails
# (s-u29jvhueah3b2cp): `sh without-node.sh <kind>`, with the same <kind> as hook.mjs. It acts only in a repository whose root
# contains sheriff.config.json. When a session starts, it turns the git hooks on (s-jgcveum8dwdnyzr) and, where
# Node.js is missing or too old, has the agent tell the user so (s-3pn9jcjwsuhs649). Before an edit, before a shell command and after either of
# them, it answers with an error (s-zgt989rnrc9nvhj), in the JSON that the harness reads. Copilot, which sets
# COPILOT_PLUGIN_ROOT, runs the plugin for Claude Code in the plugin's folder and has a hook protocol of its own (s-4h648t7483wv67w).
here=$(dirname "$0")
project=. copilot=
if [ -n "$COPILOT_PLUGIN_ROOT" ] && [ "$(cat "$here/../tools/agent" 2>/dev/null)" = claude ]; then
  copilot=yes project=${COPILOT_PROJECT_DIR:-.}
elif [ "$1" = session-start ]; then
  project=${CLAUDE_PROJECT_DIR:-.}
fi
# Writes the text $1 for the agent: as it is or, in Copilot, as one JSON object.
tell() {
  if [ -z "$copilot" ]; then
    printf '%s\n' "$1"
  else
    printf '{"additionalContext":"%s"}' "$(printf '%s\n' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g' | awk '{ printf "%s%s", (NR > 1 ? "\\n" : ""), $0 }')"
  fi
}
root=$(git -C "$project" rev-parse --show-toplevel 2>/dev/null) || exit 0
[ -f "$root/sheriff.config.json" ] || exit 0
if [ "$1" = session-start ]; then
  told=
  hooks=$(git -C "$root" config core.hooksPath)
  if [ -z "$hooks" ]; then
    git -C "$root" config core.hooksPath .githooks && told="SpecSheriff: the git hooks are turned on: core.hooksPath is .githooks"
  fi
  # Where the version of Node.js is not the cause, the harness shows the failure and what hook.mjs wrote to standard error.
  notice=$(sh "$here/../tools/check-node.sh")
  text=$told
  [ -n "$notice" ] && text="$told${told:+
}$notice"
  [ -n "$text" ] && tell "$text"
  [ -n "$notice" ] || exit 1
  exit 0
fi
if command -v node >/dev/null 2>&1; then why="the hook's script failed"; else why="Node.js is missing"; fi
case $1 in
  before-edit) what="judge the edit, which is therefore refused" ;;
  before-command) what="judge the shell command, which is therefore refused" ;;
  after-edit)
    error="sheriff hook could not run the checks after the edit or the shell command: $why"
    if [ -n "$copilot" ]; then tell "$error"; else printf '{"decision":"block","reason":"%s"}' "$error"; fi
    exit 0 ;;
  *) exit 1 ;;
esac
printf '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"%s"}}' "sheriff hook could not $what: $why"
