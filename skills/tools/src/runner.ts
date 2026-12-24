// The runners of the independent reviewer, and the runner that the SpecSheriff tools use where the project's settings name none
// (s-xr5xxa9cxf2mq5u). The hook that runs when a session starts imports this module while the packages that the SpecSheriff tools need may
// not be installed yet, so the module uses only what Node.js itself provides.
import { existsSync } from "node:fs";
import { delimiter, join } from "node:path";

/** The runners the reviewer's input can be handed to: the Claude Code CLI and the Codex CLI. */
export const RUNNERS = ["claude", "codex"] as const;
export type Runner = (typeof RUNNERS)[number];

export const isRunner = (name: unknown): name is Runner => (RUNNERS as readonly unknown[]).includes(name);

/** Whether a directory on the PATH holds the CLI `name`. On Windows, npm installs a CLI as a script with the extension .cmd. */
function installed(name: Runner): boolean {
  const files = process.platform === "win32" ? [`${name}.exe`, `${name}.cmd`] : [name];
  return (process.env.PATH ?? "").split(delimiter).some((dir) => dir !== "" && files.some((file) => existsSync(join(dir, file))));
}

/**
 * The default runner of a set of SpecSheriff tools whose file `agent` contains the value of the parameter `agent`. For SpecSheriff tools without
 * that file, such as those from the npm package, it is `codex` where only the Codex CLI is installed, and `claude` otherwise.
 */
export function defaultRunner(agent: string | null): Runner {
  if (isRunner(agent)) return agent;
  return installed("codex") && !installed("claude") ? "codex" : "claude";
}
