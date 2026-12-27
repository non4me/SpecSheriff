import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

/** What a stand-in for a runner's CLI records of its run: the CLI that it stood in for, and what it was given, namely the system prompt, the schema of the answer and the input. */
export interface FakeRun {
  runner: "claude" | "codex" | "agy" | "gemini" | "qwen";
  prompt: string;
  schema: string;
  input: string;
}

/**
 * Stand-ins for the CLIs of all the runners, in a folder of their own, for the tests of `sheriff request-approval` and `sheriff review`. To a request for an approval, each answers that the
 * nodes whose sids are listed in `falls` fall under the case that the request names, and that any other node does not.
 * `env` is the environment of this process with that folder first on its PATH, and `ran` reads what the last run recorded.
 */
export function fakeRunners(falls: string[] = []): { env: NodeJS.ProcessEnv; ran: () => FakeRun } {
  const bin = mkdtempSync(join(tmpdir(), "sheriff-fake-runners-"));
  copyFileSync(fileURLToPath(new URL("fixtures/fake-runner.mjs", import.meta.url)), join(bin, "fake-runner.mjs"));
  writeFileSync(join(bin, "falls.json"), JSON.stringify(falls));
  for (const name of ["claude", "codex", "agy", "gemini", "qwen"]) {
    writeFileSync(join(bin, name), '#!/bin/sh\nexec node "$(dirname "$0")/fake-runner.mjs" "$@"\n', { mode: 0o755 });
    writeFileSync(join(bin, `${name}.cmd`), '@node "%~dp0fake-runner.mjs" %*\r\n');
  }
  // On Windows, the PATH of a process may be named `Path`. A copy of the environment must hold only one of the two.
  const rest = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toUpperCase() !== "PATH"));
  return {
    env: { ...rest, PATH: [bin, process.env.PATH].join(delimiter), CODEX_HOME: bin },
    ran: () => JSON.parse(readFileSync(join(bin, "run.json"), "utf8")),
  };
}
