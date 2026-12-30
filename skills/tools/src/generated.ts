import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { approvedWordings } from "./approved-wording.ts";
import { domainDiagram, isDomain, levelsOf, partOf, PROJECT, statusNow, type Wordings } from "./model.ts";
import { loadConfig, ownerSettings, strictDefault } from "./config.ts";
import { installedPackage } from "./packages.ts";
import { nodeMarkdown, WITHOUT_LINKS } from "./show.ts";
import { cellNodes, loadSpecification, type SpecNode, type Specification } from "./spec-files.ts";

const EXPORT = "md-version";

/**
 * The libraries that the map's web page includes, in the order in which it runs them. Each is a file of an npm package that
 * the SpecSheriff tools need (s-9acdarufnkp3wkk). The page puts before each file the licence notice of every library that the
 * file contains, and the build writes these notices into map/.
 */
const LIBRARIES = [
  { notice: "d3-notice.txt", pkg: "d3", file: "dist/d3.min.js" },
  { notice: "markmap-view-notice.txt", pkg: "markmap-view", file: "dist/browser/index.js" },
];
const library = ({ notice, pkg, file }: (typeof LIBRARIES)[number]) =>
  readFileSync(new URL(`../map/${notice}`, import.meta.url), "utf8") + readFileSync(join(installedPackage(pkg), file), "utf8");

/**
 * The page's own script: it reads the outline into the tree markmap draws, one node a line nested by its indent,
 * and shows each title as text, so that nothing in a title is read as markup or makes the page load anything. A
 * node's title stands in an element whose class names its status, which the page frames (s-rpv4fkdqqguptqd).
 */
const DRAW = String.raw`const text = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const root = { content: "", children: [] };
const open = [{ depth: -1, node: root }];
for (const line of OUTLINE.split("\n")) {
  const heading = /^# (.*)$/.exec(line);
  const item = /^( *)- (.*)$/.exec(line);
  if (heading) root.content = text(heading[1]);
  if (!item) continue;
  const depth = item[1].length / 2;
  const framed = /^<span class="(draft|approved)">(.*)<\/span>$/.exec(item[2]);
  const node = { content: framed ? '<span class="node ' + framed[1] + '">' + framed[2] + "</span>" : text(item[2].replace(/\\(.)/g, "$1")), children: [] };
  while (open[open.length - 1].depth >= depth) open.pop();
  open[open.length - 1].node.children.push(node);
  open.push({ depth, node });
}
markmap.Markmap.create("svg.markmap", null, root);`;

/**
 * Empties a directory written from the nodes alone and keeps it out of git, so that no repository stores it whatever
 * its own ignore file says. The directory itself stays, since a server running on it may hold it, and Windows
 * removes no directory a process holds.
 */
function regenerated(root: string, dir: string): void {
  mkdirSync(join(root, dir), { recursive: true });
  for (const entry of readdirSync(join(root, dir))) rmSync(join(root, dir, entry), { recursive: true, force: true });
  writeFileSync(join(root, dir, ".gitignore"), "*\n");
}

/**
 * The extensions of the guidelines that the project has chosen. A command that writes a view of the specification runs only where
 * the Views extension is among them (s-e3495enbc5h75c3, s-rpv4fkdqqguptqd), and is otherwise refused, naming that extension.
 */
function requireViews(root: string, command: string): Set<string> {
  const chosen = ownerSettings(loadConfig(root), strictDefault(root)).extensions;
  if (!chosen.has("views")) throw new Error(`${command} runs only where the project has chosen the Views extension of the guidelines, which an owner chooses with sheriff settings extension views on`);
  return chosen;
}

/** The files whose nodes a view shows: every file of the specification, except the file of an extension that the project takes from the plugin and has not chosen. */
export function viewedFiles(spec: Specification, chosen: Set<string>): Specification["files"] {
  const extension = (path: string) => path.match(/^specs\/_guidelines\/extensions\/(.+)\.json$/)?.[1];
  return spec.files.filter((f) => !(f.taken && extension(f.path) && !chosen.has(extension(f.path)!)));
}

/** Writes the readable export: one markdown file for each file of the specification under md-version/, which git ignores. */
export function exportMarkdown(root: string): string[] {
  const chosen = requireViews(root, "sheriff markdown");
  const spec = loadSpecification(root);
  regenerated(root, EXPORT);
  return viewedFiles(spec, chosen).map((f) => {
    const path = f.path.replace(/^specs\//, `${EXPORT}/`).replace(/\.json$/, ".md");
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), f.data.nodes.map((n) => nodeMarkdown(spec, n, 1)).join("\n\n") + "\n");
    return path;
  });
}

