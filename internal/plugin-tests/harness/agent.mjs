// Runs Claude Code, Codex CLI and git in a test's profile. Each program runs without blocking the test's process, because
// the stand-ins for the language model and for GitHub run within that process.
import { execFileSync, spawn } from "node:child_process";
import { dirname, join } from "node:path";

/** The program and the leading arguments that start each agent. On Windows, npm installs a .cmd wrapper, which `spawn` cannot run without a shell. */
function command(name) {
  if (process.platform !== "win32") return [name];
  const dir = dirname(execFileSync("where.exe", [`${name}.cmd`], { encoding: "utf8" }).split(/\r?\n/)[0]);
  return name === "claude"
    ? [join(dir, "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe")]
    : [process.execPath, join(dir, "node_modules", "@openai", "codex", "bin", "codex.js")];
}

const programs = new Map();

/**
 * Runs a program to completion, or kills it after `timeout` milliseconds. The result's `status` is the program's exit code,
 * and null for a program that was killed or did not start.
 */
export function run(program, args, { cwd, env, timeout = 300000 }) {
  return new Promise((resolve) => {
    const child = spawn(program, args, { cwd, env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (c) => (stdout += c));
    child.stderr.setEncoding("utf8").on("data", (c) => (stderr += c));
    const timer = setTimeout(() => child.kill(), timeout);
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ status: null, stdout, stderr, error });
    });
    child.on("close", (status) => {
      clearTimeout(timer);
      resolve({ status, stdout, stderr });
    });
  });
}

/** The program and the leading arguments that start the agent named `name`. */
export function agentCommand(name) {
  if (!programs.has(name)) programs.set(name, command(name));
  return programs.get(name);
}

function agent(name, profile, cwd, args, timeout) {
  const [program, ...lead] = agentCommand(name);
  return run(program, [...lead, ...args], { cwd, env: profile.env, timeout });
}

/** Runs `claude` with `args` in `cwd`. With `-p` and `--output-format json`, `json` is its parsed standard output. */
export async function claude(profile, cwd, args, timeout = 300000) {
  const r = await agent("claude", profile, cwd, args, timeout);
  let json = null;
  try {
    json = JSON.parse(r.stdout);
  } catch {}
  return { ...r, json };
}

/** Runs `codex` with `args` in `cwd`. */
export function codex(profile, cwd, args, timeout = 300000) {
  return agent("codex", profile, cwd, args, timeout);
}

/** Runs git with `args` in `cwd`, with the profile's global configuration. */
export function git(profile, cwd, ...args) {
  return run("git", args, { cwd, env: profile.env, timeout: 120000 });
}
