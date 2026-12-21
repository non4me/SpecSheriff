// The check of the engines field of the SpecSheriff tools' package.json, and the tests of the tools on the lowest
// version of Node.js that the field allows, as internal/release.md describes. Node.js of that version cannot run
// TypeScript, so every Node.js process that the tests start loads tsx.
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { delimiter, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The lowest version of Node.js that the range `range` in the engines field allows, such as `22.11.0` for `>=22.11`. */
export function lowestVersion(range) {
  const match = /^>=\s*(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(range.trim());
  if (!match) throw new Error(`the engines field names ${range}, and only a range of the form >=<version> names its lowest version`);
  return [match[1], match[2] ?? "0", match[3] ?? "0"].join(".");
}

/** Compares two versions of the form <major>.<minor>.<patch>, component by component, as numbers. */
function compareVersions(a, b) {
  const [x, y] = [a, b].map((version) => version.split(".").map(Number));
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

/**
 * Returns the oldest LTS line of Node.js that the Node.js project supports on the date `today`, a string of the form
 * YYYY-MM-DD. The line is returned as its major version, its first LTS release and the day on which its support ends.
 * A line is a candidate for being the oldest supported LTS line from the day it becomes LTS through the day before its
 * support ends. `schedule` is the schedule that the
 * Node.js project publishes, and `releases` is the list of releases on nodejs.org.
 */
export function lowestSupportedLts(schedule, releases, today) {
  const lines = Object.entries(schedule)
    .filter(([, line]) => line.lts && line.lts <= today && today < line.end)
    .map(([name, line]) => ({ major: Number(name.slice(1)), end: line.end }))
    .sort((a, b) => a.major - b.major);
  if (!lines.length) throw new Error(`the schedule of Node.js lists no LTS line that is supported on ${today}`);
  const { major, end } = lines[0];
  const first = releases
    .filter((release) => release.lts && release.version.startsWith(`v${major}.`))
    .map((release) => release.version.slice(1))
    .sort(compareVersions)[0];
  if (!first) throw new Error(`the list of releases on nodejs.org has no LTS release of Node.js ${major}`);
  return { major, first, end };
}

/**
 * Returns the reason why the range `range` of the engines field violates the rule that internal/release.md states for
 * that field. Returns null if the range complies with the rule. The lowest version that the range allows must be the
 * first LTS release of the line `lts` or a later release of that line.
 */
export function enginesPolicyError(range, lts) {
  const version = lowestVersion(range);
  if (Number(version.split(".")[0]) === lts.major && compareVersions(version, lts.first) >= 0) return null;
  return `the engines field of the SpecSheriff tools names Node.js ${version}, but it must name the first LTS release of the oldest LTS line that the Node.js project supports: Node.js ${lts.first}, whose line is supported until ${lts.end}. A later release of that line is named only if the tests fail on ${lts.first}, and the commit message says why.`;
}

/** Fetches `url` and returns the parsed JSON body of the server's response. */
async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response.json();
}

/**
 * Checks the engines field of the SpecSheriff tools in the repository whose root is `root`. Throws if the field
 * violates the rule that internal/release.md states for it. Reads the schedule from the Node.js project's repository on GitHub and the list of
 * releases from nodejs.org.
 */
export async function checkEngines(root) {
  const range = JSON.parse(readFileSync(join(root, "skills", "tools", "package.json"), "utf8")).engines.node;
  const schedule = await fetchJson("https://raw.githubusercontent.com/nodejs/Release/main/schedule.json");
  const releases = await fetchJson("https://nodejs.org/dist/index.json");
  const error = enginesPolicyError(range, lowestSupportedLts(schedule, releases, new Date().toISOString().slice(0, 10)));
  if (error) throw new Error(error);
}

/**
 * Returns the name of the archive of Node.js `version` that nodejs.org publishes for the operating system `platform`
 * and the processor architecture `arch`, both named as Node.js names them. Also returns the folder that the archive
 * unpacks to and the path of the node executable in that folder.
 */
export function archive(version, platform, arch) {
  const system = { win32: "win", darwin: "darwin", linux: "linux" }[platform];
  if (!system) throw new Error(`nodejs.org publishes no build of Node.js for ${platform}`);
  const folder = `node-v${version}-${system}-${arch}`;
  if (platform === "win32") return { file: `${folder}.zip`, folder, node: join(folder, "node.exe") };
  return { file: `${folder}.tar.${platform === "darwin" ? "gz" : "xz"}`, folder, node: join(folder, "bin", "node") };
}

/** The test files of the SpecSheriff tools under `dir`, in every folder below it. */
function testFiles(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".test.ts"))
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
}

