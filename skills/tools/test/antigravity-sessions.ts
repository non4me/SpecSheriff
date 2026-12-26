import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Writes the lines to the file at `path`: a string as it is, and an object as JSON. */
const write = (path: string, lines: Array<object | string>) => writeFileSync(path, lines.map((l) => (typeof l === "string" ? l : JSON.stringify(l)) + "\n").join(""));

/** Writes `history.jsonl`, in which Antigravity CLI keeps what a person typed, into its data directory `data`. A line without a time gets one. */
export function typedIntoAntigravity(data: string, lines: Array<Record<string, unknown> | string>): void {
  mkdirSync(data, { recursive: true });
  write(join(data, "history.jsonl"), lines.map((l) => (typeof l === "string" ? l : { timestamp: Date.parse("2026-12-26T12:00:00.000Z"), ...l })));
}

/** Writes the transcript of the session `conversationId` of Antigravity CLI into the CLI's data directory `data`. */
export function agentWrote(data: string, conversationId: string, lines: Array<object | string>): void {
  const logs = join(data, "brain", conversationId, ".system_generated", "logs");
  mkdirSync(logs, { recursive: true });
  write(join(logs, "transcript_full.jsonl"), lines);
}
