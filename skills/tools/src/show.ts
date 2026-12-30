import { cellNodes, type SpecNode, type Specification, type TableColumn, type TableGroup } from "./spec-files.ts";

type Ref = SpecNode["refs"][number];

/** The values a node's heading, its first lines, its links and the nodes under it already write. */
const WRITTEN = new Set(["location", "sid", "kind", "title", "status", "text", "reason", "refs", "children"]);

/**
 * A link with its type, its direction, its ratio where it holds one, and the node at the other end. That node is named by
 * its sid, location and title. A node in a cell of a TableRule has no title, so it is named by its sid and location alone.
 */
function link(spec: Specification, r: Ref): string {
  const at = (r.to ?? r.from)!;
  const other = spec.nodes.get(at)?.node;
  return `- ${r.type}${r.ratio ? ` ${r.ratio}` : ""} ${r.to ? "→" : "←"} ${other ? `${other.sid} ${other.location}${other.title ? ` ${other.title}` : ""}` : `${at} (no node)`}`;
}

/**
 * A list with at least one member that is an object. Its members are written as a table, and its other values as JSON. The table has a
 * column for each property that a member holds, starting with the property that the list names, and a row for each member. A
 * member that is not an object is written in the first column alone. In a cell, a list or an object is written as JSON on one
 * line, a line break as `<br>`, and a `|` is escaped (s-k4nqjr96ux7a5m7).
 */
function listTable(value: unknown): string | null {
  const { members = [], ...rest } = (value ?? {}) as { members?: unknown[]; property?: string };
  const isObject = (m: unknown): m is Record<string, unknown> => Boolean(m) && typeof m === "object" && !Array.isArray(m);
  if (!members.some(isObject)) return null;
  const columns = [rest.property ?? ""];
  for (const m of members) if (isObject(m)) for (const k of Object.keys(m)) if (!columns.includes(k)) columns.push(k);
  const cell = (v: unknown) => (v === undefined ? "" : inCell(typeof v === "object" ? JSON.stringify(v) : String(v)).replaceAll("|", "\\|"));
  const rows = members.map((m) => (isObject(m) ? columns.map((c) => cell(m[c])) : [cell(m), ...columns.slice(1).map(() => "")]));
  const line = (cells: string[]) => `| ${cells.join(" | ")} |`;
  return [`**list:**`, "", "```json", JSON.stringify(rest, null, 2), "```", "", line(columns), `|${columns.map(() => "---").join("|")}|`, ...rows.map(line)].join("\n");
}

/** The text of a cell, with each line break written as `<br>` (s-k4nqjr96ux7a5m7). */
const inCell = (text: string) => text.replaceAll("\r\n", "\n").replaceAll("\n", "<br>");

/** The place of a node in a cell: the heading of its column, the heading of its group, and the text cells of its row, each under its column's heading. */
export function cellPlace(spec: Specification, sid: string): string | null {
  const at = spec.nodes.get(sid);
  if (!at?.cell) return null;
  const headings = new Map(((at.parent?.columns as TableColumn[] | undefined) ?? []).map((c) => [c.key, c.heading]));
  return [
    `- column: ${at.cell.column}`,
    ...(at.cell.group ? [`- group: ${at.cell.group}`] : []),
    ...Object.entries(at.cell.row).map(([key, text]) => `- ${headings.get(key) ?? key}: ${inCell(text)}`),
  ].join("\n");
}

/** The columns and groups of a TableRule as a table for each group, under the group's heading where it has one; a node's cell holds its location and its text. */
function tableMarkdown(n: SpecNode): string {
  const columns = (n.columns as TableColumn[] | undefined) ?? [];
  const escaped = (text: string) => inCell(text).replaceAll("|", "\\|");
  const line = (cells: string[]) => `| ${cells.join(" | ")} |`;
  return ((n.groups as TableGroup[] | undefined) ?? []).map((group) => {
    const rows = group.rows.map(({ cells }) => line(columns.map((c) => {
      const cell = cells[c.key];
      return escaped(cell?.node ? `${cell.node.location} ${cell.node.text ?? ""}`.trim() : (cell?.text ?? ""));
    })));
    const table = [line(columns.map((c) => escaped(c.heading))), `|${columns.map(() => "---").join("|")}|`, ...rows].join("\n");
    return group.heading ? `**${group.heading}**\n\n${table}` : table;
  }).join("\n\n");
}

/** Which parts of a node are written: all of them, except those that a property below leaves out (s-k4nqjr96ux7a5m7). */
export interface Written {
  metadata?: boolean;
  approval?: boolean;
  /** The nodes under the node. */
  children?: boolean;
  links?: "all" | "outgoing" | "none";
}

/** A node as `sheriff guide` writes it. */
export const WITHOUT_LINKS: Written = { metadata: false, approval: false, links: "none" };
/** A linked node as `sheriff show` writes it after a node. */
export const LINKED: Written = { metadata: false, approval: false, links: "outgoing" };

