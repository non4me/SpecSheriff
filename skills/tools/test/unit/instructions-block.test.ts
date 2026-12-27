import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { InitReport, RemoveReport } from "../../src/init.ts";
import { removeBlock, withBlock, withoutBlock, writeBlock } from "../../src/instructions-block.ts";
import { git, put } from "../code-project.ts";

const BEGIN = "<!-- specsheriff:begin, rewritten by sheriff init -->";
const END = "<!-- specsheriff:end -->";
const LINES = [
  "This project keeps its specification in `specs/`.",
  "The specification is the single source of truth about the system, so a rule about the system is written there, never in this file.",
  "Before writing or changing code, a test or a node of the specification, load the skill `spec` of the SpecSheriff plugin.",
];
/** SpecSheriff's block of instructions as the rule gives it, with LF line endings. */
const BLOCK = [BEGIN, ...LINES, END].join("\n") + "\n";
/** The lines between the markers in a block that an earlier release might have written. */
const EARLIER = "This project keeps its specification in `specs/`.\nRead it first.\n";

const initReport = (): InitReport => ({ written: [], replaced: [], left: [], notes: [] });
const removeReport = (): RemoveReport => ({ removed: [], left: [], notes: [] });

/** A git repository that contains the given files. */
function repository(files: Record<string, string> = {}): string {
  const root = mkdtempSync(join(tmpdir(), "sheriff-block-"));
  git(root, "init", "-q");
  for (const [path, text] of Object.entries(files)) put(root, path, text);
  return root;
}
const read = (root: string, path: string) => readFileSync(join(root, path), "utf8");

test("@spec s-b9ed8rbg3zt5vxa writeBlock creates CLAUDE.md containing nothing but SpecSheriff's block of instructions where no instruction file that it looks for exists, and names the file", () => {
  const root = repository();
  const report = initReport();
  writeBlock(root, "claude", report);
  assert.equal(read(root, "CLAUDE.md"), BLOCK);
  assert.deepEqual(report.written, ["CLAUDE.md"]);
});

test("@spec s-b9ed8rbg3zt5vxa for --agent claude, writeBlock writes into the first file that exists among CLAUDE.md at the root, .claude/CLAUDE.md and AGENTS.md at the root", () => {
  const all = repository({ "CLAUDE.md": "# Ours\n", ".claude/CLAUDE.md": "# Theirs\n", "AGENTS.md": "# Agents\n" });
  writeBlock(all, "claude", initReport());
  assert.equal(read(all, "CLAUDE.md"), `# Ours\n\n${BLOCK}`);
  assert.equal(read(all, ".claude/CLAUDE.md"), "# Theirs\n");
  assert.equal(read(all, "AGENTS.md"), "# Agents\n");
  const nested = repository({ ".claude/CLAUDE.md": "# Theirs\n", "AGENTS.md": "# Agents\n" });
  writeBlock(nested, "claude", initReport());
  assert.equal(read(nested, ".claude/CLAUDE.md"), `# Theirs\n\n${BLOCK}`);
  assert.equal(read(nested, "AGENTS.md"), "# Agents\n");
  assert.ok(!existsSync(join(nested, "CLAUDE.md")));
  const agents = repository({ "AGENTS.md": "# Agents\n" });
  writeBlock(agents, "claude", initReport());
  assert.equal(read(agents, "AGENTS.md"), `# Agents\n\n${BLOCK}`);
  assert.ok(!existsSync(join(agents, "CLAUDE.md")));
});

test("@spec s-b9ed8rbg3zt5vxa for --agent codex, writeBlock writes into AGENTS.override.md at the root where that file contains any text, and into AGENTS.md at the root otherwise, creating AGENTS.md where it is missing", () => {
  const override = repository({ "AGENTS.override.md": "# Override\n", "AGENTS.md": "# Agents\n" });
  writeBlock(override, "codex", initReport());
  assert.equal(read(override, "AGENTS.override.md"), `# Override\n\n${BLOCK}`);
  assert.equal(read(override, "AGENTS.md"), "# Agents\n");
  const empty = repository({ "AGENTS.override.md": "\n", "CLAUDE.md": "# Ours\n" });
  const report = initReport();
  writeBlock(empty, "codex", report);
  assert.equal(read(empty, "AGENTS.override.md"), "\n");
  assert.equal(read(empty, "CLAUDE.md"), "# Ours\n");
  assert.equal(read(empty, "AGENTS.md"), BLOCK);
  assert.deepEqual(report.written, ["AGENTS.md"]);
});

