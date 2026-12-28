import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sid } from "./fixture.ts";

/** Writes a log of the reviewer's refusals into the clone at `root`: two refusals with three findings, of which only the first has a recorded cause unless `analysed` is true. */
export function writeRefusals(root: string, analysed = false): void {
  const finding = (problem: string) => ({ nodes: [sid("open")], problem });
  const lines = [
    { at: "2026-03-01T10:00:00Z", subject: "request-approval --decision", findings: [finding("one")] },
    { at: "2026-03-02T10:00:00Z", cause: "Haste", findings: ["1.1"] },
    { at: "2026-03-03T10:00:00Z", subject: "request-approval --replacement", findings: [finding("two"), finding("three")] },
    ...(analysed ? [{ at: "2026-03-04T10:00:00Z", cause: 1, findings: ["2.1", "2.2"] }] : []),
  ];
  mkdirSync(join(root, ".git", "specsheriff"), { recursive: true });
  writeFileSync(join(root, ".git", "specsheriff", "refusals.jsonl"), lines.map((line) => JSON.stringify(line) + "\n").join(""));
}
