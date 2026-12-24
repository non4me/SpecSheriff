import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { approvesNode } from "../../src/approve-command.ts";
import { REPO } from "../repo.ts";

const approves = (commands: string[]) => {
  for (const command of commands) assert.ok(approvesNode(command), JSON.stringify(command));
};
const doesNotApprove = (commands: string[]) => {
  for (const command of commands) assert.ok(!approvesNode(command), JSON.stringify(command));
};

/** The commands that the rule on the commands of `sheriff` lists, read from the specification. */
function commandsOfSheriff(): string[] {
  const texts: string[] = [];
  JSON.parse(readFileSync(join(REPO, "specs/_guidelines/tools.json"), "utf8"), function (key, value) {
    if (key === "text" && this.sid === "s-f5rz6b7dhxejjts") texts.push(value);
    return value;
  });
  assert.equal(texts.length, 1, "one node lists the commands");
  return [...texts[0]!.matchAll(/^- `sheriff ([\w-]+)`/gm)].map(([, command]) => command!);
}

test("@spec s-bv6sfnm7q65pwk2 considers a command to approve a node where the word approve comes right after a mention of the SpecSheriff tools", () => {
  approves([
    "npx sheriff approve s-1",
    'node "D:/SpecSheriff/skills/claude-code/tools/dist/cli.js" approve s-1 s-2',
    "sheriff.cmd approve s-1",
    "& 'C:/tools/sheriff.ps1' approve s-1",
    "npx specsheriff-tools approve s-1",
    'node "/home/u/plugin/hooks/sheriff.mjs" approve s-1',
    "node C:\\p\\node_modules\\specsheriff\\dist\\npm.js approve s-1",
    "npx sheriff approve",
    "sort -u sids.txt | xargs sheriff approve",
    "git grep -ho s-1 specs | xargs npx sheriff approve ",
    "(cd specs; git grep -l x | xargs sheriff approve)",
    "echo $(sort -u sids.txt | xargs sheriff approve)",
    "sort -u sids.txt | xargs sheriff approve>log.txt",
  ]);
});

test("@spec s-bv6sfnm7q65pwk2 considers a command to approve a node where a version, an option or anything else stands between a mention of the SpecSheriff tools and the word approve", () => {
  approves([
    "npx -y specsheriff@1.12.1 approve s-1",
    "npx specsheriff@latest approve s-1",
    'npx "specsheriff@^1.12" approve s-1',
    'npx specsheriff@"1.12.1" approve s-1',
    "npx specsheriff@npm:specsheriff@1.12.1 approve s-1",
    "npm exec sheriff -- approve s-1",
    "npm x sheriff -- approve s-1",
    "npm exec -y specsheriff@1.12.1 -- approve s-1",
    "npm exec specsheriff@1.12.1 --yes -- approve s-1",
    "npm exec sheriff --loglevel silent -- approve s-1",
    "pnpm dlx specsheriff@1.12.1 approve s-1",
    "bunx specsheriff@1.12.1 approve s-1",
  ]);
  // The word has to come after the mention.
  doesNotApprove(["echo approve s-1", "echo approve sheriff", "node approve-all.mjs s-1 s-2"]);
});

test("@spec s-bv6sfnm7q65pwk2 recognises sheriff and cli.js as mentions of the SpecSheriff tools regardless of letter case", () => {
  approves(["npx Sheriff approve s-1", "SHERIFF.CMD approve s-1", "node C:/p/tools/dist/CLI.JS approve s-1"]);
  doesNotApprove(["node tools/dist/client.js approve s-1", "npx sherif approve s-1"]);
});

test("@spec s-bv6sfnm7q65pwk2 recognises a variable as a mention of the SpecSheriff tools where an earlier part of the command contains sheriff or cli.js, regardless of letter case", () => {
  approves([
    'CLI=/c/p/tools/dist/cli.js; node "$CLI" approve s-1',
    'CLI=/c/p/tools/dist/cli.js\nnode "${CLI}" approve s-1',
    'CLI=/c/p/tools/dist/CLI.JS && node "$CLI" approve s-1',
    'S="npx Sheriff"; $S approve s-1',
    'S="npx sheriff"; cd specs; $S approve s-1',
    '$cli = "C:/p/tools/dist/cli.js"; node $cli approve s-1',
    '$env:CLI = "C:/p/tools/dist/cli.js"; node $env:CLI approve s-1',
  ]);
  doesNotApprove([
    'node "$CLI" approve s-1',
    'CLI=tools/other.js; node "$CLI" approve s-1',
    // The part that contains cli.js comes after the variable, not before it.
    'node "$CLI" approve s-1; echo tools/dist/cli.js',
    // Without a dollar sign, CLI is a word like any other.
    "CLI=/c/p/tools/dist/cli.js; echo CLI approve s-1",
  ]);
});

