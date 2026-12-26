/**
 * The code that OpenCode loads from the plugin for OpenCode and Pi (s-54zv8kp3kapmcwy). OpenCode 1 calls `server`, and OpenCode 2 calls `setup`. The types here
 * describe only what this code uses of the plugin interface of each version: https://opencode.ai/docs/plugins and https://opencode.ai/docs/build/plugins.
 */
import { connect } from "node:net";
import { deleteOldRecords, findings, isArgument, recordMessage, refusal, runHook, SKILLS, skills, thisProgram, type Program, type Skill } from "./shared.ts";

/** What OpenCode 1 passes to `server`. */
export interface Input1 {
  directory: string;
  serverUrl: URL | string;
  client: { session: { get(request: { path: { id: string } }): Promise<{ data?: { parentID?: string } }> } };
}

interface Part {
  type: string;
  text?: string;
  /** Whether OpenCode itself, not the author of the message, wrote this part of the message. */
  synthetic?: boolean;
}

/** The hooks that `server` returns to OpenCode 1. */
export interface Hooks1 {
  config(config: { skills?: { paths?: string[] } }): Promise<void>;
  "tool.execute.before"(call: { tool: string }, output: { args: unknown }): Promise<void>;
  "tool.execute.after"(call: { tool: string; args: unknown }, output: { output: string }): Promise<void>;
  "experimental.chat.system.transform"(input: unknown, output: { system: string[] }): Promise<void>;
  "command.execute.before"(input: { sessionID: string }): Promise<void>;
  "chat.message"(input: { sessionID: string }, output: { parts: Part[] }): Promise<void>;
  "experimental.text.complete"(input: { sessionID: string }, output: { text: string }): Promise<void>;
  "shell.env"(input: { sessionID?: string }, output: { env: Record<string, string> }): Promise<void>;
}

interface ToolCall2 {
  tool: string;
  input: unknown;
}

/** The end of a tool call in OpenCode 2. The call either gave a result or failed. */
type ToolEnd2 = ToolCall2 & ({ status: "completed"; result: { content?: Array<{ type: string; text?: string }> } } | { status: "error"; error: { message: string } });

/** An event of OpenCode 2 that reports a piece of text that the agent has finished writing. */
interface TextEnded2 {
  created: number;
  location?: { directory: string };
  data: { sessionID: string; text: string };
}

/** What OpenCode 2 passes to `setup`. */
export interface Context2 {
  location: { directory: string };
  tool: {
    hook(name: "execute.before", run: (event: ToolCall2) => Promise<void>): Promise<unknown>;
    hook(name: "execute.after", run: (event: ToolEnd2) => Promise<void>): Promise<unknown>;
  };
  session: { hook(name: "context", run: (event: { system: Array<{ type: "text"; text: string }> }) => Promise<void>): Promise<unknown> };
  skill: { transform(change: (editor: { add(skill: Skill & { id: string }): void }) => void): Promise<unknown> };
  event: { subscribe(options: { types: ["session.text.ended"]; signal: AbortSignal }): AsyncIterable<TextEnded2> };
}

/** Whether a server answers at the address `url`. An address that neither accepts nor refuses a connection within three seconds counts as one at which a server answers. */
export const answers = (url: URL | string): Promise<boolean> =>
  new Promise((done) => {
    const { hostname, port, protocol } = new URL(url);
    // A server that listens on every address of the machine is reached at the machine's own address.
    const host = { "0.0.0.0": "127.0.0.1", "[::]": "::1" }[hostname] ?? hostname.replace(/^\[|\]$/g, "");
    const socket = connect({ host, port: Number(port) || (protocol === "https:" ? 443 : 80) });
    const end = (answered: boolean) => {
      socket.destroy();
      done(answered);
    };
    socket.setTimeout(3000, () => end(true)).once("connect", () => end(true)).once("error", () => end(false));
  });

/** The path to the script of the worker thread in which the terminal program of OpenCode 1 runs the agent and its plugins. */
const TERMINAL_WORKER = /[\\/]tui[\\/]worker\.[jt]s$/;

