#!/usr/bin/env node
// What the commands `specsheriff` and `sheriff` of the npm package run (s-zdrpbbjuwna7w2w): `sheriff` from the SpecSheriff tools in the
// npm package. For `sheriff mcp`, `sheriff init` and `sheriff install`, this program also puts a copy of the SpecSheriff tools on the machine
// for the git hooks and for the project's plugin file for OpenCode or Pi, which cannot find the SpecSheriff tools in npm's cache.
//
// Everything that the program says goes to standard error, because the MCP server exchanges the messages of its protocol over standard output.
import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { cp, mkdir, readdir, rename, rm } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { real, within } from "./repository.ts";
import { compareReleases } from "./viewer-life.ts";

// Windows looks for a program in the current directory, here the project, before it looks on the PATH. This variable turns that off, so that
// no git.exe in a project runs in place of git. cli.ts sets it too, but this program runs git before cli.ts is loaded.
process.env.NoDefaultCurrentDirectoryInExePath = "1";

const say = (text: string) => process.stderr.write(`SpecSheriff: ${text}\n`);

const execute = promisify(execFile);

/** Runs git and returns what it prints, without the last line break. Where git fails, throws an error with what git said. */
async function git(...args: string[]): Promise<string> {
  try {
    return (await execute("git", args, { windowsHide: true })).stdout.replace(/\r?\n$/, "");
  } catch (error) {
    throw new Error((error as { stderr?: string }).stderr?.trim() || (error as Error).message);
  }
}

/** What git prints, or null where it fails, as it does where its configuration lacks the key that it is asked for. */
const asked = (...args: string[]) => git(...args).catch(() => null);

/** The version with which the `release` file of the SpecSheriff tools in `dir` begins, or null where `dir` holds no such file. */
const releaseOf = (dir: string) => (existsSync(join(dir, "release")) ? readFileSync(join(dir, "release"), "utf8").split(/\s/)[0]! : null);

