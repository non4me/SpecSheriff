/** The agents a repository is set up for, by the names that the option --agent accepts: Claude Code, Codex CLI and Antigravity. */
export const AGENTS = ["claude", "codex", "antigravity"] as const;
export type Agent = (typeof AGENTS)[number];

export const isAgent = (name: unknown): name is Agent => (AGENTS as readonly unknown[]).includes(name);

/** For each agent, the option that names it, as that option is written in messages to the user. */
export const AGENT_OPTIONS = AGENTS.map((name) => `--agent ${name}`);

/**
 * How the text of a fault says that running sheriff init again fixes the fault. sheriff init sets a repository up for Claude Code
 * unless the option --agent names another agent, so for any agent but Claude Code the command contains that option.
 */
export const initAgain = (agent: Agent) => `Running sheriff init${agent === "claude" ? "" : ` --agent ${agent}`} again`;
