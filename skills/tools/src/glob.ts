import { minimatch } from "#minimatch";

// The options with which Node's own `path.posix.matchesGlob` calls the minimatch that Node bundles. Node.js 18, 21 and 22.0
// to 22.4 lack `path.matchesGlob`, so the SpecSheriff tools call minimatch themselves, and match every glob pattern as that
// function does. Node names the platform "posix", and minimatch treats every platform other than "win32" alike.
const options = {
  nocase: process.platform === "win32" || process.platform === "darwin",
  windowsPathsNoEscape: true,
  nonegate: true,
  nocomment: true,
  optimizationLevel: 2,
  platform: "linux",
  nocaseMagicOnly: true,
} as const;

/** Whether the path, written with forward slashes, matches the glob pattern, as Node's `path.posix.matchesGlob` decides. */
export const matchesGlob = (path: string, glob: string): boolean => minimatch(path, glob, options);