/**
 * Downloads the archive of Node.js `version` into `cache` and checks it against the SHA-256 checksum that nodejs.org
 * publishes for it. Then unpacks the archive there and returns the path of its node executable. If that executable is
 * already in `cache`, downloads nothing.
 */
async function download(version, cache) {
  const { file, folder, node } = archive(version, process.platform, process.arch);
  const target = join(cache, node);
  if (existsSync(target)) return target;
  const base = `https://nodejs.org/dist/v${version}`;
  const sums = await (await fetch(`${base}/SHASUMS256.txt`)).text();
  const expected = sums.split("\n").find((line) => line.endsWith(`  ${file}`))?.slice(0, 64);
  if (!expected) throw new Error(`${base}/SHASUMS256.txt lists no checksum for ${file}`);
  const response = await fetch(`${base}/${file}`);
  if (!response.ok) throw new Error(`nodejs.org answered ${response.status} for ${base}/${file}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const actual = createHash("sha256").update(bytes).digest("hex");
  if (actual !== expected) throw new Error(`the SHA-256 checksum of ${base}/${file} is ${actual}, not ${expected}`);
  mkdirSync(cache, { recursive: true });
  const unpacked = join(cache, `${folder}.unpacking`);
  rmSync(unpacked, { recursive: true, force: true });
  mkdirSync(unpacked);
  writeFileSync(join(unpacked, file), bytes);
  // Windows' own tar reads a zip archive, which the tar of Git for Windows does not.
  const tar = process.platform === "win32" ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";
  execFileSync(tar, ["-xf", file], { cwd: unpacked, stdio: "inherit" });
  renameSync(join(unpacked, folder), join(cache, folder));
  rmSync(unpacked, { recursive: true, force: true });
  return target;
}

/**
 * Runs the unit and end-to-end tests of the SpecSheriff tools in the repository at `root` on the lowest version of
 * Node.js that their engines field allows, and returns that version. That version of Node.js comes first on the tests'
 * PATH, so the git hooks and the tools that the tests start also run on it. Every Node.js process that the tests start
 * loads tsx, since some of them run the tools' TypeScript source. Throws if a test fails.
 */
export async function testOnOldestNode(root) {
  const tools = join(root, "skills", "tools");
  const version = lowestVersion(JSON.parse(readFileSync(join(tools, "package.json"), "utf8")).engines.node);
  const cache = join(resolve(root, execFileSync("git", ["rev-parse", "--git-dir"], { cwd: root, encoding: "utf8" }).trim()), "specsheriff", "node");
  const node = await download(version, cache);
  const env = {
    ...process.env,
    PATH: `${resolve(node, "..")}${delimiter}${process.env.PATH}`,
    NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import=${import.meta.resolve("tsx")}`.trim(),
  };
  for (const kind of ["unit", "e2e"]) {
    const files = testFiles(join(tools, "test", kind));
    const run = spawnSync(node, ["--test", ...files], { cwd: tools, env, stdio: "inherit" });
    if (run.status !== 0) throw new Error(`the ${kind} tests of the SpecSheriff tools fail on Node.js ${version}`);
  }
  return version;
}

if (resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
  console.log(`The tests of the SpecSheriff tools passed on Node.js ${await testOnOldestNode(process.cwd())}.`);
}
