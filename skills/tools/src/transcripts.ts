import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

/** A message that the user typed into a session of the project, as the transcript of that session records it (s-kjb577kk334zqaa). */
export interface TypedMessage {
  /** The transcript that records the message. */
  file: string;
  /** The ID of the session, as the lines of its transcript give it. */
  session: string;
  /** The index of the message's line in the transcript. */
  line: number;
  text: string;
  /** When the user typed the message. */
  timestamp: string;
}

/** Claude Code's configuration directory: the one that `CLAUDE_CONFIG_DIR` holds, or `~/.claude` where that variable is not set (s-4mej6ccn7xu3d3p). */
export const claudeConfigDir = (env: NodeJS.ProcessEnv): string => env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");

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
  readFileSync(file, "utf8").split("\n").forEach((raw, line) => {
    if (!raw.trim()) return;
    let o: Record<string, any>;
    try {
      o = JSON.parse(raw);
    } catch {
      return;
    }
    if (o.type !== "user" || o.origin?.kind !== "human" || !["typed", "queued"].includes(o.promptSource)) return;
    if (typeof o.cwd !== "string" || !o.cwd || !within(root, o.cwd)) return;
    const text = textOf(o.message?.content);
    if (text === null || typeof o.timestamp !== "string") return;
    found.push({ file, session: typeof o.sessionId === "string" ? o.sessionId : "", line, text, timestamp: o.timestamp });
  });
  return found;
}

/**
 * Finds the message that a request quotes among the messages that the user typed into the project's sessions (s-kjb577kk334zqaa).
 * It takes the latest matching message of the session whose ID is the value of `CLAUDE_CODE_SESSION_ID`, if the user typed such a message in that session.
 * Otherwise it takes the latest of all the matching messages. It returns null where no message matches.
 */
export function findQuoted(root: string, quote: string, { configDir, env = process.env }: { configDir?: string; env?: NodeJS.ProcessEnv } = {}): TypedMessage | null {
  const want = normal(quote);
  const matching = transcriptsOf(root, configDir ?? claudeConfigDir(env))
    .flatMap((f) => typedMessages(root, f))
    .filter((m) => normal(m.text) === want)
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  const here = env.CLAUDE_CODE_SESSION_ID ? matching.filter((m) => m.session === env.CLAUDE_CODE_SESSION_ID) : [];
  return here.at(-1) ?? matching.at(-1) ?? null;
}

/** A message in the transcript of a session, as the reviewer of a request is given it (s-xh3pb9bhmkugvys). */
export interface SessionMessage {
  /** Who wrote it: the user, the agent, or the sender that a channel names for a message that reached the session through it. */
  from: { kind: "user" } | { kind: "agent" } | { kind: "channel"; server: string; user: string; userId: string };
  /** The index of the message's line in the transcript. */
  line: number;
  timestamp: string;
  text: string;
}

/** The value of an attribute in the opening tag of a channel's message, or an empty string where the tag lacks it. */
function attribute(tag: string, name: string): string {
  return new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? "";
}

/**
 * The messages of the session around the quoted message, in the transcript in which it was found (s-xh3pb9bhmkugvys):
 * - `before`: what the agent wrote to the user between the user's message that precedes the quoted one and the quoted one;
 * - `after`: what the user and the agent wrote after the quoted message;
 * - `channel`: each message that reached the session through a channel after the quoted message, with its sender.
 * What the agent wrote is the text of its messages, and the input of each call that it made to a tool of a channel's server.
 */
export function aroundQuoted(root: string, message: TypedMessage): { before: SessionMessage[]; after: SessionMessage[]; channel: SessionMessage[] } {
  const lines = readFileSync(message.file, "utf8").split("\n").map((raw) => {
    try {
      return raw.trim() ? (JSON.parse(raw) as Record<string, any>) : null;
    } catch {
      return null;
    }
  });
  const typed = new Map(typedMessages(root, message.file).map((m) => [m.line, m]));
  const servers = new Set(lines.flatMap((o) => (o?.origin?.kind === "channel" && typeof o.origin.server === "string" ? [o.origin.server as string] : [])));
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
    } else if (o.origin?.kind === "channel") {
      const text = textOf(o.message?.content) ?? "";
      const tag = /^<channel\b[^>]*>/.exec(text)?.[0] ?? "";
      all.push({ from: { kind: "channel", server: String(o.origin.server ?? ""), user: attribute(tag, "user"), userId: attribute(tag, "user_id") }, line, timestamp, text });
    }
  });
  const previous = Math.max(-1, ...[...typed.keys()].filter((l) => l < message.line));
  return {
    before: all.filter((m) => m.from.kind === "agent" && m.line > previous && m.line < message.line),
    after: all.filter((m) => m.from.kind !== "channel" && m.line > message.line),
    channel: all.filter((m) => m.from.kind === "channel" && m.line > message.line),
  };
}
