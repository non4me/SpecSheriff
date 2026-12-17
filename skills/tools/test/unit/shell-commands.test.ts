import { test } from "node:test";
import assert from "node:assert/strict";
import { simpleCommands } from "../../src/shell-commands.ts";

test("@spec s-wmzzwuqkjwdjx7m finds every simple command, including one inside a list of commands, a pipeline, a subshell or a command substitution", async () => {
  assert.deepEqual(await simpleCommands("npm test && (git add -A | cat); echo $(git status)", "bash"), [
    ["npm", "test"],
    ["git", "add", "-A"],
    ["cat"],
    ["echo", "$(git status)"],
    ["git", "status"],
  ]);
  assert.deepEqual(await simpleCommands("npm test; git add -A | Out-Null; echo $(git status); (git log)", "powershell"), [
    ["npm", "test"],
    ["git", "add", "-A"],
    ["Out-Null"],
    ["echo", "$(git status)"],
    ["git", "status"],
    ["git", "log"],
  ]);
});

test("@spec s-wmzzwuqkjwdjx7m resolves the quotation marks and escape characters of each word as the shell resolves them", async () => {
  assert.deepEqual(await simpleCommands(`git commit --no-""verify 'a b' "c\\"d" $'e\\'f' g\\ h \\-n \\\n  -q`, "bash"), [
    ["git", "commit", "--no-verify", "a b", 'c"d', "e'f", "g h", "-n", "-q"],
  ]);
  assert.deepEqual(await simpleCommands("git commit '--no-verify' \"a`\"b\" 'it''s' --no-`verify \"x\"\"y\"", "powershell"), [
    ["git", "commit", "--no-verify", 'a"b', "it's", "--no-verify", 'x"y'],
  ]);
  assert.deepEqual(await simpleCommands('& "C:\\Program Files\\Git\\bin\\git.exe" commit -n', "powershell"), [
    ["C:\\Program Files\\Git\\bin\\git.exe", "commit", "-n"],
  ]);
  assert.deepEqual(await simpleCommands("git --% commit --no-verify", "powershell"), [["git", "commit", "--no-verify"]]);
});

test("@spec s-wmzzwuqkjwdjx7m keeps the text of an expansion in a word as it is written", async () => {
  assert.deepEqual(await simpleCommands('git commit $FLAGS "--no-$X" ${Y}', "bash"), [["git", "commit", "$FLAGS", "--no-$X", "${Y}"]]);
  assert.deepEqual(await simpleCommands('git commit $flags "--no-$x"', "powershell"), [["git", "commit", "$flags", "--no-$x"]]);
});

test("@spec s-wmzzwuqkjwdjx7m treats neither the body of a here-document nor the target of a redirection as a word of the command", async () => {
  assert.deepEqual(await simpleCommands("git push > --no-verify", "bash"), [["git", "push"]]);
  assert.deepEqual(await simpleCommands("git commit -F msg.txt <<EOF\n--no-verify\nEOF", "bash"), [["git", "commit", "-F", "msg.txt"]]);
  assert.deepEqual(await simpleCommands("git push 2>&1 > push.log", "powershell"), [["git", "push"]]);
});

test("@spec s-wmzzwuqkjwdjx7m reads the simple commands that the parser finds when the text cannot be parsed completely", async () => {
  for (const shell of ["bash", "powershell"] as const) {
    assert.deepEqual(await simpleCommands("git commit --no-verify && (", shell), [["git", "commit", "--no-verify"]], shell);
  }
});
