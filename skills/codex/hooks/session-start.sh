#!/bin/sh
# Runs the agent's hook session-start with Node.js, or without it where Node.js cannot run the hook's script.
here=$(dirname "$0")
node "$here/hook.mjs" session-start || sh "$here/without-node.sh" session-start
