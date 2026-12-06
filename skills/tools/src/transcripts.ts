import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

/** A message that the person typed into a session of the project, as the transcript of that session records it (s-kjb577kk334zqaa). */
export interface TypedMessage {
  /** The transcript that records the message. */
  file: string;
  /** The session, as its transcript's lines name it. */
  session: string;
  /** The index of the message's line in the transcript. */
  line: number;
  text: string;
  /** When the person typed the message. */
  timestamp: string;
}

/** Claude Code's configuration directory: the one that `CLAUDE_CONFIG_DIR` names, and `~/.claude` otherwise (s-4mej6ccn7xu3d3p). */
export const claudeConfigDir = (env: NodeJS.ProcessEnv): string => env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");

/**
 * The name of the folder in which Claude Code keeps the transcripts of the sessions started in a given folder. The name is the
 * folder's absolute path, with each character other than an ASCII letter or digit replaced by `-`.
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

/** The transcripts of the project's sessions: the `*.jsonl` files in each folder under `projects` whose name begins with the name of the project's folder. */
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

/** The messages that the person typed into the session that a transcript records, in the project's folder or a folder inside it. */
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
 * Finds the message that a request quotes among the messages that the person typed into the project's sessions (s-kjb577kk334zqaa).
 * It takes the latest matching message of the session whose ID `CLAUDE_CODE_SESSION_ID` holds, if the person typed one there.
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
