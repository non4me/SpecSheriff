import { existsSync, readFileSync, readlinkSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, normalize, relative, resolve, sep } from "node:path";

/** A patch the tools cannot read, or cannot apply to the files it names. */
export class PatchError extends Error {}

/** One file an edit touches: its path from the root, what it holds before, and what after, null where the edit deletes it. */
export interface EditedFile {
  path: string;
  before: string;
  after: string | null;
}

/**
 * Whether a path from the repository's root, written with forward slashes, names a file outside the repository. On Windows, the
 * path to a file on another drive stays absolute. A folder inside the repository may have a name that begins with two dots.
 */
export const outside = (path: string) => path === ".." || path.startsWith("../") || isAbsolute(path);

/**
 * Whether a path names a file on another machine, as \\server\share\file does on Windows. Merely opening such a file sends the
 * user's credentials to that machine. A path that begins with \\?\ and a drive letter names a file on this machine.
 */
const onAnotherMachine = (path: string) => process.platform === "win32" && /^[\\/]{2}(?![?.][\\/][a-z]:[\\/])/i.test(path);

/**
 * The absolute path to the file that `path` names relative to the folder `folder`. Outside Windows, each `..` stays in the path, because it can
 * come after a link, and the system then resolves it from the folder that the link points to. Windows resolves each `..` before it
 * follows any link.
 */
export const absolute = (folder: string, path: string) =>
  process.platform === "win32" ? resolve(folder, path) : isAbsolute(path) ? path : `${resolve(folder)}/${path}`;

/**
 * The path under which the file system stores the file that `path` names. A link is followed even where the file that it points to does not
 * exist yet. The part of the path that does not exist yet stays as it is written. `links` limits how many such links are followed,
 * since links can point to one another in a circle.
 */
function realPath(path: string, links = 40): string {
  try {
    return realpathSync.native(path);
  } catch {
    const dir = dirname(path);
    if (dir === path) return path;
    try {
      const target = readlinkSync(path);
      if (links > 0) return realPath(absolute(realPath(dir, links - 1), target), links - 1);
    } catch {
      // not a link
    }
    return join(realPath(dir, links), basename(path));
  }
}

/**
 * The path from the repository's root to the file that the absolute path `path` names, with forward slashes. Several paths can
 * name the same file in the repository:
 * - a path through a link to a folder;
 * - a path whose letter case differs from that of the stored path;
 * - on Windows, a path that begins with \\?\.
 * For all of them, this function returns the one path under which the file system stores the file. Where the file itself lies outside the
 * repository, this function computes its result from `path` as it is written, with each `..` in it resolved. Where `path` begins
 * with the name of a machine and is, as written, outside the repository, this function does not access the file system (s-4d7neeqqdhspdfw).
 */
export function fromRoot(root: string, path: string): string {
  const between = (from: string, to: string) => relative(from, to).split(sep).join("/");
  const written = between(root, path);
  if (outside(written) && onAnotherMachine(path)) return written;
  const real = between(realPath(root), realPath(path));
  return outside(real) ? written : real;
}

/** Returns the path from the repository's root to the file that a path in an edit names, as `fromRoot` does. */
export type Locate = (path: string) => string;

/**
 * The ways to find the files that an edit names by the paths `paths`. Each path is relative to `folder` unless it is absolute. Where a
 * `..` comes after a link, there are two ways, because an agent's tool may resolve the `..` itself, without following the link, or leave it
 * to the system, which follows the link first. The edit is then judged in both ways (s-4d7neeqqdhspdfw).
 */
export function readings(root: string, folder: string, paths: string[]): Locate[] {
  const written: Locate = (path) => fromRoot(root, normalize(absolute(folder, path)));
  const followed: Locate = (path) => fromRoot(root, absolute(folder, path));
  return paths.every((path) => written(path) === followed(path)) ? [written] : [written, followed];
}

interface Hunk {
  kind: "add" | "delete" | "update";
  path: string;
  moveTo?: string;
  lines: string[];
}

interface Chunk {
  context?: string;
  old: string[];
  new: string[];
  atEnd: boolean;
}

/** The hunks of a patch in Codex's format, from `*** Begin Patch` to `*** End Patch`, one per file. */
function readPatch(text: string): Hunk[] {
  const lines = text.replaceAll("\r\n", "\n").split("\n");
  while (lines.length && !lines.at(-1)!.trim()) lines.pop();
  if (lines[0]?.trim() !== "*** Begin Patch" || lines.at(-1)?.trim() !== "*** End Patch") {
    throw new PatchError("cannot read the patch: it does not run from *** Begin Patch to *** End Patch");
  }
  const hunks: Hunk[] = [];
  for (const line of lines.slice(1, -1)) {
    const file = /^\*\*\* (Add|Delete|Update) File: (.+)$/.exec(line);
    const move = /^\*\*\* Move to: (.+)$/.exec(line);
    const last = hunks.at(-1);
    if (file) hunks.push({ kind: file[1]!.toLowerCase() as Hunk["kind"], path: file[2]!.trim(), lines: [] });
    else if (move && last?.kind === "update" && !last.moveTo && !last.lines.length) last.moveTo = move[1]!.trim();
    else if (!last || (line.startsWith("*** ") && line !== "*** End of File")) throw new PatchError(`cannot read the patch at the line: ${line}`);
    else last.lines.push(line);
  }
  if (!hunks.length) throw new PatchError("cannot read the patch: it names no file");
  for (const h of hunks) {
    if (h.kind === "add" && h.lines.some((l) => !l.startsWith("+"))) throw new PatchError(`cannot read the patch: a line of the file it adds, ${h.path}, does not open with +`);
    if (h.kind === "delete" && h.lines.length) throw new PatchError(`cannot read the patch: it gives lines to the file it deletes, ${h.path}`);
  }
  return hunks;
}

