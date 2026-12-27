import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { citationsOutside } from "../../src/binding.ts";
import { instructionFiles } from "../../src/instruction-files.ts";
import { codeProject, git, put } from "../code-project.ts";
import { NONE } from "../fixture.ts";


/** A repository that contains the given files. Each given file that git does not ignore is committed, except those under `untracked/`, which stay untracked. */
function repository(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "sheriff-instructions-"));
  git(root, "init", "-q");
  for (const [path, text] of Object.entries(files)) put(root, path, text);
  git(root, "add", "-A", "--", ".", ":!untracked");
  git(root, "-c", "user.name=t", "-c", "user.email=t@example.org", "commit", "-qm", "first");
  return root;
}

const text = "Some text.\n";

test("@spec s-z9f8jwrp7w9vp4z instructionFiles lists each file named AGENTS.md, AGENTS.override.md, CLAUDE.md, GEMINI.md, QWEN.md, .cursorrules or .windsurfrules, in any directory, and no file with another name", () => {
  const root = repository({
    "AGENTS.md": text, "docs/CLAUDE.md": text, "a/b/AGENTS.override.md": text, "GEMINI.md": text,
    "docs/QWEN.md": text, ".cursorrules": text, "pkg/.windsurfrules": text,
    "README.md": text, "docs/agents.md": text, "MY-CLAUDE.md": text, "CLAUDE.md.bak": text,
  });
  assert.deepEqual(instructionFiles(root), [".cursorrules", "AGENTS.md", "GEMINI.md", "a/b/AGENTS.override.md", "docs/CLAUDE.md", "docs/QWEN.md", "pkg/.windsurfrules"]);
});

test("@spec s-z9f8jwrp7w9vp4z instructionFiles lists each file at any depth inside an .agents/rules/, .agent/rules/, .claude/rules/, .cursor/rules/, .qwen/rules/ or .windsurf/rules/ directory anywhere in the repository, and no other file in .agents/, in .claude/ or in a rules/ directory", () => {
  const root = repository({
    ".claude/rules/a.md": text, "pkg/.cursor/rules/deep/b.mdc": text, ".windsurf/rules/c.md": text,
    ".agents/rules/f.md": text, "pkg/.agents/rules/deep/g.md": text, ".agent/rules/h.md": text, "pkg/.qwen/rules/deep/k.md": text,
    ".claude/settings.json": "{}\n", "notes/rules/d.md": text, ".cursor/e.md": text, ".qwen/l.md": text, ".agents/skills/i.md": text, "agents/rules/j.md": text,
  });
  assert.deepEqual(instructionFiles(root), [".agent/rules/h.md", ".agents/rules/f.md", ".claude/rules/a.md", ".windsurf/rules/c.md", "pkg/.agents/rules/deep/g.md", "pkg/.cursor/rules/deep/b.mdc", "pkg/.qwen/rules/deep/k.md"]);
});

test("@spec s-z9f8jwrp7w9vp4z instructionFiles lists .github/copilot-instructions.md and each file at any depth inside .github/instructions/ only where .github/ is at the repository's root", () => {
  const root = repository({
    ".github/copilot-instructions.md": text, ".github/instructions/x.instructions.md": text, ".github/instructions/deep/y.md": text,
    "pkg/.github/copilot-instructions.md": text, "pkg/.github/instructions/z.md": text, ".github/workflows/ci.yml": text,
  });
  assert.deepEqual(instructionFiles(root), [".github/copilot-instructions.md", ".github/instructions/deep/y.md", ".github/instructions/x.instructions.md"]);
});

test("@spec s-z9f8jwrp7w9vp4z instructionFiles lists each file that matches one of the glob patterns listed under the key instructionFiles in sheriff.config.json", () => {
  const root = repository({
    "sheriff.config.json": JSON.stringify({ code: [], tests: [], instructionFiles: ["docs/agents/*.md"] }),
    "docs/agents/guide.md": text, "docs/agents/deep/other.md": text, "docs/other/guide.md": text,
  });
  assert.deepEqual(instructionFiles(root), ["docs/agents/guide.md"]);
});

test("@spec s-z9f8jwrp7w9vp4z instructionFiles lists a file that git does not ignore though it is not yet committed, and no file that git ignores", () => {
  const root = repository({
    ".gitignore": "build/\nlocal/CLAUDE.md\n",
    "build/AGENTS.md": text, "local/CLAUDE.md": text, "untracked/AGENTS.md": text,
  });
  assert.deepEqual(instructionFiles(root), ["untracked/AGENTS.md"]);
});

test("@spec s-z9f8jwrp7w9vp4z an instruction file for agents written in Markdown outside specs/ is documentation, so the check of citations outside the specification reads it", async () => {
  const root = codeProject();
  put(root, "AGENTS.md", `See §${NONE}.\n`);
  put(root, "docs/CLAUDE.md", `See §${NONE}.\n`);
  const found = (await citationsOutside(root)).map((f) => `${f.where}: ${f.message}`);
  assert.ok(found.includes(`AGENTS.md:1: ${NONE} names no node`), found.join("\n"));
  assert.ok(found.includes(`docs/CLAUDE.md:1: ${NONE} names no node`), found.join("\n"));
});