test("@spec s-bv6sfnm7q65pwk2 does not consider a command to approve a node where the word after approve is --withdraw", () => {
  doesNotApprove([
    "npx sheriff approve --withdraw s-1",
    "npx -y specsheriff@1.12.1 approve --withdraw s-1",
    'CLI=/c/p/tools/dist/cli.js; node "$CLI" approve --withdraw s-1',
    "xargs npx sheriff approve --withdraw < sids.txt",
    "(xargs npx sheriff approve --withdraw)",
    'npx sheriff approve "--withdraw" s-1',
  ]);
  approves([
    // Only the word right after approve withdraws an approval.
    "npx sheriff approve s-1 --withdraw",
    // Each occurrence of the word approve is judged on its own.
    "npx sheriff approve --withdraw s-1 approve",
    "npx sheriff approve --withdraw s-1; npx sheriff approve s-2",
  ]);
});

test("@spec s-bv6sfnm7q65pwk2 does not consider a command to approve a node where another command that sheriff accepts stands between the word approve and the nearest mention of the SpecSheriff tools before it", () => {
  const others = commandsOfSheriff().filter((command) => command !== "approve");
  assert.ok(others.includes("request-approval") && others.includes("validate"), others.join(", "));
  doesNotApprove([
    ...others.map((command) => `npx sheriff ${command} approve`),
    ...others.map((command) => `CLI=/c/p/tools/dist/cli.js; node "$CLI" ${command} --port 1 approve`),
    "npx sheriff request-approval s-1 --replacement",
    "npx sheriff request-approval s-1 --decision approve.txt",
    "npx -y specsheriff@1.12.1 show s-1 approve",
  ]);
  approves([
    // The nearest mention is the second one, and no other command stands after it.
    "npx sheriff show s-1 $(npx sheriff approve s-2)",
    // The word validate stands before the mention.
    "echo validate $(npx sheriff approve s-1)",
  ]);
});

test("@spec s-bv6sfnm7q65pwk2 separates the parts of a command at each ;, &, | and line break, except a line break right after a backslash or a backtick", () => {
  approves([
    "git add -A && npx sheriff approve s-1",
    "npm test; npx sheriff  approve s-1",
    "npm test | tail -1 || npx sheriff approve s-1",
    "echo start\nnpx sheriff approve s-1",
    // The line break ends the part, so --withdraw is not the word after approve.
    "npx sheriff approve\n--withdraw s-1",
    "npx sheriff approve\r\n--withdraw s-1",
    "npx sheriff \\\n  approve s-1",
    "npx sheriff `\n  approve s-1",
    "npx sheriff \\\r\n  approve s-1",
    "npx sheriff approve \\\n  s-1",
  ]);
  doesNotApprove([
    "npx sheriff approve \\\n  --withdraw s-1",
    "npx sheriff approve `\r\n  --withdraw s-1",
    "npx sheriff show s-1 | grep approve",
    "npx sheriff reindex & echo approve s-1",
    "npx sheriff\napprove s-1",
    "npx sheriff\r\napprove s-1",
    "npx sheriff ; approve s-1",
    "npx sheriff & approve s-1",
    "npx sheriff | approve s-1",
  ]);
});

test("@spec s-bv6sfnm7q65pwk2 separates the words of a part at any character other than letters, digits, _, -, . and /", () => {
  approves(["npx sheriff \\approve s-1", "npx sheriff `approve s-1", "npx sheriff 'approve' s-1", "npx sheriff --run=approve s-1", "npx sheriff (approve) s-1"]);
  doesNotApprove([
    "npx sheriff approved s-1",
    "npx sheriff approve2 s-1",
    "npx sheriff approve_all s-1",
    "npx sheriff --approve s-1",
    "npx sheriff approve.txt",
    "npx sheriff docs/approve",
    "npx sheriff préapprove s-1",
    "curl https://specsheriff.com/approve",
    "node --test sheriff/test/unit/approve.test.ts",
  ]);
});
