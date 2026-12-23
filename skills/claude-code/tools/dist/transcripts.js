import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
/** Claude Code's configuration directory: the one that `CLAUDE_CONFIG_DIR` holds, or `~/.claude` where that variable is not set (s-4mej6ccn7xu3d3p). */
export const claudeConfigDir = (env) => env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
/**
 * The name of the folder in which Claude Code keeps the transcripts of the sessions started in a given folder. The name is the
 * given folder's absolute path, with each character other than an ASCII letter or digit replaced by `-`.
 */
export const projectFolderName = (path) => path.replace(/[^A-Za-z0-9]/g, "-");
/** Whether `inner` is the folder `root` or a folder inside it; on Windows the letter case of a path is ignored. */
function within(root, inner) {
    const fold = (p) => (process.platform === "win32" ? resolve(p).toLowerCase() : resolve(p));
    const rel = relative(fold(root), fold(inner));
    return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}
/** The text of a message: its content where that is a string, otherwise its text parts joined with a line break. */
function textOf(content) {
    if (typeof content === "string")
        return content;
    if (!Array.isArray(content))
        return null;
    return content.filter((p) => p && p.type === "text" && typeof p.text === "string").map((p) => p.text).join("\n");
}
/**
 * The line's `attachment` where the line records a message that Claude Code gave the agent while the agent was working: an `attachment` of type
 * `queued_command`. Otherwise null.
 */
const queuedCommand = (o) => o.type === "attachment" && o.attachment?.type === "queued_command" ? o.attachment : null;
/** A text as it is compared with a quote: every line break converted to LF, and the whitespace at both ends removed. */
const normal = (text) => text.replace(/\r\n?/g, "\n").trim();
/**
 * The transcripts of the project's sessions: the `*.jsonl` files in each folder directly inside the `projects` folder of Claude Code's
 * configuration directory whose name begins with the name that `projectFolderName` gives the project's folder.
 */
function transcriptsOf(root, configDir) {
    const projects = join(configDir, "projects");
    if (!existsSync(projects))
        return [];
    const prefix = projectFolderName(resolve(root));
    // On Windows a path names the same folder whatever its letter case, so the letter case of a folder's name is ignored.
    const fold = (s) => (process.platform === "win32" ? s.toLowerCase() : s);
    return readdirSync(projects, { withFileTypes: true })
        .filter((d) => d.isDirectory() && fold(d.name).startsWith(fold(prefix)))
        .flatMap((d) => readdirSync(join(projects, d.name), { withFileTypes: true }).filter((f) => f.isFile() && f.name.endsWith(".jsonl")).map((f) => join(projects, d.name, f.name)));
}
/** The messages that the user typed into the session that a transcript records, where the session was started in the project's folder or a folder inside it. */
export function typedMessages(root, file) {
    const found = [];
    readFileSync(file, "utf8").split("\n").forEach((raw, line) => {
        if (!raw.trim())
            return;
        let o;
        try {
            o = JSON.parse(raw);
        }
        catch {
            return;
        }
        const queued = queuedCommand(o);
        const typed = queued
            ? queued.commandMode === "prompt" && queued.origin?.kind === "human"
            : o.type === "user" && o.origin?.kind === "human" && ["typed", "queued"].includes(o.promptSource);
        if (!typed)
            return;
        if (typeof o.cwd !== "string" || !o.cwd || !within(root, o.cwd))
            return;
        const text = textOf(queued ? queued.prompt : o.message?.content);
        if (text === null || typeof o.timestamp !== "string")
            return;
        found.push({ file, session: typeof o.sessionId === "string" ? o.sessionId : "", line, text, timestamp: o.timestamp });
    });
    return found;
}
/**
 * Finds the message that a request quotes among the messages that the user typed into the project's sessions (s-kjb577kk334zqaa).
 * It takes the latest matching message of the session whose ID is the value of `CLAUDE_CODE_SESSION_ID`, if the user typed such a message in that session.
 * Otherwise it takes the latest of all the matching messages. It returns null where no message matches.
 */
