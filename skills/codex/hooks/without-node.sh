#!/bin/sh
# What the command of each of the agent's hooks runs where Node.js cannot run hook.mjs, or where hook.mjs fails
# (s-u29jvhueah3b2cp): `sh without-node.sh <kind>`, with the same <kind> as hook.mjs. It acts only in a repository whose root
# contains sheriff.config.json. When a session starts, it turns the git hooks on (s-jgcveum8dwdnyzr) and, where
# Node.js is missing or too old, has the agent tell the user so (s-3pn9jcjwsuhs649). Before an edit, before a shell command and after either of
# them, it answers with an error (s-zgt989rnrc9nvhj), in the JSON that the harness reads.
#
# Copilot (s-4h648t7483wv67w), Cursor (s-th8crfjnkbugbzy), Grok Build (s-5yejpmsuqsndd5z) and Antigravity (s-zxj7zu5attznvtd) run
# the plugin for Claude Code too, each with a hook protocol of its own. This script tells them apart as harness.mjs does.
#
# A command declared to Cursor or to Grok Build always runs this script through git, and passes the result of hook.mjs as a second
# argument. Where hook.mjs has succeeded, this script does nothing. A command declared to Antigravity runs this script through git
# only where hook.mjs cannot run or has failed, and passes --agent antigravity after the kind (s-22swtqvtgs8249j).
here=$(dirname "$0")
kind=$1
if [ -n "$2" ]; then
  case $2 in 0 | True) exit 0 ;; esac
  # git may set variables that name the repository in which it runs. That repository is not always the project's. In Antigravity,
  # git is given --git-dir=none, and sets GIT_DIR to that value.
  unset GIT_DIR
  unset $(git rev-parse --local-env-vars)
fi
project=. harness=
if [ "$(cat "$here/../agent" 2>/dev/null)" = claude ]; then
  if [ "$2" = --agent ]; then
    harness=$3
  elif [ -n "$COPILOT_PLUGIN_ROOT" ]; then
    harness=copilot project=${COPILOT_PROJECT_DIR:-.}
  elif [ -n "$GROK_PLUGIN_ROOT" ]; then
    harness=grok
  elif [ -n "$CURSOR_PLUGIN_ROOT" ]; then
    harness=cursor project=${CURSOR_PROJECT_DIR:-.}
  fi
fi
[ -z "$harness" ] && [ "$kind" = session-start ] && project=${CLAUDE_PROJECT_DIR:-.}
# The file in which the text written when this session started waits in Grok Build for a hook that can hand it to the agent.
waiting=
if [ "$harness" = grok ] && [ -n "$CLAUDE_PLUGIN_DATA" ]; then
  case $GROK_SESSION_ID in "" | *[!A-Za-z0-9_-]*) ;; *) waiting=$CLAUDE_PLUGIN_DATA/sessions/$GROK_SESSION_ID ;; esac
fi
# Prints the text $1 as the content of a JSON string.
escaped() {
  printf '%s\n' "$1" | LC_ALL=C tr '\t\r' '  ' | LC_ALL=C tr -d '\000-\010\013-\037' | sed 's/\\/\\\\/g; s/"/\\"/g' | awk '{ printf "%s%s", (NR > 1 ? "\\n" : ""), $0 }'
}
# Prints the string that the field $1 of the hook's input holds, as JSON writes it, after the character =. Prints nothing where there is no such
# field. Inside a string, JSON puts a backslash before each quotation mark, so the name of a field is never found in the text of a value.
field() {
  printf '%s' "$input" | LC_ALL=C tr -d '\r\n' | LC_ALL=C awk -v name="\"$1\"" '
    match($0, name "[ \t]*:[ \t]*\"([^\"\\\\]|\\\\.)*\"") {
      value = substr($0, RSTART + length(name), RLENGTH - length(name) - 1)
      sub(/^[ \t]*:[ \t]*"/, "", value)
      printf "=%s", value
    }'
}
# Prints the path that JSON writes as the string $1. Antigravity writes a backslash as two, and &, < and > as \u0026, \u003c and \u003e.
path() {
  printf '%s\n' "$1" | LC_ALL=C awk '{
    while (match($0, /\\(["\\\/]|u00[2-7][0-9a-fA-F])/)) {
      char = substr($0, RSTART + 1, 1)
      if (char == "u") char = sprintf("%c", 16 * substr($0, RSTART + 4, 1) + index("123456789abcdef", tolower(substr($0, RSTART + 5, 1))))
      printf "%s%s", substr($0, 1, RSTART - 1), char
      $0 = substr($0, RSTART + RLENGTH)
    }
    print
  }'
}
# Writes the text $1 for the agent, in the form that the harness reads when a session starts. Copilot and Cursor read the same
# form after an edit or a shell command.
tell() {
  case $harness in
    copilot) printf '{"additionalContext":"%s"}' "$(escaped "$1")" ;;
    cursor) printf '{"additional_context":"%s"}' "$(escaped "$1")" ;;
    grok)
      [ -n "$waiting" ] && mkdir -p "$(dirname "$waiting")" && printf '%s\n' "$1" > "$waiting"
      printf '{"systemMessage":"%s"}' "$(escaped "$1")" ;;
    antigravity) printf '{"injectSteps":[{"systemMessage":{"systemMessage":"%s"}}]}' "$(escaped "$1")" ;;
    *) printf '%s\n' "$1" ;;
  esac
}
# Writes what a hook that has nothing to tell the harness writes. Cursor treats a hook that writes nothing as failed, and Antigravity expects a JSON object.
nothing() {
  case $harness in cursor | antigravity) printf '{}' ;; esac
}
# What could not be done, for the error with which the script answers.
case $kind in
  before-edit) what="judge the edit, which is therefore refused" ;;
  before-command) what="judge the shell command, which is therefore refused" ;;
  after-edit) what="run the checks after the edit or the shell command" ;;
  session-start) what= ;;
  *) exit 1 ;;
