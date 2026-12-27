/** The agents a repository is set up for, by the names that the option --agent accepts. */
export const AGENTS = ["claude", "codex", "antigravity", "opencode", "pi", "gemini", "qwen"] as const;
export type Agent = (typeof AGENTS)[number];

/** For each agent, the name of its harness, as it appears in messages to the user. */
export const HARNESSES: Record<Agent, string> = { claude: "Claude Code", codex: "Codex CLI", antigravity: "Antigravity", opencode: "OpenCode", pi: "Pi", gemini: "Gemini CLI", qwen: "Qwen Code" };

export const isAgent = (name: unknown): name is Agent => (AGENTS as readonly unknown[]).includes(name);

/** For each agent, the option that names it, as that option is written in messages to the user. */
export const AGENT_OPTIONS = AGENTS.map((name) => `--agent ${name}`);

/**
 * How the text of a fault says that running sheriff init again fixes the fault. sheriff init sets a repository up for Claude Code
 * unless the option --agent names another agent, so for any agent but Claude Code the command contains that option.
 */
export const initAgain = (agent: Agent) => `Running sheriff init${agent === "claude" ? "" : ` --agent ${agent}`} again`;
