import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The folder that contains the files that the SpecSheriff tools read from the package `name`. In the npm package `specsheriff`, and in the copy
 * of the tools that it keeps for the git hooks, this folder is vendor/<name>, beside dist/ (s-vbj3whcmhceq69y). Elsewhere, it is the folder in which the package is
 * installed. That folder is looked for where Node looks for a package that the SpecSheriff
 * tools import: in node_modules/ of the tools' folder and of each folder above it. In a plugin, that is node_modules/ at the
 * plugin's root, or beside dist/ in the copy of the tools in the data directory of the plugin for Claude Code
 * (s-9acdarufnkp3wkk). The tools read a package's file from its folder instead of importing it, because a package's `exports` field may prevent the file
 * from being imported.
 */
export function installedPackage(name: string): string {
  const vendored = fileURLToPath(new URL(`../vendor/${name}`, import.meta.url));
  if (existsSync(vendored)) return vendored;
  for (let at = fileURLToPath(new URL("..", import.meta.url)); ; at = dirname(at)) {
    const dir = join(at, "node_modules", name);
    if (existsSync(join(dir, "package.json"))) return dir;
    if (dirname(at) === at) throw new Error(`the package ${name}, which the SpecSheriff tools need, is not installed`);
  }
}
