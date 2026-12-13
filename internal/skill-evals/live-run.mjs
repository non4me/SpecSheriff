// Tier 3 of the skill tests, the live run that internal/release.md describes under "Testing the skills". A live run takes
// hours, so it runs separately from the release: `npm run skill-evals` runs it, and `npm run release` starts it in the
// background after a successful push. The live run tests the skills of the plugin for Claude Code with the SpecSheriff
// guidelines on the test cases in cases.json. Its report is kept under a key computed from the versions of the skills,
// the guidelines and the test cases at HEAD. A report made for the same versions is reused.
import { execSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, openSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { clean } from "./test-skills.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const CACHE = join(homedir(), ".specsheriff", "skill-evals");
/** What the live run tests, as paths relative to the repository's root. */
const TESTED = ["skills/claude-code/skills", "specs/_guidelines", "internal/skill-evals/cases.json"];

function git(root, ...args) {
  const r = spawnSync("git", args, { cwd: root, encoding: "utf8", windowsHide: true });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
}

/** The live run's report for the versions at HEAD of the files that it tests, in the repository at `root`. */
function reportFor(root, cacheDir) {
  const objects = TESTED.map((path) => git(root, "rev-parse", `HEAD:${path}`));
  return join(cacheDir, createHash("sha256").update(objects.join("\n")).digest("hex").slice(0, 16), "report.json");
}

/** The most recently written report in `cacheDir` other than `report`, or null if there is none. */
function previousReport(cacheDir, report) {
  const reports = readdirSync(cacheDir)
    .map((name) => join(cacheDir, name, "report.json"))
    .filter((path) => path !== report && existsSync(path));
  if (!reports.length) return null;
  return reports.reduce((a, b) => (statSync(b).mtimeMs > statSync(a).mtimeMs ? b : a));
}

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const mean = (scores) => scores.reduce((a, b) => a + b, 0) / scores.length;
const two = (n) => n.toFixed(2);

/**
 * Carries out the live run in the repository at `root`, or reuses the report made for the same versions. Returns the
 * report's path and the lines that show its scores. The parameter `driver` is a function that runs tier3.py with the
 * arguments and the environment that it is given. It returns tier3.py's output, its exit status, and the signal that
 * ended it, if one did.
 */
export function liveRun({ root, env, driver, cacheDir, log }) {
  const changed = git(root, "status", "--porcelain", "--", ...TESTED);
  if (changed) throw new Error(`the live run tests the versions at HEAD, and these files differ from them:\n${changed}`);
  const report = reportFor(root, cacheDir);
  if (existsSync(report)) log(`the report made for these versions is reused: ${report}`);
  else {
    log("the live run; it takes hours");
    mkdirSync(dirname(report), { recursive: true });
    const tier3Env = {
      ...clean(env),
      SKILL_EVAL_LLM_PROVIDER: "anthropic",
      ANTHROPIC_API_KEY: env.SKILLEVAL_ANTHROPIC_API_KEY ?? "",
      CLAUDE_CODE_OAUTH_TOKEN: env.SKILLEVAL_CLAUDE_OAUTH_TOKEN ?? "",
      CLAUDE_FORCE_OAUTH: "1",
    };
    const r = driver([join(HERE, "tier3.py"), "--root", root, "--cases", join(root, "internal/skill-evals/cases.json"), "--report", report], { env: tier3Env });
    if (r.status !== 0 || !existsSync(report)) {
      const ended = r.signal ? `on signal ${r.signal}` : `with status ${r.status}`;
      throw new Error(`the live run of tier 3 produced no report; tier3.py ended ${ended}:\n${r.stdout ?? ""}${r.stderr ?? ""}`);
    }
  }
  const previous = previousReport(cacheDir, report);
  const earlier = previous ? new Map(readJson(previous).cases.map((c) => [c.id, c])) : null;
  const lines = [`Tier 3, the mean score of each test case out of 1, in ${report}:`];
  for (const c of readJson(report).cases) {
    let line = `- ${c.id}: ${two(mean(c.with))} with the plugin, ${two(mean(c.without))} without it`;
    const before = earlier?.get(c.id);
    if (before) line += `; ${two(mean(before.with))} and ${two(mean(before.without))} in the previous report`;
    lines.push(line);
  }
  if (previous) lines.push(`The previous report: ${previous}, written on ${statSync(previous).mtime.toISOString().slice(0, 10)}.`);
  return { report, summary: lines.join("\n") };
}

/**
 * Starts the live run in the background for the repository at `root`, unless a report exists for the versions at HEAD
 * of the files that the live run tests. The parameter `start` is a function that starts the live run and takes the path
 * of the file that is to receive the live run's output. Returns a line that says where the report is, or where it will
 * be written.
 */
export function startLiveRun({ root, cacheDir = CACHE, start = (output) => startHere(root, output) }) {
  const report = reportFor(root, cacheDir);
  if (existsSync(report)) return `Tier 3 was not started: its report for these skills, guidelines and test cases is in ${report}.`;
  mkdirSync(dirname(report), { recursive: true });
  const output = join(dirname(report), "live-run.log");
  start(output);
  return `Tier 3 has started in the background. Its report will be in ${report}, and its output goes to ${output}.`;
}

/** Runs this script in the background in the repository at `root`, with its output appended to the file `output`. */
function startHere(root, output) {
  const fd = openSync(output, "a");
  spawn(process.execPath, [fileURLToPath(import.meta.url)], { cwd: root, detached: true, stdio: ["ignore", fd, fd], windowsHide: true }).unref();
}

/** The Python interpreter of the uv tool in which SkillEvaluator is installed, which tier3.py needs in order to import SkillEvaluator. */
function skillEvaluatorPython() {
  const tools = spawnSync("uv", ["tool", "dir"], { encoding: "utf8", windowsHide: true }).stdout?.trim();
  if (!tools) throw new Error("uv is needed: SkillEvaluator is installed as a uv tool");
  return join(tools, "skillevaluator", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
}

// `npm run skill-evals`: the live run in this repository, with the tools built first, since tier3.py sets up its project
// with the built tools.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(HERE, "../..");
  // On Windows, npm is a `.cmd` script, so it has to be run through the shell. `npm run release` starts live-run.mjs in
  // the background, without a console. Without `windowsHide`, Windows opens an empty console window for each program that
  // live-run.mjs starts. Closing the window that Windows opens for tier3.py ends the live run.
  execSync("npm run build -w specsheriff-tools", { cwd: root, stdio: ["ignore", "ignore", "inherit"], windowsHide: true });
  const python = skillEvaluatorPython();
  const driver = (args, { env }) => {
    const r = spawnSync(python, args, { cwd: root, env, encoding: "utf8", windowsHide: true });
    return { status: r.status, signal: r.signal, stdout: r.stdout ?? "", stderr: r.error ? String(r.error) : (r.stderr ?? "") };
  };
  const { summary } = liveRun({ root, env: process.env, driver, cacheDir: CACHE, log: (line) => console.log(`tier 3: ${line}`) });
  console.log(summary);
}
