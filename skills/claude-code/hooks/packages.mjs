// Installs the packages that the SpecSheriff tools need into node_modules/ at the root of the plugin, where that root
// lacks any of them at the version that the plugin's package-lock.json names (s-9acdarufnkp3wkk). The scripts of the agent's
// hooks and the skill spec-init run this script, with the plugin's root as its argument, only where the version of Node.js is
// at least the one that the SpecSheriff tools need. The script of a hook that runs `sheriff hook` also passes
// --unless-in-progress, with which this script installs nothing while another installation into the plugin's root is in progress.
//
// npm installs the packages into a directory of the script's own inside the plugin's root, with `npm ci --ignore-scripts`.
// The resulting node_modules/ is moved into the plugin's root only once that installation has succeeded. So an
// installation cut off halfway leaves no node_modules/ that a later session would take for complete.
//
// The script prints nothing and exits with 0 where the packages are installed, whether it has just installed them or
// they were installed already. It does the same where it installs nothing because another installation is in progress.
// Otherwise it prints why it could not install them and exits with 1. The reason is that npm is not on the PATH, or that
// npm reported an error, which the script quotes.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { missing } from "./harness.mjs";

const [root, option] = process.argv.slice(2);
/** The prefix of the name of each directory into which npm installs the packages. */
const PREFIX = ".packages-";
/** The time in milliseconds after which an installation that has not finished is considered interrupted. */
const INTERRUPTED = 10 * 60 * 1000;

/** Runs npm with `args` in `cwd`. On Windows, npm is a .cmd script, which can be run only through a shell. */
const npm = (args, cwd) => spawnSync(`npm ${args}`, { cwd, shell: true, encoding: "utf8", windowsHide: true });

/**
 * Makes the directory into which npm installs the packages, and returns its path. With --unless-in-progress, returns null instead
 * where another installation is in progress. An installation's directory exists for as long as the installation runs.
 */
function directory() {
  if (option !== "--unless-in-progress") return mkdtempSync(join(root, PREFIX));
  const others = readdirSync(root).filter((name) => name.startsWith(PREFIX) && !name.startsWith(`${PREFIX}old-`));
  const started = (name) => statSync(join(root, name), { throwIfNoEntry: false })?.mtimeMs ?? 0;
  if (others.some((name) => Date.now() - started(name) < INTERRUPTED)) return null;
  // Scripts that run at the same moment choose the same name here, and only one of them can make the directory.
  const own = join(root, `${PREFIX}${Math.max(0, ...others.map((name) => parseInt(name.slice(PREFIX.length), 10) || 0)) + 1}`);
  try {
    mkdirSync(own);
  } catch (error) {
    if (error.code === "EEXIST") return null;
    throw error;
  }
  return own;
}

/** Installs the packages. Returns the reason why the installation failed, or null if the packages are installed or another installation is in progress. */
function install() {
  const own = directory();
  if (!own) return null;
  try {
    if (!/^\d+\./.test(npm("--version", root).stdout ?? "")) return "npm is not on the PATH.";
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
      if (missing(root).length) return `the installed packages could not be moved into ${root}: ${error.message}`;
    }
    rmSync(old, { recursive: true, force: true });
    return null;
  } finally {
    rmSync(own, { recursive: true, force: true });
  }
}

let failure = null;
try {
  if (missing(root).length) failure = install();
} catch (error) {
  failure = `the packages could not be installed: ${error.message}`;
}
if (failure) {
  console.log(failure);
  process.exit(1);
}
