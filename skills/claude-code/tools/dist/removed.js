import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
/** The subfolder of the SpecSheriff tools' folder, beside `dist/`, that holds the removal manifests (s-se34aku98z34rcw). */
export const REMOVED = fileURLToPath(new URL("../removed/", import.meta.url));
/** The removal manifest of the extension with the given name, where the SpecSheriff tools keep one. */
export function removalManifest(name, dir = REMOVED) {
    const path = join(dir, `${name}.json`);
    return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null;
}
/** The path of the generator that comes with the removal manifest of the extension with the given name (s-se34aku98z34rcw). */
export const removedGenerator = (name, dir = REMOVED) => join(dir, `${name}.mjs`);
