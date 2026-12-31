import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";

export interface Line {
  line: number;
  text: string;
}

export interface FileChange {
  path: string;
  /** The path it had before the commit, where it had one. */
  before?: string;
  added: Line[];
  removed: Line[];
}

const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

/**
 * Runs git in the repository. By default, git writes a path with non-ASCII characters in double quotes, with octal
 * escapes. Here it writes such a path as the file system stores it.
 * On Windows, when a process with no console, such as the `sheriff view` process, starts a console program without the
 * `windowsHide` option, Windows creates a new console for that program. Creating that console makes each start of git much
 * slower than a start with the option.
 */
export function git(root: string, ...args: string[]): { ok: boolean; out: string } {
  const run = spawnSync("git", ["-c", "core.quotePath=false", ...args], { cwd: root, encoding: "utf8", maxBuffer: 1 << 28, windowsHide: true });
  return { ok: run.status === 0, out: run.stdout ?? "" };
}

/**
 * A path as git writes it in the header of a diff. Git puts a path that contains a double-quote character, a backslash or a
 * control character in double quotes, with C-style escapes, which this function undoes.
 */
function unquoted(path: string): string {
  if (!path.startsWith('"') || !path.endsWith('"')) return path;
  const escapes: Record<string, number> = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13, '"': 34, "\\": 92 };
  const bytes: number[] = [];
  for (let i = 1; i < path.length - 1; i++) {
    if (path[i] !== "\\") {
      bytes.push(...Buffer.from(path[i]!, "utf8"));
      continue;
    }
    const next = path[++i]!;
    if (/[0-7]/.test(next)) {
      bytes.push(parseInt(path.slice(i, i + 3), 8));
      i += 2;
    } else bytes.push(escapes[next] ?? next.charCodeAt(0));
  }
  return Buffer.from(bytes).toString("utf8");
}

/** The paths that a file has before and after a change, read from the section that git prints for this file in a diff. */
export function pathsIn(section: string): { before: string; path: string } {
  const [from, to] = ["from", "to"].map((side) => new RegExp(`\\nrename ${side} (.*)\\n`).exec(section)?.[1]);
  if (from !== undefined && to !== undefined) return { before: unquoted(from), path: unquoted(to) };
  // For a file that is not renamed, the header contains the same path twice: `a/<path> b/<path>`. So the path is in the first half of this text.
  const both = section.slice("diff --git ".length, section.indexOf("\n"));
  const path = unquoted(both.slice(0, (both.length - 1) / 2)).slice(2);
  return { before: path, path };
}

/** What a commit is compared with: the commit that `ref` names, by default the last one, or the empty tree where there is none. */
export function base(root: string, ref = "HEAD"): string {
  return git(root, "rev-parse", "--verify", "-q", ref).ok ? ref : EMPTY_TREE;
}

/** The contents of the file in the commit that `ref` names, by default the last one, or null where that commit does not contain the file. */
export function before(root: string, path: string, ref = "HEAD"): string | null {
  const shown = git(root, "show", `${base(root, ref)}:${path}`);
  return shown.ok ? shown.out : null;
}

/**
 * The files named in a listing made by git. Git lists a git repository nested in the working tree, such as a worktree
 * kept inside the project, as its folder followed by a slash. Such a folder is not a file of the repository, so it is left out.
 */
export const listedFiles = (out: string): string[] => out.split("\0").filter((p) => p && !p.endsWith("/"));

/** The files of the working tree git does not ignore, with forward slashes. */
export function trackedFiles(root: string): string[] {
  const listed = git(root, "ls-files", "-z", "--cached", "--others", "--exclude-standard");
  return [...new Set(listedFiles(listed.out))].sort();
}

/**
 * The commit being made: the differences, line by line, between the working tree and the commit that `ref` names, by default the last one. A file
 * that git does not know yet counts as added in full. Where git fails, this function throws. If it returned nothing instead, the checks would pass
 * a commit that they have not read.
 */
export function changes(root: string, ref = "HEAD"): FileChange[] {
  const out: FileChange[] = [];
  let current: FileChange | null = null;
  let oldAt = 0;
  let newAt = 0;
  // Whether the lines read so far for the current file include its first hunk. A line of a hunk that starts with `--- ` or
  // `+++ `, such as a removed line `-- note`, is a line of the file and not one of its headers.
  let inHunk = false;
  const diff = git(root, "diff", base(root, ref), "-U0", "-M", "--no-color", "--no-ext-diff");
  if (!diff.ok) throw new Error("git diff failed, so the SpecSheriff tools cannot tell what has changed");
  for (const raw of diff.out.split("\n")) {
    if (raw.startsWith("diff --git ")) {
      const m = / ("b\/(?:[^"\\]|\\.)*"|b\/.*)$/.exec(raw);
      current = { path: m ? unquoted(m[1]!).slice(2) : "", added: [], removed: [] };
      out.push(current);
      inHunk = false;
    } else if (!current) continue;
    else if (inHunk && (raw.startsWith("-") || raw.startsWith("+"))) {
      if (raw.startsWith("-")) current.removed.push({ line: oldAt++, text: raw.slice(1) });
      else current.added.push({ line: newAt++, text: raw.slice(1) });
    } else if (raw.startsWith("rename from ")) current.before = unquoted(raw.slice("rename from ".length));
    else if (raw.startsWith("+++ ")) current.path = raw === "+++ /dev/null" ? current.path : unquoted(raw.slice(4)).slice(2);
    else if (raw.startsWith("--- ")) {
      const was = unquoted(raw.slice(4)).slice(2);
      if (raw !== "--- /dev/null" && !current.before && was !== current.path) current.before = was;
    } else if (raw.startsWith("@@")) {
      const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw)!;
      oldAt = Number(m[1]);
      newAt = Number(m[2]);
      inHunk = true;
    }
  }
  for (const path of listedFiles(git(root, "ls-files", "-z", "--others", "--exclude-standard").out)) {
    // Only a regular file is read. Git stores a symbolic link as the path of its target, not as the content of its target.
    // This code skips a file removed after git listed it, and a file that cannot be read.
    let text: string;
    try {
      if (!lstatSync(join(root, path)).isFile()) continue;
      text = readFileSync(join(root, path), "utf8");
    } catch {
      continue;
    }
    const lines = text.split("\n");
    if (lines.at(-1) === "") lines.pop();
    out.push({ path, added: lines.map((text, i) => ({ line: i + 1, text })), removed: [] });
  }
  return out;
}