/** The plugin as OpenCode loads it into the program `program`. */
export const plugin = (program: Program = thisProgram()) => ({
  id: "specsheriff",

  async server({ directory, serverUrl, client }: Input1): Promise<Hooks1> {
    deleteOldRecords(program.home);
    const started = runHook("opencode", "session-start", { cwd: directory });
    /** The sessions for which OpenCode is carrying out a slash command whose text has not yet arrived as a message. */
    const commands = new Set<string>();
    /** Whether a person typed the message into the terminal interface (s-kx8mj6w8zznr3xh). */
    const typed = async (session: string, text: string): Promise<boolean> => {
      if (!program.terminal || !TERMINAL_WORKER.test(program.argv[1] ?? "")) return false;
      const { data } = await client.session.get({ path: { id: session } });
      return data !== undefined && !data.parentID && !isArgument(text, await program.commandLine()) && !(await answers(serverUrl));
    };
    return {
      async config(config) {
        config.skills = { ...config.skills, paths: [...(config.skills?.paths ?? []), SKILLS] };
      },
      async "tool.execute.before"({ tool }, { args }) {
        const reason = await refusal("opencode", { cwd: directory, tool, input: args });
        if (reason !== null) throw new Error(reason);
      },
      async "tool.execute.after"({ tool, args }, output) {
        const text = await findings("opencode", { cwd: directory, tool, input: args });
        if (text !== null) output.output += `\n\n${text}`;
      },
      async "experimental.chat.system.transform"(_, { system }) {
        const text = await started;
        if (text !== null) system.push(text);
      },
      async "command.execute.before"({ sessionID }) {
        commands.add(sessionID);
      },
      async "chat.message"({ sessionID }, { parts }) {
        const time = new Date();
        const text = parts.filter((part) => part.type === "text" && !part.synthetic).map((part) => part.text).join("\n");
        if (commands.delete(sessionID) || !text) return;
        // The agent does not wait for the record. Where a condition cannot be checked, the message is not recorded as typed by a person.
        void typed(sessionID, text).then((is) => is && recordMessage("opencode", sessionID, { author: "person", time, cwd: directory, text }, program.home), () => {});
      },
      async "experimental.text.complete"({ sessionID }, { text }) {
        recordMessage("opencode", sessionID, { author: "agent", cwd: directory, text }, program.home);
      },
      async "shell.env"({ sessionID }, { env }) {
        if (sessionID) env.OPENCODE_SESSION_ID = sessionID;
      },
    };
  },

  async setup(context: Partial<Context2>): Promise<(() => void) | undefined> {
    const { location, tool, session, skill, event: events } = context;
    // OpenCode 1 and Kilo Code call `setup` too, with a context that lacks these fields.
    if (!location || !tool || !session || !skill || !events) return undefined;
    const cwd = location.directory;
    deleteOldRecords(program.home);
    const started = runHook("opencode", "session-start", { cwd });
    await tool.hook("execute.before", async (call) => {
      const reason = await refusal("opencode", { cwd, tool: call.tool, input: call.input });
      if (reason !== null) throw new Error(reason);
    });
    await tool.hook("execute.after", async (end) => {
      const text = await findings("opencode", { cwd, tool: end.tool, input: end.input });
      if (text === null) return;
      if (end.status === "completed") end.result = { ...end.result, content: [...(end.result.content ?? []), { type: "text", text }] };
      else end.error.message += `\n\n${text}`;
    });
    await session.hook("context", async ({ system }) => {
      const text = await started;
      if (text !== null) system.push({ type: "text", text });
    });
    await skill.transform((editor) => {
      for (const each of skills()) editor.add({ id: each.name, ...each });
    });
    const ended = new AbortController();
    void (async () => {
      // OpenCode 2 can run the agents of several projects in one program, and each of them loads the plugin. The events of all of them arrive here.
      for await (const { created, location: at, data } of events.subscribe({ types: ["session.text.ended"], signal: ended.signal })) {
        if (at?.directory === cwd) recordMessage("opencode", data.sessionID, { author: "agent", time: new Date(created), cwd, text: data.text }, program.home);
      }
    })().catch(() => {});
    return () => ended.abort();
  },
});

export default plugin();
