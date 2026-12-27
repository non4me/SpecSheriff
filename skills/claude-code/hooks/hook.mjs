// Runs one of the agent's hooks (s-u29jvhueah3b2cp): `node hook.mjs <kind>`, where <kind> is session-start, before-edit,
// before-command or after-edit. When a session starts, session-start.mjs does the work, given the arguments after <kind>.
// Before an edit, before a shell command and after either of them, in a repository whose root contains sheriff.config.json,
// `sheriff hook` does the work and answers in the hook protocol of the agent that harness.mjs names (s-gp5r2hrv4bdjpyu).
// Where `sheriff hook` cannot start, or exits with a code other than 0, which no hook protocol specifies for an answer, this
// script answers with the error (s-zgt989rnrc9nvhj). Where the plugin's root then lacks the SpecSheriff tools, this script also starts
// their installation in the background (s-9acdarufnkp3wkk).
//
// Claude Code, Codex CLI, Copilot and Grok Build read the same JSON for a refusal, and Cursor reads a different JSON object
// (s-th8crfjnkbugbzy). For what the hook hands the agent after an edit or a shell command, Copilot (s-4h648t7483wv67w) and
// Cursor each read a JSON object different from the one that the other harnesses read. Antigravity (s-zxj7zu5attznvtd) reads
// JSON of its own in both cases, and so does the code of the plugin for OpenCode and Pi (s-dj9er8zyus2p42z). Gemini CLI
// (s-j3ytkvzn6uwby3d) reads a refusal in the same form as Antigravity, and Qwen Code (s-k8qphu739ragm5t) in the same form as
// Claude Code. Both read what the hook hands the agent as additionalContext.
//
// An exit code other than 0 means that this script has failed. The command that runs it then runs without-node.sh. In
// Antigravity, this script runs without-node.sh itself where it fails after it has read the hook's input (s-22swtqvtgs8249j). In
// OpenCode and Pi, the plugin's code runs this script, and answers with the error itself (s-54zv8kp3kapmcwy). In Gemini CLI and
// Qwen Code, the project's hook file does so (s-587nhdwch2m86re).
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { agent, inPackage, input, lacking, needed, newer, plugin, project, result, sheriff, takeKept, tools } from "./harness.mjs";

const FAILURES = {
  "before-edit": "sheriff hook could not judge the edit, which is therefore refused",
  "before-command": "sheriff hook could not judge the shell command, which is therefore refused",
  "after-edit": "sheriff hook could not run the checks after the edit or the shell command",
};
/** What a refusal tells the agent while the plugin's root lacks the SpecSheriff tools (s-m2qsxzzws6yz85t). */
const LACKING =
  "the plugin's root lacks the SpecSheriff tools. Their installation may still be in progress, so wait a minute and then try again. " +
  "If they are still missing then, tell the user so, and ask the user to start a new session, in which the hook that runs when a session " +
  "starts tries the installation again";
/** What a hook writes where it has nothing to tell the harness. Cursor treats a hook that writes nothing as failed, and Antigravity expects a JSON object. */
const NOTHING = ["cursor", "antigravity"].includes(agent) ? "{}" : "";
const kind = process.argv[2];
/** Whether the hook runs before an edit or a shell command, which it can refuse. */
const refuses = kind === "before-edit" || kind === "before-command";
/**
 * How many seconds `sheriff hook` may run before this script stops it. Antigravity and Gemini CLI let an edit or a shell command through if its hook
 * runs longer than the declared 60 seconds, and Qwen Code refuses it without saying that `sheriff hook` did not finish (s-ev7ra9sz287qjfd).
 */
const LIMIT = ["antigravity", "gemini", "qwen"].includes(agent) && refuses ? 50 : undefined;

// Windows looks for a program in the current directory, here the project, before it looks on the PATH. This variable turns
// that off for every process that this script starts, so that no git.exe in a project runs in place of git.
process.env.NoDefaultCurrentDirectoryInExePath = "1";

/** The answer that gives the harness `reason`: a refusal before an edit or a shell command, and otherwise what is handed to the agent. */
const answer = (reason) => {
  if (agent === "opencode" || agent === "pi") return JSON.stringify({ text: reason });
  if (kind === "after-edit") {
    const forms = {
      copilot: { additionalContext: reason }, cursor: { additional_context: reason }, antigravity: { overwriteResult: `${result}\n\n${reason}` },
      gemini: { hookSpecificOutput: { hookEventName: "AfterTool", additionalContext: reason } }, qwen: { hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: reason } },
    };
    return JSON.stringify(forms[agent] ?? { decision: "block", reason });
  }
  if (agent === "antigravity" || agent === "gemini") return JSON.stringify({ decision: "deny", reason });
  if (agent === "cursor") return JSON.stringify({ permission: "deny", user_message: reason, agent_message: reason });
  return JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } });
};

