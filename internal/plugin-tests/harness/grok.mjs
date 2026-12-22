// Runs Grok Build, the command-line agent `grok`, in a test's profile, against the stand-in for the model. Grok Build works
// without an account when its configuration names a model with an address and a key of its own.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { run } from "./agent.mjs";
import { guideCommands } from "./install.mjs";
import { ROOT } from "./release.mjs";

/** The version of Grok Build that the tests run, and the SHA-256 checksum of its program for each system on which they run it. */
export const GROK = JSON.parse(readFileSync(join(ROOT, "internal", "plugin-tests", "grok.json"), "utf8"));

/**
 * The Grok Build program. The Linux container image contains it and names it in the environment variable
 * `PLUGIN_TESTS_GROK`. On this machine, it is downloaded on first use into the folder `specsheriff/grok/<version>` of this
 * repository's git folder, so that the tests change none of the user's programs. Grok Build's own installer would change the
 * user's `PATH`.
 */
function program() {
  if (process.env.PLUGIN_TESTS_GROK) return process.env.PLUGIN_TESTS_GROK;
  const windows = process.platform === "win32";
  const system = `${windows ? "windows" : process.platform}-${process.arch === "x64" ? "x86_64" : process.arch}`;
  const wanted = GROK.sha256[system];
  if (!wanted) throw new Error(`internal/plugin-tests/grok.json names no checksum of Grok Build for ${system}`);
  const common = execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: ROOT, encoding: "utf8", windowsHide: true }).trim();
  const file = join(common, "specsheriff", "grok", GROK.version, windows ? "grok.exe" : "grok");
  if (!existsSync(file)) {
    mkdirSync(dirname(file), { recursive: true });
    // A download that fails or is interrupted leaves nothing at the final path. Several test files can download at the same time.
    const fresh = `${file}.${process.pid}`;
    try {
      execFileSync("curl", ["-fsSL", "-o", fresh, `https://x.ai/cli/unified/agent-host-${GROK.version}-${system}${windows ? ".exe" : ""}`], { stdio: ["ignore", "ignore", "inherit"], windowsHide: true });
      const got = createHash("sha256").update(readFileSync(fresh)).digest("hex");
      if (got !== wanted) throw new Error(`the checksum of the downloaded Grok Build is ${got}, not ${wanted}`);
      chmodSync(fresh, 0o755);
      renameSync(fresh, file);
    } finally {
      rmSync(fresh, { force: true });
    }
  }
  return file;
}

/** The environment of Grok Build in the profile. */
const environment = (profile) => ({ ...profile.env, GROK_HOME: join(profile.dir, "grok") });

/**
 * Makes the stand-in `model` the model of Grok Build in the profile, and installs the plugin for Claude Code there with the
 * command given in the plugin's guide. The installation adds the plugin to the configuration, so the configuration is written first.
 *
 * Grok Build does not wait for the hook that runs when a session starts. In the first session, that hook installs the packages that
 * the SpecSheriff tools need, and until then the other hooks refuse every edit and every shell command. The agent in these tests
 * does not try again, so the packages are installed here with the script that the hook runs.
 */
export async function installInGrok(profile, model) {
  const env = environment(profile);
  mkdirSync(env.GROK_HOME, { recursive: true });
  writeFileSync(join(env.GROK_HOME, "config.toml"), [
    "[models]",
    'default = "stand-in"',
    "",
    "[model.stand-in]",
    'model = "stand-in-model"',
    `base_url = "${model.url}/v1"`,
    'api_key = "none"',
    'api_backend = "chat_completions"',
    "context_window = 100000",
    "",
    "[features]",
    "telemetry = false",
    "remote_fetch = false",
    "",
  ].join("\n"));
  // The guide quotes the plugin's address, since # begins a comment in some shells. Without a terminal, Grok Build cannot ask
  // whether the user trusts the plugin.
  const [args] = guideCommands("claude", "grok").map((command) => command.map((arg) => arg.replaceAll("'", "")));
  const r = await run(program(), [...args, "--trust"], { cwd: profile.dir, env, timeout: 120000 });
  if (r.status !== 0) throw new Error(`grok ${args.join(" ")} failed:\n${r.stdout}${r.stderr}`);
  const installed = join(env.GROK_HOME, "installed-plugins");
  const roots = readdirSync(installed).map((name) => join(installed, name, "skills", "claude-code")).filter((dir) => existsSync(dir));
  if (roots.length !== 1) throw new Error(`Grok Build installed ${roots.length} plugins`);
  const packages = await run(process.execPath, [join(roots[0], "hooks", "packages.mjs"), roots[0]], { cwd: profile.dir, env, timeout: 120000 });
  if (packages.status !== 0) throw new Error(`the plugin's packages could not be installed:\n${packages.stdout}${packages.stderr}`);
}

/**
 * The step in which the agent waits until the hook that runs when a session starts has saved its text for the agent. The step runs
 * a script that looks for that text in the plugin's data directory, whose path the hook records.
 */
export function waitForSessionStart(profile) {
  const script = join(profile.dir, "wait.mjs");
  writeFileSync(script, [
    'import { spawnSync } from "node:child_process";',
    'import { existsSync, readdirSync } from "node:fs";',
    'const kept = () => {',
    '  const data = spawnSync("git", ["config", "--global", "--get", "specsheriff.grokPluginData"], { encoding: "utf8" }).stdout.trim();',
    '  return data && existsSync(`${data}/sessions`) && readdirSync(`${data}/sessions`).length > 0;',
    '};',
    'for (let i = 0; i < 120 && !kept(); i++) await new Promise((done) => setTimeout(done, 500));',
    'console.log(kept() ? "the session has started" : "no text was kept");',
    "",
  ].join("\n"));
  return { tool: "Shell", input: { command: `node "${script}"`, description: "wait for the start of the session", block_until_ms: 90000 } };
}

/**
 * Runs one Grok Build session without a terminal in `dir`, in which `prompt` is the user's message. The agent performs the
 * steps of the scenario given to the stand-in for the model.
 */
export function grok(profile, dir, prompt = "change the rule") {
  return run(program(), ["-p", prompt, "--no-auto-update", "--always-approve", "--trust"], { cwd: dir, env: environment(profile), timeout: 120000 });
}

/** The requests in which Grok Build asked the model's stand-in for the agent's next step. */
const turns = (model) => model.requests.filter((r) => r.path === "/v1/chat/completions" && r.body.tools?.length);

const text = (message) => (typeof message.content === "string" ? message.content : JSON.stringify(message.content));

/** The results of the agent's tool calls that Grok Build sent to the stand-in for the model, in order. */
export const toolOutputs = (model) => (turns(model).at(-1)?.body.messages ?? []).filter((m) => m.role === "tool").map(text);

/** Everything that Grok Build sent to the stand-in for the model in its last request, as text. */
export const lastMessages = (model) => (turns(model).at(-1)?.body.messages ?? []).map(text).join("\n");
