/** The version of the SpecSheriff tools whose `sheriff init` wrote this file. */
const TOOLS = "";
/** The lowest version of Node.js on which those tools run. */
const NODE = "";

/** The copy of the SpecSheriff tools on this machine, which contains the plugin. */
const copy = join(homedir(), ".specsheriff", "tools");

/** Whether version `a` is lower than version `b`. */
function lower(a, b) {
  const [x, y] = [a, b].map((version) => version.split(".").map(Number));
  const differs = [0, 1, 2].find((i) => (x[i] ?? 0) !== (y[i] ?? 0));
  return differs !== undefined && (x[differs] ?? 0) < (y[differs] ?? 0);
}

/** Whether there is a copy, and its version is at least the one that this file names. */
function upToDate() {
  try {
    return !lower(readFileSync(join(copy, "release"), "utf8").split(/\s/)[0], TOOLS);
  } catch {
    return false;
  }
}