test("@spec s-b9ed8rbg3zt5vxa for --agent antigravity and for --agent qwen, writeBlock writes the block into AGENTS.md at the root, whichever other instruction files exist, and creates AGENTS.md where it is missing", () => {
  const others = { "AGENTS.override.md": "# Override\n", "CLAUDE.md": "# Ours\n", ".claude/CLAUDE.md": "# Theirs\n", "GEMINI.md": "# Gemini\n", "QWEN.md": "# Qwen\n" };
  for (const agent of ["antigravity", "qwen"] as const) {
    for (const [held, after] of [[{ ...others, "AGENTS.md": "# Agents\n" }, `# Agents\n\n${BLOCK}`], [others, BLOCK]] as const) {
      const root = repository(held);
      writeBlock(root, agent, initReport());
      assert.equal(read(root, "AGENTS.md"), after);
      for (const [path, text] of Object.entries(others)) assert.equal(read(root, path), text, path);
    }
  }
});

test("@spec s-b9ed8rbg3zt5vxa for --agent gemini, writeBlock writes the block into AGENTS.md at the root where the key context.fileName in the project's .gemini/settings.json names AGENTS.md, and into GEMINI.md at the root otherwise, whichever other instruction files exist. It creates the file where it is missing", () => {
  const settings = (fileName?: unknown) => JSON.stringify({ ui: {}, context: { fileName } });
  const cases: Array<[string | null, "AGENTS.md" | "GEMINI.md"]> = [
    [settings("AGENTS.md"), "AGENTS.md"], [settings(["GEMINI.md", "AGENTS.md"]), "AGENTS.md"],
    [null, "GEMINI.md"], ["{}", "GEMINI.md"], [settings(), "GEMINI.md"], [settings("CONTEXT.md"), "GEMINI.md"], [settings(["CONTEXT.md", "docs/AGENTS.md"]), "GEMINI.md"], ["{ not JSON", "GEMINI.md"],
  ];
  for (const [held, chosen] of cases) {
    const other = chosen === "AGENTS.md" ? "GEMINI.md" : "AGENTS.md";
    for (const missing of [false, true]) {
      const root = repository({ [other]: "# Other\n", "CLAUDE.md": "# Ours\n", ...(missing ? {} : { [chosen]: "# Chosen\n" }), ...(held === null ? {} : { ".gemini/settings.json": held }) });
      const report = initReport();
      writeBlock(root, "gemini", report);
      assert.equal(read(root, chosen), missing ? BLOCK : `# Chosen\n\n${BLOCK}`, String(held));
      assert.deepEqual(report.written, [missing ? chosen : `SpecSheriff's block of instructions in ${chosen}`]);
      assert.deepEqual([read(root, other), read(root, "CLAUDE.md")], ["# Other\n", "# Ours\n"]);
    }
  }
});