/**
 * A node in Markdown, with every value that the node's file holds for it, except what `written` leaves out. Each non-text value
 * is written as JSON under its key. The nodes under the node follow it, each with a heading one level deeper than that of its parent.
 * A node in a cell of a TableRule has no title, so its heading consists of its location alone.
 */
export function nodeMarkdown(spec: Specification, n: SpecNode, depth: number, written: Written = {}): string {
  const { metadata = true, approval = true, children = true, links = "all" } = written;
  const place = cellPlace(spec, n.sid);
  const parts = [`${"#".repeat(Math.min(depth, 6))} ${n.location}${place ? "" : ` ${n.title}`}`, `\`${n.sid}\` · ${n.kind} · ${n.status}`];
  if (place) parts.push(place);
  if (n.text) parts.push(n.text);
  if (n.reason) parts.push(`*Why:* ${n.reason}`);
  for (const [key, value] of Object.entries(n)) {
    if (WRITTEN.has(key) || (key === "meta" && !metadata) || (key === "approval" && !approval)) continue;
    if (n.kind === "TableRule" && key === "columns") continue;
    if (n.kind === "TableRule" && key === "groups") parts.push(tableMarkdown(n));
    else if (key === "list" && listTable(value)) parts.push(listTable(value)!);
    else parts.push(typeof value === "string" ? `**${key}:** ${value}` : `**${key}:**\n\n\`\`\`json\n${JSON.stringify(value, null, 2)}\n\`\`\``);
  }
  const refs = n.refs.filter((r) => links === "all" || (links === "outgoing" && r.to));
  if (refs.length) parts.push(["**Links:**", "", ...refs.map((r) => link(spec, r))].join("\n"));
  const own = parts.join("\n\n");
  // The nodes in the cells of a TableRule follow its children, in the order in which their locations are computed.
  const below = [...(n.children ?? []), ...(n.kind === "TableRule" ? cellNodes(n).map((c) => c.node) : [])];
  return children ? [own, ...below.map((c) => nodeMarkdown(spec, c, depth + 1, written))].join("\n\n") : own;
}

/**
 * Every todo item in the specification, except the items of the nodes in the archive. The newest items come first. Items
 * with the same date come in the order in which the specification is read. The specification's files are read in the
 * code-point order of their paths, and the nodes of each file in the order in which they appear in it. Each item is
 * written with its date, its author, what is to be done, and the sid, location and title of its node. A node in a cell
 * of a TableRule has no title, so the item names that node by its sid and location alone.
 */
export function todos(spec: Specification): string {
  const byPath = (a: { file: { path: string } }, b: { file: { path: string } }) => (a.file.path < b.file.path ? -1 : a.file.path > b.file.path ? 1 : 0);
  const items = [...spec.nodes.values()].sort(byPath).flatMap(({ node }) => ((node.meta?.todos ?? []) as Array<{ date: string; by: string; text: string }>).map((item) => ({ node, item })));
  const newestFirst = items.sort((a, b) => (a.item.date > b.item.date ? -1 : a.item.date < b.item.date ? 1 : 0));
  return newestFirst.map(({ node, item }) => `${item.date} · ${item.by}\n${item.text}\n${node.sid} · ${node.location}${node.title ? ` · ${node.title}` : ""}\n`).join("\n");
}

/** The direction of the links by which `sheriff show` finds the nodes to print after a node (s-38rzvkxyh2fmj9g). */
export type Direction = "outgoing" | "incoming";

/** The nodes linked to `n` in one direction, each once and in the order of the links of `n`. Those linked to `n` only by `cites` links come last. */
function linkedNodes(spec: Specification, n: SpecNode, direction: Direction): SpecNode[] {
  const links = n.refs.flatMap((r) => {
    const sid = direction === "outgoing" ? r.to : r.from;
    return sid ? [{ sid, cites: r.type === "cites" }] : [];
  });
  const others = new Set(links.filter((l) => !l.cites).map((l) => l.sid));
  const inOrder = [...new Set(links.map((l) => l.sid))];
  return [...inOrder.filter((s) => others.has(s)), ...inOrder.filter((s) => !others.has(s))].flatMap((s) => spec.nodes.get(s)?.node ?? []);
}

/** The text of a node, found by its sid or its location. Given a direction, the text of each node linked to it in that direction follows. */
export function show(spec: Specification, key: string, direction?: Direction): string {
  const at = spec.nodes.get(key) ?? [...spec.nodes.values()].find((n) => n.node.location === key);
  if (!at) throw new Error(`${key}: no node holds this sid or location`);
  const parts = [nodeMarkdown(spec, at.node, 1, { children: false })];
  if (direction) {
    const linked = linkedNodes(spec, at.node, direction).map((n) => nodeMarkdown(spec, n, 2, { ...LINKED, children: false }));
    parts.push(...(linked.length ? linked : [`This node has no ${direction} links.`]));
  }
  return parts.join("\n\n") + "\n";
}
