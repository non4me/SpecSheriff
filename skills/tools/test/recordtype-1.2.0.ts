import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

/** A project as release 1.2.0 of the SpecSheriff tools left it, and the files that `sheriff types` of that release wrote for the project's RecordTypes. */
export const FIXTURE = fileURLToPath(new URL("fixtures/recordtype-1.2.0/", import.meta.url));

/** The paths that the project's rule on the files of the generated types lists, in its order. */
export const PATHS = ["src/generated/types.ts", "app/generated_types.py", "schemas/checks.json"];

/** The RecordTypes that an owner approved in the fixture, in the order in which the files hold them. The RecordType "ledger" relies on a RecordType that was never approved. */
export const APPROVED = ["account", "savings account", "transfer", "ledger", "payment", "card payment", "cash payment", "customer", "money"];

/**
 * A sid made from a name when the tests run. The fixture contains `{{sid:<name>}}` in place of each sid, so that no test file contains
 * a sid that names no node. Release 1.2.0 wrote the fixture with the sids that this function gives.
 *
 * The sid depends on the name alone. The function `sid` in test/fixture.ts numbers the names in the order in which it is called. The
 * modules that a test file imports call it when they load, so its sids would change whenever those modules change.
 */
export const sidFor = (name: string) => {
  const alphabet = "23456789abcdefghjkmnpqrstuvwxyz";
  return "s-" + [...createHash("sha256").update(`recordtype-1.2.0 ${name}`).digest()].slice(0, 15).map((b) => alphabet[b % alphabet.length]).join("");
};

/**
 * Returns the text with each placeholder replaced by the sid that it stands for. The placeholder `{{sid:data structures}}` stands for
 * the sid of the RecordType extension's rule that the fixture's own rule implements. The fixture's own rule lists the paths of the files
 * that `sheriff types` writes. The extension's removal manifest gives the sid of that rule of the extension.
 */
export const withSids = (text: string, dataStructures: string) =>
  text.replace(/\{\{sid:([^}]+)\}\}/g, (_, name: string) => (name === "data structures" ? dataStructures : sidFor(name)));

/** The files that `sheriff types` of release 1.2.0 wrote for the fixture, keyed by path. */
export const expected = (dataStructures: string): Record<string, string> => JSON.parse(withSids(readFileSync(join(FIXTURE, "expected.json"), "utf8"), dataStructures));

const filesUnder = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? filesUnder(join(dir, n)) : [join(dir, n)]));

/** Writes the fixture's project into the folder `root`, each placeholder replaced by its sid. */
export function writeProject(root: string, dataStructures: string): void {
  const project = join(FIXTURE, "project");
  for (const path of filesUnder(project)) {
    const to = join(root, relative(project, path));
    mkdirSync(dirname(to), { recursive: true });
    writeFileSync(to, withSids(readFileSync(path, "utf8"), dataStructures));
  }
}
