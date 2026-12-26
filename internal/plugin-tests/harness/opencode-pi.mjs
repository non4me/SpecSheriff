// Runs OpenCode 1, OpenCode 2 and Pi in a test's profile, against the stand-in for the model. Their SpecSheriff plugin comes
// from the npm package `specsheriff`, which npx installs from a stand-in for the npm registry.
import { execFileSync, execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { run } from "./agent.mjs";
import { ROOT } from "./release.mjs";
import { TARBALL } from "../../../scripts/release-publish.mjs";

/** The versions of OpenCode 1, OpenCode 2 and Pi that the tests run, on this machine and in the Linux container alike. */
export const VERSIONS = JSON.parse(readFileSync(join(ROOT, "internal", "plugin-tests", "opencode-pi.json"), "utf8"));

const MODEL = "stand-in-model";

/**
 * The programs that the tests run:
 * - `pkg` is the npm package that contains the program;
 * - `agent` is the name that `sheriff init` accepts for the program as the value of its `--agent` option;
 * - `shell` is the name of the program's shell tool, and `path` is the name of the argument in which its file tools take a file's path;
 * - `args` are the arguments with which the program runs one session without a terminal.
 */
export const PROGRAMS = {
  "OpenCode 1": { pkg: "opencode-ai", agent: "opencode", shell: "bash", path: "filePath", args: ["run", "-m", `stand-in/${MODEL}`] },
  "OpenCode 2": { pkg: "@opencode/cli", agent: "opencode", shell: "shell", path: "path", args: ["run", "--standalone", "--auto", "-m", `stand-in/${MODEL}`] },
  Pi: { pkg: "@earendil-works/pi-coding-agent", agent: "pi", shell: "bash", path: "path", args: ["-p", "--approve", "--model", `stand-in/${MODEL}`] },
};

/**
 * The file that starts a program. The image of the Linux container has the three programs installed, each in a folder of its own
 * under the folder that the environment variable `PLUGIN_TESTS_OPENCODE_PI` names. On this machine, a program is installed on first use
 * into the folder `specsheriff/<npm package>/<version>` of this repository's git folder, so that the tests change none of the user's
 * programs.
 */
function start(pkg) {
  const image = process.env.PLUGIN_TESTS_OPENCODE_PI;
  const common = image ?? join(execSync("git rev-parse --path-format=absolute --git-common-dir", { cwd: ROOT, encoding: "utf8", windowsHide: true }).trim(), "specsheriff");
  const folder = image ? join(common, pkg) : join(common, pkg, VERSIONS[pkg]);
  if (!existsSync(folder)) {
    mkdirSync(dirname(folder), { recursive: true });
    // An installation that fails or is interrupted leaves nothing at the final path.
    const fresh = mkdtempSync(`${folder}-`);
    execSync(`npm install --prefix . --no-save --no-package-lock --no-audit --no-fund ${pkg}@${VERSIONS[pkg]}`, { cwd: fresh, stdio: ["ignore", "ignore", "inherit"], windowsHide: true });
    renameSync(fresh, folder);
  }
  const installed = join(folder, "node_modules", pkg);
  const [file] = Object.values(JSON.parse(readFileSync(join(installed, "package.json"), "utf8")).bin);
  return join(installed, file);
}

/** The npm package `specsheriff` of the release under test: its version and its tarball. */
function specsheriff() {
  const ref = process.env.PLUGIN_TESTS_RELEASE;
  const git = (...args) => execFileSync("git", args, { cwd: ROOT, windowsHide: true, maxBuffer: 1 << 28 });
  const name = ref ? git("ls-tree", "--name-only", `${ref}:${TARBALL}`).toString().trim() : readdirSync(join(ROOT, TARBALL))[0];
  return { name, version: name.slice("specsheriff-".length, -".tgz".length), tarball: ref ? git("show", `${ref}:${TARBALL}/${name}`) : readFileSync(join(ROOT, TARBALL, name)) };
}

/**
 * Starts a stand-in for the npm registry. It has only one package, the `specsheriff` package of the release under test. The programs
 * of the profile use this registry, with an npm cache of their own, so npx never runs another copy of the package. While `down`
 * is true, the stand-in answers every request for the package's versions with an error.
 */
export async function startRegistry(profile) {
  const { name, version, tarball } = specsheriff();
  const registry = { version, down: false };
  const server = createServer((req, res) => {
    const answer = (status, type, body) => res.writeHead(status, { "content-type": type }).end(body);
    if (req.url === `/${name}`) return answer(200, "application/octet-stream", tarball);
    if (req.url !== "/specsheriff") return answer(404, "application/json", '{"error":"not found"}');
    if (registry.down) return answer(503, "application/json", '{"error":"the stand-in for the npm registry is down"}');
    const dist = { tarball: `${registry.url}/${name}`, integrity: `sha512-${createHash("sha512").update(tarball).digest("base64")}` };
    const manifest = { name: "specsheriff", version, bin: { specsheriff: "dist/npm.js" }, dist };
    return answer(200, "application/json", JSON.stringify({ name: "specsheriff", "dist-tags": { latest: version }, versions: { [version]: manifest } }));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  registry.url = `http://127.0.0.1:${server.address().port}`;
  registry.close = () => new Promise((done) => (server.closeAllConnections(), server.close(done)));
  Object.assign(profile.env, { npm_config_registry: registry.url, npm_config_cache: join(profile.dir, "npm-cache"), npm_config_update_notifier: "false" });
  return registry;
}

/** The copy of the SpecSheriff tools in the profile's home folder. */
export const copy = (profile) => join(profile.home, ".specsheriff", "tools");

/** Runs `npx -y specsheriff@latest` with `args` in `dir`, as the guide of the npm package says. */
export function npx(profile, dir, ...args) {
  // npm is a .cmd file on Windows, so npx is run through its script, which is next to that of the npm that runs these tests.
  const script = process.platform === "win32" ? join(dirname(process.execPath), "node_modules", "npm", "bin", "npx-cli.js") : "/usr/local/lib/node_modules/npm/bin/npx-cli.js";
  return run(process.execPath, [script, "-y", "specsheriff@latest", ...args], { cwd: dir, env: profile.env });
}

/** Runs one session of `program` without a terminal in `dir`. The agent performs the steps of the scenario given to the stand-in for the model. */
export function session(program, profile, model, dir) {
  const { pkg, args } = PROGRAMS[program];
  // OpenCode takes the project's folder from the variable PWD if it is set.
  const env = { ...profile.env, PWD: dir, NO_PROXY: "127.0.0.1", OPENCODE_DISABLE_MODELS_FETCH: "1", OPENCODE_DISABLE_AUTOUPDATE: "1", PI_OFFLINE: "1", PI_CODING_AGENT_DIR: join(profile.dir, "pi") };
  for (const name of ["CONFIG", "DATA", "STATE", "CACHE"]) env[`XDG_${name}_HOME`] = join(profile.dir, "xdg", name.toLowerCase());
  const write = (folder, name, data) => {
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, name), JSON.stringify(data));
  };
  const baseUrl = `${model.url}/v1`;
  write(env.PI_CODING_AGENT_DIR, "models.json", { providers: { "stand-in": { baseUrl, apiKey: "none", api: "openai-completions", models: [{ id: MODEL }] } } });
  write(join(env.XDG_CONFIG_HOME, "opencode"), "opencode.json", {
    provider: { "stand-in": { npm: "@ai-sdk/openai-compatible", name: "stand-in", options: { baseURL: baseUrl, apiKey: "none" }, models: { [MODEL]: { name: MODEL, tool_call: true } } } },
    small_model: `stand-in/${MODEL}`,
    autoupdate: false,
    share: "disabled",
  });
  const file = start(pkg);
  const [command, ...lead] = file.endsWith(".js") ? [process.execPath, file] : [file];
  return run(command, [...lead, ...args, "change the rule"], { cwd: dir, env, timeout: 240000 });
}

/** The conversation as it was sent to the stand-in for the model in the last request of the agent's session. */
const conversation = (model) => model.requests.filter((r) => r.path === "/v1/chat/completions" && r.body.tools?.length).at(-1)?.body.messages ?? [];

const text = (message) => (typeof message.content === "string" ? message.content : JSON.stringify(message.content));

/** The results of the agent's tool calls that the stand-in for the model received, in order. */
export const toolOutputs = (model) => conversation(model).filter((m) => m.role === "tool").map(text);

/** Everything else that the agent was told: the system prompt and the messages. */
export const told = (model) => conversation(model).filter((m) => m.role !== "tool").map(text).join("\n");