try {
  if (kind === "session-start") {
    const { report } = await import("./session-start.mjs");
    if (!report) process.stdout.write(NOTHING);
  } else if (Object.hasOwn(FAILURES, kind)) {
    process.stdout.write(answered() || NOTHING);
  } else {
    throw new Error(`the kind of hook is session-start, before-edit, before-command or after-edit, not ${kind ?? "nothing"}`);
  }
} catch (error) {
  if (input === undefined || inPackage) throw error;
  process.stdout.write(otherScript(error));
}

/** The answer of the hook that runs before an edit, before a shell command or after either of them, or "" where it has nothing to tell the harness. */
function answered() {
  if (project === undefined) return refuses ? answer(`${FAILURES[kind]}: Antigravity passed no input with the field cwd, which names the folder in which the agent works`) : "";
  // Given an empty path, git would look for a repository from the folder in which the hook runs.
  if (!project) return "";
  const found = spawnSync("git", ["-C", project, "rev-parse", "--show-toplevel"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
  const root = found.status === 0 ? found.stdout.trim() : "";
  return root && existsSync(`${root}/sheriff.config.json`) ? withKept(judged(root)) : "";
}

/**
 * The answer of without-node.sh in Antigravity, where this script has failed with `error` after it read the hook's input. If the hook's command ran
 * without-node.sh, that script would get no input. If this script cannot run without-node.sh through git, this script refuses the edit or the shell command itself.
 */
function otherScript(error) {
  console.error(error);
  const args = ["--git-dir=none", "-c", "alias.sh=!sh", "sh", "./hooks/without-node.sh", kind, "--agent", agent];
  const run = spawnSync("git", args, { cwd: plugin, input, encoding: "utf8", stdio: ["pipe", "pipe", "inherit"], maxBuffer: Infinity, windowsHide: true });
  if (run.status === 0 && run.stdout) return run.stdout;
  return refuses ? answer(`${FAILURES[kind]}: ${error.message}`) : NOTHING;
}

/** What `sheriff hook` answers in the project at `root`, or an answer that reports its error. */
function judged(root) {
  try {
    let stdin = input === undefined ? "inherit" : "pipe";
    if (kind === "after-edit") {
      // The session is recorded for the viewer of the specification whatever the checks find (s-8hp4kz9xthqc6u8). That reads the
      // hook's input, which sheriff hook after-edit needs only in Antigravity.
      spawnSync(process.execPath, [`${tools}/dist/viewer-session.js`, "join", root], { input, stdio: [stdin, "ignore", "ignore"], windowsHide: true });
      if (input === undefined) stdin = "ignore";
    }
    const run = spawnSync(process.execPath, [sheriff, "hook", kind, "--agent", agent], {
      input, encoding: "utf8", stdio: [stdin, "pipe", "pipe"], timeout: LIMIT && LIMIT * 1000, killSignal: "SIGKILL", maxBuffer: Infinity, windowsHide: true,
    });
    if (run.status === 0) return run.stdout;
    if (run.error?.code === "ETIMEDOUT") return answer(`${FAILURES[kind]}: sheriff hook did not finish within ${LIMIT} seconds`);
    const missing = installable();
    if (missing) install();
    if (missing && kind !== "after-edit") return answer(`${FAILURES[kind]}: ${LACKING}`);
    return answer(`${FAILURES[kind]}: ${run.error?.message || run.stderr?.trim() || `exit code ${run.status ?? run.signal}`}`);
  } catch (error) {
    return answer(`${FAILURES[kind]}: ${error.message}`);
  }
}

/**
 * Starts the installation of the SpecSheriff tools in the background, where no other installation is in progress. The installation goes on after
 * this script has answered and ended, since it can take longer than the harness lets a hook run.
 */
function install() {
  spawn(process.execPath, [`${plugin}/hooks/packages.mjs`, plugin, "--unless-in-progress"], { cwd: plugin, detached: true, stdio: "ignore", windowsHide: true })
    .on("error", () => {}).unref();
}

/** Whether the plugin's root lacks the SpecSheriff tools and the running version of Node.js is new enough for them. Where it is too old, nothing is installed. */
function installable() {
  try {
    return lacking(plugin) !== "" && !newer(needed(plugin), process.versions.node);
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