/** One line of the outline for a branch that stands for no node: its title only, so it cannot be read as markdown of the outline. */
const item = (depth: number, title: string) => `${"  ".repeat(depth)}- ${title.replace(/[\\`*_[\]<>#]/g, "\\$&")}`;

/** One line of the outline for a node: its title, or the location of a node in a cell, escaped, in an element whose class names its status (s-rpv4fkdqqguptqd). */
const nodeItem = (depth: number, n: SpecNode) => {
  const title = (n.title || n.location).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  return `${"  ".repeat(depth)}- <span class="${statusNow(n.status)}">${title}</span>`;
};

/** Each node with the nodes under it, and the nodes in the cells of a TableRule after its children. */
function branch(nodes: SpecNode[], depth: number, out: string[]): void {
  for (const n of nodes) {
    out.push(nodeItem(depth, n));
    branch(n.children ?? [], depth + 1, out);
    if (n.kind === "TableRule") branch(cellNodes(n).map((c) => c.node), depth + 1, out);
  }
}

/** Adds to the outline the nodes of a file of the guidelines, of the appendix of the tools or of the technical appendix. The outline places the file's other top-level nodes under the first one, after the nodes that the first one contains. */
function fileBranch(nodes: SpecNode[], out: string[]): void {
  branch(nodes.slice(0, 1), 1, out);
  branch(nodes.slice(1), 2, out);
}

/**
 * The outline of the map (s-rpv4fkdqqguptqd): the guidelines, the appendix of the tools, the base specification and the technical
 * appendix. In the base specification, the contracts come first; where the Domains extension is chosen, the domains follow row by row
 * in the order of the diagram of the domains, with each domain's other top-level nodes placed under its header.
 */
export function outline(spec: Specification, wordings: Wordings, chosen: Set<string>): string {
  const out = ["# Specification"];
  const shown = viewedFiles(spec, chosen);
  const byPath = (a: { path: string }, b: { path: string }) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  const at = (path: string) => shown.filter((f) => f.path === path);
  out.push(item(0, "Guidelines"));
  // The extensions are ordered by name. The order of the paths can differ from it, because in a path `.json` follows the name.
  const extensions = shown.flatMap((f) => (f.path.startsWith("specs/_guidelines/extensions/") ? [{ path: f.path.replace(/\.json$/, ""), file: f }] : [])).sort(byPath);
  for (const f of [...at("specs/_guidelines/spec.json"), ...extensions.map((e) => e.file), ...at(PROJECT)]) fileBranch(f.data.nodes, out);
  out.push(item(0, "Appendix of the tools"));
  for (const f of at("specs/_guidelines/tools.json")) fileBranch(f.data.nodes, out);
  out.push(item(0, "Base specification"));
  const base = shown.filter((f) => !["_guidelines", "tech", "_archive"].includes(partOf(f.path).part));
  for (const f of base.filter((f) => partOf(f.path).part === "contracts")) branch(f.data.nodes, 1, out);
  const others = base.filter((f) => partOf(f.path).part !== "contracts").sort(byPath);
  if (chosen.has("domains")) {
    for (const row of domainDiagram(spec, levelsOf(spec, wordings)).rows) {
      for (const d of row.domains) {
        const nodes = others.filter((f) => partOf(f.path).part === d).flatMap((f) => f.data.nodes);
        const header = nodes.find((n) => n.kind === "header");
        if (!header) {
          branch(nodes, 1, out);
          continue;
        }
        out.push(nodeItem(1, header));
        branch([...(header.children ?? []), ...nodes.filter((n) => n !== header)], 2, out);
      }
    }
  } else {
    for (const f of others) branch(f.data.nodes, 1, out);
  }
  out.push(item(0, "Technical appendix"));
  for (const f of shown.filter((f) => partOf(f.path).part === "tech")) fileBranch(f.data.nodes, out);
  return out.join("\n") + "\n";
}

/**
 * Writes the map: one web page that draws it with markmap from the outline it carries, holding markmap and every
 * library it needs, so that it loads nothing from the network.
 */
