// Runs GitHub Copilot CLI in a test's profile, against the stand-in for the model. Copilot CLI works without an account
// when it is offline and its model comes from a provider that its home folder names.
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { run } from "./agent.mjs";
import { ROOT } from "./release.mjs";

/** The version of Copilot CLI that the tests run, on this machine and in the Linux container alike. */
export const COPILOT_VERSION = JSON.parse(readFileSync(join(ROOT, "internal", "plugin-tests", "copilot.json"), "utf8")).version;

const LOADER = join("node_modules", "@github", "copilot", "npm-loader.js");
const MODEL = "stand-in-model";

/**
 * The script that starts Copilot CLI. The image of the Linux container has Copilot CLI installed, and names the script in
 * the environment variable `PLUGIN_TESTS_COPILOT`. On this machine, Copilot CLI is installed on first use into the folder
 * `specsheriff/copilot/<version>` of this repository's git folder, so that the tests change none of the user's programs.
 */
function loader() {
  if (process.env.PLUGIN_TESTS_COPILOT) return process.env.PLUGIN_TESTS_COPILOT;
  const common = execSync("git rev-parse --path-format=absolute --git-common-dir", { cwd: ROOT, encoding: "utf8", windowsHide: true }).trim();
  const folder = join(common, "specsheriff", "copilot", COPILOT_VERSION);
  if (!existsSync(join(folder, LOADER))) {
    mkdirSync(dirname(folder), { recursive: true });
    // An installation that fails or is interrupted leaves nothing at the final path.
    const fresh = mkdtempSync(`${folder}-`);
    execSync(`npm install --prefix . --no-save --no-package-lock --no-audit --no-fund @github/copilot@${COPILOT_VERSION}`, { cwd: fresh, stdio: ["ignore", "ignore", "inherit"], windowsHide: true });
    rmSync(folder, { recursive: true, force: true });
    renameSync(fresh, folder);
  }
  return join(folder, LOADER);
}

/** The home folder of Copilot CLI in the profile. */
const home = (profile) => join(profile.dir, "copilot");

/**
 * Runs one Copilot CLI session without a terminal in `dir`, with the plugin at `plugin`. The agent performs the steps of
 * the scenario given to the stand-in for the model.
 */
export function copilot(profile, model, dir, plugin) {
  mkdirSync(home(profile), { recursive: true });
  writeFileSync(join(home(profile), "providers.json"), JSON.stringify({
    providers: [{ name: "stand-in", type: "openai", baseUrl: `${model.url}/v1` }],
    models: [{ id: MODEL, provider: "stand-in", maxPromptTokens: 100000, maxOutputTokens: 4096 }],
  }));
  const args = ["-p", "change the rule", "--model", `stand-in/${MODEL}`, "--allow-all-tools", "--no-ask-user", "--trust-folder", "--output-format", "json", "--plugin-dir", plugin];
  const env = { ...profile.env, COPILOT_HOME: home(profile), COPILOT_OFFLINE: "true" };
  return run(process.execPath, [loader(), ...args], { cwd: dir, env, timeout: 120000 });
}

/** The shell tool that Copilot CLI offers the agent on this system. */
export const SHELL_TOOL = process.platform === "win32" ? "powershell" : "bash";

/** The requests in which Copilot CLI asked the model's stand-in for the agent's next step. */
const turns = (model) => model.requests.filter((r) => r.path === "/v1/chat/completions" && r.body.tools?.length);

/** The results of the agent's tool calls that Copilot CLI sent to the stand-in for the model, in order. */
export const toolOutputs = (model) =>
  (turns(model).at(-1)?.body.messages ?? []).filter((m) => m.role === "tool").map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content)));

/** Everything that the first request of the session contained, as JSON text. */
export const firstRequest = (model) => JSON.stringify(turns(model)[0]?.body ?? {});
