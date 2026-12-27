// The runners of the independent reviewer, and the runner that the SpecSheriff tools use where the project's settings name none
// (s-xr5xxa9cxf2mq5u). The hook that runs when a session starts imports this module too.
import { existsSync } from "node:fs";
import { delimiter, join } from "node:path";

/** The runners that the reviewer's input can be handed to, in the order in which they are considered as the default: the Claude Code CLI, the Codex CLI, Antigravity CLI, Gemini CLI and Qwen Code. */
export const RUNNERS = ["claude", "codex", "agy", "gemini", "qwen"] as const;
export type Runner = (typeof RUNNERS)[number];

export const isRunner = (name: unknown): name is Runner => (RUNNERS as readonly unknown[]).includes(name);

/** Whether a directory on the PATH holds the CLI `name`. On Windows, npm installs a CLI as a script with the extension .cmd. */
function installed(name: Runner): boolean {
  const files = process.platform === "win32" ? [`${name}.exe`, `${name}.cmd`] : [name];
  return (process.env.PATH ?? "").split(delimiter).some((dir) => dir !== "" && files.some((file) => existsSync(join(dir, file))));
}

/**
 * The default runner of a set of SpecSheriff tools whose file `agent` contains the value of the parameter `agent`, which is null for SpecSheriff
 * tools without that file, such as those from the npm package. It is the first runner whose CLI is installed, and the one that the file names is
 * looked for first. Where none is installed, it is the runner that the file names, or `claude`.
 */
export function defaultRunner(agent: string | null): Runner {
  const own = isRunner(agent) ? agent : "claude";
  return [own, ...RUNNERS].find(installed) ?? own;
}
