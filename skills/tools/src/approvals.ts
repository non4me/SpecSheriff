import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cachedGit } from "./history-cache.ts";
import { fingerprint, isContainer, ownersOf } from "./model.ts";
import { cellNodes, loadSpecification, writeSpecFile, type SpecNode, type Specification } from "./spec-files.ts";

/** The approval of a node's wording, kept in the node's `approval` field (s-v4qus7raqnwzneb). */
export type Approval = NonNullable<SpecNode["approval"]>;

/** The file in which releases before 0.8.0 kept the approvals, one line per approval (s-gb8s9657a65hqmv). */
export const APPROVALS = "specs/_approvals.jsonl";
/** The file in which even earlier releases kept the approvals as confirmations, each naming its owner where a line of the approvals file names `by`. */
export const CONFIRMATIONS = "specs/_confirmations.jsonl";

/** The line that releases of `sheriff init` before 0.8.0 appended to `.gitattributes`, to tell git to merge the approvals file with the union merge driver. */
const UNION_LINE = `${APPROVALS} merge=union`;
/** Whether a line of `.gitattributes` is the line that those releases appended, whitespace and line endings aside (s-7unxytshhc4md54, s-gb8s9657a65hqmv). */
export const isUnionLine = (line: string) => line.trim().split(/\s+/).join(" ") === UNION_LINE;

/** A line of the approvals file of a release before 0.8.0: an approval of a wording of a node, or the withdrawal of such an approval. */
export interface JournalLine {
  sid: string;
  fingerprint: string;
  /** Whoever approved, or withdrew the approval. */
  by: string;
  withdrawn?: true;
}

/** The lines of an approvals file, or of an earlier release's confirmations, each `owner` read as `by`. */
export function parseJournal(text: string, name = APPROVALS): JournalLine[] {
  return text
    .split("\n")
    .filter((line) => line.trim())
    .map((line, i) => {
      let value: Record<string, unknown>;
      try {
        value = JSON.parse(line);
      } catch (error) {
        throw new Error(`${name}: line ${i + 1}: ${(error as Error).message}`);
      }
      const { owner, by, ...rest } = value;
      return { ...rest, by: (by ?? owner) as string } as JournalLine;
    });
}

/**
 * The lines of the approvals file, followed by those of the confirmations file, since an earlier release appended them in that
 * order. They are read from the working tree or, where a commit is named, from that commit.
 */
export function journal(root: string, ref?: string): JournalLine[] {
  const read = (path: string) => {
    if (ref === undefined) return existsSync(join(root, path)) ? readFileSync(join(root, path), "utf8") : "";
    const shown = cachedGit(root, ref, "show", `${ref}:${path}`);
    return shown.ok ? shown.out : "";
  };
  return [...parseJournal(read(APPROVALS)), ...parseJournal(read(CONFIRMATIONS), CONFIRMATIONS)];
}

/** Whether an approval of the wording whose fingerprint is given is in force for the node: its approval holds that fingerprint and no withdrawal. */
export function inForce(node: SpecNode, print: string): boolean {
  return node.approval?.fingerprint === print && !node.approval.withdrawnBy;
}

/** The time of a run of `sheriff approve`, as an approval records it: an RFC 3339 timestamp in UTC, precise to the second (s-v4qus7raqnwzneb). */
export const now = () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z");

/** Writes the approval into the node, right after its status, where the schema places the field. */
export function setApproval(node: SpecNode, approval: Approval): void {
  const entries = Object.entries(node).filter(([k]) => k !== "approval");
  const after = entries.findIndex(([k]) => k === "status") + 1;
  entries.splice(after || entries.length, 0, ["approval", approval]);
  for (const k of Object.keys(node)) delete node[k];
  Object.assign(node, Object.fromEntries(entries));
}

/**
 * Moves the approvals that a release before 0.8.0 recorded into the nodes of the files that the repository keeps (s-gb8s9657a65hqmv).
 * It moves them only into a node whose approval status is set by approvals, unlike the status of a section or of a domain's header.
 * A node that already has an approval keeps it. Any other node takes its last approval. That is the last line for its sid and the fingerprint of its current
 * wording, where that line is an approval. Otherwise it is the last line for its sid that is an approval. Where a later line for the
 * same sid and fingerprint withdraws that approval, the last such line gives `withdrawnBy`.
 */
