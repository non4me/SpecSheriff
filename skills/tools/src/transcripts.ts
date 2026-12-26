import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

/** A message that the user typed into a session of the project, as the harness that ran the session recorded it (s-kjb577kk334zqaa). */
export interface TypedMessage {
  /** The harness that recorded the message. */
  harness: "claude" | "antigravity";
  /** The file that records the message: a transcript of Claude Code, or the file of typed messages of Antigravity CLI. */
  file: string;
  /** The ID of the session, as the message's line or, in Claude Code, the lines of its transcript give it. */
  session: string;
  /** The index of the message's line in the file. */
  line: number;
  text: string;
  /** When the user typed the message. */
  timestamp: string;
}

/** Claude Code's configuration directory: the one that `CLAUDE_CONFIG_DIR` holds, or `~/.claude` where that variable is not set (s-4mej6ccn7xu3d3p). */
export const claudeConfigDir = (env: NodeJS.ProcessEnv): string => env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");

/** The data directory of Antigravity CLI: the one that `ANTIGRAVITY_APP_DATA_DIR` names, or `~/.gemini/antigravity-cli` where that variable is not set (s-hhdfb9wskj7vzk3). */
export const antigravityDataDir = (env: NodeJS.ProcessEnv): string => env.ANTIGRAVITY_APP_DATA_DIR || join(homedir(), ".gemini", "antigravity-cli");

/** The lines of a file, each parsed as JSON. A line that does not contain a JSON object yields null. */
const objectsIn = (file: string): Array<Record<string, any> | null> =>
  readFileSync(file, "utf8").split("\n").map((raw) => {
    try {
      const value: unknown = raw.trim() ? JSON.parse(raw) : null;
      return value && typeof value === "object" ? value : null;
    } catch {
      return null;
    }
  });

/**
 * The name of the folder in which Claude Code keeps the transcripts of the sessions started in a given folder. The name is the
 * given folder's absolute path, with each character other than an ASCII letter or digit replaced by `-`.
 */
export const projectFolderName = (path: string): string => path.replace(/[^A-Za-z0-9]/g, "-");

