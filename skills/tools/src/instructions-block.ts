import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { initAgain, type Agent } from "./agents.ts";
import { git } from "./diff.ts";
import type { InitReport, RemoveReport } from "./init.ts";

// SpecSheriff's block of instructions (s-b9ed8rbg3zt5vxa): the lines that sheriff init writes between two markers into an
// instruction file for agents, and that sheriff remove takes out.

const ASSETS = new URL("../assets/", import.meta.url);
const BEGIN = "<!-- specsheriff:begin, rewritten by sheriff init -->";
const END = "<!-- specsheriff:end -->";
/** The lines between the markers that this release writes. */
const TEXT = readFileSync(new URL("instructions-block", ASSETS), "utf8");
/** The files that sheriff remove takes the block out of. */
const REMOVED_FROM = ["AGENTS.md", "AGENTS.override.md", "CLAUDE.md", "GEMINI.md", ".claude/CLAUDE.md"];
const NAME = "SpecSheriff's block of instructions";
const MALFORMED = `in which a marker of ${NAME} is repeated, unpaired or out of order`;

const lf = (text: string) => text.replaceAll("\r\n", "\n");
/**
 * The lines that earlier releases wrote between the markers, each version kept in the assets folder as
 * `earlier/instructions-block-<the release that first wrote it>`.
 */
function earlier(assets: URL): string[] {
  const dir = new URL("earlier/", assets);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.startsWith("instructions-block-")).map((f) => readFileSync(new URL(f, dir), "utf8"));
}

/** A text's lines, each with its line ending. */
const linesOf = (text: string) => (text ? text.split(/(?<=\n)/) : []);
/** The line ending of the text's first line, or LF where the text has no line endings. */
const endingOf = (text: string) => (/^[^\n]*\r\n/.test(text) ? "\r\n" : "\n");
/** The block, with the given line ending after each of its lines. */
const block = (eol: string) => [BEGIN, ...lf(TEXT).split("\n").slice(0, -1), END].join(eol) + eol;

/**
 * Finds the block's markers among the text's lines. It returns null if the text has neither marker. It returns the indexes of the
 * two markers' lines if each marker occurs once and the start marker comes first. In every other case it returns "malformed".
 */
function markers(lines: string[]): { begin: number; end: number } | null | "malformed" {
  const at = (marker: string) => lines.flatMap((line, i) => (line.trim() === marker ? [i] : []));
  const begins = at(BEGIN);
  const ends = at(END);
  if (!begins.length && !ends.length) return null;
  if (begins.length !== 1 || ends.length !== 1 || ends[0]! < begins[0]!) return "malformed";
  return { begin: begins[0]!, end: ends[0]! };
}

/** Whether the lines between the markers are a version of the block's text that this release or an earlier one wrote, line endings aside. */
const known = (between: string, versions: string[]) => [TEXT, ...versions].some((v) => lf(v) === lf(between));

/**
 * The text of an instruction file for agents with the block written into it. Where the file is missing, it is the text of the new file.
 * The outcome says what was done: the block was written, or an earlier release's block was replaced in place. Nothing is done where
 * the file already contains this release's block or a block that matches no version, or where its markers are malformed.
 */
export function withBlock(held: string | null, versions: string[]): { text: string; outcome: "written" | "replaced" | "unchanged" | "differs" | "malformed" } {
  if (held === null) return { text: block("\n"), outcome: "written" };
  const lines = linesOf(held);
  const found = markers(lines);
  if (found === "malformed") return { text: held, outcome: "malformed" };
  const eol = endingOf(held);
  if (found === null) {
    let text = held;
    if (text && !text.endsWith("\n")) text += eol;
    if (text.trim() && !/\n\r?\n$/.test(text)) text += eol;
    return { text: text + block(eol), outcome: "written" };
  }
  const between = lines.slice(found.begin + 1, found.end).join("");
  if (lf(between) === lf(TEXT)) return { text: held, outcome: "unchanged" };
  if (!known(between, versions)) return { text: held, outcome: "differs" };
  const written = lines[found.end]!.endsWith("\n") ? block(eol) : block(eol).slice(0, -eol.length);
  return { text: lines.slice(0, found.begin).join("") + written + lines.slice(found.end + 1).join(""), outcome: "replaced" };
}

/**
 * The text of an instruction file for agents without the block, its markers and the blank line before the block. The text is null
 * where nothing but blank lines would be left. The file is left as it is where it contains no block, a block that matches no version,
 * or malformed markers.
 */
export function withoutBlock(held: string, versions: string[]): { text: string | null; outcome: "removed" | "none" | "differs" | "malformed" } {
  const lines = linesOf(held);
  const found = markers(lines);
  if (found === null) return { text: held, outcome: "none" };
  if (found === "malformed") return { text: held, outcome: "malformed" };
  if (!known(lines.slice(found.begin + 1, found.end).join(""), versions)) return { text: held, outcome: "differs" };
  const text = cut(lines, found);
  return { text: text.trim() ? text : null, outcome: "removed" };
}

/** The indexes of the first line of the block, counting the blank line before it, and of the first line after the block. */
const span = (lines: string[], found: { begin: number; end: number }) =>
  [found.begin > 0 && !lines[found.begin - 1]!.trim() ? found.begin - 1 : found.begin, found.end + 1] as const;

/** The text of the given lines without the block, its markers and the blank line before the block. */
function cut(lines: string[], found: { begin: number; end: number }): string {
  const [start, after] = span(lines, found);
  return lines.slice(0, start).join("") + lines.slice(after).join("");
}

/**
 * The lines of the text outside the block, as `outsideBlock` gives that text. Each line is given without its line ending, together
 * with its number in the file, counted from 1.
 */
