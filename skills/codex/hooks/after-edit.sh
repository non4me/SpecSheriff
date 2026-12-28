#!/bin/sh
# Runs the agent's hook after-edit with Node.js, or without it where Node.js cannot run the hook's script.
here=$(dirname "$0")
node "$here/hook.mjs" after-edit || sh "$here/without-node.sh" after-edit
