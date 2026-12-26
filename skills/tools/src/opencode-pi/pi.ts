/**
 * The code that Pi loads from the plugin for OpenCode and Pi (s-54zv8kp3kapmcwy), which Pi calls an extension. The types here describe only what this code
 * uses of Pi's interface for extensions: https://github.com/earendil-works/pi, packages/coding-agent/docs/extensions.md.
 */
import { deleteOldRecords, findings, isArgument, recordMessage, refusal, runHook, SKILLS, thisProgram, type Program } from "./shared.ts";

interface Content {
  type: string;
  text?: string;
}

/** What Pi passes to each handler of an event besides the event. */
export interface Context {
  cwd: string;
  mode: string;
  sessionManager: { getSessionId(): string };
}

/** The events that the plugin handles, each with what its handler may return. */
export interface Events {
  session_start: [{ reason: string }, void];
  resources_discover: [unknown, { skillPaths: string[] }];
  before_agent_start: [unknown, { message: { customType: string; content: string; display: boolean } } | undefined];
  tool_call: [{ toolName: string; input: unknown }, { block: true; reason: string } | undefined];
  tool_result: [{ toolName: string; input: unknown; content: Content[] }, { content: Content[] } | undefined];
  input: [{ text: string; source: string }, void];
  message_end: [{ message: { role: string; content?: unknown } }, void];
}

export interface Pi {
  on<Name extends keyof Events>(name: Name, handle: (event: Events[Name][0], context: Context) => Promise<Events[Name][1]> | Events[Name][1]): void;
}

/**
 * What the hook that runs when a session starts tells the agent, kept until the agent's next step takes it. Pi loads the plugin anew when the user reloads it,
 * and the session goes on, so this text is kept outside this module.
 */
const report = ((globalThis as Record<symbol, unknown>)[Symbol.for("specsheriff.pi.report")] ??= { text: Promise.resolve(null) }) as { text: Promise<string | null> };

/** The plugin as Pi loads it into the program `program`. Pi loads it anew for each session. */
export const extension = (program: Program = thisProgram()) => (pi: Pi): void => {
  deleteOldRecords(program.home);
  /** Whether Pi is yet to send the message that it builds from the files named on its command line. That message contains more than the text of any one argument, so it matches none of them. */
  let fromFiles = false;
  const args = program.argv.slice(2);

  pi.on("session_start", ({ reason }, { cwd }) => {
    // After a reload, the session is the same one, and so is the report.
    if (reason === "reload") return;
    fromFiles = reason === "startup" && args.some((argument) => argument.startsWith("@"));
    report.text = runHook("pi", "session-start", { cwd });
  });
  pi.on("resources_discover", () => ({ skillPaths: [SKILLS] }));
  pi.on("before_agent_start", async () => {
    const text = await report.text;
    report.text = Promise.resolve(null);
    return text === null ? undefined : { message: { customType: "specsheriff", content: text, display: true } };
  });
  pi.on("tool_call", async ({ toolName, input }, { cwd }) => {
    const reason = await refusal("pi", { cwd, tool: toolName, input });
    return reason === null ? undefined : { block: true, reason };
  });
  pi.on("tool_result", async ({ toolName, input, content }, { cwd }) => {
    const text = await findings("pi", { cwd, tool: toolName, input });
    return text === null ? undefined : { content: [...content, { type: "text", text }] };
  });
  // Whether a person typed the message into the terminal interface (s-kx8mj6w8zznr3xh). Pi sends its arguments to the agent as if they had been typed there.
  pi.on("input", ({ text, source }, { cwd, mode, sessionManager }) => {
    if (!program.terminal || mode !== "tui" || source !== "interactive") return;
    const initial = fromFiles;
    fromFiles = false;
    if (!initial && !isArgument(text, args)) recordMessage("pi", sessionManager.getSessionId(), { author: "person", cwd, text }, program.home);
  });
  pi.on("message_end", ({ message: { role, content } }, { cwd, sessionManager }) => {
    if (role !== "assistant" || !Array.isArray(content)) return;
    const text = (content as Content[]).filter((part) => part.type === "text").map((part) => part.text).join("\n");
    recordMessage("pi", sessionManager.getSessionId(), { author: "agent", cwd, text }, program.home);
  });
};

export default extension();
