// How `apply_patch`, the patch tool of OpenCode 1, applies a patch (s-dj9er8zyus2p42z). It reads the same format as Codex, but more loosely: it skips
// the lines that it does not expect, and it computes each change from the file on disk, so only the last change of a file takes effect. This
// file does what the code of OpenCode 1.19.6 does, step by step.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { outside, type Locate } from "../patch.ts";

interface Chunk {
  context?: string;
  old: string[];
  new: string[];
}

/** The changes to a file that begin at line `at`, up to the next line that begins with `***`. The line `*** End of File` is such a line, so the changes end there. */
function chunksFrom(lines: string[], at: number): { chunks: Chunk[]; next: number } {
  const chunks: Chunk[] = [];
  let i = at;
  while (i < lines.length && !lines[i]!.startsWith("***")) {
    const header = lines[i++]!;
    if (!header.startsWith("@@")) continue;
    const chunk: Chunk = { context: header.slice(2).trim() || undefined, old: [], new: [] };
    for (; i < lines.length && !/^(@@|[*]{3})/.test(lines[i]!); i++) {
      const line = lines[i]!;
      if (/^[ -]/.test(line)) chunk.old.push(line.slice(1));
      if (/^[ +]/.test(line)) chunk.new.push(line.slice(1));
    }
    chunks.push(chunk);
  }
  return { chunks, next: i };
}

/** A line in which each typographic quotation mark, dash, ellipsis and no-break space is replaced by its plain counterpart. */
const plain = (line: string) =>
  line.replace(/[\u2018\u2019\u201A\u201B]/g, "'").replace(/[\u201C\u201D\u201E\u201F]/g, '"').replace(/[\u2010-\u2015]/g, "-").replace(/\u2026/g, "...").replace(/\u00A0/g, " ");

/**
 * The index in `lines` at which `pattern` begins, or -1 if `pattern` occurs nowhere. The search begins at the index `from`.
 * It compares the lines exactly, and then more and more loosely.
 */
function seek(lines: string[], pattern: string[], from: number): number {
  if (!pattern.length) return -1;
  for (const read of [(l: string) => l, (l: string) => l.trimEnd(), (l: string) => l.trim(), (l: string) => plain(l.trim())]) {
    const holds = (at: number) => pattern.every((p, i) => read(lines[at + i]!) === read(p));
    const last = lines.length - pattern.length;
    for (let at = from; at <= last; at++) if (holds(at)) return at;
  }
  return -1;
}

/** The text `text` of a file as the changes `chunks` leave it. Throws an error where one of them cannot be made. */
function changed(text: string, chunks: Chunk[]): string {
  const bom = text.startsWith("\uFEFF") ? "\uFEFF" : "";
  const lines = text.slice(bom.length).split("\n");
  if (lines.at(-1) === "") lines.pop();
  const replacements: Array<[number, number, string[]]> = [];
  let from = 0;
  for (const chunk of chunks) {
    if (chunk.context !== undefined) {
      const at = seek(lines, [chunk.context], from);
      if (at < 0) throw new Error(`no line ${chunk.context}`);
      from = at + 1;
    }
    if (!chunk.old.length) {
      replacements.push([lines.at(-1) === "" ? lines.length - 1 : lines.length, 0, chunk.new]);
      continue;
    }
    let [old, put] = [chunk.old, chunk.new];
    let at = seek(lines, old, from);
    if (at < 0 && old.at(-1) === "") {
      old = old.slice(0, -1);
      if (put.at(-1) === "") put = put.slice(0, -1);
      at = seek(lines, old, from);
    }
    if (at < 0) throw new Error("the lines to replace are not in the file");
    replacements.push([at, old.length, put]);
    from = at + old.length;
  }
  for (const [at, count, put] of replacements.sort((a, b) => a[0] - b[0]).reverse()) lines.splice(at, count, ...put);
  if (lines.at(-1) !== "") lines.push("");
  return bom + lines.join("\n");
}

/**
 * For each file in the repository that the patch names, the text that `apply_patch` of OpenCode 1 would leave in it, or null if it would delete the
 * file. The key is the file's path relative to `root`. The function returns null if `apply_patch` would refuse the patch, since `apply_patch` then
 * changes no file. `located` finds the file that a path in the patch names.
 */
export function appliedByOpenCode1(root: string, located: Locate, patch: string): Map<string, string | null> | null {
  const lines = patch.trim().split("\n");
  const [begin, end] = ["*** Begin Patch", "*** End Patch"].map((marker) => lines.findIndex((line) => line.trim() === marker)) as [number, number];
  if (begin < 0 || end <= begin) return null;
  const files = new Map<string, string | null>();
  const leave = (path: string, text: string | null) => {
    const file = located(path);
    if (!outside(file)) files.set(file, text);
  };
  for (let i = begin + 1; i < end; ) {
    const [, kind, name] = /^\*\*\* (Add|Delete|Update) File:(.*)$/s.exec(lines[i]!) ?? [];
    const path = name?.trim();
    i++;
    if (!path) continue;
    if (kind === "Delete") {
      leave(path, null);
    } else if (kind === "Add") {
      const added: string[] = [];
      for (; i < lines.length && !lines[i]!.startsWith("***"); i++) if (lines[i]!.startsWith("+")) added.push(lines[i]!.slice(1));
      // OpenCode 1 removes the last line break of the text and adds one where the text then does not end with one.
      const text = added.join("\n");
      leave(path, !text || text.endsWith("\n") ? text : `${text}\n`);
    } else {
      const to = lines[i]?.startsWith("*** Move to:") ? lines[i++]!.slice("*** Move to:".length).trim() : undefined;
      const { chunks, next } = chunksFrom(lines, i);
      i = next;
      const file = located(path);
      // A file outside the repository is not read (s-4d7neeqqdhspdfw).
      if (outside(file)) continue;
      if (!existsSync(resolve(root, file))) return null;
      try {
        const text = changed(readFileSync(resolve(root, file), "utf8"), chunks);
        leave(to || path, text);
        if (to) leave(path, null);
      } catch {
        return null;
      }
    }
  }
  return files;
}
