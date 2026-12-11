import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import type { Extension } from "./schema.ts";
import type { SpecFile } from "./spec-files.ts";

/** The subfolder of the SpecSheriff tools' folder, beside `dist/`, that holds the removal manifests (s-se34aku98z34rcw). */
export const REMOVED = fileURLToPath(new URL("../removed/", import.meta.url));

/**
 * What a table that says how a project stops using an extension states about one thing that the extension adds (s-6gy3zctp7ptkq3n):
 * - `generated`: the SpecSheriff tools generate it;
 * - `generated-code`: it is the system's code that the SpecSheriff tools generate;
 * - `equivalent`: it has an equivalent into which the procedure converts it;
 * - `ask`: the procedure asks about it.
 */
export type Statement = "generated" | "generated-code" | "equivalent" | "ask";

/**
 * One thing that an extension adds to a project, under the name that the question about it uses (s-uaxjwt95syhebmw):
 * `kind:<name>`, `property:<kind>.<name>`, `file-property:<name>`, `link-type:<name>` or `link-property:<name>`.
 */
export interface Thing {
  thing: string;
  states: Statement;
}

/** The removal manifest of an extension removed from the SpecSheriff guidelines (s-se34aku98z34rcw). */
export interface RemovalManifest {
  name: string;
  /** The extension's file, as the last release of the SpecSheriff plugin that delivered the extension held it. */
  file: SpecFile["data"];
  /** The extension's schema, as that release held it. */
  schema: Extension;
  /** Each thing that the extension added to a project, with what a table on how a project stops using it would state. */
  things: Thing[];
  /** The path of each file and directory that the SpecSheriff tools generated for the extension, other than the system's code. */
  generated: string[];
  /** The sid of the extension's rule that is implemented by the project's rule listing the generated files of the system's code. The field is present only where the SpecSheriff tools generated such files for the extension. */
  listingRule?: string;
  /** The text and the reason of the rule that `sheriff settings` adds to a project that takes over the extension's generator (s-6v94ked34hvkb7n). */
  generatorRule?: { text: string; reason: string };
}

/** The removal manifest of the extension with the given name, where the SpecSheriff tools keep one. */
export function removalManifest(name: string, dir: string = REMOVED): RemovalManifest | null {
  const path = join(dir, `${name}.json`);
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as RemovalManifest) : null;
}

/** The path of the generator that comes with the removal manifest of the extension with the given name (s-se34aku98z34rcw). */
export const removedGenerator = (name: string, dir: string = REMOVED) => join(dir, `${name}.mjs`);