test("@spec s-b9ed8rbg3zt5vxa for --agent opencode, writeBlock writes into the first file that exists among AGENTS.md and CLAUDE.md at the root, and for --agent pi, into the first file that exists among AGENTS.override.md, AGENTS.md and CLAUDE.md there, whatever each file contains. For each of the two agents, it creates AGENTS.md where none of the files listed for that agent exists", () => {
  const ORDER = { opencode: ["AGENTS.md", "CLAUDE.md"], pi: ["AGENTS.override.md", "AGENTS.md", "CLAUDE.md"] };
  // The agents of these harnesses read none of the other files, so they do not count as existing.
  const others = { opencode: { "AGENTS.override.md": "# Override\n", ".claude/CLAUDE.md": "# Theirs\n" }, pi: { ".claude/CLAUDE.md": "# Theirs\n" } };
  for (const agent of ["opencode", "pi"] as const) {
    ORDER[agent].forEach((first, i) => {
      const later = Object.fromEntries(ORDER[agent].slice(i + 1).map((path) => [path, "# Later\n"]));
      const root = repository({ ...others[agent], ...later, [first]: "" });
      writeBlock(root, agent, initReport());
      assert.equal(read(root, first), BLOCK, `${agent} ${first}`);
      for (const [path, text] of Object.entries({ ...others[agent], ...later })) assert.equal(read(root, path), text, `${agent} ${path}`);
    });
    const root = repository(others[agent]);
    const report = initReport();
    writeBlock(root, agent, report);
    assert.equal(read(root, "AGENTS.md"), BLOCK);
    assert.deepEqual(report.written, ["AGENTS.md"]);
  }
});

test("@spec s-b9ed8rbg3zt5vxa writeBlock appends the block at the end of a file that contains neither marker, with a blank line between the block and the text before it, and names the file", () => {
  for (const [before, after] of [["# Ours\n", `# Ours\n\n${BLOCK}`], ["# Ours", `# Ours\n\n${BLOCK}`], ["# Ours\n\n", `# Ours\n\n${BLOCK}`], ["", BLOCK]]) {
    const root = repository({ "AGENTS.md": before! });
    const report = initReport();
    writeBlock(root, "codex", report);
    assert.equal(read(root, "AGENTS.md"), after, JSON.stringify(before));
    assert.deepEqual(report.written, ["SpecSheriff's block of instructions in AGENTS.md"]);
  }
});

test("@spec s-b9ed8rbg3zt5vxa withBlock replaces in place a block that an earlier release wrote, ignoring differences in line endings and keeping the text around the block, and changes nothing when run again", () => {
  const held = `# Ours\r\n\r\n${BEGIN}\r\n${EARLIER.replaceAll("\n", "\r\n")}${END}\r\nAfter.\r\n`;
  const replaced = withBlock(held, [EARLIER]);
  assert.equal(replaced.outcome, "replaced");
  assert.equal(replaced.text, `# Ours\r\n\r\n${BLOCK.replaceAll("\n", "\r\n")}After.\r\n`);
  assert.deepEqual(withBlock(replaced.text, [EARLIER]), { text: replaced.text, outcome: "unchanged" });
});

test("@spec s-b9ed8rbg3zt5vxa when run again, writeBlock changes nothing and names no file", () => {
  const root = repository({ "AGENTS.md": "# Agents\n" });
  writeBlock(root, "claude", initReport());
  const once = read(root, "AGENTS.md");
  const again = initReport();
  writeBlock(root, "claude", again);
  writeBlock(root, "codex", again);
  assert.equal(read(root, "AGENTS.md"), once);
  assert.deepEqual(again, initReport());
});

test("@spec s-b9ed8rbg3zt5vxa writeBlock writes the block with the same line ending as the file's first line, and with LF where the file has no line endings", () => {
  const crlf = repository({ "AGENTS.md": "# Ours\r\nMore.\n" });
  writeBlock(crlf, "codex", initReport());
  assert.equal(read(crlf, "AGENTS.md"), `# Ours\r\nMore.\n\r\n${BLOCK.replaceAll("\n", "\r\n")}`);
  const none = repository({ "AGENTS.md": "# Ours" });
  writeBlock(none, "codex", initReport());
  assert.equal(read(none, "AGENTS.md"), `# Ours\n\n${BLOCK}`);
});

test("@spec s-b9ed8rbg3zt5vxa a line counts as a marker only where it contains nothing but the marker and whitespace", () => {
  const indented = `  ${BEGIN}\t\n${LINES.join("\n")}\n ${END}\n`;
  assert.deepEqual(withBlock(indented, []), { text: indented, outcome: "unchanged" });
  const quoted = `Write \`${END}\` last.\n`;
  assert.deepEqual(withBlock(quoted, []), { text: `${quoted}\n${BLOCK}`, outcome: "written" });
});

