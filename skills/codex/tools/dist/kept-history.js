import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { git } from "./diff.js";
/** The pattern of a commit's full hash, as git prints it. */
export const HASH = /^[0-9a-f]{40,64}$/;
/** The size above which a file of kept lookups is neither read nor merged, so that the file cannot grow without limit. */
const LIMIT = 64 << 20;
/** For each repository: the file of its kept lookups, what this process has kept, and the options whose picks this process changed. */
const stores = new Map();
function readKept(file) {
    try {
        if (statSync(file).size > LIMIT)
            return empty();
        const data = JSON.parse(readFileSync(file, "utf8"));
        return { outputs: data.outputs ?? {}, texts: data.texts ?? {}, picks: data.picks ?? {} };
    }
    catch {
        return empty();
    }
}
const empty = () => ({ outputs: {}, texts: {}, picks: {} });
function store(root) {
    let found = stores.get(root);
    if (!found) {
        const dir = spawnSync("git", ["rev-parse", "--absolute-git-dir"], { cwd: root, encoding: "utf8", windowsHide: true });
        const file = dir.status === 0 ? join(dir.stdout.trim(), "specsheriff", "history.json") : "";
        found = { file, kept: file ? readKept(file) : empty(), changed: new Set(), dirty: false };
        if (!stores.size)
            process.once("exit", saveAll);
        stores.set(root, found);
    }
    return found;
}
/**
 * Writes what this process has kept into each repository's file. The file is read again first, and what other processes have
 * written to it since this process read it is kept too. The file is replaced in one step, so that no process reads it half
 * written. Where the file cannot be written, what this process has kept is lost, and a later run reads it from git again.
 */
function saveAll() {
    for (const s of stores.values()) {
        if (!s.dirty || !s.file)
            continue;
        s.dirty = false;
        const disk = readKept(s.file);
        const picks = { ...disk.picks };
        for (const option of s.changed)
            picks[option] = s.kept.picks[option];
        const merged = { outputs: { ...disk.outputs, ...s.kept.outputs }, texts: { ...disk.texts, ...s.kept.texts }, picks };
        const temporary = `${s.file}.${process.pid}`;
        try {
            mkdirSync(join(s.file, ".."), { recursive: true });
            writeFileSync(temporary, JSON.stringify(merged));
            renameSync(temporary, s.file);
        }
        catch {
            rmSync(temporary, { force: true });
        }
    }
}
function markDirty(s) {
    if (s.dirty)
        return;
    s.dirty = true;
    // A process that keeps running, such as the `sheriff view` process, writes the file once its current work is done.
    setTimeout(saveAll, 0).unref();
}
/**
 * Runs git as `git` in `diff.ts` does, for a command whose output depends only on the commit `pin`, such as
 * `show <pin>:<path>`. Where `pin` is a full hash, the output is kept for later runs. Otherwise git runs every time.
 */
export function keptGit(root, pin, ...args) {
    if (!HASH.test(pin))
        return git(root, ...args);
    const s = store(root);
    const key = args.join("\0");
    const id = s.kept.outputs[key];
    const text = id === undefined ? undefined : s.kept.texts[id];
    if (text)
        return { ok: text[0], out: text[1] };
    const run = git(root, ...args);
    const newId = createHash("sha256").update(`${run.ok}\0${run.out}`).digest("hex").slice(0, 32);
    s.kept.outputs[key] = newId;
    s.kept.texts[newId] = [run.ok, run.out];
    markDirty(s);
    return run;
}
/** For each pair of commits, whether the commits after the first, up to the second, form a single line. */
const lines = new Map();
/** Whether every commit after `base`, up to and including `from`, has exactly one parent, the earliest of them having `base` as its parent. */
function inLine(root, base, from) {
    const key = [root, base, from].join("\0");
    const known = lines.get(key);
    if (known !== undefined)
        return known;
    const listed = git(root, "rev-list", "--parents", `${base}..${from}`);
    const parents = new Map(listed.out.split("\n").filter(Boolean).map((l) => [l.split(" ")[0], l.split(" ").slice(1)]));
    let at = from;
    let seen = 0;
    while (listed.ok && at !== base && parents.get(at)?.length === 1) {
        at = parents.get(at)[0];
        seen++;
    }
    const line = listed.ok && at === base && seen === parents.size;
    lines.set(key, line);
    return line;
}
/**
 * The commits that change files under `specs/` and that `option` of `git log` selects, newest first, as `git log` lists them.
 * They are taken from the commit whose full hash is `from` and its ancestors. An empty `option` selects every such commit.
 * A list kept for an earlier commit is reused where the commits after that commit, up to `from`, form a single line. Only
 * those commits are then read from git. They come first in the list, followed by the commits kept. Otherwise the whole list
 * is read from git.
 */
export function keptPicks(root, from, option = "") {
    const s = store(root);
    const kept = s.kept.picks[option];
    if (kept?.base === from)
        return kept.commits;
    const log = (range) => git(root, "log", "--format=%H", ...(option ? [option] : []), range, "--", "specs/");
    let commits;
    if (kept && inLine(root, kept.base, from)) {
        const added = log(`${kept.base}..${from}`);
        if (added.ok)
            commits = [...added.out.split("\n").filter(Boolean), ...kept.commits];
    }
    if (!commits) {
        const all = log(from);
        if (!all.ok)
            return [];
        commits = all.out.split("\n").filter(Boolean);
    }
    s.kept.picks[option] = { base: from, commits };
    s.changed.add(option);
    markDirty(s);
    return commits;
}
