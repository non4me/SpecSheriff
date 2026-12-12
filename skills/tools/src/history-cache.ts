import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { git } from "./diff.ts";

/** The pattern of a commit's full hash, as git prints it. */
export const HASH = /^[0-9a-f]{40,64}$/;
/** The size in bytes above which a cache file is ignored when it is read. A file that has grown past it is then replaced. */
const LIMIT = 64 << 20;

/**
 * What the SpecSheriff tools have read from git's history, cached in the repository's git directory so that each later run of
 * the tools reuses it. Only what depends on nothing but commits named by their full hashes is cached, since a full hash always
 * names the same commit, with the same files and the same ancestors:
 * - `outputs`: for each git command that names its commits by full hashes, keyed by the command's arguments, the hash of the
 *   command's output. The outputs themselves are in `texts`, keyed by those hashes, so that an output repeated for many commits
 *   is cached once.
 * - `picks`: for each option of `git log`, the commits that change files under `specs/` and that the option selects, newest
 *   first. Each of them is either the commit whose hash is held in the `base` field of the option's entry or one of that
 *   commit's ancestors.
 */
interface Cache {
  outputs: Record<string, string>;
  texts: Record<string, [boolean, string]>;
  picks: Record<string, { base: string; commits: string[] }>;
}

/** For each repository: its cache file, what this process has cached, and the options whose picks this process changed. */
const stores = new Map<string, { file: string; cache: Cache; changed: Set<string>; dirty: boolean }>();

function readCache(file: string): Cache {
  try {
    if (statSync(file).size > LIMIT) return empty();
    const data = JSON.parse(readFileSync(file, "utf8")) as Partial<Cache>;
    return { outputs: data.outputs ?? {}, texts: data.texts ?? {}, picks: data.picks ?? {} };
  } catch {
    return empty();
  }
}
const empty = (): Cache => ({ outputs: {}, texts: {}, picks: {} });

function store(root: string) {
  let found = stores.get(root);
  if (!found) {
    const dir = spawnSync("git", ["rev-parse", "--absolute-git-dir"], { cwd: root, encoding: "utf8", windowsHide: true });
    const file = dir.status === 0 ? join(dir.stdout.trim(), "specsheriff", "history.json") : "";
    found = { file, cache: file ? readCache(file) : empty(), changed: new Set(), dirty: false };
    if (!stores.size) process.once("exit", saveAll);
    stores.set(root, found);
  }
  return found;
}

/**
 * Writes what this process has cached into each repository's cache file. The file is read again first, so that what other
 * processes have written to it since this process read it is written back too. The file is replaced atomically, so that no
 * process reads it half-written. Where the file cannot be written, what this process has cached is lost, and a later run reads
 * it from git again.
 */
function saveAll(): void {
  for (const s of stores.values()) {
    if (!s.dirty || !s.file) continue;
    s.dirty = false;
    const disk = readCache(s.file);
    const picks = { ...disk.picks };
    for (const option of s.changed) picks[option] = s.cache.picks[option]!;
    const merged: Cache = { outputs: { ...disk.outputs, ...s.cache.outputs }, texts: { ...disk.texts, ...s.cache.texts }, picks };
    const temporary = `${s.file}.${process.pid}`;
    try {
      mkdirSync(join(s.file, ".."), { recursive: true });
      writeFileSync(temporary, JSON.stringify(merged));
      renameSync(temporary, s.file);
    } catch {
      rmSync(temporary, { force: true });
    }
  }
}

function markDirty(s: ReturnType<typeof store>): void {
  if (s.dirty) return;
  s.dirty = true;
  // A process that keeps running, such as the `sheriff view` process, writes its cache file when its current work is done.
  setTimeout(saveAll, 0).unref();
}

/**
 * Runs git the way the function `git` in `diff.ts` does, for a command whose output depends only on the commit `pin`, such as
 * `show <pin>:<path>`. Where `pin` is a full hash, the output is cached for later runs. Otherwise git runs every time.
 */
export function cachedGit(root: string, pin: string, ...args: string[]): { ok: boolean; out: string } {
  if (!HASH.test(pin)) return git(root, ...args);
  const s = store(root);
  const key = args.join("\0");
  const id = s.cache.outputs[key];
  const text = id === undefined ? undefined : s.cache.texts[id];
  if (text) return { ok: text[0], out: text[1] };
  const run = git(root, ...args);
  const newId = createHash("sha256").update(`${run.ok}\0${run.out}`).digest("hex").slice(0, 32);
  s.cache.outputs[key] = newId;
  s.cache.texts[newId] = [run.ok, run.out];
  markDirty(s);
  return run;
}

/** For each pair of commits, whether the commits after the first, up to and including the second, form a linear history. */
const lines = new Map<string, boolean>();

/** Whether every commit after `base`, up to and including `from`, has exactly one parent, the earliest of them having `base` as its parent. */
function inLine(root: string, base: string, from: string): boolean {
  const key = [root, base, from].join("\0");
  const known = lines.get(key);
  if (known !== undefined) return known;
  const listed = git(root, "rev-list", "--parents", `${base}..${from}`);
  const parents = new Map(listed.out.split("\n").filter(Boolean).map((l) => [l.split(" ")[0]!, l.split(" ").slice(1)] as const));
  let at = from;
  let seen = 0;
  while (listed.ok && at !== base && parents.get(at)?.length === 1) {
    at = parents.get(at)![0]!;
    seen++;
  }
  const line = listed.ok && at === base && seen === parents.size;
  lines.set(key, line);
  return line;
}

/**
 * The commits that change files under `specs/` and that the `git log` option given in the parameter `option` selects, newest
 * first, as `git log` lists them. Each of them is either the commit whose full hash is `from` or one of that commit's
 * ancestors. An empty `option` selects every such commit.
 *
 * A list cached for another commit, `base`, is reused if every commit after `base`, up to and including `from`, has exactly
 * one parent, the earliest of them having `base` as its parent. Of those commits, only the ones that the option selects are
 * then read from git. They come first in the list, followed by the cached commits. Otherwise the whole list is read from git.
 */
export function cachedPicks(root: string, from: string, option = ""): string[] {
  const s = store(root);
  const cached = s.cache.picks[option];
  if (cached?.base === from) return cached.commits;
  const log = (range: string) => git(root, "log", "--format=%H", ...(option ? [option] : []), range, "--", "specs/");
  let commits: string[] | undefined;
  if (cached && inLine(root, cached.base, from)) {
    const added = log(`${cached.base}..${from}`);
    if (added.ok) commits = [...added.out.split("\n").filter(Boolean), ...cached.commits];
  }
  if (!commits) {
    const all = log(from);
    if (!all.ok) return [];
    commits = all.out.split("\n").filter(Boolean);
  }
  s.cache.picks[option] = { base: from, commits };
  s.changed.add(option);
  markDirty(s);
  return commits;
}