export function outsideLines(text: string): Array<{ number: number; text: string }> {
  const lines = linesOf(text);
  const found = markers(lines);
  const [start, after] = found === null || found === "malformed" ? [lines.length, lines.length] : span(lines, found);
  return lines.flatMap((line, i) => (i < start || i >= after ? [{ number: i + 1, text: line.replace(/\r?\n$/, "") }] : []));
}

/**
 * The text of an instruction file outside the block, as the snapshot of the instruction files holds it (s-8yyzc75w6d8j5mz). If
 * the markers form exactly one pair, it is the text without the block, its markers and the blank line before the block. The lines
 * between the markers do not affect the result. If the markers do not form exactly one pair, it is the file's whole text.
 */
export function outsideBlock(text: string): string {
  const lines = linesOf(text);
  const found = markers(lines);
  return found === null || found === "malformed" ? text : cut(lines, found);
}

const ignored = (root: string, path: string) => git(root, "check-ignore", "-q", "--", path).ok;
const read = (root: string, path: string) => (existsSync(join(root, path)) ? readFileSync(join(root, path), "utf8") : null);

/** Whether the project's settings for Gemini CLI have it read `AGENTS.md`: the key `context.fileName` holds that name, or a list that includes it. */
function geminiReadsAgents(root: string): boolean {
  try {
    return [JSON.parse(read(root, ".gemini/settings.json") ?? "{}")?.context?.fileName].flat().includes("AGENTS.md");
  } catch {
    return false; // sheriff init names a settings file that is not JSON
  }
}

/** The instruction file into which sheriff init writes the block for the agent. */
function chosen(root: string, agent: Agent): string {
  if (agent === "codex") return read(root, "AGENTS.override.md")?.trim() ? "AGENTS.override.md" : "AGENTS.md";
  if (agent === "antigravity" || agent === "qwen") return "AGENTS.md";
  if (agent === "gemini") return geminiReadsAgents(root) ? "AGENTS.md" : "GEMINI.md";
  const first = (...paths: string[]) => paths.find((path) => existsSync(join(root, path)));
  // OpenCode and Pi each read only the first of these files that exists.
  if (agent === "opencode") return first("AGENTS.md", "CLAUDE.md") ?? "AGENTS.md";
  if (agent === "pi") return first("AGENTS.override.md", "AGENTS.md", "CLAUDE.md") ?? "AGENTS.md";
  return first("CLAUDE.md", ".claude/CLAUDE.md", "AGENTS.md") ?? "CLAUDE.md";
}

/**
 * The fault that the checks of a repository's setup (s-y8rg2exffxayph4) find in the file into which sheriff init writes the block for
 * the agent, or null where they find none. They find none where git ignores the file. Otherwise they find a fault where the file
 * lacks a block whose markers form one pair, or contains a block that an earlier release wrote. The earlier versions of the block's
 * text are read from the assets folder passed as an argument, which defaults to the SpecSheriff tools' own assets folder.
 */
export function blockFault(root: string, agent: Agent, assets: URL = ASSETS): string | null {
  const path = chosen(root, agent);
  if (ignored(root, path)) return null;
  const lines = linesOf(read(root, path) ?? "");
  const found = markers(lines);
  if (found === null) return `${path} lacks ${NAME}. ${initAgain(agent)} writes it.`;
  if (found === "malformed") return `${path} lacks one pair of markers of ${NAME}: a marker is repeated, unpaired or out of order.`;
  const between = lines.slice(found.begin + 1, found.end).join("");
  if (lf(between) === lf(TEXT) || !earlier(assets).some((v) => lf(v) === lf(between))) return null;
  return `${path} contains ${NAME} as an earlier release of sheriff init wrote it. ${initAgain(agent)} replaces it.`;
}

/**
 * Writes the block into the instruction file chosen for the agent, as `sheriff init` does, and names the file. The earlier versions
 * of the block's text are read from the assets folder passed as an argument, which defaults to the SpecSheriff tools' own assets folder.
 */
export function writeBlock(root: string, agent: Agent, report: InitReport, assets: URL = ASSETS): void {
  const path = chosen(root, agent);
  if (ignored(root, path)) return void report.notes.push(`left as it is: ${path}, which git ignores, so ${NAME} is not written into it`);
  const held = read(root, path);
  const { text, outcome } = withBlock(held, earlier(assets));
  if (outcome === "unchanged") return;
  if (outcome === "differs") return void report.left.push(`${NAME} in ${path}`);
  if (outcome === "malformed") return void report.notes.push(`left as it is: ${path}, ${MALFORMED}`);
  if (outcome === "replaced") report.replaced.push(`${NAME} in ${path}`);
  else report.written.push(held === null ? path : `${NAME} in ${path}`);
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
}

/**
 * Takes the block out of each file from which `sheriff remove` removes it, and deletes a file that is then left with nothing but blank
 * lines. The earlier versions of the block's text are read from the assets folder passed as an argument, which defaults to the tools'
 * own assets folder.
 */
export function removeBlock(root: string, report: RemoveReport, assets: URL = ASSETS): void {
  for (const path of REMOVED_FROM) {
    const held = read(root, path);
    if (held === null) continue;
    if (ignored(root, path)) {
      report.left.push(`${path}, which git ignores`);
      continue;
    }
    const { text, outcome } = withoutBlock(held, earlier(assets));
    if (outcome === "differs") report.left.push(`${NAME} in ${path}, which differs from what sheriff init writes`);
    else if (outcome === "malformed") report.left.push(`${path}, ${MALFORMED}`);
    else if (outcome === "removed" && text === null) {
      rmSync(join(root, path));
      report.removed.push(path);
    } else if (outcome === "removed") {
      writeFileSync(join(root, path), text!);
      report.removed.push(`from ${path}, ${NAME}`);
    }
  }
}
