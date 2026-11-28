// Prints each node of a project's specification whose status is draft, with its kind, and a count of drafts by kind.
// Usage: node drafts.mjs <project root> [--sids KIND]
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
const root = process.argv[2];
const onlyKind = process.argv[3] === "--sids" ? process.argv[4] : null;
const files = [];
const walk = (d) => {
  for (const n of readdirSync(d)) {
    const p = join(d, n);
    if (statSync(p).isDirectory()) { if (n !== "_archive" && n !== "_schema") walk(p); }
    else if (n.endsWith(".json") && !n.startsWith("_")) files.push(p);
  }
};
walk(join(root, "specs"));
const drafts = [];
const visit = (node, file) => {
  if (!node || typeof node !== "object") return;
  if (node.status === "draft" && node.kind !== "section" && node.kind !== "header" && node.kind !== "domain") drafts.push({ sid: node.sid, kind: node.kind, file });
  for (const c of node.children ?? []) visit(c, file);
  for (const g of node.groups ?? []) for (const r of g.rows ?? []) for (const c of r.cells ?? []) if (c && c.node) visit(c.node, file);
};
for (const f of files) {
  let data;
  try { data = JSON.parse(readFileSync(f, "utf8")); } catch { continue; }
  for (const n of data.nodes ?? []) visit(n, f);
}
if (onlyKind) { for (const d of drafts.filter((d) => d.kind === onlyKind)) console.log(d.sid); process.exit(0); }
const byKind = {};
for (const d of drafts) byKind[d.kind] = (byKind[d.kind] ?? 0) + 1;
console.log(`drafts: ${drafts.length} ${JSON.stringify(byKind)}`);
