import { test } from "node:test";
import assert from "node:assert/strict";
import { approvesNode } from "../../src/approve-command.ts";

test("@spec s-bv6sfnm7q65pwk2 counts a command as approving a node where one of its parts names the SpecSheriff tools, followed by the word approve and a word other than --withdraw", () => {
  for (const command of [
    "npx sheriff approve s-1",
    'node "D:/SpecSheriff/skills/claude-code/tools/dist/cli.js" approve s-1 s-2',
    "sheriff.cmd approve s-1",
    "& 'C:/tools/sheriff.ps1' approve s-1",
    "npx specsheriff-tools approve s-1",
    "git add -A && npx sheriff approve s-1",
    "npm test; npx sheriff  approve s-1",
    "npm test | tail -1 || npx sheriff approve s-1",
    "echo start\nnpx sheriff approve s-1",
  ]) assert.ok(approvesNode(command), command);
});

test("@spec s-bv6sfnm7q65pwk2 counts no other command as approving a node", () => {
  for (const command of [
    "npx sheriff approve --withdraw s-1",
    "npx sheriff approve",
    "npx sheriff approved s-1",
    "npx sheriff validate",
    "echo approve s-1",
    "npx sheriff show s-1 | grep approve",
    "npx sheriff reindex & echo approve s-1",
  ]) assert.ok(!approvesNode(command), command);
});