test("@spec s-b9ed8rbg3zt5vxa sheriff init and sheriff remove each leave a file unchanged and name it where the block in the file matches no version of the block's text", () => {
  const differing = `# Ours\n\n${BEGIN}\nOur own lines.\n${END}\n`;
  assert.deepEqual(withBlock(differing, [EARLIER]), { text: differing, outcome: "differs" });
  assert.deepEqual(withoutBlock(differing, [EARLIER]), { text: differing, outcome: "differs" });
  const root = repository({ "AGENTS.md": differing });
  const init = initReport();
  writeBlock(root, "codex", init);
  assert.deepEqual(init.left, ["SpecSheriff's block of instructions in AGENTS.md"]);
  const remove = removeReport();
  removeBlock(root, remove);
  assert.deepEqual(remove.left, ["SpecSheriff's block of instructions in AGENTS.md, which differs from what sheriff init writes"]);
  assert.equal(read(root, "AGENTS.md"), differing);
});

test("@spec s-b9ed8rbg3zt5vxa sheriff init and sheriff remove each leave a file unchanged and name it where the file contains either marker more than once, one marker without the other, or the end marker before the start marker", () => {
  const body = LINES.join("\n") + "\n";
  for (const malformed of [
    `${BEGIN}\n${body}${END}\n${BEGIN}\n${body}${END}\n`, `${BEGIN}\n${body}${END}\n${END}\n`, `${BEGIN}\n${BEGIN}\n${body}${END}\n`,
    `${BEGIN}\n${body}`, `${body}${END}\n`, `${END}\n${body}${BEGIN}\n`,
  ]) {
    assert.deepEqual(withBlock(malformed, []), { text: malformed, outcome: "malformed" });
    assert.deepEqual(withoutBlock(malformed, []), { text: malformed, outcome: "malformed" });
    const root = repository({ "CLAUDE.md": malformed });
    const init = initReport();
    writeBlock(root, "claude", init);
    const remove = removeReport();
    removeBlock(root, remove);
    assert.equal(read(root, "CLAUDE.md"), malformed);
    const named = "CLAUDE.md, in which a marker of SpecSheriff's block of instructions is repeated, unpaired or out of order";
    assert.deepEqual(init.notes, [`left as it is: ${named}`]);
    assert.deepEqual(remove.left, [named]);
  }
});

test("@spec s-b9ed8rbg3zt5vxa sheriff init and sheriff remove each leave a file unchanged and name it where git ignores the file", () => {
  const missing = repository({ ".gitignore": "CLAUDE.md\n" });
  const init = initReport();
  writeBlock(missing, "claude", init);
  assert.ok(!existsSync(join(missing, "CLAUDE.md")));
  assert.deepEqual(init, { ...initReport(), notes: ["left as it is: CLAUDE.md, which git ignores, so SpecSheriff's block of instructions is not written into it"] });
  const held = `# Ours\n\n${BEGIN}\n${EARLIER}${END}\n`;
  const root = repository({ ".gitignore": "AGENTS.md\n", "AGENTS.md": held });
  const codex = initReport();
  writeBlock(root, "codex", codex);
  assert.deepEqual(codex, { ...initReport(), notes: ["left as it is: AGENTS.md, which git ignores, so SpecSheriff's block of instructions is not written into it"] });
  const remove = removeReport();
  removeBlock(root, remove);
  assert.equal(read(root, "AGENTS.md"), held);
  assert.deepEqual(remove, { ...removeReport(), left: ["AGENTS.md, which git ignores"] });
});

