import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

/** The harnesses in which the plugin for OpenCode and Pi, not the harness itself, keeps a record of each session (s-kx8mj6w8zznr3xh). */
const WITH_RECORDS = ["opencode", "pi"] as const;

/** A message that the user typed into a session of the project, as it was recorded during the session (s-kjb577kk334zqaa). */
export interface TypedMessage {
  /** The harness that ran the session. */
  harness: "claude" | "antigravity" | "gemini" | "qwen" | (typeof WITH_RECORDS)[number];
  /**
   * The file that records the message: a transcript of Claude Code or Qwen Code, Antigravity CLI's file of typed messages, a `logs.json` file of Gemini CLI
   * or Qwen Code, or the record of a session in OpenCode or Pi.
   */
  file: string;
  /** The ID of the session, as given by the message's line or, in Claude Code, by the lines of the session's transcript. In OpenCode and Pi, the name of the record gives it. */
  session: string;
  /** The index of the message's line in the file or, in `logs.json`, of its entry. */
  line: number;
  text: string;
  /** When the user typed the message or, in Gemini CLI and Qwen Code, when the harness sent it to the agent. */
  timestamp: string;
  /** In Gemini CLI and Qwen Code, the session's transcript, or undefined where it is missing. */
  transcript?: string;
}

/** Claude Code's configuration directory: the one that `CLAUDE_CONFIG_DIR` holds, or `~/.claude` where that variable is not set (s-4mej6ccn7xu3d3p). */
export const claudeConfigDir = (env: NodeJS.ProcessEnv): string => env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");

/** The data directory of Antigravity CLI: the one that `ANTIGRAVITY_APP_DATA_DIR` names, or `~/.gemini/antigravity-cli` where that variable is not set (s-hhdfb9wskj7vzk3). */
export const antigravityDataDir = (env: NodeJS.ProcessEnv): string => env.ANTIGRAVITY_APP_DATA_DIR || join(homedir(), ".gemini", "antigravity-cli");

/** Gemini CLI's directory: `.gemini` in the folder that `GEMINI_CLI_HOME` names or, where that variable is not set, in the home folder `home` (s-zuuaup8sa488s84). */
const geminiDir = (env: NodeJS.ProcessEnv, home: string): string => join(env.GEMINI_CLI_HOME || home, ".gemini");

/** Qwen Code's directory: the one that `QWEN_HOME` names, or `.qwen` in the home folder `home` where that variable is not set (s-zuuaup8sa488s84). */
const qwenDir = (env: NodeJS.ProcessEnv, home: string): string => env.QWEN_HOME || join(home, ".qwen");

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

/** A line of the record of a session in OpenCode or Pi (s-kx8mj6w8zznr3xh). */
interface RecordedMessage {
  author: "person" | "agent";
  time: string;
  cwd: string;
  text: string;
  /** The index of the line in the record. */
  line: number;
}

/** The messages in the record `file` of a session in OpenCode or Pi, in the order of their lines. */
const recordedIn = (file: string): RecordedMessage[] =>
  objectsIn(file).flatMap((o, line) => {
    if (!o || !["person", "agent"].includes(o.author) || [o.time, o.cwd, o.text].some((v) => typeof v !== "string") || Number.isNaN(Date.parse(o.time))) return [];
    return [{ author: o.author, time: o.time, cwd: o.cwd, text: o.text, line }];
  });

/** The messages that the user typed into the project's sessions of OpenCode or Pi, from the records that the plugin for OpenCode and Pi keeps in the home folder `home`. */
function typedInRecords(root: string, harness: (typeof WITH_RECORDS)[number], home: string): TypedMessage[] {
  const folder = join(home, ".specsheriff", "sessions", harness);
  if (!existsSync(folder)) return [];
  return readdirSync(folder).filter((name) => name.endsWith(".jsonl")).flatMap((name) =>
    recordedIn(join(folder, name))
      .filter(({ author, cwd }) => author === "person" && cwd && within(root, cwd))
      .map(({ line, text, time }) => ({ harness, file: join(folder, name), session: basename(name, ".jsonl"), line, text, timestamp: time })));
}

/** The names of what the folder `dir` contains, or none where there is no such folder. */
const namesIn = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir) : []);

/**
 * What a person sent from the terminal interface of Gemini CLI or Qwen Code, as the files `tmp/<folder>/logs.json` in the harness's directory record it
 * (s-zuuaup8sa488s84). Slash commands are left out, and a file that cannot be read as a JSON array is skipped.
 */