export function moveApprovals(spec: Specification, lines: JournalLine[]): void {
  if (!lines.length) return;
  for (const [sid, { node, file, cell }] of spec.nodes) {
    if (file.taken || node.approval || isContainer(node.kind)) continue;
    const own = lines.findLast((l) => l.sid === sid && l.fingerprint === fingerprint(node, cell));
    const last = own && !own.withdrawn ? own : lines.findLast((l) => l.sid === sid && !l.withdrawn);
    if (!last) continue;
    const withdrawal = lines.slice(lines.lastIndexOf(last) + 1).findLast((l) => l.sid === sid && l.fingerprint === last.fingerprint && l.withdrawn);
    setApproval(node, { fingerprint: last.fingerprint, by: last.by, ...(withdrawal ? { withdrawnBy: withdrawal.by } : {}) });
  }
}

/**
 * Whether a commit adds the approval that a node has after the commit, given the node's approval in the commit's parent
 * (s-75ue25v6r23jkk8). It does so where the two differ in their fingerprint or in who approved. It also does so where the parent's
 * approval was withdrawn and the approval after the commit is not withdrawn.
 */
export function adds(now: Approval | undefined, was: Approval | undefined): boolean {
  if (!now) return false;
  return !was || now.fingerprint !== was.fingerprint || now.by !== was.by || (!now.withdrawnBy && !!was.withdrawnBy);
}

/** The nodes of the files that the repository keeps whose approval a commit adds, compared with the commit's parent (s-75ue25v6r23jkk8). */
export function addedApprovals(spec: Specification, parent: Specification | null): Array<{ sid: string; approval: Approval }> {
  const added: Array<{ sid: string; approval: Approval }> = [];
  for (const [sid, { node, file }] of spec.nodes) {
    if (file.taken) continue;
    const now = node.approval;
    if (now && adds(now, parent?.nodes.get(sid)?.node.approval)) added.push({ sid, approval: now });
  }
  return added;
}

/**
 * Approves the nodes as `me` (s-upkur92ry6332y5), or withdraws their approval (s-xybjqp2rxh8gszf). Where any of them cannot be
 * approved, or cannot have its approval withdrawn, it refuses all of them, so that a run records either everything that it names or nothing. Approving a TableRule also
 * approves each node in its cells. Withdrawing the approval of a TableRule withdraws only the table's own approval.
 */
export function approve(root: string, sids: string[], { me, withdraw = false }: { me: string; withdraw?: boolean }): void {
  const spec = loadSpecification(root);

  for (const sid of sids) {
    const at = spec.nodes.get(sid);
    if (!at) throw new Error(`${sid}: no node in the files that the repository keeps holds this sid`);
    if (at.file.taken) {
      throw new Error(`${sid}: no node in the files that the repository keeps holds this sid: it names a node of the SpecSheriff guidelines or of a chosen extension, which this project takes from the plugin and which is approved only where it is written`);
    }
    if (isContainer(at.node.kind)) {
      throw new Error(`${sid}: a ${at.node.kind === "header" ? "domain's header" : "section"}, whose status is built from the nodes under it, so nobody approves it`);
    }

    if (withdraw) continue;
    const owners = ownersOf(spec, sid);
    if (!owners.length) throw new Error(`${sid}: no owner is named for this node`);
    if (!owners.includes(me)) throw new Error(`${sid}: its owners are ${owners.join(", ")}, not ${me}`);
  }
  // The nodes in the cells of each TableRule that is being approved are approved with it.
  const named = withdraw ? sids : sids.flatMap((sid) => [sid, ...cellNodes(spec.nodes.get(sid)!.node).map((c) => c.node.sid)]);
  const changed = new Set<string>();
  // Every approval and every withdrawal that one run records holds the same time.
  const updatedAt = now();
  for (const sid of named) {
    const at = spec.nodes.get(sid)!;
    const was = JSON.stringify(at.node);
    const approval = at.node.approval;
    if (withdraw) {
      if (approval && !approval.withdrawnBy) {
        setApproval(at.node, { fingerprint: approval.fingerprint, by: approval.by, ...(approval.byReviewer ? { byReviewer: true as const } : {}), withdrawnBy: me, updatedAt });
      }
      at.node.status = "draft";
    } else {
      const print = fingerprint(at.node, at.cell);
      // An owner's own approval replaces one that the independent reviewer gave, even where the reviewer approved the current wording (s-upkur92ry6332y5).
      if (!inForce(at.node, print) || approval?.byReviewer) setApproval(at.node, { fingerprint: print, by: me, updatedAt });
      at.node.status = "approved";
    }
    if (JSON.stringify(at.node) !== was) changed.add(at.file.path);
  }
  for (const f of spec.files) if (changed.has(f.path)) writeSpecFile(root, f);
}
