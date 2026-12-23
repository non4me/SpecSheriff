import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
/**
 * The folder in which the package `name` is installed. The folder is looked for where Node looks for a package that the SpecSheriff
 * tools import: in node_modules/ of the tools' folder and of each folder above it. In a plugin, that is node_modules/ at the
 * plugin's root, or beside dist/ in the copy of the tools in the data directory of the plugin for Claude Code
 * (s-9acdarufnkp3wkk). A file of a package is read from this folder, because a package's `exports` field may prevent the file
 * from being imported.
 */
export function installedPackage(name) {
    for (let at = fileURLToPath(new URL("..", import.meta.url));; at = dirname(at)) {
        const dir = join(at, "node_modules", name);
        if (existsSync(join(dir, "package.json")))
            return dir;
        if (dirname(at) === at)
            throw new Error(`the package ${name}, which the SpecSheriff tools need, is not installed`);
    }
}
