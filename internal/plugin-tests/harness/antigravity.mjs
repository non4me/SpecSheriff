// Runs Antigravity CLI, the command-line agent `agy`, in a test's profile, against the stand-in for the model. Antigravity CLI
// works without an account when its settings name the Gemini API as the provider of the model and environment variables give the
// address of that API and a key.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { run } from "./agent.mjs";
import { guideCommands } from "./install.mjs";
import { ROOT } from "./release.mjs";

/** The version of Antigravity CLI that the tests run, the name of its build, and the SHA-512 checksum of the file that contains the program for each system. */
export const ANTIGRAVITY = JSON.parse(readFileSync(join(ROOT, "internal", "plugin-tests", "antigravity.json"), "utf8"));

/** The file that contains the program for Windows. */
const WINDOWS = "windows-x64/cli_windows_x64.exe";

/**
 * The Antigravity CLI program. The Linux container image contains it and names it in the environment variable
 * `PLUGIN_TESTS_ANTIGRAVITY`. On this machine, it is downloaded on first use into the folder `specsheriff/antigravity/<version>`
 * of this repository's git folder, so that the tests change none of the user's programs.
 */
function program() {
  if (process.env.PLUGIN_TESTS_ANTIGRAVITY) return process.env.PLUGIN_TESTS_ANTIGRAVITY;
  if (process.platform !== "win32" || process.arch !== "x64") throw new Error("the tests download Antigravity CLI only on Windows for x64: set PLUGIN_TESTS_ANTIGRAVITY to the path of the program");
  const common = execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: ROOT, encoding: "utf8", windowsHide: true }).trim();
  const file = join(common, "specsheriff", "antigravity", ANTIGRAVITY.version, "agy.exe");
  if (!existsSync(file)) {
    mkdirSync(dirname(file), { recursive: true });
    // A download that fails or is interrupted leaves nothing at the final path.
    const fresh = `${file}.${process.pid}`;
    try {
      execFileSync("curl", ["-fsSL", "-o", fresh, `https://storage.googleapis.com/antigravity-public/antigravity-cli/${ANTIGRAVITY.build}/${WINDOWS}`], { stdio: ["ignore", "ignore", "inherit"], windowsHide: true });
      const got = createHash("sha512").update(readFileSync(fresh)).digest("hex");
      if (got !== ANTIGRAVITY.sha512[WINDOWS]) throw new Error(`the checksum of the downloaded Antigravity CLI is ${got}, not ${ANTIGRAVITY.sha512[WINDOWS]}`);
      renameSync(fresh, file);
    } finally {
      rmSync(fresh, { force: true });
    }
  }
  return file;
}

/** The environment of Antigravity CLI in the profile. On Windows, programs also keep files in the folders that LOCALAPPDATA and APPDATA name. */
function environment(profile) {
  if (process.platform !== "win32") return profile.env;
  const folders = { LOCALAPPDATA: join(profile.home, "AppData", "Local"), APPDATA: join(profile.home, "AppData", "Roaming") };
  for (const folder of Object.values(folders)) mkdirSync(folder, { recursive: true });
  return { ...profile.env, ...folders };
}

/** Installs the plugin for Claude Code in Antigravity CLI with the command given in the plugin's guide. */
export async function installInAntigravity(profile) {
  const [args] = guideCommands("claude", "agy");
  const r = await run(program(), args, { cwd: profile.dir, env: environment(profile), timeout: 120000 });
  if (r.status !== 0) throw new Error(`agy ${args.join(" ")} failed:\n${r.stdout}${r.stderr}`);
}

/**
 * Runs one Antigravity CLI session in the folder `dir`, without a terminal and with `prompt` as the user's message. The session's
 * agent performs the steps of the scenario given to the stand-in for the model. Without a terminal, Antigravity CLI cannot ask the
 * user to confirm a tool call. The session is therefore started with the option that makes Antigravity CLI run every tool call without asking.
 */
export function antigravity(profile, model, dir, prompt = "change the rule") {
  const env = { ...environment(profile), GEMINI_API_KEY: "none", GOOGLE_GEMINI_BASE_URL: model.url };
  const args = ["-p", prompt, "--output-format", "json", "--settings", JSON.stringify({ modelProvider: "gemini" }), "--dangerously-skip-permissions"];
  return run(program(), args, { cwd: dir, env, timeout: 180000 });
}

/**
 * The environment of a user who has Antigravity CLI on the PATH, under its name `agy`, and has set it up to use the Gemini API, which the stand-in for the
 * model serves. The commit reviewer learns from the user's settings that this API has been chosen, so this function writes them.
 */
export function withAntigravityCli(profile, model) {
  const data = join(profile.home, ".gemini", "antigravity-cli");
  mkdirSync(data, { recursive: true });
  writeFileSync(join(data, "settings.json"), JSON.stringify({ modelProvider: "gemini" }) + "\n");
  let folder = dirname(program());
  if (process.platform !== "win32") {
    folder = join(profile.dir, "antigravity-cli");
    mkdirSync(folder);
    symlinkSync(program(), join(folder, "agy"));
  }
  return { ...environment(profile), PATH: [folder, profile.env.PATH].join(delimiter), GEMINI_API_KEY: "none", GOOGLE_GEMINI_BASE_URL: model.url };
}

/** The parts of every message in the last request that Antigravity CLI sent to the stand-in for the model to get the agent's next step. */
const parts = (model) => (model.requests.filter((r) => /:(stream)?generateContent$/i.test(r.path) && r.body.tools?.length).at(-1)?.body.contents ?? []).flatMap((m) => m.parts);

/** The results of the agent's tool calls that Antigravity CLI sent to the stand-in for the model, in order. */
export const toolOutputs = (model) => parts(model).filter((p) => p.functionResponse).map((p) => Object.values(p.functionResponse.response).join("\n"));

/** The texts in the last request to the stand-in for the model, joined into one string. Among them is what the plugin's hook told the agent when the session started. */
export const lastTexts = (model) => parts(model).map((p) => p.text ?? "").join("\n");
