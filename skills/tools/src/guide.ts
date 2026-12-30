// What `sheriff guide` prints for its arguments: all the guidelines, only those that the given kinds of work need, or the nodes whose sids it is given.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { appendixNodes, followedFiles, guide, inOrder, standing, type GuideSettings } from "./generated.ts";
import { ruleKinds } from "./schema.ts";
import { nodeMarkdown, WITHOUT_LINKS } from "./show.ts";
import { cellNodes, schemaDir, type SpecNode, type Specification } from "./spec-files.ts";

/** The kinds of work that a rule of the guidelines can be needed for, as the schema of a node lists them (s-zxdnncgwhhvp5ys). */
export function kindsOfWork(root: string): string[] {
  return JSON.parse(readFileSync(join(schemaDir(root), "node.schema.json"), "utf8")).$defs.meta.properties.readBefore.items.enum;
}

/** The kinds of work that need a node, or `undefined` where the node has no `meta.readBefore`. */
const readBefore = (n: SpecNode) => n.meta?.readBefore as string[] | undefined;

const PRINT = "`sheriff guide <sid>...` prints the nodes whose sids it is given.";

/** Each of the given nodes in full, under a second-level heading and without its child nodes. */
const inFull = (spec: Specification, nodes: SpecNode[]) => nodes.map((n) => nodeMarkdown(spec, n, 2, { ...WITHOUT_LINKS, children: false }));

/** The guidelines that the given kinds of work need (s-sq4dnnrap93jkgw). */
function guideFor(root: string, spec: Specification, settings: GuideSettings, kinds: string[]): string {
  const isRule = ruleKinds(root);
  const given = (needs: string[]) => needs.some((k) => kinds.includes(k));
  const needed = (n: SpecNode) => given(readBefore(n) ?? kinds);
  const rules = followedFiles(spec, settings).flatMap((f) => inOrder(f.data.nodes)).filter((n) => isRule(n.kind));
  // The rules in the cells of a table that is printed are part of that table.
  const inTables = new Set(rules.filter(needed).flatMap((n) => cellNodes(n).map((c) => c.node.sid)));
  const titled = (nodes: SpecNode[]) => nodes.filter((n) => n.title).map((n) => `- ${n.title} (${n.sid})`).join("\n");
  const out = [standing(spec, settings), `# The rules to read before this work: ${kinds.join(", ")}`, ...inFull(spec, rules.filter((n) => needed(n) && !inTables.has(n.sid)))];
  const others = titled(rules.filter((n) => !needed(n)));
  if (others) out.push(`# The other rules of the guidelines\n\nRead in full each of these rules that bears on your work. ${PRINT}\n\n${others}`);
  const appendix = titled(appendixNodes(spec).filter((n) => given(readBefore(n) ?? [])));
  if (appendix) out.push(`# The nodes of the appendix of the tools for this work\n\nRead a node of this list in full before you do what it describes. ${PRINT} \`sheriff guide\` without \`--for\` lists the whole appendix.\n\n${appendix}`);
  return out.join("\n\n") + "\n";
}

/** What `sheriff guide` prints, given its arguments. Throws where it refuses to run (s-sq4dnnrap93jkgw, s-hcqvjvsapkpx69s). */
export function guideText(root: string, spec: Specification, settings: GuideSettings, args: string[]): string {
  const option = args.indexOf("--for");
  if (option < 0) {
    if (!args.length) return guide(spec, settings);
    const unknown = args.filter((sid) => !spec.nodes.has(sid));
    if (unknown.length) throw new Error(`${unknown.join(", ")}: no node has this sid`);
    return inFull(spec, args.map((sid) => spec.nodes.get(sid)!.node)).join("\n\n") + "\n";
  }
  const sids = args.filter((_, i) => i !== option && i !== option + 1);
  if (sids.length) throw new Error(`${sids.join(", ")}: with --for, which takes kinds of work separated by commas, no sid can be given`);
  const all = kindsOfWork(root);
  const kinds = (args[option + 1] ?? "").split(",").map((k) => k.trim()).filter(Boolean);
  const wrong = kinds.filter((k) => !all.includes(k));
  if (wrong.length || !kinds.length) throw new Error(`${wrong.length ? `${wrong.join(", ")}: not a kind of work` : "--for is given without a kind of work"}. The kinds of work are ${all.join(", ")}`);
  return guideFor(root, spec, settings, kinds);
}
