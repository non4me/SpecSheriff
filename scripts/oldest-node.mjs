// The tests of the SpecSheriff tools on the lowest version of Node.js that the engines field of their package.json
// allows, as internal/release.md describes. Node.js of that version cannot run TypeScript, so every Node.js process
// that the tests start loads tsx.
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { delimiter, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The lowest version of Node.js that the range `range` in the engines field allows, such as `18.19.0` for `>=18.19`. */
export function lowestVersion(range) {
  const match = /^>=\s*(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(range.trim());
  if (!match) throw new Error(`the engines field names ${range}, and only a range of the form >=<version> names its lowest version`);
  return [match[1], match[2] ?? "0", match[3] ?? "0"].join(".");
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
