import { existsSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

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

/** The path that the file system stores for the file that `path` names. The part of `path` that does not exist yet stays as it is written. */
function realPath(path: string): string {
  try {
    return realpathSync.native(path);
  } catch {
    const dir = dirname(path);
    return dir === path ? path : join(realPath(dir), basename(path));
  }
}

/**
 * The path from the repository's root to the file that the absolute path `path` names, with forward slashes. Several paths can
 * name the same file in the repository:
 * - a path through a link to a folder;
 * - a path whose letter case differs from that of the stored path;
 * - on Windows, a path that begins with \\?\.
 * For all of them, this function returns the one path that the file system stores. Where the file itself lies outside the
 * repository, this function computes its result from `path` as it is written. This function opens nothing on another machine
 * unless the repository is on that machine.
 */
export function fromRoot(root: string, path: string): string {
  const between = (from: string, to: string) => relative(from, to).split(sep).join("/");
  const written = between(root, path);
  if (outside(written) && onAnotherMachine(path)) return written;
  const real = between(realPath(root), realPath(path));
  return outside(real) ? written : real;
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

/** The chunks of an update: each the lines it finds, the lines it puts in their place, and the line it is found after. */
function chunksOf(hunk: Hunk): Chunk[] {
  const chunks: Chunk[] = [];
  let current: Chunk | undefined;
  for (const line of hunk.lines) {
    if (line.startsWith("@@")) {
      chunks.push((current = { context: line.slice(2).trim() || undefined, old: [], new: [], atEnd: false }));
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

/** Where `pattern` stands in `lines` from `from` on, read exactly, then without trailing and then without any surrounding space; -1 where nowhere. */
function seek(lines: string[], pattern: string[], from: number, atEnd: boolean): number {
  for (const same of [(s: string) => s, (s: string) => s.trimEnd(), (s: string) => s.trim()]) {
    const holds = (at: number) => pattern.every((p, i) => same(lines[at + i]!) === same(p));
    const last = lines.length - pattern.length;
    if (atEnd && last >= from && holds(last)) return last;
    for (let at = from; at <= last; at++) if (holds(at)) return at;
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
 * The files a patch in Codex's format touches, each listed once, as it is on disk and as the patch leaves it. A moved file is
 * deleted at its old path and added at its new one. Codex applies the parts of a patch one after another, so each
 * part applies to the file as the preceding parts left it. The patch's paths are resolved against `cwd`, and
 * returned relative to `root` with forward slashes.
 */
export function patchedFiles(root: string, cwd: string, patch: string): EditedFile[] {
  const located = (path: string) => fromRoot(root, isAbsolute(path) ? path : resolve(cwd, path));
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
    if (!hunk.moveTo) set(path, after);
    else {
      set(path, null);
      set(located(hunk.moveTo), after);
    }
  }
  return [...now].map(([path, after]) => ({ path, before: disk.get(path) ?? "", after }));
}
