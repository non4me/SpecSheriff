import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);
import {
  approvedWordings
} from "./chunk-ECNMQE6Y.js";
import {
  PROJECT,
  domainDiagram,
  isContainer,
  isDomain,
  levelsOf,
  partOf,
  statusNow,
  versionRefusals
} from "./chunk-3E2WAFZD.js";
import {
  cellNodes,
  loadConfig,
  loadSpecification,
  ownerSettings,
  strictDefault
} from "./chunk-GUQWNYGV.js";

// dist/show.js
var WRITTEN = /* @__PURE__ */ new Set(["location", "sid", "kind", "title", "status", "text", "reason", "refs", "children"]);
function link(spec, r) {
  const at = r.to ?? r.from;
  const other = spec.nodes.get(at)?.node;
  return `- ${r.type}${r.ratio ? ` ${r.ratio}` : ""} ${r.to ? "\u2192" : "\u2190"} ${other ? `${other.sid} ${other.location}${other.title ? ` ${other.title}` : ""}` : `${at} (no node)`}`;
}
function listTable(value) {
  const { members = [], ...rest } = value ?? {};
  const isObject = (m) => Boolean(m) && typeof m === "object" && !Array.isArray(m);
  if (!members.some(isObject))
    return null;
  const columns = [rest.property ?? ""];
  for (const m of members)
    if (isObject(m)) {
      for (const k of Object.keys(m))
        if (!columns.includes(k))
          columns.push(k);
    }
  const cell = (v) => v === void 0 ? "" : (typeof v === "object" ? JSON.stringify(v) : String(v)).replaceAll("|", "\\|");
  const rows = members.map((m) => isObject(m) ? columns.map((c) => cell(m[c])) : [cell(m), ...columns.slice(1).map(() => "")]);
  const line = (cells) => `| ${cells.join(" | ")} |`;
  return [`**list:**`, "", "```json", JSON.stringify(rest, null, 2), "```", "", line(columns), `|${columns.map(() => "---").join("|")}|`, ...rows.map(line)].join("\n");
}
var inCell = (text) => text.replaceAll("\r\n", "\n").replaceAll("\n", "<br>");
function cellPlace(spec, sid) {
  const at = spec.nodes.get(sid);
  if (!at?.cell)
    return null;
  const headings = new Map((at.parent?.columns ?? []).map((c) => [c.key, c.heading]));
  return [
    `- column: ${at.cell.column}`,
    ...at.cell.group ? [`- group: ${at.cell.group}`] : [],
    ...Object.entries(at.cell.row).map(([key, text]) => `- ${headings.get(key) ?? key}: ${inCell(text)}`)
  ].join("\n");
}
function tableMarkdown(n) {
  const columns = n.columns ?? [];
  const escaped = (text) => inCell(text).replaceAll("|", "\\|");
  const line = (cells) => `| ${cells.join(" | ")} |`;
  return (n.groups ?? []).map((group) => {
    const rows = group.rows.map(({ cells }) => line(columns.map((c) => {
      const cell = cells[c.key];
      return escaped(cell?.node ? `${cell.node.location} ${cell.node.text ?? ""}`.trim() : cell?.text ?? "");
    })));
    const table = [line(columns.map((c) => escaped(c.heading))), `|${columns.map(() => "---").join("|")}|`, ...rows].join("\n");
    return group.heading ? `**${group.heading}**

${table}` : table;
  }).join("\n\n");
}
function nodeMarkdown(spec, n, depth, { metadata = true, children = true, incoming = true } = {}) {
  const place = cellPlace(spec, n.sid);
  const parts = [`${"#".repeat(Math.min(depth, 6))} ${n.location}${place ? "" : ` ${n.title}`}`, `\`${n.sid}\` \xB7 ${n.kind} \xB7 ${n.status}`];
  if (place)
    parts.push(place);
  if (n.text)
    parts.push(n.text);
  if (n.reason)
    parts.push(`*Why:* ${n.reason}`);
  for (const [key, value] of Object.entries(n)) {
    if (WRITTEN.has(key) || key === "meta" && !metadata)
      continue;
    if (n.kind === "TableRule" && key === "columns")
      continue;
    if (n.kind === "TableRule" && key === "groups")
      parts.push(tableMarkdown(n));
    else if (key === "list" && listTable(value))
      parts.push(listTable(value));
    else
      parts.push(typeof value === "string" ? `**${key}:** ${value}` : `**${key}:**

\`\`\`json
${JSON.stringify(value, null, 2)}
\`\`\``);
  }
  const refs = incoming ? n.refs : n.refs.filter((r) => r.to);
  if (refs.length)
    parts.push(["**Links:**", "", ...refs.map((r) => link(spec, r))].join("\n"));
  const own = parts.join("\n\n");
  const below = [...n.children ?? [], ...n.kind === "TableRule" ? cellNodes(n).map((c) => c.node) : []];
  return children ? [own, ...below.map((c) => nodeMarkdown(spec, c, depth + 1, { metadata, incoming }))].join("\n\n") : own;
}
function todos(spec) {
  const byPath = (a, b) => a.file.path < b.file.path ? -1 : a.file.path > b.file.path ? 1 : 0;
  const items = [...spec.nodes.values()].sort(byPath).flatMap(({ node }) => (node.meta?.todos ?? []).map((item2) => ({ node, item: item2 })));
  const newestFirst = items.sort((a, b) => a.item.date > b.item.date ? -1 : a.item.date < b.item.date ? 1 : 0);
  return newestFirst.map(({ node, item: item2 }) => `${item2.date} \xB7 ${item2.by}
${item2.text}
${node.sid} \xB7 ${node.location}${node.title ? ` \xB7 ${node.title}` : ""}
`).join("\n");
}
function show(spec, key) {
  const at = spec.nodes.get(key) ?? [...spec.nodes.values()].find((n) => n.node.location === key);
  if (!at)
    throw new Error(`${key}: no node holds this sid or location`);
  return nodeMarkdown(spec, at.node, 1, { children: false }) + "\n";
}

