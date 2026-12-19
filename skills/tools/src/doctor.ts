import { existsSync } from "node:fs";
import { join } from "node:path";
import { AGENT } from "./config.ts";
import type { Agent } from "./init.ts";
import { writeSnapshot } from "./instruction-snapshot.ts";
import { readInstructions } from "./reader.ts";
import type { Runner } from "./review.ts";
import { setupChecks, type SetupOptions } from "./setup-checks.ts";

// sheriff doctor (s-8ms6e658up8p6gs): the checks of a repository's setup on request (s-y8rg2exffxayph4), and, with --read, the
// reader of instruction files for agents (s-rp46jyt787c6ka5).

const AGENTS = ["claude", "codex"];
const ACCEPTED = "It accepts --agent claude, --agent codex, --read and --snapshot, but not both --read and --snapshot.";

export interface DoctorOptions {
  /** The stream to which sheriff doctor writes the results of the checks or, with --read, only the reader's answer. */
  out: (text: string) => void;
  /** The stream to which sheriff doctor writes everything else, including the results of the checks with --read. */
  err: (text: string) => void;
  /** The agent that the file `agent` in the folder of the running SpecSheriff tools names, or null where that folder contains no such file. */
  agent?: string | null;
  /** The runner that runs the reader of instruction files for agents, in place of the one that sheriff review would run. */
  run?: Runner;
  /** The options of the checks of a repository's setup. */
  setup?: SetupOptions;
}

/** Runs sheriff doctor with the given arguments in the repository at `root`, and returns its exit code. */
export function doctor(root: string, args: string[], options: DoctorOptions): number {
  let agent: string | undefined;
  let read = false;
  let snapshot = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--agent" && AGENTS.includes(args[i + 1] ?? "")) agent = args[++i];
    else if (args[i] === "--read") read = true;
    else if (args[i] === "--snapshot") snapshot = true;
    else return options.err(`sheriff doctor: ${args[i] === "--agent" ? "--agent names no agent that it accepts" : `${args[i]} is no option that it accepts`}. ${ACCEPTED}\n`), 2;
  }
  if (read && snapshot) return options.err(`sheriff doctor: --read and --snapshot cannot be given together. ${ACCEPTED}\n`), 2;
  const file = options.agent === undefined ? AGENT : options.agent;
  const chosen = (agent ?? (AGENTS.includes(file ?? "") ? file : "claude")) as Agent;
  // With --read, only the reader's answer goes to the standard output.
  const say = read ? options.err : options.out;
  if (!existsSync(join(root, "sheriff.config.json"))) {
    say("sheriff doctor: sheriff init has not set this repository up: its root contains no sheriff.config.json.\n");
    return 1;
  }
  if (snapshot) writeSnapshot(root, true);
  const checks = setupChecks(root, chosen, options.setup);
  for (const check of checks) say(`${check.faults.length ? "failed" : "passed"}: ${check.name}\n${check.faults.map((f) => `  - ${f}\n`).join("")}`);
  let failed = checks.some((check) => check.faults.length);
  if (!read) return failed ? 1 : 0;
  const result = readInstructions(root, { run: options.run, notice: options.err });
  if ("unchanged" in result) {
    options.err("sheriff doctor: no line of the instruction files for agents has been added or changed since the snapshot of the instruction files was written, so the reader of instruction files for agents did not run.\n");
  } else if ("error" in result) {
    options.err(`sheriff doctor: ${result.error}\n`);
    failed = true;
  } else options.out(`${JSON.stringify({ items: result.items }, null, 2)}\n`);
  return failed ? 1 : 0;
}
