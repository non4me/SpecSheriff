#!/bin/sh
# Runs the agent's hook before-edit with Node.js, or without it where Node.js cannot run the hook's script.
here=$(dirname "$0")
node "$here/hook.mjs" before-edit || sh "$here/without-node.sh" before-edit
