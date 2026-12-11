import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { loadConfig } from "./config.ts";
import { clashes, runGenerators } from "./generators.ts";
import { loadSpecification } from "./spec-files.ts";
import type { Finding } from "./validate.ts";

/**
 * Writes each file that the project's own generators print and that is missing or contains, line endings aside, other content, and
 * returns its path in `written`. If anything is refused, the function writes nothing (s-a8fn72xa782wvbk).
 *
 * A project's own generator runs only while the rule that lists it is approved (s-y5yk7eu6h4zrjpr). `waiting` lists the sid of each
 * draft rule that lists a generator. `named` lists each node whose last approved wording is found neither in the files nor on the
 * current branch. `said` lists each line that a generator writes to its standard error, preceded by its name, whether or not
 * anything is refused.
 */
export function writeTypes(root: string): { written: string[]; refusals: Finding[]; waiting: string[]; named: string[]; said: string[] } {
  const own = runGenerators(root, loadSpecification(root), loadConfig(root));
  const refused = [...own.refusals, ...clashes(own.files.map((f) => ({ ...f, by: `the generator "${f.generator}"` })))];
  if (refused.length) return { written: [], refusals: refused, waiting: [], named: own.named, said: own.said };
  const written: string[] = [];
  for (const f of own.files) {
    const path = join(root, f.path);
    if (existsSync(path) && readFileSync(path, "utf8").replace(/\r\n/g, "\n") === f.text) continue;
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, f.text);
    written.push(f.path);
  }
  return { written, refusals: [], waiting: own.waiting, named: own.named, said: own.said };
}
