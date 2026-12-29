// The agent's hook that runs when a session starts runs this script with the root of the repository as its argument. Where the log of
// the reviewer's refusals holds findings for which no cause is recorded, the script asks the agent to analyse them (s-fhn4trt5n7gnzvb).
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readRefusals, waitingFindings } from "./refusals.ts";

const waiting = waitingFindings(readRefusals(process.argv[2] ?? process.cwd())).flatMap((r) => r.findings).length;
if (waiting) {
  const cli = join(dirname(fileURLToPath(import.meta.url)), "cli.js").replaceAll("\\", "/");
  process.stdout.write(
    `SpecSheriff: the log of the reviewer's refusals holds ${waiting === 1 ? "1 finding" : `${waiting} findings`} for which no cause is recorded. Before you start any new work, run \`node "${cli}" refusals\` and follow the instructions that it prints. If you are in the middle of a piece of work, finish it first.\n`,
  );
}
