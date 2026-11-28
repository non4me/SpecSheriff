// Checks that every sid cited in the messages of the given commit range names a node of the specification
// (or of its archive) in the repository at cwd. Usage: node sids-check.mjs <range>...
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
const known = new Set();
const walk = (d) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (n.endsWith(".json")) for (const m of readFileSync(p, "utf8").matchAll(/"sid": "(s-[2-9a-z]{15})"/g)) known.add(m[1]); } };
walk("specs");
let bad = 0, seen = 0;
for (const range of process.argv.slice(2)) {
  const log = execFileSync("git", ["log", "--format=%h%x00%B%x01", range], { encoding: "utf8" });
  for (const entry of log.split("\x01")) {
    const [sha, body] = entry.trim().split("\x00");
    if (!sha) continue;
    for (const m of (body ?? "").matchAll(/\bs-[2-9a-z]{15}\b/g)) { seen++; if (!known.has(m[0])) { bad++; console.log(`${sha}: ${m[0]} names no node`); } }
  }
}
console.log(`sids cited: ${seen}, naming no node: ${bad}`);
