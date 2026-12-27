// Runs the plugin tests on this machine and in a Linux container, on the same working tree of this repository. First the
// time-limit test runs on each system in turn. Then the other tests run on both systems in parallel. Each line of output is
// prefixed with the name of the system whose tests printed it.
//
//   node internal/plugin-tests/run.mjs [--host] [--linux]
//
// Without either option, the script runs the tests on both systems. The exit code is 0 only if the tests pass on every
// system on which they ran.
import { execFileSync, execSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ANTIGRAVITY } from "./harness/antigravity.mjs";
import { COPILOT_VERSION } from "./harness/copilot.mjs";
import { GROK } from "./harness/grok.mjs";
import { VERSIONS } from "./harness/npm-programs.mjs";
import { previousRelease, ROOT } from "./harness/release.mjs";

const IMAGE = "specsheriff-plugin-tests";
const FOLDER = "internal/plugin-tests";
/** The time-limit test. No other test runs at the same time, because the load would make every step that it measures slower. */
const TIMED = `${FOLDER}/scale.test.mjs`;
const OTHERS = readdirSync(join(ROOT, FOLDER)).filter((name) => name.endsWith(".test.mjs")).map((name) => `${FOLDER}/${name}`).filter((file) => file !== TIMED);
const SALOON = process.env.PLUGIN_TESTS_SALOON ?? join(ROOT, "..", "specsheriff-saloon");

const flags = new Set(process.argv.slice(2));
for (const flag of flags) if (!["--host", "--linux"].includes(flag)) throw new Error(`unknown option ${flag}`);
const host = flags.size === 0 || flags.has("--host");
const linux = flags.size === 0 || flags.has("--linux");

/**
 * The first version number in the output of `<program> --version`. The command runs through a shell, because on Windows npm
 * installs each agent as a .cmd wrapper, which can be run only through a shell.
 */
function version(program) {
  const out = execSync(`${program} --version`, { encoding: "utf8", windowsHide: true });
  return out.match(/\d+\.\d+\.\d+\S*/)[0];
}

/**
 * Builds the image from the `Dockerfile`, with the same versions of Claude Code and Codex CLI as those installed on this
 * machine, and with the versions of the other agents that `copilot.json`, `grok.json`, `antigravity.json` and
 * `npm-programs.json` name. Besides the `Dockerfile`, the build context contains the package.json and package-lock.json files of the saloon, and those of the
 * previous release's plugin for Claude Code. The saloon's files are taken as of the commit that `saloon.json` names. The build
 * puts the packages that these files list into the image's npm cache. The tests themselves put there the npm package that the
 * plugin under test installs.
 */
function buildImage() {
  const context = mkdtempSync(join(tmpdir(), "plugin-tests-image-"));
  try {
    const { commit } = JSON.parse(readFileSync(join(ROOT, "internal", "plugin-tests", "saloon.json"), "utf8"));
    mkdirSync(join(context, "saloon"));
    for (const file of ["package.json", "package-lock.json"]) {
      writeFileSync(join(context, "saloon", file), execFileSync("git", ["show", `${commit}:${file}`], { cwd: SALOON, windowsHide: true }));
    }
    // The test of the update starts from the plugin of the previous release.
    mkdirSync(join(context, "plugin"));
    for (const file of ["package.json", "package-lock.json"]) {
      writeFileSync(join(context, "plugin", file), execFileSync("git", ["show", `${previousRelease()}:skills/claude-code/${file}`], { cwd: ROOT, windowsHide: true }));
    }
    const pty = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).devDependencies["@lydell/node-pty"];
    const args = {
      CLAUDE_CODE_VERSION: version("claude"),
      CODEX_VERSION: version("codex"),
      COPILOT_VERSION,
      GROK_VERSION: GROK.version,
      GROK_SHA256: GROK.sha256["linux-x86_64"],
      ANTIGRAVITY_BUILD: ANTIGRAVITY.build,
      ANTIGRAVITY_SHA512: ANTIGRAVITY.sha512["linux-x64/cli_linux_x64.tar.gz"],
      OPENCODE_1_VERSION: VERSIONS["opencode-ai"],
      OPENCODE_2_VERSION: VERSIONS["@opencode/cli"],
      PI_VERSION: VERSIONS["@earendil-works/pi-coding-agent"],
      GEMINI_CLI_VERSION: VERSIONS["@google/gemini-cli"],
      QWEN_CODE_VERSION: VERSIONS["@qwen-code/qwen-code"],
      NODE_PTY_VERSION: pty,
    };
    console.log(`[linux] building the image ${IMAGE}: ${Object.entries(args).map(([k, v]) => `${k}=${v}`).join(" ")}`);
    execFileSync("docker", [
      "build", "-q", "-t", IMAGE,
      ...Object.entries(args).flatMap(([k, v]) => ["--build-arg", `${k}=${v}`]),
      "-f", join(ROOT, "internal", "plugin-tests", "Dockerfile"), context,
    ], { stdio: ["ignore", "ignore", "inherit"], windowsHide: true });
  } finally {
    rmSync(context, { recursive: true, force: true });
  }
}

/** Runs a program, prefixes each line of its output with `label`, and resolves with its exit code. */
function labelled(label, program, args, env = process.env) {
  return new Promise((resolve) => {
    const child = spawn(program, args, { cwd: ROOT, env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    for (const stream of [child.stdout, child.stderr]) {
      let rest = "";
      stream.setEncoding("utf8").on("data", (chunk) => {
        const lines = (rest + chunk).split(/\r?\n/);
        rest = lines.pop();
        for (const line of lines) console.log(`${label} ${line}`);
      });
      stream.on("end", () => rest && console.log(`${label} ${rest}`));
    }
    child.on("error", (error) => {
      console.log(`${label} ${error.message}`);
      resolve(1);
    });
    child.on("close", (status) => resolve(status ?? 1));
  });
}

if (linux) buildImage();

/** Runs the tests in `files` on this machine and resolves with the exit code. */
function onHost(files) {
  // The test that clones a project on Linux needs the image. That test sets up the project on this machine. Inside the
  // container, it then clones the project and makes a commit in the clone.
  const env = linux ? { ...process.env, PLUGIN_TESTS_IMAGE: IMAGE } : process.env;
  return labelled("[host]", process.execPath, ["--test", ...files], env);
}

/** Runs the tests in `files` in a Linux container and resolves with the exit code. */
function onLinux(files) {
  const mount = (src, dst) => ["--mount", `type=bind,src=${src},dst=${dst},readonly`];
  const release = process.env.PLUGIN_TESTS_RELEASE ? ["--env", `PLUGIN_TESTS_RELEASE=${process.env.PLUGIN_TESTS_RELEASE}`] : [];
  return labelled("[linux]", "docker", [
    "run", "--rm", "--network", "none", ...mount(ROOT, "/src"), ...mount(SALOON, "/specsheriff-saloon"), ...release,
    IMAGE, "node", "--test", ...files,
  ]);
}

const systems = [...(host ? [onHost] : []), ...(linux ? [onLinux] : [])];
const statuses = [];
for (const run of systems) statuses.push(await run([TIMED]));
statuses.push(...(await Promise.all(systems.map((run) => run(OTHERS)))));
process.exitCode = statuses.every((status) => status === 0) ? 0 : 1;