/** The paths that a patch names, as the patch gives them. */
export const patchPaths = (patch: string) => readPatch(patch).flatMap((h) => (h.moveTo ? [h.path, h.moveTo] : [h.path]));

/** The chunks of an update: each the lines it finds, the lines it puts in their place, and the line it is found after. */
function chunksOf(hunk: Hunk): Chunk[] {
  const chunks: Chunk[] = [];
  let current: Chunk | undefined;
  for (const line of hunk.lines) {
    const header = /^@@(?: (.+))?$/.exec(line.trimEnd());
    if (header) {
      chunks.push((current = { context: header[1], old: [], new: [], atEnd: false }));
      continue;
    }
    if (line === "*** End of File") {
      if (!current) throw new PatchError(`cannot read the patch: *** End of File ends no change to ${hunk.path}`);
      current.atEnd = true;
      continue;
    }
    if (!current) chunks.push((current = { old: [], new: [], atEnd: false }));
    const body = line.slice(1);
    if (line === "" || line.startsWith(" ")) current.old.push(body), current.new.push(body);
    else if (line.startsWith("-")) current.old.push(body);
    else if (line.startsWith("+")) current.new.push(body);
    else throw new PatchError(`cannot read the patch at the line: ${line}`);
  }
  return chunks;
}

/**
 * The index in `lines` at which `pattern` begins, or -1 if `pattern` occurs nowhere. The search begins at the index `from`. If `atEnd` is true, it
 * looks only at the end of `lines`. It compares the lines exactly, then ignoring trailing whitespace, then ignoring leading and trailing whitespace.
 */
function seek(lines: string[], pattern: string[], from: number, atEnd: boolean): number {
  for (const same of [(s: string) => s, (s: string) => s.trimEnd(), (s: string) => s.trim()]) {
    const holds = (at: number) => pattern.every((p, i) => same(lines[at + i]!) === same(p));
    const last = lines.length - pattern.length;
    for (let at = atEnd ? Math.max(from, last) : from; at <= last; at++) if (holds(at)) return at;
  }
  return -1;
}

/** A file's text as an update leaves it, chunk by chunk, each found after the last. */
function update(text: string, hunk: Hunk): string {
  const lines = text.replaceAll("\r\n", "\n").split("\n");
  if (lines.at(-1) === "") lines.pop();
  const cannot = (why: string) => new PatchError(`cannot apply the patch to ${hunk.path}: ${why}`);
  const replacements: Array<[number, number, string[]]> = [];
  let from = 0;
  for (const chunk of chunksOf(hunk)) {
    if (chunk.context !== undefined) {
      const at = seek(lines, [chunk.context], from, false);
      if (at < 0) throw cannot(`it finds no line ${chunk.context}`);
      from = at + 1;
    }
    if (!chunk.old.length) {
      replacements.push([lines.length, 0, chunk.new]);
      continue;
    }
    const at = seek(lines, chunk.old, from, chunk.atEnd);
    if (at < 0) throw cannot(`it finds no lines ${chunk.old.join("\\n")}`);
    replacements.push([at, chunk.old.length, chunk.new]);
    from = at + chunk.old.length;
  }
  for (const [at, count, put] of replacements.sort((a, b) => b[0] - a[0])) lines.splice(at, count, ...put);
  return lines.join("\n") + "\n";
}

/**
 * The files in the repository that a patch in Codex's format touches, each listed once, with its text on disk and its text as the patch leaves it.
 * A moved file is deleted at its old path and added at its new one. Codex applies the parts of a patch one after another, so each
 * part applies to the file as the preceding parts left it. `located` finds the file that a path in the patch names, and the files are
 * returned with their paths relative to `root`. A file outside the repository is left out without being accessed (s-4d7neeqqdhspdfw), so a
 * patch that moves such a file into the repository cannot be judged.
 */
export function patchedFiles(root: string, located: Locate, patch: string): EditedFile[] {
  const read = (path: string) => (existsSync(resolve(root, path)) ? readFileSync(resolve(root, path), "utf8") : null);
  // Each file that the patch touches: its text on disk, and its text as the parts of the patch so far leave it.
  const disk = new Map<string, string | null>();
  const now = new Map<string, string | null>();
  const current = (path: string) => (now.has(path) ? now.get(path)! : read(path));
  const set = (path: string, text: string | null) => {
    if (!disk.has(path)) disk.set(path, read(path));
    now.set(path, text);
  };
  for (const hunk of readPatch(patch)) {
    const path = located(hunk.path);
    const moved = hunk.moveTo === undefined ? null : located(hunk.moveTo);
    if (outside(path)) {
      if (moved === null || outside(moved)) continue;
      throw new PatchError(`cannot judge the patch: it moves ${hunk.path} from outside the repository to ${hunk.moveTo}. Add ${hunk.moveTo} with its text in the patch instead`);
    }
    if (hunk.kind === "add") {
      set(path, hunk.lines.map((l) => l.slice(1)).join("\n") + "\n");
      continue;
    }
    const before = current(path);
    if (before === null) throw new PatchError(`cannot apply the patch to ${hunk.path}: no such file`);
    if (hunk.kind === "delete") {
      set(path, null);
      continue;
    }
    const after = update(before, hunk);
    if (moved === null) set(path, after);
    else {
      set(path, null);
      if (!outside(moved)) set(moved, after);
    }
  }
  return [...now].map(([path, after]) => ({ path, before: disk.get(path) ?? "", after }));
}
