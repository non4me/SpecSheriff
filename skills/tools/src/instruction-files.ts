import { existsSync } from "node:fs";
import { join } from "node:path";
import { loadConfig } from "./config.ts";
import { trackedFiles } from "./diff.ts";
import { matchesGlob } from "./glob.ts";

/** The names that make a file an instruction file for agents in any directory. */
const NAMES = new Set(["AGENTS.md", "AGENTS.override.md", "CLAUDE.md", "GEMINI.md", "QWEN.md", ".cursorrules", ".windsurfrules"]);
/** A file at any depth inside an `.agents/rules/`, `.agent/rules/`, `.claude/rules/`, `.cursor/rules/`, `.qwen/rules/` or `.windsurf/rules/` directory anywhere in the repository. */
const RULES_DIRECTORY = /(^|\/)\.(agents?|claude|cursor|qwen|windsurf)\/rules\//;

/**
 * The instruction files for agents (s-z9f8jwrp7w9vp4z). Each is a file of the repository that git does not ignore. Its name, a
 * directory that holds it or its path is one that the rule lists, or it matches one of the glob patterns listed under the key
 * `instructionFiles` in `sheriff.config.json`. Each path is relative to the repository's root and has forward slashes, and the
 * returned list is sorted.
 */
export function instructionFiles(root: string): string[] {
  const globs = existsSync(join(root, "sheriff.config.json")) ? loadConfig(root).instructionFiles : [];
  return trackedFiles(root).filter((path) =>
    NAMES.has(path.slice(path.lastIndexOf("/") + 1)) ||
    RULES_DIRECTORY.test(path) ||
    path === ".github/copilot-instructions.md" ||
    path.startsWith(".github/instructions/") ||
    globs.some((glob) => matchesGlob(path, glob)));
}
