import { readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The root of the SpecSheriff plugin in which these SpecSheriff tools are installed, or null for SpecSheriff tools anywhere else, such as a copy
 * that the git hooks run. npm installs them into `node_modules/specsheriff/` at the plugin's root, and the name in the package.json at that root
 * is `specsheriff-plugin` (s-9acdarufnkp3wkk).
 */
export const PLUGIN_ROOT: string | null = (() => {
  const installed = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
  if (basename(installed) !== "node_modules") return null;
  const root = dirname(installed);
  try {
    return (JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { name?: string }).name === "specsheriff-plugin" ? root : null;
  } catch {
    return null;
  }
})();
