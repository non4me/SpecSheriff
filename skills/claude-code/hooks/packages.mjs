// Installs the packages that the SpecSheriff tools need into node_modules/ at the root of the plugin, where that root
// lacks any of them at the version that the plugin's package-lock.json names (s-9acdarufnkp3wkk). The hook that runs when
// a session starts and the skill spec-init run this script, with the plugin's root as its argument, only where the
// version of Node.js is at least the one that the SpecSheriff tools need.
//
// npm installs the packages into a directory of the script's own inside the plugin's root, with `npm ci --ignore-scripts`.
// The resulting node_modules/ is moved into the plugin's root only once that installation has succeeded. So an
// installation cut off halfway leaves no node_modules/ that a later session would take for complete.
//
// The script prints nothing and exits with 0 where the packages are installed, whether it has just installed them or
// they were installed already. Otherwise it prints why it could not install them and exits with 1. The reason is that
// npm is not on the PATH, or that npm reported an error, which the script quotes.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";

const root = process.argv[2];

/** The packages that package-lock.json names and that are missing from the plugin's root or installed there at a different version. */
function missing() {
  const lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"));
  return Object.entries(lock.packages).filter(([path, entry]) => {
    if (!path.startsWith("node_modules/")) return false;
    try {
      return JSON.parse(readFileSync(join(root, path, "package.json"), "utf8")).version !== entry.version;
    } catch {
      return true;
    }
  });
}

/** Runs npm with `args` in `cwd`. On Windows, npm is a .cmd script, which can be run only through a shell. */
const npm = (args, cwd) => spawnSync(`npm ${args}`, { cwd, shell: true, encoding: "utf8", windowsHide: true });

/** Installs the packages, and returns the reason why the installation failed, or null if the packages are installed. */
function install() {
  if (!/^\d+\./.test(npm("--version", root).stdout ?? "")) return "npm is not on the PATH.";
  const own = mkdtempSync(join(root, ".packages-"));
  try {
    for (const file of ["package.json", "package-lock.json"]) copyFileSync(join(root, file), join(own, file));
    const run = npm("ci --ignore-scripts", own);
    if (run.status !== 0) {
      const said = `${run.stdout ?? ""}\n${run.stderr ?? ""}`.trim().split(/\r?\n/).slice(-10).join("\n");
      return `npm reported an error:\n${said}`;
    }
    const old = join(root, `.packages-old-${process.pid}`);
    try {
      if (existsSync(join(root, "node_modules"))) renameSync(join(root, "node_modules"), old);
      renameSync(join(own, "node_modules"), join(root, "node_modules"));
    } catch (error) {
      // Another session may have installed the same packages at the same moment.
      if (missing().length) return `the installed packages could not be moved into ${root}: ${error.message}`;
    }
    rmSync(old, { recursive: true, force: true });
    return null;
  } finally {
    rmSync(own, { recursive: true, force: true });
  }
}

let failure = null;
try {
  if (missing().length) failure = install();
} catch (error) {
  failure = `the packages could not be installed: ${error.message}`;
}
if (failure) {
  console.log(failure);
  process.exit(1);
}
