import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { outsideBlock } from "../../src/instructions-block.ts";
import { currentTexts, readSnapshot, snapshotPath, writeSnapshot } from "../../src/instruction-snapshot.ts";
import { git, put } from "../code-project.ts";

const BEGIN = "<!-- specsheriff:begin, rewritten by sheriff init -->";
const END = "<!-- specsheriff:end -->";

/** A repository that contains the given files, each committed. */
function repository(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "sheriff-snapshot-"));
  git(root, "init", "-q");
  for (const [path, text] of Object.entries(files)) put(root, path, text);
  git(root, "add", "-A");
  git(root, "-c", "user.name=t", "-c", "user.email=t@example.org", "commit", "-qm", "first");
  return root;
}

test("@spec s-8yyzc75w6d8j5mz the snapshot of the instruction files is specsheriff/instruction-files.json in the git directory that git rev-parse --git-dir prints, which is .git/ in a clone's main working tree", () => {
  const root = repository({ "AGENTS.md": "# Agents\n" });
  assert.equal(existsSync(join(root, ".git", "specsheriff", "instruction-files.json")), false);
  writeSnapshot(root, false);
  assert.ok(existsSync(join(root, ".git", "specsheriff", "instruction-files.json")));
  assert.equal(realpathSync(snapshotPath(root)), join(realpathSync(root), ".git", "specsheriff", "instruction-files.json"));
});

test("@spec s-8yyzc75w6d8j5mz each working tree keeps its own snapshot, in the git directory that git rev-parse --git-dir prints for it", () => {
  const root = repository({ "AGENTS.md": "# Agents\n" });
  const linked = join(mkdtempSync(join(tmpdir(), "sheriff-worktree-")), "linked");
  git(root, "worktree", "add", "-q", linked);
  put(linked, "AGENTS.md", "# Agents in the linked working tree\n");
  writeSnapshot(root, false);
  writeSnapshot(linked, true);
  const gitDir = git(linked, "rev-parse", "--absolute-git-dir").stdout.trim();
  assert.equal(snapshotPath(linked), join(gitDir, "specsheriff", "instruction-files.json"));
  assert.notEqual(realpathSync(snapshotPath(linked)), realpathSync(snapshotPath(root)));
  assert.deepEqual(readSnapshot(root), { byDoctor: false, files: { "AGENTS.md": "# Agents\n" } });
  assert.deepEqual(readSnapshot(linked), { byDoctor: true, files: { "AGENTS.md": "# Agents in the linked working tree\n" } });
});

test("@spec s-8yyzc75w6d8j5mz the snapshot contains the path of each instruction file for agents relative to the root of the working tree, the file's text outside SpecSheriff's block of instructions, and a record of whether sheriff doctor --snapshot wrote the snapshot", () => {
  const root = repository({
    "AGENTS.md": `# Agents\n\nBuild with make.\n\n${BEGIN}\nAny lines.\n${END}\nAfter the block.\n`,
    "docs/CLAUDE.md": "# Docs\n",
    "README.md": "# Not an instruction file\n",
  });
  const expected = { "AGENTS.md": "# Agents\n\nBuild with make.\nAfter the block.\n", "docs/CLAUDE.md": "# Docs\n" };
  assert.deepEqual(currentTexts(root), expected);
  assert.deepEqual(writeSnapshot(root, true), { byDoctor: true, files: expected });
  assert.deepEqual(readSnapshot(root), { byDoctor: true, files: expected });
  writeSnapshot(root, false);
  assert.deepEqual(JSON.parse(readFileSync(snapshotPath(root), "utf8")), { byDoctor: false, files: expected });
});

test("@spec s-8yyzc75w6d8j5mz readSnapshot returns null if the working tree has no snapshot", () => {
  assert.equal(readSnapshot(repository({ "AGENTS.md": "# Agents\n" })), null);
});

test("@spec s-8yyzc75w6d8j5mz if the markers form exactly one pair, the text outside the block is what remains once the block is taken out together with its markers and the blank line before it, whatever the lines between the markers contain", () => {
  assert.equal(outsideBlock(`# Ours\n\n${BEGIN}\nWhatever a user wrote here.\n${END}\n`), "# Ours\n");
  assert.equal(outsideBlock(`# Ours\n${BEGIN}\n${END}\nAfter.\n`), "# Ours\nAfter.\n");
  assert.equal(outsideBlock(`# Ours\r\n\r\n${BEGIN}\r\nText.\r\n${END}\r\nAfter.\r\n`), "# Ours\r\nAfter.\r\n");
  assert.equal(outsideBlock(`${BEGIN}\nText.\n${END}\n`), "");
});

test("@spec s-8yyzc75w6d8j5mz if the markers do not form exactly one pair, the text outside the block is the file's whole text", () => {
  const body = "Text.\n";
  for (const text of [
    `# Ours\n${BEGIN}\n${body}${END}\n${BEGIN}\n${body}${END}\n`, `# Ours\n${BEGIN}\n${body}${END}\n${END}\n`,
    `# Ours\n${BEGIN}\n${body}`, `# Ours\n${body}${END}\n`, `# Ours\n${END}\n${body}${BEGIN}\n`, "# Ours\n",
  ]) assert.equal(outsideBlock(text), text);
});

test("@spec s-8yyzc75w6d8j5mz a file whose text outside the block contains nothing but blank lines is left out of the snapshot", () => {
  const root = repository({
    "CLAUDE.md": `${BEGIN}\nText.\n${END}\n`,
    "AGENTS.md": `\n  \n\n${BEGIN}\nText.\n${END}\n\n`,
    "GEMINI.md": "\n\n",
    "docs/AGENTS.md": "# Kept\n",
  });
  assert.deepEqual(currentTexts(root), { "docs/AGENTS.md": "# Kept\n" });
  assert.deepEqual(writeSnapshot(root, false).files, { "docs/AGENTS.md": "# Kept\n" });
});
