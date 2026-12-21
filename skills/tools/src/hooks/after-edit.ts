// The work of the agent's hook after an edit or a shell command, which `sheriff hook after-edit` does (s-hcmpjmwtgfwzncu).
import { spawnSync } from "node:child_process";
import { differs, note, snapshot } from "./changed.ts";

/** Runs one command of the SpecSheriff tools, `sheriff <args>`, in the project's root, and returns what it wrote and its exit code. */
export type Sheriff = (args: string[]) => { code: number; stdout: string; stderr: string };

/**
 * Runs each command of the same SpecSheriff tools as this process, each as a process of its own in `root`, as the agent's hook
 * would start it. Each command therefore composes the schema of the specification and checks the installed plugin on its own
 * (s-mhsb6fjsq5xn6c9).
 */
export function sheriffAt(root: string): Sheriff {
  return (args) => {
    const run = spawnSync(process.execPath, [...process.execArgv, process.argv[1]!, ...args], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 });
    return { code: run.status ?? 1, stdout: run.stdout ?? "", stderr: (run.stderr ?? "") + (run.error ? `${run.error.message}\n` : "") };
  };
}

/** What a command wrote, as a shell's command substitution keeps it: its standard output and its standard error, trailing line breaks removed. */
const said = (run: { stdout: string; stderr: string }) => (run.stdout + run.stderr).replace(/\n+$/, "");

/**
 * Runs the SpecSheriff tools after an edit or a shell command, if anything has changed since they last ran. Returns what is to
 * be handed to the agent, one finding per line, or null where there is nothing to hand the agent.
 */
export function afterEdit(root: string, sheriff: Sheriff): string | null {
  let changed: ReturnType<typeof differs>;
  try {
    changed = differs(root);
  } catch {
    changed = { spec: true, tags: true, generator: true };
  }
  if (!changed) return null;
  const found: string[] = [];
  let drafted: string[] = [];
  let wrote = false;
  if (changed.spec || changed.tags) {
    const reindexed = sheriff(["reindex"]);
    if (reindexed.code !== 0) {
      note(root);
      return said(reindexed);
    }
    const lines = reindexed.stdout.split("\n");
    drafted = lines.filter((line) => line.startsWith("made a draft: "));
    wrote = lines.some((line) => /^(re)?written: /.test(line));
  }
  // A failure to write the export or the map is reported to the agent and stops none of the steps after it.
  if ((changed.spec || wrote) && /^extension views: chosen$/m.test(sheriff(["settings"]).stdout)) {
    for (const command of ["markdown", "map"]) {
      const run = sheriff([command]);
      if (run.code !== 0) found.push(`sheriff ${command} could not write its files: ${said(run)}`);
    }
  }
  if (changed.spec || changed.generator || wrote) {
    const typed = sheriff(["types"]);
    if (typed.code !== 0) found.push(typed.stdout.replace(/\n+$/, ""));
    // What sheriff types writes to its standard error, such as each line that a project's own generator writes to its own.
    if (typed.stderr) found.push(typed.stderr.replace(/\n+$/, ""));
  }
  // The state that the checks run over, recorded once they end, so that a file changed while they run is checked next time.
  snapshot(root);
  for (const check of ["validate", "binding", "citations"]) {
    const run = sheriff([check]);
    if (run.code !== 0) found.push(said(run));
  }
  if (drafted.length) found.push(drafted.join("\n"));
  note(root);
  return found.length ? found.join("\n") : null;
}
