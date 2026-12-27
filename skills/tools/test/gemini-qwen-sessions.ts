import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { projectFolderName } from "../src/transcripts.ts";

const put = (path: string, text: string) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};
/** Writes the lines to the file at `path`: a string as it is, and an object as JSON. */
const jsonLines = (path: string, lines: Array<object | string>) => put(path, lines.map((l) => (typeof l === "string" ? l : JSON.stringify(l)) + "\n").join(""));

/** Writes, into the directory `dir` of Gemini CLI or Qwen Code, the file `tmp/<folder>/logs.json` with what a person sent from the terminal interface. An entry without a time gets one. */
export const logs = (dir: string, folder: string, entries: Array<Record<string, unknown> | null>): void =>
  put(join(dir, "tmp", folder, "logs.json"), JSON.stringify(entries.map((e, messageId) => e && { messageId, type: "user", timestamp: "2026-12-27T12:00:00.000Z", ...e }), null, 2));

/** Writes, into Gemini CLI's directory `dir`, what a person sent in the sessions started in the folder `cwd`. On Windows, the path to that folder is written in lower case, as Gemini CLI writes it. */
export function typedIntoGemini(dir: string, folder: string, cwd: string, entries: Array<Record<string, unknown> | null>): void {
  logs(dir, folder, entries);
  put(join(dir, "tmp", folder, ".project_root"), process.platform === "win32" ? cwd.toLowerCase() : cwd);
}

/** Writes, into Gemini CLI's directory `dir`, the transcript `name` of the session `session`. */
export const geminiTranscript = (dir: string, folder: string, name: string, session: string, lines: Array<object | string> = []): void =>
  jsonLines(join(dir, "tmp", folder, "chats", name), [{ sessionId: session, kind: "main" }, ...lines]);

/** Writes, into Qwen Code's directory `dir`, the transcript of the session `session`, which was started in the folder `cwd`. */
export const qwenTranscript = (dir: string, session: string, cwd: string, lines: Array<object | string> = []): void =>
  jsonLines(join(dir, "projects", projectFolderName(cwd).toLowerCase(), "chats", `${session}.jsonl`), [{ sessionId: session, type: "system", timestamp: "2026-12-27T11:59:00.000Z", cwd }, ...lines.map((l) => (typeof l === "string" ? l : { sessionId: session, cwd, ...l }))]);