/** Whether the process `id` is running. */
function running(id: number): boolean {
  try {
    process.kill(id, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * Copies the SpecSheriff tools in the folder `from`, with vendor/, to the folder `to`, if `to` contains no copy or a copy of a
 * lower version than that of the tools in `from` (s-9hc55sfxyaxudej). The copy is made in a folder beside `to`, whose name ends in the ID of this process, and
 * replaces `to` only once it is complete. Such folders left by processes that are no longer running are deleted. The copy gets an empty
 * node_modules/, because a git hook runs a copy of the SpecSheriff tools only where that folder exists (s-4mej6ccn7xu3d3p). The npm package itself cannot contain it, because npm does not pack empty folders.
 */
async function keepCopy(from: string, to: string): Promise<void> {
  const parent = dirname(to);
  await mkdir(parent, { recursive: true });
  const remove = (path: string) => rm(path, { recursive: true, force: true, maxRetries: 3 });
  for (const name of await readdir(parent)) {
    const left = /^(.+)\.(?:new|old)\.(\d+)$/.exec(name);
    if (left?.[1] === basename(to) && !running(Number(left[2]))) await remove(join(parent, name));
  }
  const own = releaseOf(from)!;
  const enough = () => {
    const kept = releaseOf(to);
    return kept !== null && compareReleases(kept, own) >= 0;
  };
  if (enough()) return;
  const [fresh, old] = [`${to}.new.${process.pid}`, `${to}.old.${process.pid}`];
  try {
    await cp(from, fresh, { recursive: true });
    await mkdir(join(fresh, "node_modules"), { recursive: true });
    // The earlier copy is moved aside whole, so that a git hook never finds a part of it.
    if (existsSync(to) && !enough()) await rename(to, old);
    if (!existsSync(to)) await rename(fresh, to);
  } catch (error) {
    // Another session that started at the same time may have made the copy first.
    if (!enough()) throw error;
  } finally {
    await remove(fresh);
    if (existsSync(to)) await remove(old);
  }
}

/** Records in the user's git configuration where the git hooks find the copy of the SpecSheriff tools (s-9hc55sfxyaxudej). */
async function record(folder: string): Promise<void> {
  const [key, path] = ["specsheriff.npmPluginData", folder.replaceAll("\\", "/")];
  for (let tries = 1; (await asked("config", "--global", "--get", key)) !== path; tries++) {
    try {
      await git("config", "--global", key, path);
    } catch (error) {
      // git locks the file while another process, such as another session that is starting, writes to it.
      if (tries === 5) throw error;
      await setTimeout(100);
    }
  }
}

/**
 * The root of the repository in which git works when it runs in `folder`, or null where git refuses to work there, as it does where the
 * repository belongs to another user of the computer. The result is null too where the repository does not contain `folder`: `.git` in any
 * folder can lead git to the repository of another folder. So the repository itself is asked which roots it has.
 */
async function rootOf(folder: string): Promise<string | null> {
  const named = await asked("-C", folder, "rev-parse", "--show-toplevel", "--absolute-git-dir", "--git-common-dir");
  const [root, directory, common] = (named ?? "").split(/\r?\n/);
  if (!root || !directory || !common || !within(folder, root)) return null;
  // git prints the common directory relative to the folder to which every link in `folder` leads.
  const repository = resolve(real(folder), common);
  const inRepository = (...args: string[]) => asked(`--git-dir=${repository}`, ...args);
  const recorded = await inRepository("config", "--get", "core.worktree");
  const listed = ((await inRepository("worktree", "list", "--porcelain")) ?? "").split(/\r?\n/).filter((line) => line.startsWith("worktree "));
  const roots = listed.map((line) => line.slice("worktree ".length));
  if (recorded !== null) roots.push(resolve(repository, recorded));
  if (roots.some((path) => real(path) === real(root))) return root;
  // A git directory that is outside the root and is not named `.git` need not record its root. git then takes for the root each folder whose
  // `.git` names that git directory.
  return recorded === null && real(directory) === real(repository) && basename(repository) !== ".git" ? root : null;
}

/** Turns the git hooks on in the repository in which the harness works (s-zzyezavpg3k69e6). */
async function turnGitHooksOn(): Promise<void> {
  const folder = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const root = await rootOf(folder);
  if (!root || !existsSync(join(root, "sheriff.config.json"))) return;
  if ((await asked("-C", folder, "config", "--get", "core.hooksPath")) !== null) return;
  await git("-C", folder, "config", "core.hooksPath", ".githooks");
  say(`the git hooks of ${root} are turned on: core.hooksPath is .githooks`);
}

/** Carries out one step in preparing the machine. Where that step fails, says why and returns false, so that the command that the user or the harness has started can run all the same. */
async function step(failure: string, work: () => Promise<void>): Promise<boolean> {
  try {
    await work();
    return true;
  } catch (error) {
    say(`${failure}: ${(error as Error).message}`);
    return false;
  }
}

const own = dirname(dirname(fileURLToPath(import.meta.url)));
const copy = join(homedir(), ".specsheriff", "tools");

/** Makes a copy of the SpecSheriff tools on this machine, and records the path to the copy for the git hooks. Returns whether both steps succeeded. */
async function prepare(): Promise<boolean> {
  const copied = await step("the git hooks, OpenCode and Pi may find no SpecSheriff tools, because the copy of the tools could not be made", () => keepCopy(own, copy));
  const recorded = await step("the git hooks may find no SpecSheriff tools, because the path to the copy could not be recorded in the user's git configuration", () => record(copy));
  return copied && recorded;
}

const command = process.argv[2];
if (command === "install") {
  process.exitCode = (await prepare()) ? 0 : 1;
} else {
  if (command === "init") await prepare();
  // The MCP server runs each command of the SpecSheriff tools with the script that its own process was started with.
  process.argv[1] = join(own, "dist", "cli.js");
  const ran = import("./cli.ts");
  if (command === "mcp") {
    await step("the git hooks could not be turned on", turnGitHooksOn);
    await prepare();
  }
  await ran;
}