function loggedIn(harness: "gemini" | "qwen", dir: string): TypedMessage[] {
  return namesIn(join(dir, "tmp")).flatMap((folder) => {
    const file = join(dir, "tmp", folder, "logs.json");
    if (!existsSync(file)) return [];
    let entries: unknown;
    try {
      entries = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      return [];
    }
    return (Array.isArray(entries) ? entries : []).flatMap((e, line): TypedMessage[] => {
      if (e?.type !== "user" || typeof e.sessionId !== "string" || !e.sessionId || typeof e.message !== "string" || e.message.startsWith("/") || Number.isNaN(Date.parse(e.timestamp))) return [];
      return [{ harness, file, session: e.sessionId, line, text: e.message, timestamp: e.timestamp }];
    });
  });
}

/** The messages that the user typed into the project's Gemini CLI sessions. `dir` is Gemini CLI's directory. The file `.project_root` beside a `logs.json` file names the folder in which the sessions that `logs.json` records were started. */
function typedIntoGemini(root: string, dir: string): TypedMessage[] {
  return loggedIn("gemini", dir).flatMap((m) => {
    const started = join(dirname(m.file), ".project_root");
    if (!existsSync(started) || !within(root, readFileSync(started, "utf8").trim())) return [];
    const chats = join(dirname(m.file), "chats");
    const transcript = namesIn(chats).filter((name) => name.endsWith(".jsonl")).map((name) => join(chats, name)).find((path) => objectsIn(path)[0]?.sessionId === m.session);
    return [{ ...m, transcript }];
  });
}

/**
 * The messages that the user typed into the project's Qwen Code sessions. `dir` is Qwen Code's directory. The lines of a session's transcript name the folder in
 * which the session was started. A message that the user typed while the agent was working is only in the transcript. It counts only where `logs.json` holds
 * a message typed into the same session, since a program can also send the agent a message while the agent is working.
 */
function typedIntoQwen(root: string, dir: string): TypedMessage[] {
  const logged = Map.groupBy(loggedIn("qwen", dir), (m) => m.session);
  const chats = namesIn(join(dir, "projects")).map((folder) => join(dir, "projects", folder, "chats"));
  return [...logged].flatMap(([session, messages]) => {
    const transcript = chats.map((folder) => join(folder, `${session}.jsonl`)).find((path) => existsSync(path));
    if (!transcript) return [];
    const lines = objectsIn(transcript);
    const started = lines.find((o) => typeof o?.cwd === "string" && o.cwd)?.cwd as string | undefined;
    if (started === undefined || !within(root, started)) return [];
    const during = lines.flatMap((o, line): TypedMessage[] => {
      const text = o?.systemPayload?.displayText;
      if (o?.type !== "user" || o.subtype !== "mid_turn_user_message" || typeof text !== "string" || Number.isNaN(Date.parse(o.timestamp))) return [];
      return [{ harness: "qwen", file: transcript, session, line, text, timestamp: o.timestamp }];
    });
    return [...messages, ...during].map((m) => ({ ...m, transcript }));
  });
}

/**
 * Finds the message that a request quotes among the messages that the user typed into the project's sessions (s-kjb577kk334zqaa).
 * It takes the latest matching message of the session in which the command runs or, where the user typed no such message in that session, the latest of all the
 * matching messages. Each harness gives that session's ID in an environment variable of its own. Where several of these variables
 * are set, one session was started from another, and the command runs in each of them. The function returns null where no message matches.
 */
export function findQuoted(root: string, quote: string, { configDir, env = process.env, home = homedir() }: { configDir?: string; env?: NodeJS.ProcessEnv; home?: string } = {}): TypedMessage | null {
  const want = normal(quote);
  const matching = transcriptsOf(root, configDir ?? claudeConfigDir(env))
    .flatMap((f) => typedMessages(root, f))
    .concat(typedIntoAntigravity(root, join(antigravityDataDir(env), "history.jsonl")))
    .concat(WITH_RECORDS.flatMap((harness) => typedInRecords(root, harness, home)))
    .concat(typedIntoGemini(root, geminiDir(env, home)), typedIntoQwen(root, qwenDir(env, home)))
    .filter((m) => normal(m.text) === want)
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  // Gemini CLI gives the commands that the agent runs no variable with the session's ID.
  const running: Partial<Record<TypedMessage["harness"], string>> = {
    claude: env.CLAUDE_CODE_SESSION_ID, antigravity: env.ANTIGRAVITY_CONVERSATION_ID, opencode: env.OPENCODE_SESSION_ID, pi: env.PI_SESSION_ID, qwen: env.QWEN_CODE_SESSION_ID,
  };
  const here = matching.filter((m) => m.session && m.session === running[m.harness]);
  return here.at(-1) ?? matching.at(-1) ?? null;
}

