import { test } from "node:test";
import assert from "node:assert/strict";
import { bypassesHooks } from "../../src/bypass-command.ts";

const words = (command: string) => [command.split(" ")];
const denies = (commands: string[]) => {
  for (const command of commands) assert.ok(bypassesHooks(words(command)), command);
};
const allows = (commands: string[]) => {
  for (const command of commands) assert.ok(!bypassesHooks(words(command)), command);
};

test("@spec s-jgn5784wyv78tg7 treats --no-verify, and each abbreviation of it that is at least as long as --no-v, as an instruction to git to bypass the git hooks", () => {
  denies(["git push --no-verify", "git commit --no-verify -m x", "git commit --no-veri", "git commit --no-v", "git merge --no-verify topic"]);
  allows(["git commit --no-", "git commit --no-verbose", "git commit --no-verify=x", "git push --verify"]);
});

test("@spec s-jgn5784wyv78tg7 treats as a bypass a word after the subcommand commit that begins with a single - followed by a letter and in which n comes before each of the letters m, F, C, c, t, u and S that the word contains", () => {
  denies(["git commit -n", "git commit -an", "git commit -nm x", "git commit -anm x", "git commit -m x -n", "git commit -nu"]);
  allows(["git commit -un", "git commit -Sn", "git commit -mn", "git commit -Fn", "git commit -Cn", "git commit -cn", "git commit -tn", "git commit --dry-run", "git commit -a", "git status -n", "git log -n 3"]);
});

test("@spec s-jgn5784wyv78tg7 treats as a bypass the option -c followed by a word that begins with core.hooksPath, regardless of letter case, and differs from core.hooksPath=.githooks", () => {
  denies(["git -c core.hooksPath=/dev/null commit", "git -c CORE.HOOKSPATH=x commit", "git -c core.hooksPath commit", "git -C repo -c core.hooksPath= push"]);
  allows(["git -c core.hooksPath=.githooks commit", "git -c user.name=x commit"]);
});

test("@spec s-jgn5784wyv78tg7 treats as a bypass the option --config-env with a value that begins with core.hooksPath, whether the value is in the next word or follows =", () => {
  denies(["git --config-env=core.hooksPath=HOOKS commit", "git --config-env core.hooksPath=HOOKS commit", "git --config-env=Core.HooksPath=H push"]);
  allows(["git --config-env=user.name=NAME commit", "git --config-env user.name=NAME commit"]);
});

test("@spec s-jgn5784wyv78tg7 treats as a bypass the subcommand config with the key core.hooksPath where the key is followed by a word other than .githooks or where the command also contains --unset, --unset-all or unset", () => {
  denies([
    "git config core.hooksPath /tmp/hooks",
    "git config --local core.hooksPath x",
    "git config set core.hooksPath x",
    "git config --unset core.hooksPath",
    "git config --unset-all CORE.hookspath",
    "git config unset core.hooksPath",
  ]);
  allows(["git config core.hooksPath .githooks", "git config --get core.hooksPath", "git config core.hooksPath", "git config --unset user.name"]);
});

test("@spec s-jgn5784wyv78tg7 treats as a bypass the subcommand config with --remove-section, remove-section, --rename-section or rename-section followed by the section named core, regardless of letter case", () => {
  denies(["git config --remove-section core", "git config remove-section CORE", "git config --rename-section core old", "git config rename-section Core old"]);
  allows(["git config --remove-section user", "git config --rename-section user core"]);
});

test("@spec s-jgn5784wyv78tg7 treats a word as git when its last path component, after any / or \\, is git or git.exe, regardless of letter case, and treats the words after it as git's arguments", () => {
  denies(["/usr/bin/git commit -n", "C:\\Git\\cmd\\GIT.EXE commit -n", "Git.exe push --no-verify", "env X=1 git commit -n", "sudo git push --no-verify"]);
  allows(["gitk --no-verify", "git-lfs push --no-verify", "digit commit -n", "echo --no-verify"]);
});

test("@spec s-jgn5784wyv78tg7 treats as git's subcommand the first argument after git's options and after the values that the options -C, -c, --git-dir, --work-tree, --namespace, --config-env and --attr-source take", () => {
  denies([
    "git -C repo commit -n",
    "git --git-dir .git commit -n",
    "git --git-dir=.git commit -n",
    "git --work-tree . commit -n",
    "git --namespace ns commit -n",
    "git --attr-source HEAD commit -n",
    "git --config-env user.name=NAME commit -n",
    "git -c user.name=x commit -n",
    "git --no-pager commit -n",
  ]);
  allows(["git -C commit status -n", "git -c commit log -n"]);
});

test("@spec s-jgn5784wyv78tg7 treats no other call to git as a bypass, and judges each simple command on its own", () => {
  assert.ok(!bypassesHooks([["git", "commit", "-m", "Refuse --no-verify"]]));
  assert.ok(!bypassesHooks([["git", "push"], ["echo", "--no-verify"]]));
  assert.ok(!bypassesHooks([]));
  assert.ok(bypassesHooks([["npm", "test"], ["git", "commit", "-anm", "Fix the parser"]]));
});