export function render(root: string): string {
  const chosen = requireViews(root, "sheriff map");
  const spec = loadSpecification(root);
  // Every `<` written as its escape, so that no title ends the script it stands in.
  const carried = JSON.stringify(outline(spec, approvedWordings(root, spec), chosen)).replace(/</g, "\\u003c");
  const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>The map of the specification</title>
<style>html, body { margin: 0; height: 100%; } svg.markmap { display: block; width: 100%; height: 100%; }
.node { padding: 0 4px; border: 1.5px solid currentColor; border-radius: 3px; } .node.draft { border-style: dotted; }</style>
</head>
<body>
<svg class="markmap"></svg>
<script>const OUTLINE = ${carried};</script>
${LIBRARIES.map((each) => `<script>\n${library(each)}</script>`).join("\n")}
<script>\n${DRAW}\n</script>
</body>
</html>
`;
  const path = join("specs", "_map", "index.html");
  regenerated(root, join("specs", "_map"));
  writeFileSync(join(root, path), page);
  return path.replace(/\\/g, "/");
}

/** The settings of the project that `sheriff guide` prints or follows. */
export interface GuideSettings {
  approved: boolean;
  strict: boolean;
  extensions: Set<string>;
}

/** The figures computed from the model of the specification, the specification's approval status and its strict flag. */
export function standing(spec: Specification, settings: GuideSettings): string {
  const counts = new Map<string, { nodes: number; approved: number }>();
  for (const { node, file } of spec.nodes.values()) {
    const { part } = partOf(file.path);
    const c = counts.get(part) ?? { nodes: 0, approved: 0 };
    c.nodes++;
    if (node.status === "approved") c.approved++;
    counts.set(part, c);
  }
  const figures = [...counts].sort(([a], [b]) => a.localeCompare(b)).map(([part, c]) => `- ${part}: ${c.nodes} nodes, ${c.approved} approved`);
  figures.push(`\nThe specification is ${settings.approved ? "approved" : "a draft"}.`);
  figures.push(`The specification's strict flag is ${settings.strict ? "on" : "off"}.`);
  return `# Where the specification stands\n\nCounted off the model as this was printed.\n\n${figures.join("\n")}`;
}

const extensionOf = (path: string) => path.match(/^specs\/_guidelines\/extensions\/(.+)\.json$/)?.[1];
/** The files of the guidelines, in the order of their paths. The appendix of the tools is kept beside them. */
const guidelineFiles = (spec: Specification) =>
  spec.files.filter((f) => partOf(f.path).part === "_guidelines").sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

/** The files of the guidelines that the project follows: the SpecSheriff guidelines, each chosen extension and the project's own guidelines. */
export function followedFiles(spec: Specification, settings: GuideSettings): Specification["files"] {
  const files = guidelineFiles(spec);
  const chosen = files.filter((f) => extensionOf(f.path) && settings.extensions.has(extensionOf(f.path)!));
  const own = files.filter((f) => f.path !== BASE_FILE && f.path !== APPENDIX_FILE && !extensionOf(f.path));
  return [...files.filter((f) => f.path === BASE_FILE), ...chosen, ...own];
}

/** The given nodes and all the nodes under them, in the order in which the computation of locations visits them. */
export const inOrder = (nodes: SpecNode[]): SpecNode[] => nodes.flatMap((n) => [n, ...inOrder([...(n.children ?? []), ...cellNodes(n).map((c) => c.node)])]);

/** The nodes of the appendix of the tools. */
export const appendixNodes = (spec: Specification): SpecNode[] => inOrder(spec.files.filter((f) => f.path === APPENDIX_FILE).flatMap((f) => f.data.nodes));

/**
 * What `sheriff guide` prints without an argument (s-jk8v3srrved7ram), in this order:
 * - the figures computed from the model of the specification, the specification's approval status and its strict flag;
 * - the guidelines that the project follows, each node without its links, its approval and its metadata;
 * - the name and the purpose of each extension that the plugin delivers and the project has not chosen;
 * - the list of the nodes of the appendix of the tools.
 */
export function guide(spec: Specification, settings: GuideSettings): string {
  const followed = followedFiles(spec, settings);
  const out = [standing(spec, settings), ...followed.flatMap((f) => f.data.nodes.map((n) => nodeMarkdown(spec, n, 1, WITHOUT_LINKS)))];

  const others = guidelineFiles(spec).filter((f) => extensionOf(f.path) && !followed.includes(f)).map((f) => `- \`${extensionOf(f.path)}\`: ${f.data.nodes[0]?.text ?? ""}`);
  if (others.length) out.push(`# The other extensions of the guidelines\n\nThe project has not chosen these extensions.\n\n${others.join("\n")}`);

  const listed = appendixNodes(spec).map((n) => `- ${n.location}${n.title ? ` ${n.title}` : ""} (${n.sid})`);
  if (listed.length) out.push(`# The appendix of the tools, which is not part of the guidelines\n\n\`sheriff show <sid>\` prints each node of this list with every value that the node's file holds for it.\n\n${listed.join("\n")}`);
  return out.join("\n\n") + "\n";
}

/** The files that contain the base of the SpecSheriff guidelines and the appendix of the tools. The rule that says where the files are kept lists both (s-zefk589ykh37b8u). */
const BASE_FILE = "specs/_guidelines/spec.json";
const APPENDIX_FILE = "specs/_guidelines/tools.json";
