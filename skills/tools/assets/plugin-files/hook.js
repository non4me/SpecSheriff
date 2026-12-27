/** Which of the agent's hooks runs: session-start, before-edit, before-command or after-edit. */
const kind = process.argv[2];

/** Runs the hook's script from the copy of the SpecSheriff tools, with the input that the harness passes to the hook, and gives the harness the script's answer. */
async function main() {
  const node = /^[\d.]+/.exec(process.versions.node)[0];
  if (lower(node, NODE)) {
    throw new Error(`the SpecSheriff tools need Node.js ${NODE} or later, and the version of the Node.js on the PATH is ${node}. Node.js can be downloaded from https://nodejs.org/en/download`);
  }
  if (!upToDate()) {
    if (kind !== "session-start") throw new Error(`this machine has no copy of the SpecSheriff tools of version ${TOOLS} or later in ${copy}. SpecSheriff installs the copy when a session starts`);
    await run(`npx -y --fetch-retries=0 specsheriff@${TOOLS} install`, 120);
  }
  const script = join(copy, "plugin", "hooks", "hook.mjs");
  const { status, error, stdout, stderr } = spawnSync(process.execPath, [script, kind, "--agent", AGENT], { stdio: ["inherit", "pipe", "pipe"], encoding: "utf8", maxBuffer: 2 ** 26, windowsHide: true });
  if (error || status !== 0) throw new Error(stderr?.trim() || error?.message || `${script} ended with the exit code ${status}`);
  process.stderr.write(stderr);
  process.stdout.write(stdout);
}

/** Gives the harness the error that kept the hook from running: as a refusal before an edit or a shell command, and otherwise as text for the agent. */
function give(error) {
  const hooks = {
    "before-edit": "SpecSheriff refuses this edit, because the hook that runs before an edit failed",
    "before-command": "SpecSheriff refuses this shell command, because the hook that runs before a shell command failed",
    "after-edit": "SpecSheriff could not run its checks, because the hook that runs after an edit or a shell command failed",
    "session-start": "SpecSheriff's hook that runs when a session starts failed",
  };
  const text = `${hooks[kind]}: ${error.message}\nTell the user why, and ask the user to start a new session once the problem is fixed.`;
  const refuses = kind === "before-edit" || kind === "before-command";
  const answer = refuses ? refusal(text) : { hookSpecificOutput: { hookEventName: kind === "session-start" ? "SessionStart" : AFTER, additionalContext: text } };
  process.stdout.write(JSON.stringify(answer));
}

/** The project's root folder. This file is in a folder directly under it. */
const root = join(dirname(fileURLToPath(import.meta.url)), "..");

if (existsSync(join(root, "sheriff.config.json"))) await main().catch(give);
