#!/bin/bash
# Rehearsal of 0.7.0, round 3, step 5, after round3-saloon.sh: the terms and RecordTypes that the upgrade made drafts are
# approved with the release's sheriff, as the agent will approve them in the real saloon on the owner's behalf, and the
# upgrade is committed through the release's git hooks in the clone ~/s070, which is never pushed.
export NVM_DIR="$HOME/.nvm"; [ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"
export PATH="$HOME/.local/bin:$PATH"
H="$(dirname "$0")"
D=~/.claude/plugins/data/specsheriff-specsheriff-marketplace
cd ~/s070 || exit 1
for k in term RecordType; do
  for s in $(node "$H/drafts.mjs" . --sids $k); do echo "$k $s: $(node $D/dist/cli.js approve $s 2>&1 | tail -1)"; done
done
echo "=== drafts after the approvals"
node "$H/drafts.mjs" .
git add -A
git commit -qF "$H/saloon-trial-msg-bare.txt" > ~/s070-commit.out 2>&1; echo "commit exit $?"
grep -v "^written" ~/s070-commit.out | head -80
git log --oneline -1; git status --short | head
