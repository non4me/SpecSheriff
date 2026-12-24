// Runs one of the agent's hooks (s-u29jvhueah3b2cp): `node hook.mjs <kind>`, where <kind> is session-start, before-edit,
// before-command or after-edit. When a session starts, session-start.mjs does the work, given the arguments after <kind>.
// Before an edit, before a shell command and after either of them, in a repository whose root contains sheriff.config.json,
// `sheriff hook` does the work and answers in the hook protocol of the agent that harness.mjs names (s-gp5r2hrv4bdjpyu).
// Where `sheriff hook` cannot start, or exits with a code other than 0, which no hook protocol specifies for an answer, this
// script answers with the error (s-zgt989rnrc9nvhj). Where the plugin then lacks a package that the SpecSheriff tools need, this
// script also starts the installation of the packages in the background (s-9acdarufnkp3wkk).
//
// Claude Code, Codex CLI, Copilot and Grok Build read the same JSON for a refusal, and Cursor reads a different JSON object
// (s-th8crfjnkbugbzy). For what the hook hands the agent after an edit or a shell command, Copilot (s-4h648t7483wv67w) and
// Cursor each read a JSON object different from the one that the other harnesses read.
//
// An exit code other than 0 means that this script has failed. The command that runs it then runs without-node.sh.
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { agent, missing, needed, newer, plugin, project, takeKept } from "./harness.mjs";

const FAILURES = {
  "before-edit": "sheriff hook could not judge the edit, which is therefore refused",
  "before-command": "sheriff hook could not judge the shell command, which is therefore refused",
  "after-edit": "sheriff hook could not run the checks after the edit or the shell command",
};
/** What a refusal tells the agent while the plugin lacks a package that the SpecSheriff tools need (s-m2qsxzzws6yz85t). */
const LACKING =
  "the plugin lacks packages that the SpecSheriff tools need. Their installation may still be in progress, so wait a minute and then try again. " +
  "If the packages are still missing then, tell the user so, and ask the user to start a new session, in which the hook that runs when a session " +
  "starts tries the installation again";
/** What a hook writes where it has nothing to tell the harness. Cursor treats a hook that writes nothing as failed. */
const NOTHING = agent === "cursor" ? "{}" : "";
const kind = process.argv[2];

// Windows looks for a program in the current directory, here the project, before it looks on the PATH. This variable turns
// that off for every process that this script starts, so that no git.exe in a project runs in place of git.
process.env.NoDefaultCurrentDirectoryInExePath = "1";

/** The answer that gives the harness `reason`: a refusal before an edit or a shell command, and otherwise what is handed to the agent. */
const answer = (reason) => {
  if (kind === "after-edit") return JSON.stringify({ copilot: { additionalContext: reason }, cursor: { additional_context: reason } }[agent] ?? { decision: "block", reason });
  if (agent === "cursor") return JSON.stringify({ permission: "deny", user_message: reason, agent_message: reason });
  return JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } });
};

if (kind === "session-start") {
  const { report } = await import("./session-start.mjs");
  if (!report) process.stdout.write(NOTHING);
} else if (Object.hasOwn(FAILURES, kind)) {
  const found = spawnSync("git", ["-C", project, "rev-parse", "--show-toplevel"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
  const root = found.status === 0 ? found.stdout.trim() : "";
  const said = root && existsSync(`${root}/sheriff.config.json`) ? withKept(judged(root)) : "";
  process.stdout.write(said || NOTHING);
} else {
  throw new Error(`the kind of hook is session-start, before-edit, before-command or after-edit, not ${kind ?? "nothing"}`);
}

/** What `sheriff hook` answers in the project at `root`, or an answer that reports its error. */
function judged(root) {
  try {
    let input = "inherit";
    if (kind === "after-edit") {
      // The session is recorded for the viewer of the specification whatever the checks find (s-8hp4kz9xthqc6u8). That reads the
      // hook's input, which sheriff hook after-edit does not need.
      spawnSync(process.execPath, [`${plugin}/tools/dist/viewer-session.js`, "join", root], { stdio: ["inherit", "ignore", "ignore"], windowsHide: true });
      input = "ignore";
    }
    const run = spawnSync(process.execPath, [`${plugin}/tools/dist/cli.js`, "hook", kind, "--agent", agent], {
      encoding: "utf8", stdio: [input, "pipe", "pipe"], maxBuffer: Infinity, windowsHide: true,
    });
    if (run.status === 0) return run.stdout;
    const lacking = installable();
    if (lacking) install();
    if (lacking && kind !== "after-edit") return answer(`${FAILURES[kind]}: ${LACKING}`);
    return answer(`${FAILURES[kind]}: ${run.error?.message || run.stderr?.trim() || `exit code ${run.status ?? run.signal}`}`);
  } catch (error) {
    return answer(`${FAILURES[kind]}: ${error.message}`);
  }
}

/**
 * Starts the installation of the packages in the background, where no other installation is in progress. The installation goes on after
 * this script has answered and ended, since it can take longer than the harness lets a hook run.
 */
function install() {
  spawn(process.execPath, [`${plugin}/hooks/packages.mjs`, plugin, "--unless-in-progress"], { cwd: plugin, detached: true, stdio: "ignore", windowsHide: true })
    .on("error", () => {}).unref();
}

/** Whether the plugin lacks a package and the running version of Node.js is new enough for the SpecSheriff tools. Where it is too old, no package is installed. */
function installable() {
  try {
    return missing(plugin).length > 0 && !newer(needed(`${plugin}/tools`), process.versions.node);
  } catch {
    return false;
  }
}

/**
 * The answer `said`. If the text written when the session started still waits for the agent, the answer includes that text too. The
 * text waits only in Grok Build (s-5yejpmsuqsndd5z). A refusal includes the text in its reason, because Grok Build hands the agent nothing
 * else along with a refusal. Before an edit or a shell command that is not refused, the text keeps waiting.
 */
function withKept(said) {
  if (agent !== "grok") return said;
  const full = said ? JSON.parse(said) : {};
  const refused = full.hookSpecificOutput?.permissionDecision === "deny";
  const text = refused || kind === "after-edit" ? takeKept() : "";
  if (!text) return said;
  if (refused) full.hookSpecificOutput.permissionDecisionReason += `\n\n${text}`;
  else full.hookSpecificOutput = { hookEventName: "PostToolUse", additionalContext: text };
  return JSON.stringify(full);
}
