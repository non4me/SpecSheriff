// Runs Claude Code interactively in a pseudo-terminal, as a person runs it. Claude Code records a message typed into such a
// session as typed by a person, and records a message given with `-p` as given by a program. The SpecSheriff tools accept
// only a message typed by a person as an owner's decision.
import pty from "@lydell/node-pty";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { agentCommand } from "./agent.mjs";

/** The control sequences with which Claude Code draws its screen. */
const CONTROL = /\x1b\[[0-9;?>=!]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-Z\\-_]/g;

/** The control sequence that moves the cursor to the right, with which Claude Code draws the spaces between words. */
const FORWARD = /\x1b\[(\d*)C/g;

/** The footer that Claude Code shows below an empty prompt, in each permission mode. */
const READY = /for shortcuts|shift\+tab to cycle/;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Writes into the profile's Claude Code configuration the answers that a person gives when Claude Code first starts
 * interactively: that the person has completed onboarding, uses the profile's API key and trusts the folder `cwd`.
 */
function answerFirstStart(profile, cwd) {
  const file = join(profile.claude, ".claude.json");
  const config = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  const folder = cwd.replace(/\\/g, "/");
  config.hasCompletedOnboarding = true;
  config.customApiKeyResponses = { approved: [profile.env.ANTHROPIC_API_KEY.slice(-20)], rejected: [] };
  config.projects = { ...config.projects, [folder]: { ...config.projects?.[folder], hasTrustDialogAccepted: true } };
  writeFileSync(file, JSON.stringify(config, null, 2));
}

/**
 * Starts an interactive Claude Code session in `cwd` with `args` and types `message` into it. Once the stand-in for the
 * model `model` has ended the agent's turn, the function types `/exit`, which ends the session. The `keys` of each item of
 * `answers` are typed once each, in the order of `answers`, as soon as the terminal shows text that matches the item's
 * `when`. Returns everything that the terminal showed, without the control sequences.
 */
export async function typeIntoClaude(profile, model, cwd, message, { args = [], answers = [], timeout = 120000 } = {}) {
  answerFirstStart(profile, cwd);
  const [program, ...lead] = agentCommand("claude");
  const term = pty.spawn(program, [...lead, ...args], { cwd, env: profile.env, cols: 120, rows: 40, name: "xterm-256color" });
  let screen = "";
  let exit = null;
  term.onData((data) => (screen += data));
  term.onExit((e) => (exit = e));
  const shown = () => screen.replace(FORWARD, (_, n) => " ".repeat(Number(n || 1))).replace(CONTROL, "");
  const until = async (done, what) => {
    const end = Date.now() + timeout;
    while (!done()) {
      if (exit) throw new Error(`Claude Code exited while the test waited for ${what}:\n${shown().slice(-3000)}`);
      if (Date.now() > end) throw new Error(`Claude Code did not show ${what} within ${timeout} ms:\n${shown().slice(-3000)}`);
      await sleep(200);
    }
  };
  try {
    await until(() => READY.test(shown()), "its prompt");
    const turns = model.turns;
    term.write(message);
    await sleep(300);
    term.write("\r");
    const pending = [...answers];
    await until(() => {
      if (pending.length && pending[0].when.test(shown())) term.write(pending.shift().keys);
      return model.turns > turns;
    }, "the end of the agent's turn");
    term.write("/exit\r");
    await until(() => exit, "its exit");
  } finally {
    if (!exit) term.kill();
    // The pseudo-terminal's connection to Node.js stays open after Claude Code exits, and keeps the test's process running
    // until the pseudo-terminal is destroyed.
    term.destroy();
  }
  return shown();
}
