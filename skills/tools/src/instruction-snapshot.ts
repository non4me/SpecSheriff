import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { git } from "./diff.ts";
import { instructionFiles } from "./instruction-files.ts";
import { outsideBlock } from "./instructions-block.ts";

/** The snapshot of the instruction files (s-8yyzc75w6d8j5mz). */
export interface Snapshot {
  /** True if `sheriff doctor --snapshot` wrote the snapshot. */
  byDoctor: boolean;
  /** The text of each instruction file for agents outside SpecSheriff's block of instructions, keyed by the file's path relative to the root of the working tree. */
  files: Record<string, string>;
}

/** The path of the snapshot: `specsheriff/instruction-files.json` in the git directory of the working tree, so that each working tree keeps its own. */
export function snapshotPath(root: string): string {
  return join(git(root, "rev-parse", "--absolute-git-dir").out.trim(), "specsheriff", "instruction-files.json");
}

/**
 * The paths and the texts that the snapshot would contain if it were written now. The snapshot leaves out a file whose text outside
 * SpecSheriff's block of instructions contains nothing but blank lines. It also leaves out a file that git tracks and that is missing from the working tree.
 */
export function currentTexts(root: string): Record<string, string> {
  const files: Record<string, string> = {};
  for (const path of instructionFiles(root)) {
    if (!existsSync(join(root, path))) continue;
    const text = outsideBlock(readFileSync(join(root, path), "utf8"));
    if (text.trim()) files[path] = text;
  }
  return files;
}

/** The snapshot of the working tree, or null where the working tree has none. */
export function readSnapshot(root: string): Snapshot | null {
  const path = snapshotPath(root);
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as Snapshot) : null;
}

/** Writes the snapshot from the instruction files as they currently are, recording whether `sheriff doctor --snapshot` wrote it. */
export function writeSnapshot(root: string, byDoctor: boolean): Snapshot {
  const snapshot: Snapshot = { byDoctor, files: currentTexts(root) };
  const path = snapshotPath(root);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(snapshot, null, 2) + "\n");
  return snapshot;
}