// dist/generated.js
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
var EXPORT = "md-version";
var LIBRARIES = ["d3.js", "markmap-view.js"].map((name) => new URL(`../map/${name}`, import.meta.url));
var DRAW = String.raw`const text = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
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
function regenerated(root, dir) {
  mkdirSync(join(root, dir), { recursive: true });
  for (const entry of readdirSync(join(root, dir)))
    rmSync(join(root, dir, entry), { recursive: true, force: true });
  writeFileSync(join(root, dir, ".gitignore"), "*\n");
}
function requireViews(root, command) {
  const chosen = ownerSettings(loadConfig(root), strictDefault(root)).extensions;
  if (!chosen.has("views"))
    throw new Error(`${command} runs only where the project has chosen the Views extension of the guidelines, which an owner chooses with sheriff settings extension views on`);
  return chosen;
}
function viewedFiles(spec, chosen) {
  const extension = (path) => path.match(/^specs\/_guidelines\/extensions\/(.+)\.json$/)?.[1];
  return spec.files.filter((f) => !(f.taken && extension(f.path) && !chosen.has(extension(f.path))));
}
function exportMarkdown(root) {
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
var item = (depth, title) => `${"  ".repeat(depth)}- ${title.replace(/[\\`*_[\]<>#]/g, "\\$&")}`;
var nodeItem = (depth, n) => {
  const title = (n.title || n.location).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  return `${"  ".repeat(depth)}- <span class="${statusNow(n.status)}">${title}</span>`;
};
function branch(nodes, depth, out) {
  for (const n of nodes) {
    out.push(nodeItem(depth, n));
    branch(n.children ?? [], depth + 1, out);
    if (n.kind === "TableRule")
      branch(cellNodes(n).map((c) => c.node), depth + 1, out);
  }
}
function outline(spec, wordings, chosen) {
  const out = ["# Specification"];
  const shown = viewedFiles(spec, chosen);
  const byPath = (a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
  const at = (path) => shown.filter((f) => f.path === path);
  out.push(item(0, "Guidelines"));
  const extensions = shown.filter((f) => f.path.startsWith("specs/_guidelines/extensions/")).sort(byPath);
  for (const f of [...at("specs/_guidelines/spec.json"), ...extensions, ...at(PROJECT)])
    branch(f.data.nodes, 1, out);
  out.push(item(0, "Appendix of the tools"));
  for (const f of at("specs/_guidelines/tools.json"))
    branch(f.data.nodes, 1, out);
  out.push(item(0, "Base specification"));
  const base = shown.filter((f) => !["_guidelines", "tech", "_archive"].includes(partOf(f.path).part));
  for (const f of base.filter((f2) => partOf(f2.path).part === "contracts"))
    branch(f.data.nodes, 1, out);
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
        branch([...header.children ?? [], ...nodes.filter((n) => n !== header)], 2, out);
      }
    }
  } else {
    for (const f of others)
      branch(f.data.nodes, 1, out);
  }
  out.push(item(0, "Technical appendix"));
  for (const f of shown.filter((f2) => partOf(f2.path).part === "tech"))
    branch(f.data.nodes, 1, out);
  return out.join("\n") + "\n";
}
function render(root) {
  const chosen = requireViews(root, "sheriff map");
  const spec = loadSpecification(root);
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
${LIBRARIES.map((library) => `<script>
${readFileSync(library, "utf8")}</script>`).join("\n")}
<script>
${DRAW}
</script>
</body>
</html>
`;
  const path = join("specs", "_map", "index.html");
  regenerated(root, join("specs", "_map"));
  writeFileSync(join(root, path), page);
  return path.replace(/\\/g, "/");
}
function guide(spec, settings) {
  const counts = /* @__PURE__ */ new Map();
  for (const { node, file } of spec.nodes.values()) {
    const { part } = partOf(file.path);
    const c = counts.get(part) ?? { nodes: 0, approved: 0 };
    c.nodes++;
    if (node.status === "approved")
      c.approved++;
    counts.set(part, c);
  }
  const figures = [...counts].sort(([a], [b]) => a.localeCompare(b)).map(([part, c]) => `- ${part}: ${c.nodes} nodes, ${c.approved} approved`);
  figures.push(`
The specification is ${settings.approved ? "approved" : "a draft"}.`);
  figures.push(`The specification's strict flag is ${settings.strict ? "on" : "off"}.`);
  const out = [`# Where the specification stands

Counted off the model as this was printed.

${figures.join("\n")}`];
  const extensionOf = (path) => path.match(/^specs\/_guidelines\/extensions\/(.+)\.json$/)?.[1];
  const byPath = (a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
  const files = spec.files.filter((f) => partOf(f.path).part === "_guidelines");
  const extensions = files.filter((f) => extensionOf(f.path)).sort(byPath);
  const chosen = extensions.filter((f) => settings.extensions.has(extensionOf(f.path)));
  const own = files.filter((f) => f.path !== BASE_FILE && f.path !== APPENDIX_FILE && !extensionOf(f.path));
  const followed = [...files.filter((f) => f.path === BASE_FILE), ...chosen, ...own];
  out.push(...followed.flatMap((f) => f.data.nodes.map((n) => nodeMarkdown(spec, n, 1, { metadata: false, incoming: false }))));
  const others = extensions.filter((f) => !chosen.includes(f)).map((f) => `- \`${extensionOf(f.path)}\`: ${f.data.nodes[0]?.text ?? ""}`);
  if (others.length)
    out.push(`# The other extensions of the guidelines

The plugin delivers these extensions, and the project has not chosen them.

${others.join("\n")}`);
  const inOrder = (nodes) => nodes.flatMap((n) => [n, ...inOrder([...n.children ?? [], ...cellNodes(n).map((c) => c.node)])]);
  const listed = files.filter((f) => f.path === APPENDIX_FILE).flatMap((f) => inOrder(f.data.nodes)).map((n) => `- ${n.location}${n.title ? ` ${n.title}` : ""} (${n.sid})`);
  if (listed.length)
    out.push(`# The appendix of the tools, which is not part of the guidelines

\`sheriff show <sid>\` prints each node of this list with every value that the node's file holds for it.

${listed.join("\n")}`);
  return out.join("\n\n") + "\n";
}
var BASE_FILE = "specs/_guidelines/spec.json";
var APPENDIX_FILE = "specs/_guidelines/tools.json";

// dist/view.js
var boxOf = (file) => {
  const { part } = partOf(file.path);
  if (part === "_guidelines")
    return file.path === "specs/_guidelines/tools.json" ? "tools" : file.data.section;
  return part;
};
function rank(file, domainOrder) {
  const { part } = partOf(file.path);
  if (file.path === "specs/_guidelines/spec.json")
    return [0, 0, file.path];
  if (file.path.startsWith("specs/_guidelines/extensions/"))
    return [0, 1, file.path];
  if (file.path === "specs/_guidelines/tools.json")
    return [1, 0, file.path];
  if (part === "_guidelines")
    return [0, 2, file.path];
  if (part === "contracts")
    return [2, 0, file.path];
  if (part === "tech")
    return [4, 0, file.path];
  const at = domainOrder.indexOf(part);
  return [3, at < 0 ? domainOrder.length : at, file.path];
}
function viewModel(root) {
  const chosen = ownerSettings(loadConfig(root), strictDefault(root)).extensions;
  const views = chosen.has("views");
  const domains = chosen.has("domains");
  if (!views && !domains) {
    throw new Error("sheriff view runs only where the project has chosen the Views or the Domains extension of the guidelines, which an owner chooses with sheriff settings extension views on or sheriff settings extension domains on");
  }
  const versions = versionRefusals(root);
  if (versions.length)
    throw new Error(versions.map((m) => `${m.where}: ${m.message}`).join("\n"));
  const spec = loadSpecification(root);
  const diagram = domains ? domainDiagram(spec, levelsOf(spec, approvedWordings(root, spec))) : null;
  const model = { built: (/* @__PURE__ */ new Date()).toISOString(), views, domains, parts: [], diagram, nodes: {}, links: [] };
  if (!views)
    return model;
  const domainOrder = diagram?.rows.flatMap((r) => r.domains) ?? [];
  const files = [...viewedFiles(spec, chosen)].sort((a, b) => {
    const [x, y] = [rank(a, domainOrder), rank(b, domainOrder)];
    return x[0] - y[0] || x[1] - y[1] || (x[2] < y[2] ? -1 : x[2] > y[2] ? 1 : 0);
  });
  const parts = /* @__PURE__ */ new Map();
  for (const file of files) {
    const name = boxOf(file);
    const part = parts.get(name) ?? { name, files: [], roots: [], approved: 0, all: 0, domain: domains && isDomain(partOf(file.path).part) };
    parts.set(name, part);
    part.files.push(file.path);
    part.roots.push(...file.data.nodes.map((n) => n.sid));
    const walk = (n, parent) => {
      const below = [...n.children ?? [], ...n.kind === "TableRule" ? cellNodes(n).map((c) => c.node) : []];
      const status = statusNow(n.status);
      if (!isContainer(n.kind)) {
        part.all += 1;
        if (status === "approved")
          part.approved += 1;
      }
      const meta = n.meta;
      model.nodes[n.sid] = {
        sid: n.sid,
        location: n.location,
        kind: n.kind,
        title: n.title ?? "",
        status,
        part: name,
        parent,
        children: below.map((c) => c.sid),
        marks: { decisions: meta?.decisions?.length ?? 0, comments: meta?.comments?.length ?? 0, todos: meta?.todos?.length ?? 0 },
        markdown: nodeMarkdown(spec, n, 1, { children: false })
      };
      for (const r of n.refs ?? [])
        if (r.to)
          model.links.push({ from: n.sid, to: r.to, type: r.type });
      for (const c of below)
        walk(c, n.sid);
    };
    for (const n of file.data.nodes)
      walk(n, null);
  }
  model.parts = [...parts.values()];
  return model;
}

// dist/viewer-life.js
import { spawn, spawnSync } from "node:child_process";
import { closeSync, existsSync, mkdirSync as mkdirSync2, openSync, readdirSync as readdirSync2, readFileSync as readFileSync2, rmSync as rmSync2, writeFileSync as writeFileSync2, writeSync } from "node:fs";
import { createServer } from "node:net";
import { basename, dirname as dirname2, join as join2, resolve } from "node:path";
import { fileURLToPath } from "node:url";
var HERE = dirname2(fileURLToPath(import.meta.url));
var DEFAULT_PORT = 5278;
var LAST_PORT = 5297;
function processTable() {
  const table = /* @__PURE__ */ new Map();
  if (process.platform === "win32") {
    const script = "Get-CimInstance Win32_Process | ForEach-Object { $s = if ($_.CreationDate) { $_.CreationDate.ToUniversalTime().ToString('o') } else { '' }; \"$($_.ProcessId)`t$($_.ParentProcessId)`t$s`t$($_.Name)`t$($_.CommandLine)\" }";
    const out2 = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8", windowsHide: true, maxBuffer: 1 << 26 });
    for (const line of (out2.stdout ?? "").split(/\r?\n/)) {
      const [pid, ppid, started, name, ...command] = line.split("	");
      if (pid && /^\d+$/.test(pid))
        table.set(Number(pid), { pid: Number(pid), ppid: Number(ppid), started: started ?? "", name: name ?? "", command: command.join("	") });
    }
    return table;
  }
  const out = spawnSync("ps", ["-A", "-o", "pid=,ppid=,lstart=,args="], { encoding: "utf8", env: { ...process.env, LC_ALL: "C" }, maxBuffer: 1 << 26 });
  for (const line of (out.stdout ?? "").split("\n")) {
    const hit = /^\s*(\d+)\s+(\d+)\s+(\S+\s+\S+\s+\d+\s+[\d:]+\s+\d+)\s+(.*)$/.exec(line);
    if (!hit)
      continue;
    const command = hit[4];
    table.set(Number(hit[1]), { pid: Number(hit[1]), ppid: Number(hit[2]), started: hit[3], name: basename(command.split(/\s+/)[0] ?? "").replace(/^-/, ""), command });
  }
  return table.has(process.pid) ? table : procTable();
}
function procTable() {
  const table = /* @__PURE__ */ new Map();
  let entries = [];
  try {
    entries = readdirSync2("/proc").filter((name) => /^\d+$/.test(name));
  } catch {
    return table;
  }
  for (const entry of entries) {
    try {
      const stat = readFileSync2(`/proc/${entry}/stat`, "utf8");
      const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
      const args = readFileSync2(`/proc/${entry}/cmdline`, "utf8").split("\0").filter(Boolean);
      const command = args.join(" ") || stat.slice(stat.indexOf("(") + 1, stat.lastIndexOf(")"));
      table.set(Number(entry), { pid: Number(entry), ppid: Number(fields[1]), started: `ticks ${fields[19]}`, name: basename(args[0] ?? command).replace(/^-/, ""), command });
    } catch {
    }
  }
  return table;
}
var HARNESS = /^(claude|codex)(\.exe)?$/i;
var SHELL = /^-?(bash|sh|zsh|fish|dash|ksh|mksh|tcsh|csh|pwsh|powershell|cmd|nu)(\.exe)?$/i;
var isHarness = (p) => HARNESS.test(p.name) || /@anthropic-ai[\\/]claude-code|@openai[\\/]codex/.test(p.command);
function requester(table, from = process.pid) {
  const chain = [];
  const seen = /* @__PURE__ */ new Set([from]);
  for (let pid = table.get(from)?.ppid; pid && table.has(pid) && !seen.has(pid); pid = table.get(pid).ppid) {
    seen.add(pid);
    chain.push(table.get(pid));
  }
  return chain.find(isHarness) ?? chain.filter((p) => SHELL.test(p.name)).at(-1) ?? chain[0] ?? null;
}
var running = (table, pid, started) => table.get(pid)?.started === started;
function recordsDir(root) {
  const git = spawnSync("git", ["rev-parse", "--absolute-git-dir"], { cwd: root, encoding: "utf8", windowsHide: true });
  if (git.status !== 0)
    throw new Error(`${resolve(root)} is not a git repository, so sheriff view has nowhere to record the processes it runs for`);
  return join2(git.stdout.trim(), "specsheriff", "viewer");
}
function release() {
  try {
    return String(JSON.parse(readFileSync2(join2(HERE, "..", "package.json"), "utf8")).version ?? "0.0.0");
  } catch {
    return "0.0.0";
  }
}
function compareReleases(a, b) {
  const parts = (v) => v.split("-")[0].split(".").map((n) => Number.parseInt(n, 10) || 0);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++)
    if ((x[i] ?? 0) !== (y[i] ?? 0))
      return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
}
function record(dir, p, cli, session) {
  try {
    mkdirSync2(dir, { recursive: true });
    const earlier = records(dir).find((r) => r.pid === p.pid && r.started === p.started);
    const sessions = [.../* @__PURE__ */ new Set([...earlier?.sessions ?? [], ...session ? [session] : []])];
    const recorded = { pid: p.pid, started: p.started, release: release(), cli, ...sessions.length ? { sessions } : {} };
    writeFileSync2(join2(dir, String(p.pid)), JSON.stringify(recorded) + "\n");
  } catch {
    throw new Error(`sheriff view cannot write to ${dir}`);
  }
}
function records(dir) {
  if (!existsSync(dir))
    return [];
  const found = [];
  for (const name of readdirSync2(dir)) {
    if (!/^\d+$/.test(name))
      continue;
    try {
      found.push(JSON.parse(readFileSync2(join2(dir, name), "utf8")));
    } catch {
    }
  }
  return found;
}
var serverPath = (dir) => join2(dir, "server");
function readServer(dir) {
  try {
    return JSON.parse(readFileSync2(serverPath(dir), "utf8"));
  } catch {
    return null;
  }
}
function free(port) {
  return new Promise((done) => {
    const probe = createServer();
    probe.once("error", () => done(false));
    probe.listen(port, "127.0.0.1", () => probe.close(() => done(true)));
  });
}
var NOTICE = 'To start the viewer whenever a session starts, set "viewerAutostart": true in sheriff.config.json.';
var STARTUP = 12e4;
async function startViewer(rootGiven, cli, opts = {}) {
  const root = resolve(rootGiven);
  const dir = recordsDir(root);
  let table = processTable();
  const own = table.get(process.pid);
  const asking = requester(table, opts.from ?? process.pid) ?? { pid: process.ppid, started: table.get(process.ppid)?.started ?? "" };
  record(dir, asking, cli);
  const deadline = Date.now() + (opts.startup ?? STARTUP);
  for (; ; ) {
    const server = readServer(dir);
    if (server && server.port && running(table, server.pid, server.started))
      return `http://127.0.0.1:${server.port}/`;
    if (!server || !running(table, server.pid, server.started)) {
      if (server)
        rmSync2(serverPath(dir), { force: true });
      let fd;
      try {
        fd = openSync(serverPath(dir), "wx");
      } catch {
        fd = -1;
      }
      if (fd >= 0) {
        writeSync(fd, JSON.stringify({ port: 0, pid: process.pid, started: own?.started ?? "" }) + "\n");
        closeSync(fd);
        return await launch(root, dir, cli, opts);
      }
    }
    if (Date.now() > deadline)
      throw new Error("another sheriff view is starting the viewer of this project, and it has not started within 2 minutes");
    await new Promise((done) => setTimeout(done, 200));
    table = processTable();
  }
}
async function launch(root, dir, cli, opts) {
  let port = 0;
  try {
    if (opts.port !== void 0) {
      if (!await free(opts.port))
        throw new Error(`port ${opts.port} is already in use`);
      port = opts.port;
    } else {
      const first = opts.first ?? DEFAULT_PORT;
      const last = opts.last ?? LAST_PORT;
      for (let p = first; p <= last && !port; p++)
        if (await free(p))
          port = p;
      if (!port)
        throw new Error(`no port from ${first} to ${last} is free`);
    }
  } catch (refusal) {
    rmSync2(serverPath(dir), { force: true });
    throw refusal;
  }
  const pid = spawnServing(root, cli, port);
  const written = () => {
    const server = readServer(dir);
    return server !== null && server.port === port && server.pid !== process.pid;
  };
  const deadline = Date.now() + (opts.startup ?? STARTUP);
  while (Date.now() < deadline) {
    const alive = pid > 0 && runs(pid);
    if (written())
      return `http://127.0.0.1:${port}/`;
    if (!alive) {
      rmSync2(serverPath(dir), { force: true });
      throw new Error(`the viewer process ended without serving on port ${port}`);
    }
    await new Promise((done) => setTimeout(done, 100));
  }
  try {
    if (pid > 0)
      process.kill(pid);
  } catch {
  }
  rmSync2(serverPath(dir), { force: true });
  throw new Error(`the viewer did not start on port ${port} within 2 minutes`);
}
function runs(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (failure) {
    return failure.code === "EPERM";
  }
}
function spawnServing(root, cli, port) {
  const child = spawn(process.execPath, [cli, "view"], {
    cwd: root,
    detached: true,
    stdio: "ignore",
    windowsHide: true,
    env: { ...process.env, SPECSHERIFF_VIEW_SERVE: String(port) }
  });
  child.unref();
  return child.pid ?? 0;
}

export {
  cellPlace,
  todos,
  show,
  exportMarkdown,
  render,
  guide,
  viewModel,
  DEFAULT_PORT,
  LAST_PORT,
  processTable,
  requester,
  running,
  recordsDir,
  release,
  compareReleases,
  record,
  records,
  serverPath,
  readServer,
  NOTICE,
  startViewer,
  spawnServing
};