/** A message from a session, as it is given to the reviewer of a request (s-29zm96b52k276p3, s-ww3xw6dqee2uequ, s-hkrnp6gsgg9rs27). */
export interface SessionMessage {
  /** Who wrote it: the user, the agent, or the sender that a channel names for a message that reached the session through it. */
  from: { kind: "user" } | { kind: "agent" } | { kind: "channel"; server: string; user: string; userId: string };
  /** The index, in the file that records the message, of the message's line or, in `logs.json`, of its entry. */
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
  /** True where there is no transcript of the session, so that `before` and `after` lack the agent's messages. */
  agentUnavailable: boolean;
}

/** Divides the messages of a session, in their order, into those before and those after the quoted one. */
function divided(all: SessionMessage[], message: TypedMessage): Omit<Around, "agentUnavailable"> {
  // In Qwen Code, the user's messages come from two files, so the time is compared too.
  const quoted = all.findIndex((m) => m.from.kind === "user" && m.line === message.line && m.timestamp === message.timestamp && m.text === message.text);
  const previous = all.findLastIndex((m, i) => i < quoted && m.from.kind === "user");
  return {
    before: all.filter((m, i) => m.from.kind === "agent" && i > previous && i < quoted),
    after: all.filter((m, i) => m.from.kind !== "channel" && i > quoted),
    channel: all.filter((m, i) => m.from.kind === "channel" && i > quoted),
  };
}

/** The messages of the session around the quoted message, from what was recorded during the session. */
export function aroundQuoted(root: string, message: TypedMessage): Around {
  if (message.harness === "claude") return aroundInClaude(root, message);
  if (message.harness === "antigravity") return aroundInAntigravity(root, message);
  return message.harness === "gemini" || message.harness === "qwen" ? aroundInDerived(root, message) : aroundInRecord(message);
}

/** The messages around a message that was typed into OpenCode or Pi, from the record of its session, ordered by their times (s-29zm96b52k276p3). */
function aroundInRecord(message: TypedMessage): Around {
  const all = recordedIn(message.file).map(({ author, time, text, line }): SessionMessage => ({ from: { kind: author === "person" ? "user" : "agent" }, line, timestamp: time, text }));
  // Array.prototype.sort is stable, so messages with the same time keep the order of their lines.
  return { ...divided(all.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp)), message), agentUnavailable: false };
}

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

/** What the agent wrote in a session of Gemini CLI, from the lines of the session's transcript. Gemini CLI can write a message several times, each time with the same `id`, and the last line with that `id` contains the complete message. */
function writtenInGemini(lines: Array<Record<string, any> | null>): Array<{ line: number; timestamp: string; text: string }> {
  const last = new Map(lines.map((o, line) => [o?.id, line]));
  return lines.flatMap((o, line) => (o?.type === "gemini" && last.get(o.id) === line && typeof o.content === "string" && o.content ? [{ line, timestamp: String(o.timestamp), text: o.content }] : []));
}

/** What the agent wrote in a session of Qwen Code, from the lines of the session's transcript, without the agent's thoughts. */
function writtenInQwen(lines: Array<Record<string, any> | null>): Array<{ line: number; timestamp: string; text: string }> {
  return lines.flatMap((o, line) => {
    const parts: Array<Record<string, unknown> | null> = o?.type === "assistant" && Array.isArray(o.message?.parts) ? o.message.parts : [];
    const text = parts.filter((p) => p && p.thought !== true && typeof p.text === "string").map((p) => p!.text).join("\n");
    return text ? [{ line, timestamp: String(o!.timestamp), text }] : [];
  });
}

/**
 * The messages around a message that was typed into Gemini CLI or Qwen Code (s-hkrnp6gsgg9rs27), ordered by their times. Where the times are equal, the user's
 * messages come first.
 */
function aroundInDerived(root: string, message: TypedMessage): Around {
  const gemini = message.harness === "gemini";
  const { transcript } = message;
  // Both kinds of file that record a typed message are inside the harness's directory: tmp/<folder>/logs.json and projects/<folder>/chats/<session>.jsonl.
  const dir = resolve(dirname(message.file), message.file === transcript ? "../../.." : "../..");
  const user = (gemini ? typedIntoGemini(root, dir) : typedIntoQwen(root, dir)).filter((m) => m.session === message.session);
  const lines = transcript ? objectsIn(transcript) : [];
  const all: SessionMessage[] = [
    ...user.map(({ line, timestamp, text }): SessionMessage => ({ from: { kind: "user" }, line, timestamp, text })),
    ...(gemini ? writtenInGemini(lines) : writtenInQwen(lines)).map((m): SessionMessage => ({ from: { kind: "agent" }, ...m })),
  ];
  // Array.prototype.sort is stable, so messages of the same author with equal times keep the order of their lines, and the user's come first.
  return { ...divided(all.sort((a, b) => (Date.parse(a.timestamp) || 0) - (Date.parse(b.timestamp) || 0)), message), agentUnavailable: !transcript };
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