test("@spec s-b9ed8rbg3zt5vxa sheriff remove takes the block, its markers and the blank line before it out of AGENTS.md, AGENTS.override.md, CLAUDE.md and GEMINI.md at the root and out of .claude/CLAUDE.md, deletes a file that is then left with nothing but blank lines, and changes nothing when run again", () => {
  const root = repository({
    "AGENTS.md": `# Agents\n\n${BLOCK}`, "AGENTS.override.md": `\n\n${BLOCK}`, "CLAUDE.md": `# Ours\r\n\r\n${BLOCK.replaceAll("\n", "\r\n")}More.\r\n`,
    ".claude/CLAUDE.md": BLOCK, "docs/AGENTS.md": `# Docs\n\n${BLOCK}`, "GEMINI.md": `# Gemini\n\n${BLOCK}`,
  });
  const report = removeReport();
  removeBlock(root, report);
  assert.equal(read(root, "AGENTS.md"), "# Agents\n");
  assert.equal(read(root, "CLAUDE.md"), "# Ours\r\nMore.\r\n");
  assert.equal(read(root, "GEMINI.md"), "# Gemini\n");
  assert.ok(!existsSync(join(root, "AGENTS.override.md")));
  assert.ok(!existsSync(join(root, ".claude/CLAUDE.md")));
  assert.equal(read(root, "docs/AGENTS.md"), `# Docs\n\n${BLOCK}`);
  assert.deepEqual(report.removed.sort(), [
    ".claude/CLAUDE.md", "AGENTS.override.md", "from AGENTS.md, SpecSheriff's block of instructions", "from CLAUDE.md, SpecSheriff's block of instructions",
    "from GEMINI.md, SpecSheriff's block of instructions",
  ]);
  const again = removeReport();
  removeBlock(root, again);
  assert.deepEqual(again, removeReport());
});

test("@spec s-b9ed8rbg3zt5vxa withoutBlock takes out a block that an earlier release wrote", () => {
  assert.deepEqual(withoutBlock(`# Ours\n\n${BEGIN}\n${EARLIER}${END}\n`, [EARLIER]), { text: "# Ours\n", outcome: "removed" });
  assert.deepEqual(withoutBlock(`${BEGIN}\n${EARLIER}${END}\n`, [EARLIER]), { text: null, outcome: "removed" });
  assert.deepEqual(withoutBlock("# Ours\n", [EARLIER]), { text: "# Ours\n", outcome: "none" });
});

/** An assets folder whose subfolder `earlier/` contains a file whose content is EARLIER, the block's text from release 0.9.0. */
function assetsWithEarlier(): URL {
  const dir = mkdtempSync(join(tmpdir(), "sheriff-assets-"));
  put(dir, "earlier/instructions-block-0.9.0", EARLIER);
  return pathToFileURL(dir + "/");
}

test("@spec s-b9ed8rbg3zt5vxa writeBlock reads the earlier versions of the block's text from the subfolder earlier/ of the assets folder, replaces in place a block that an earlier release wrote, and names the file", () => {
  const root = repository({ "AGENTS.md": `# Agents\n\n${BEGIN}\n${EARLIER}${END}\nAfter.\n` });
  const report = initReport();
  writeBlock(root, "codex", report, assetsWithEarlier());
  assert.equal(read(root, "AGENTS.md"), `# Agents\n\n${BLOCK}After.\n`);
  assert.deepEqual(report, { ...initReport(), replaced: ["SpecSheriff's block of instructions in AGENTS.md"] });
  const without = repository({ "AGENTS.md": `# Agents\n\n${BEGIN}\n${EARLIER}${END}\n` });
  const left = initReport();
  writeBlock(without, "codex", left);
  assert.deepEqual(left, { ...initReport(), left: ["SpecSheriff's block of instructions in AGENTS.md"] }, "the tools keep no earlier version of the block yet");
});

test("@spec s-b9ed8rbg3zt5vxa removeBlock reads the earlier versions of the block's text from the subfolder earlier/ of the assets folder, and removes a block that an earlier release wrote", () => {
  const root = repository({ "CLAUDE.md": `# Ours\n\n${BEGIN}\n${EARLIER}${END}\n`, "AGENTS.md": `${BEGIN}\n${EARLIER}${END}\n` });
  const report = removeReport();
  removeBlock(root, report, assetsWithEarlier());
  assert.equal(read(root, "CLAUDE.md"), "# Ours\n");
  assert.ok(!existsSync(join(root, "AGENTS.md")));
  assert.deepEqual(report.removed.sort(), ["AGENTS.md", "from CLAUDE.md, SpecSheriff's block of instructions"]);
});
