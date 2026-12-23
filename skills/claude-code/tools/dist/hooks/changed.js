// What changed since the agent's hook after an edit last ran the checks, and the record of what they last ran against
// (s-hcmpjmwtgfwzncu). The record is kept in the clone's git directory, so that each clone keeps its own.
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { matchesGlob } from "../glob.js";
const git = (root, ...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"] });
/** The record of the state that the checks last ran against, and the state saved before they began, both in the clone's git directory. */
function files(root) {
    const dir = git(root, "rev-parse", "--absolute-git-dir").trim();
    return { noted: join(dir, "sheriff-noted.json"), kept: join(dir, "sheriff-snapshot.json") };
}
function present(root) {
    let head = "";
    try {
        head = git(root, "rev-parse", "--verify", "-q", "HEAD").trim();
    }
    catch { }
    const paths = git(root, "status", "--porcelain=v1", "-z", "--untracked-files=all", "--no-renames")
        .split("\0").filter(Boolean).map((line) => line.slice(3));
    // Git lists a submodule, or a git repository nested in the working tree, as one folder. Git cannot hash a folder, so the
    // state records it as a folder.
    const folder = (p) => {
        try {
            return lstatSync(join(root, p)).isDirectory();
        }
        catch {
            return false;
        }
    };
    const there = paths.filter((p) => existsSync(join(root, p)) && !folder(p));
    const hashes = there.length
        ? execFileSync("git", ["hash-object", "--stdin-paths"], { cwd: root, input: there.join("\n"), encoding: "utf8", maxBuffer: 1 << 28 }).trim().split("\n")
        : [];
    return { head, files: Object.fromEntries(paths.map((p) => [p, there.includes(p) ? hashes[there.indexOf(p)] : folder(p) ? "folder" : "gone"])) };
}
/**
 * The kinds of file that differ from what was last recorded, or null where nothing differs. Where nothing is recorded, or the
 * record cannot be read, every kind differs. A run may save a state and end before it records
 * that state. Such a state is dropped.
 */
export function differs(root) {
    const { noted, kept } = files(root);
    rmSync(kept, { force: true });
    const now = present(root);
    let was = null;
    try {
        was = JSON.parse(readFileSync(noted, "utf8"));
    }
    catch { }
    if (!was?.files)
        return { spec: true, tags: true, generator: true };
    const changed = new Set();
    for (const p of new Set([...Object.keys(now.files), ...Object.keys(was.files)]))
        if (now.files[p] !== was.files[p])
            changed.add(p);
    if (now.head !== was.head) {
        // Without --no-renames, git would list only the new path of a moved file, and a file moved out of specs/ would go unnoticed.
        try {
            for (const p of git(root, "diff", "-z", "--name-only", "--no-renames", was.head, now.head).split("\0").filter(Boolean))
                changed.add(p);
        }
        catch {
            changed.add("specs/");
        }
    }
    // A last commit that differs from the recorded one calls for the checks even where no file differs, as after an empty commit.
    if (!changed.size && now.head === was.head)
        return null;
    let generators = [];
    let read = [];
    try {
        const settings = JSON.parse(readFileSync(join(root, "sheriff.config.json"), "utf8"));
        generators = (settings.generators ?? []).flatMap((g) => g.code ?? []);
        const own = [...(settings.checks ?? []), ...(settings.generators ?? [])];
        read = [...(settings.code ?? []), ...(settings.tests ?? []), ...own.flatMap((t) => [...(t.code ?? []), ...(t.tests ?? [])])];
    }
    catch { }
    const paths = [...changed];
    return {
        spec: paths.some((p) => p.startsWith("specs/") || p === "sheriff.config.json"),
        tags: paths.some((p) => p === "sheriff.bindings.json" || read.some((g) => matchesGlob(p, g))),
        generator: paths.some((p) => generators.some((g) => matchesGlob(p, g))),
    };
}
/** Saves the current state, taken before the checks begin, so that a file changed while they run is not treated as checked. */
export function snapshot(root) {
    writeFileSync(files(root).kept, JSON.stringify(present(root)));
}
/** Records the state saved by `snapshot`, or the current state where none was saved, as the state that the checks last ran against. */
export function note(root) {
    const { noted, kept } = files(root);
    if (existsSync(kept))
        renameSync(kept, noted);
    else
        writeFileSync(noted, JSON.stringify(present(root)));
}
