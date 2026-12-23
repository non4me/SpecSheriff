import { spawnSync } from "node:child_process";
import { copyFileSync, lstatSync, mkdirSync, readdirSync, statSync, symlinkSync } from "node:fs";
import { dirname, join } from "node:path";
/** git's environment without the variables that point git at a repository, so that git finds the repository from its working directory. */
function unpointed(env = process.env) {
    const { GIT_DIR: _dir, GIT_WORK_TREE: _tree, ...rest } = env;
    return rest;
}
/** The paths that a git command prints, separated by NUL characters. Where git cannot be started, there are none. */
function paths(cwd, env, args, input) {
    const run = spawnSync("git", args, { cwd, env, input, encoding: "utf8", maxBuffer: 1 << 28 });
    return (run.stdout ?? "").split("\0").filter(Boolean);
}
/** Creates a link at `to` that points to `from`: a symbolic link, except on Windows, where a directory gets a junction and a file is copied. */
function link(from, to) {
    if (process.platform !== "win32")
        return symlinkSync(from, to);
    if (statSync(from, { throwIfNoEntry: false })?.isDirectory())
        symlinkSync(from, to, "junction");
    else
        copyFileSync(from, to);
}
/**
 * Places in `dir` each file and each directory outside `specs/` that git ignores in the working tree at `root` and would ignore in
 * `dir` (s-6xq3kzr8wfm2n7p). `dir` is a directory where the SpecSheriff tools run checks or generators. Each file or directory is
 * placed at the same path as in the working tree. For a file in the working tree, a link to that file is placed. For a directory
 * in the working tree, a directory is created in `dir`, and a link to each entry that the working tree's directory holds is placed
 * in the created directory. Since the created directory is a directory and not a link, a pattern such as `node_modules/` matches it,
 * and git does not list it as an untracked file. `env` is the environment in which git, run in `dir`, takes `dir` as its working
 * tree. By default, `env` points git at the repository at `root`. Returns the paths of the entries that it placed.
 */
export function placeIgnored(root, dir, env) {
    const listed = paths(root, unpointed(), ["ls-files", "-z", "-o", "-i", "--exclude-standard", "--directory"]).filter((p) => !p.startsWith("specs/"));
    if (!listed.length)
        return [];
    const gitDir = spawnSync("git", ["rev-parse", "--absolute-git-dir"], { cwd: root, env: unpointed(), encoding: "utf8" }).stdout.trim();
    const there = env ?? { ...unpointed(), GIT_DIR: gitDir, GIT_WORK_TREE: dir };
    const ignoredThere = new Set(paths(dir, there, ["check-ignore", "-z", "--no-index", "--stdin"], listed.join("\0") + "\0"));
    const placed = [];
    for (const entry of listed.sort()) {
        const path = entry.replace(/\/$/, "");
        if (!ignoredThere.has(entry) || placed.some((p) => path.startsWith(`${p}/`)))
            continue;
        const from = join(root, path);
        const to = join(dir, path);
        if (lstatSync(to, { throwIfNoEntry: false }))
            continue;
        try {
            mkdirSync(dirname(to), { recursive: true });
            if (entry.endsWith("/")) {
                mkdirSync(to);
                for (const name of readdirSync(from))
                    link(join(from, name), join(to, name));
            }
            else
                link(from, to);
            placed.push(path);
        }
        catch {
            // An entry that cannot be placed, such as a broken link on Windows, is skipped. Whatever needs that entry then fails, as it
            // would without the entry.
        }
    }
    return placed;
}