esac
# In Antigravity, only the hook's input names the project. Where it does not, an edit or a shell command is refused, since nobody can
# tell whether the project uses SpecSheriff. The same holds where the input names a folder that cannot be found.
if [ "$harness" = antigravity ]; then
  input=$(cat)
  cwd=$(field cwd)
  [ "$cwd" != "=" ] || { nothing; exit 0; }
  project=$(path "${cwd#=}")
  if [ -z "$cwd" ] || [ ! -d "$project" ]; then
    case $kind in
      before-*) printf '{"decision":"deny","reason":"sheriff hook could not %s: Antigravity passed no input whose field cwd names an existing folder, in which the agent works"}' "$what" ;;
      *) nothing ;;
    esac
    exit 0
  fi
fi
root=$(git -C "$project" rev-parse --show-toplevel 2>/dev/null) || { nothing; exit 0; }
[ -f "$root/sheriff.config.json" ] || { nothing; exit 0; }
if [ "$kind" = session-start ]; then
  told=
  hooks=$(git -C "$root" config core.hooksPath)
  if [ -z "$hooks" ]; then
    git -C "$root" config core.hooksPath .githooks && told="SpecSheriff: the git hooks are turned on: core.hooksPath is .githooks"
  fi
  # Where the version of Node.js is not the cause, the harness shows the failure and what hook.mjs wrote to standard error. Antigravity
  # reads the answer only where the exit code is 0.
  notice=$(sh "$here/check-node.sh")
  text=$told
  [ -n "$notice" ] && text="$told${told:+
}$notice"
  if [ -n "$text" ]; then tell "$text"; else nothing; fi
  [ -n "$notice" ] || [ "$harness" = antigravity ] || exit 1
  exit 0
fi
if command -v node >/dev/null 2>&1; then why="the hook's script failed"; else why="Node.js is missing"; fi
reason="sheriff hook could not $what: $why"
# The text written when the session started is taken only once: of two hooks that run at the same time, only one can rename the file.
kept=
if [ -n "$waiting" ] && mv "$waiting" "$waiting.$$" 2>/dev/null; then
  kept=$(cat "$waiting.$$")
  rm -f "$waiting.$$"
fi
case $kind-$harness in
  after-edit-copilot | after-edit-cursor) tell "$reason" ;;
  after-edit-antigravity)
    result=$(field result)
    printf '{"overwriteResult":"%s\\n\\n%s"}' "${result#=}" "$reason" ;;
  after-edit-*)
    printf '{"decision":"block","reason":"%s"' "$reason"
    [ -z "$kept" ] || printf ',"hookSpecificOutput":{"hookEventName":"PostToolUse","additionalContext":"%s"}' "$(escaped "$kept")"
    printf '}' ;;
  *-antigravity) printf '{"decision":"deny","reason":"%s"}' "$reason" ;;
  *-cursor) printf '{"permission":"deny","user_message":"%s","agent_message":"%s"}' "$reason" "$reason" ;;
  *)
    [ -z "$kept" ] || reason=$(escaped "$reason

$kept")
    printf '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"%s"}}' "$reason" ;;
esac
