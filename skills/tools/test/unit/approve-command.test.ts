import { test } from "node:test";
import assert from "node:assert/strict";
import { approvesNode } from "../../src/approve-command.ts";

test("@spec s-bv6sfnm7q65pwk2 counts a command as approving a node where one of its parts names the SpecSheriff tools, followed by the word approve, unless the word after approve is --withdraw", () => {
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
    "npx sheriff approve",
    // The line break ends the part, so --withdraw is not the word after approve.
    "npx sheriff approve\n--withdraw s-1",
    "npx sheriff approve\r\n--withdraw s-1",
    "sort -u sids.txt | xargs sheriff approve",
    "git grep -ho s-1 specs | xargs npx sheriff approve ",
    "(cd specs; git grep -l x | xargs sheriff approve)",
    "echo $(sort -u sids.txt | xargs sheriff approve)",
    "sort -u sids.txt | xargs sheriff approve>log.txt",
  ]) assert.ok(approvesNode(command), command);
});

test("@spec s-bv6sfnm7q65pwk2 skips backslashes and backticks between the name of the SpecSheriff tools and the word approve, and does not split the command into parts at a line break right after a backslash or a backtick", () => {
  for (const command of [
    "npx sheriff \\\n  approve s-1",
    "npx sheriff `\n  approve s-1",
    "npx sheriff \\\r\n  approve s-1",
    "npx sheriff \\approve s-1",
    "npx sheriff `approve s-1",
    "npx sheriff approve \\\n  s-1",
  ]) assert.ok(approvesNode(command), JSON.stringify(command));
  assert.ok(!approvesNode("npx sheriff approve \\\n  --withdraw s-1"));
});

test("@spec s-bv6sfnm7q65pwk2 counts no other command as approving a node", () => {
  for (const command of [
    "npx sheriff approve --withdraw s-1",
    "xargs npx sheriff approve --withdraw < sids.txt",
    "(xargs npx sheriff approve --withdraw)",
    "npx sheriff approved s-1",
    "npx sheriff validate",
    "echo approve s-1",
    "npx sheriff show s-1 | grep approve",
    "npx sheriff reindex & echo approve s-1",
    // Each separator ends the part that names the SpecSheriff tools before the word approve.
    "npx sheriff\napprove s-1",
    "npx sheriff\r\napprove s-1",
    "npx sheriff ; approve s-1",
    "npx sheriff & approve s-1",
    "npx sheriff | approve s-1",
  ]) assert.ok(!approvesNode(command), command);
});

test("@spec s-bv6sfnm7q65pwk2 counts neither a call to sheriff request-approval nor a command that only starts a program, such as node approve-all.mjs, as approving a node", () => {
  for (const command of [
    "npx sheriff request-approval s-1 --replacement",
    "npx sheriff request-approval s-1 --decision approve.txt",
    "node approve-all.mjs s-1 s-2",
  ]) assert.ok(!approvesNode(command), command);
});
