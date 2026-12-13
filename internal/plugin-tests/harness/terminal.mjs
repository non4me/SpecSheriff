// Runs Claude Code interactively in a pseudo-terminal, as a person runs it. Claude Code records a message typed into such a
// session as typed by a person, and records a message given with `-p` as given by a program. The SpecSheriff tools accept
// only a message typed by a person as an owner's decision.
import pty from "@lydell/node-pty";
import xterm from "@xterm/headless";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { agentCommand } from "./agent.mjs";

/** The size of the pseudo-terminal, in characters. */
const COLS = 120;
const ROWS = 40;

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
 * `when`. Returns the text of each distinct screen that the terminal showed, in the order in which the screens were shown.
 *
 * Claude Code redraws only the characters of its screen that change, and moves the cursor past the others. Its output
 * therefore contains the screen's text only in pieces, and a terminal emulator renders each screen from it.
 */
export async function typeIntoClaude(profile, model, cwd, message, { args = [], answers = [], timeout = 120000 } = {}) {
  answerFirstStart(profile, cwd);
  const [program, ...lead] = agentCommand("claude");
  const term = pty.spawn(program, [...lead, ...args], { cwd, env: profile.env, cols: COLS, rows: ROWS, name: "xterm-256color" });
  const emulator = new xterm.Terminal({ cols: COLS, rows: ROWS, allowProposedApi: true });
  let exit = null;
  term.onData((data) => emulator.write(data));
  term.onExit((e) => (exit = e));
  const screens = [];
  /** The text of the screen that the emulator currently shows. The text is also recorded if it differs from the most recently recorded text. */
  const screen = () => {
    const buffer = emulator.buffer.active;
    const lines = [];
    for (let row = 0; row < buffer.length; row++) lines.push(buffer.getLine(row)?.translateToString(true) ?? "");
    const text = lines.join("\n").replace(/\n+$/, "");
    if (screens.at(-1) !== text) screens.push(text);
    return text;
  };
  const until = async (done, what) => {
    const end = Date.now() + timeout;
    while (!done()) {
      if (exit) throw new Error(`Claude Code exited while the test waited for ${what}:\n${screen()}`);
      if (Date.now() > end) throw new Error(`Claude Code did not show ${what} within ${timeout} ms:\n${screen()}`);
      await sleep(200);
    }
  };
  try {
    await until(() => READY.test(screen()), "its prompt");
    const turns = model.turns;
    term.write(message);
    await sleep(300);
    term.write("\r");
    const pending = [...answers];
    await until(() => {
      if (pending.length && pending[0].when.test(screen())) term.write(pending.shift().keys);
      return model.turns > turns;
    }, "the end of the agent's turn");
    term.write("/exit\r");
    await until(() => exit, "its exit");
  } finally {
    if (!exit) term.kill();
    // The pseudo-terminal's connection to Node.js stays open after Claude Code exits, and keeps the test's process running
    // until the pseudo-terminal is destroyed.
    term.destroy();
    emulator.dispose();
  }
  return screens.join("\n\n");
}