export function findQuoted(root, quote, { configDir, env = process.env } = {}) {
    const want = normal(quote);
    const matching = transcriptsOf(root, configDir ?? claudeConfigDir(env))
        .flatMap((f) => typedMessages(root, f))
        .filter((m) => normal(m.text) === want)
        .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
    const here = env.CLAUDE_CODE_SESSION_ID ? matching.filter((m) => m.session === env.CLAUDE_CODE_SESSION_ID) : [];
    return here.at(-1) ?? matching.at(-1) ?? null;
}
/** The value of an attribute in the opening tag of a channel's message, or an empty string where the tag lacks it. */
function attribute(tag, name) {
    return new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? "";
}
/**
 * The messages of the session around the quoted message, in the transcript in which it was found (s-29zm96b52k276p3):
 * - `before`: what the agent wrote to the user between the user's last message before the quoted one and the quoted one;
 * - `after`: what the user and the agent wrote after the quoted message;
 * - `channel`: each message that reached the session through a channel after the quoted message, with its sender.
 * What the agent wrote is the text of its messages and the input of each call that it made to a tool of a channel's server.
 * The messages are ordered by the timestamps of their lines, and those with the same timestamp by the order of their lines. When Claude Code gives
 * the agent a message while the agent is working, Claude Code can write the message's line after lines whose timestamps are later than the message's.
 */
export function aroundQuoted(root, message) {
    const lines = readFileSync(message.file, "utf8").split("\n").map((raw) => {
        try {
            return raw.trim() ? JSON.parse(raw) : null;
        }
        catch {
            return null;
        }
    });
    const typed = new Map(typedMessages(root, message.file).map((m) => [m.line, m]));
    // The origin and the content of a line's message: those of the line's `attachment` where the line records the message as an `attachment`.
    const origin = (o) => (o.type === "attachment" ? o.attachment?.origin : o.origin);
    const content = (o) => (o.type === "attachment" ? o.attachment?.prompt : o.message?.content);
    const servers = new Set(lines.flatMap((o) => (o && origin(o)?.kind === "channel" && typeof origin(o).server === "string" ? [origin(o).server] : [])));
    // The name that Claude Code gives a tool of a server: `mcp__`, then the server's name with each `:` replaced by `_`, then `__`, then the
    // tool's own name.
    const prefixes = [...servers].map((s) => `mcp__${s.replaceAll(":", "_")}__`);
    const all = [];
    lines.forEach((o, line) => {
        if (!o)
            return;
        const timestamp = typeof o.timestamp === "string" ? o.timestamp : "";
        const person = typed.get(line);
        if (person) {
            all.push({ from: { kind: "user" }, line, timestamp, text: person.text });
        }
        else if (o.type === "assistant" && Array.isArray(o.message?.content)) {
            for (const part of o.message.content) {
                if (part?.type === "text" && typeof part.text === "string")
                    all.push({ from: { kind: "agent" }, line, timestamp, text: part.text });
                else if (part?.type === "tool_use" && typeof part.name === "string" && prefixes.some((p) => part.name.startsWith(p))) {
                    all.push({ from: { kind: "agent" }, line, timestamp, text: `${part.name}: ${JSON.stringify(part.input)}` });
                }
            }
        }
        else if (origin(o)?.kind === "channel") {
            const text = textOf(content(o)) ?? "";
            const tag = /^<channel\b[^>]*>/.exec(text)?.[0] ?? "";
            all.push({ from: { kind: "channel", server: String(origin(o).server ?? ""), user: attribute(tag, "user"), userId: attribute(tag, "user_id") }, line, timestamp, text });
        }
    });
    // Array.prototype.sort is stable, so the parts of one line keep their order.
    all.sort((a, b) => (Date.parse(a.timestamp) || 0) - (Date.parse(b.timestamp) || 0) || a.line - b.line);
    const quoted = all.findIndex((m) => m.from.kind === "user" && m.line === message.line);
    const previous = all.findLastIndex((m, i) => i < quoted && m.from.kind === "user");
    return {
        before: all.filter((m, i) => m.from.kind === "agent" && i > previous && i < quoted),
        after: all.filter((m, i) => m.from.kind !== "channel" && i > quoted),
        channel: all.filter((m, i) => m.from.kind === "channel" && i > quoted),
    };
}
