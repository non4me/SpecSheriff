#!/bin/sh
# Runs the agent's hook before-command with Node.js, or without it where Node.js cannot run the hook's script.
here=$(dirname "$0")
node "$here/hook.mjs" before-command || sh "$here/without-node.sh" before-command