/** Whether `inner` is the folder `root` or a folder inside it; on Windows the letter case of a path is ignored. */
function within(root: string, inner: string): boolean {
  const fold = (p: string) => (process.platform === "win32" ? resolve(p).toLowerCase() : resolve(p));
  const rel = relative(fold(root), fold(inner));
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

/** The text of a message: its content where that is a string, otherwise its text parts joined with a line break. */
function textOf(content: unknown): string | null {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return null;
  return content.filter((p) => p && p.type === "text" && typeof p.text === "string").map((p) => p.text as string).join("\n");
}

/**
 * The line's `attachment` where the line records a message that Claude Code gave the agent while the agent was working: an `attachment` of type
 * `queued_command`. Otherwise null.
 */
const queuedCommand = (o: Record<string, any>): Record<string, any> | null =>
  o.type === "attachment" && o.attachment?.type === "queued_command" ? (o.attachment as Record<string, any>) : null;

/** A text as it is compared with a quote: every line break converted to LF, and the whitespace at both ends removed. */
const normal = (text: string) => text.replace(/\r\n?/g, "\n").trim();

/**
 * The transcripts of the project's sessions: the `*.jsonl` files in each folder directly inside the `projects` folder of Claude Code's
 * configuration directory whose name begins with the name that `projectFolderName` gives the project's folder.
 */
function transcriptsOf(root: string, configDir: string): string[] {
  const projects = join(configDir, "projects");
  if (!existsSync(projects)) return [];
  const prefix = projectFolderName(resolve(root));
  // On Windows a path names the same folder whatever its letter case, so the letter case of a folder's name is ignored.
  const fold = (s: string) => (process.platform === "win32" ? s.toLowerCase() : s);
  return readdirSync(projects, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fold(d.name).startsWith(fold(prefix)))
    .flatMap((d) => readdirSync(join(projects, d.name), { withFileTypes: true }).filter((f) => f.isFile() && f.name.endsWith(".jsonl")).map((f) => join(projects, d.name, f.name)));
}

/** The messages that the user typed into the session that a transcript records, where the session was started in the project's folder or a folder inside it. */
export function typedMessages(root: string, file: string): TypedMessage[] {
  const found: TypedMessage[] = [];
  objectsIn(file).forEach((o, line) => {
    if (!o) return;
    const queued = queuedCommand(o);
    const typed = queued
      ? queued.commandMode === "prompt" && queued.origin?.kind === "human"
      : o.type === "user" && o.origin?.kind === "human" && ["typed", "queued"].includes(o.promptSource);
    if (!typed) return;
    if (typeof o.cwd !== "string" || !o.cwd || !within(root, o.cwd)) return;
    const text = textOf(queued ? queued.prompt : o.message?.content);
    if (text === null || typeof o.timestamp !== "string") return;
    found.push({ harness: "claude", file, session: typeof o.sessionId === "string" ? o.sessionId : "", line, text, timestamp: o.timestamp });
  });
  return found;
}

/**
 * The messages that the user typed into the project's sessions of Antigravity CLI, whose file of typed messages is `history.jsonl` in its data directory
 * (s-hhdfb9wskj7vzk3). Antigravity CLI writes the first message of a session there twice, the first time without the session's ID.
 */
function typedIntoAntigravity(root: string, file: string): TypedMessage[] {
  if (!existsSync(file)) return [];
  return objectsIn(file).flatMap((o, line): TypedMessage[] => {
    if (!o || typeof o.conversationId !== "string" || !o.conversationId || o.type !== undefined) return [];
    if (typeof o.workspace !== "string" || !o.workspace || !within(root, o.workspace)) return [];
    const time = new Date(typeof o.timestamp === "number" ? o.timestamp : NaN);
    if (typeof o.display !== "string" || Number.isNaN(time.getTime())) return [];
    return [{ harness: "antigravity", file, session: o.conversationId, line, text: o.display.replaceAll("\0", ""), timestamp: time.toISOString() }];
  });
}

/**
 * Finds the message that a request quotes among the messages that the user typed into the project's sessions (s-kjb577kk334zqaa).
 * It takes the latest matching message of the session in which the command runs or, where the user typed no such message in that session, the latest of all the
 * matching messages. Claude Code gives that session's ID in `CLAUDE_CODE_SESSION_ID`, and Antigravity CLI in `ANTIGRAVITY_CONVERSATION_ID`. Where both variables
 * are set, the command runs in both sessions. The function returns null where no message matches.
 */
export function findQuoted(root: string, quote: string, { configDir, env = process.env }: { configDir?: string; env?: NodeJS.ProcessEnv } = {}): TypedMessage | null {
  const want = normal(quote);
  const matching = transcriptsOf(root, configDir ?? claudeConfigDir(env))
    .flatMap((f) => typedMessages(root, f))
    .concat(typedIntoAntigravity(root, join(antigravityDataDir(env), "history.jsonl")))
    .filter((m) => normal(m.text) === want)
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  const running = { claude: env.CLAUDE_CODE_SESSION_ID, antigravity: env.ANTIGRAVITY_CONVERSATION_ID };
  const here = matching.filter((m) => m.session && m.session === running[m.harness]);
  return here.at(-1) ?? matching.at(-1) ?? null;
}

/** A message of a session, as it is given to the reviewer of a request (s-29zm96b52k276p3, s-ww3xw6dqee2uequ). */
export interface SessionMessage {
  /** Who wrote it: the user, the agent, or the sender that a channel names for a message that reached the session through it. */
  from: { kind: "user" } | { kind: "agent" } | { kind: "channel"; server: string; user: string; userId: string };
  /** The index of the message's line in the file that records the message. */
  line: number;
  timestamp: string;
  text: string;
}

/** The messages of a session around the message that a request quotes. */
export interface Around {
  /** What the agent wrote to the user after the user's previous message and before the quoted one. */
  before: SessionMessage[];
  /** What the user and the agent wrote after the quoted message. */
  after: SessionMessage[];
  /** Each message that reached the session through a channel after the quoted message, with its sender. */
  channel: SessionMessage[];
  /** True where the harness keeps no transcript of the session, so that `before` and `after` lack the agent's messages. */
  agentUnavailable: boolean;
}

/** Divides the messages of a session, in their order, into those before and those after the quoted one. */
function divided(all: SessionMessage[], message: TypedMessage): Omit<Around, "agentUnavailable"> {
  const quoted = all.findIndex((m) => m.from.kind === "user" && m.line === message.line);
  const previous = all.findLastIndex((m, i) => i < quoted && m.from.kind === "user");
  return {
    before: all.filter((m, i) => m.from.kind === "agent" && i > previous && i < quoted),
    after: all.filter((m, i) => m.from.kind !== "channel" && i > quoted),
    channel: all.filter((m, i) => m.from.kind === "channel" && i > quoted),
  };
}

/** The messages of the session around the quoted message, from what the harness that recorded that message keeps of the session. */
export const aroundQuoted = (root: string, message: TypedMessage): Around => (message.harness === "antigravity" ? aroundInAntigravity : aroundInClaude)(root, message);

/**
 * The messages around a message that was typed into Antigravity CLI (s-ww3xw6dqee2uequ). The agent's messages come from the session's transcript, which gives the
 * whole second in which the agent began writing each of them. So the messages are ordered by whole seconds, and where the seconds are equal, the user's messages come first.
 */
function aroundInAntigravity(root: string, message: TypedMessage): Around {
  const user = typedIntoAntigravity(root, message.file).filter((m) => m.session === message.session);
  const transcript = join(dirname(message.file), "brain", message.session, ".system_generated", "logs", "transcript_full.jsonl");
  const agentUnavailable = !existsSync(transcript);
  const all: SessionMessage[] = user.map(({ line, timestamp, text }) => ({ from: { kind: "user" }, line, timestamp, text }));
  (agentUnavailable ? [] : objectsIn(transcript)).forEach((o, line) => {
    if (o?.source !== "MODEL" || o.type !== "PLANNER_RESPONSE" || typeof o.content !== "string" || !o.content) return;
    all.push({ from: { kind: "agent" }, line, timestamp: typeof o.created_at === "string" ? o.created_at : "", text: o.content });
  });
  // Array.prototype.sort is stable, so messages of the same author with equal times keep the order of their lines, and the user's come first.
  const second = (m: SessionMessage) => Math.floor((Date.parse(m.timestamp) || 0) / 1000);
  return { ...divided(all.sort((a, b) => second(a) - second(b)), message), agentUnavailable };
}

/** The value of an attribute in the opening tag of a channel's message, or an empty string where the tag lacks it. */
function attribute(tag: string, name: string): string {
  return new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? "";
}

/**
 * The messages around a message that was typed into Claude Code, from the transcript in which it was found (s-29zm96b52k276p3).
 * What the agent wrote is the text of its messages and the input of each call that it made to a tool of a channel's server.
 * The messages are ordered by the timestamps of their lines, and those with the same timestamp by the order of their lines. When Claude Code gives
 * the agent a message while the agent is working, Claude Code can write the message's line after lines whose timestamps are later than the message's.
 */
function aroundInClaude(root: string, message: TypedMessage): Around {
  const lines = objectsIn(message.file);
  const typed = new Map(typedMessages(root, message.file).map((m) => [m.line, m]));
  // The origin and the content of a line's message: those of the line's `attachment` where the line records the message as an `attachment`.
  const origin = (o: Record<string, any>) => (o.type === "attachment" ? o.attachment?.origin : o.origin);
  const content = (o: Record<string, any>) => (o.type === "attachment" ? o.attachment?.prompt : o.message?.content);
  const servers = new Set(lines.flatMap((o) => (o && origin(o)?.kind === "channel" && typeof origin(o).server === "string" ? [origin(o).server as string] : [])));
  // The name that Claude Code gives a tool of a server: `mcp__`, then the server's name with each `:` replaced by `_`, then `__`, then the
  // tool's own name.
  const prefixes = [...servers].map((s) => `mcp__${s.replaceAll(":", "_")}__`);
  const all: SessionMessage[] = [];
  lines.forEach((o, line) => {
    if (!o) return;
    const timestamp = typeof o.timestamp === "string" ? o.timestamp : "";
    const person = typed.get(line);
    if (person) {
      all.push({ from: { kind: "user" }, line, timestamp, text: person.text });
    } else if (o.type === "assistant" && Array.isArray(o.message?.content)) {
      for (const part of o.message.content) {
        if (part?.type === "text" && typeof part.text === "string") all.push({ from: { kind: "agent" }, line, timestamp, text: part.text });
        else if (part?.type === "tool_use" && typeof part.name === "string" && prefixes.some((p) => part.name.startsWith(p))) {
          all.push({ from: { kind: "agent" }, line, timestamp, text: `${part.name}: ${JSON.stringify(part.input)}` });
        }
      }
    } else if (origin(o)?.kind === "channel") {
      const text = textOf(content(o)) ?? "";
      const tag = /^<channel\b[^>]*>/.exec(text)?.[0] ?? "";
      all.push({ from: { kind: "channel", server: String(origin(o).server ?? ""), user: attribute(tag, "user"), userId: attribute(tag, "user_id") }, line, timestamp, text });
    }
  });
  // Array.prototype.sort is stable, so the parts of one line keep their order.
  all.sort((a, b) => (Date.parse(a.timestamp) || 0) - (Date.parse(b.timestamp) || 0) || a.line - b.line);
  return { ...divided(all, message), agentUnavailable: false };
}
