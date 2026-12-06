import { readFileSync } from "node:fs";
import type { Approval } from "./approvals.ts";
import { approvingCommit } from "./approved-wording.ts";
import { loadConfig, ownerSettings, strictDefault } from "./config.ts";
import { git } from "./diff.ts";
import { isContainer, ownersOf, partOf } from "./model.ts";
import { isBaseRule } from "./review.ts";
import { loadSpecification } from "./spec-files.ts";
import { findQuoted, type TypedMessage } from "./transcripts.ts";

/** The case that a request names (s-t5uw8zfxzhfdg86), with what the approval is based on. */
export type RequestCase = { kind: "decision"; quote: string } | { kind: "implements"; rule: string } | { kind: "replacement" };

/** What the checks before the reviewer find for a request (s-m76xuqwahcmak4r). */
export interface CheckedRequest {
  /** The nodes that the checks refuse, each with every reason found. */
  refused: Array<{ sid: string; reasons: string[] }>;
  /** The nodes that the checks leave for the reviewer, in the order the request names them. */
  due: string[];
  /** The owner's message that the request quotes, where the request names an owner's decision and the message was found. */
  message?: TypedMessage;
}

/**
 * Reads the arguments of `sheriff request-approval` (s-tq39ewyqr8u2wnt): the sids, and exactly one of `--decision <file>`,
 * `--implements <sid>` and `--replacement`. The quoted message is read from the file that `--decision` names.
 */
export function parseRequest(args: string[], read: (file: string) => string = (f) => readFileSync(f, "utf8")): { sids: string[]; request: RequestCase } {
  const sids: string[] = [];
  const cases: RequestCase[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    const value = args[i + 1];
    if (arg === "--decision") {
      if (value === undefined || value.startsWith("--")) throw new Error("--decision needs the file that holds the owner's message");
      cases.push({ kind: "decision", quote: read(value) });
      i++;
    } else if (arg === "--implements") {
      if (value === undefined || value.startsWith("--")) throw new Error("--implements needs the sid of the rule that the agent was implementing");
      cases.push({ kind: "implements", rule: value });
      i++;
    } else if (arg === "--replacement") cases.push({ kind: "replacement" });
    else sids.push(arg);
  }
  if (cases.length !== 1) throw new Error("name exactly one of --decision, --implements and --replacement");
  if (!sids.length) throw new Error("name the sid of every node to approve");
  return { sids, request: cases[0]! };
}

/**
 * The time of a node's last approval: its `updatedAt` or, where it holds none, the committer date of the latest commit that
 * recorded it (s-tq39ewyqr8u2wnt). Null where no commit recorded it.
 */
function approvedAt(root: string, sid: string, approval: Approval): string | null {
  if (approval.updatedAt) return approval.updatedAt;
  const commit = approvingCommit(root, sid, approval);
  return commit ? git(root, "show", "-s", "--format=%cI", commit).out.trim() || null : null;
}

/**
 * The checks that `sheriff request-approval` makes before it runs the reviewer (s-tq39ewyqr8u2wnt, s-m76xuqwahcmak4r). Each node
 * that a check refuses is listed with every reason found. A node in a cell of a TableRule is judged only where the request names it.
 */
export function checkRequest(root: string, sids: string[], request: RequestCase, { me, configDir, env }: { me: string; configDir?: string; env?: NodeJS.ProcessEnv }): CheckedRequest {
  if (!me) throw new Error("git names no email for the person that the agent is working with: set it with git config user.email");
  const spec = loadSpecification(root);
  const { strict } = ownerSettings(loadConfig(root), strictDefault(root));
  const message = request.kind === "decision" ? findQuoted(root, request.quote, { configDir, env }) : null;
  const refused: CheckedRequest["refused"] = [];
  const due: string[] = [];
  for (const sid of sids) {
    const reasons = nodeReasons(sid);
    if (reasons.length) refused.push({ sid, reasons });
    else due.push(sid);
  }
  return { refused, due, ...(message ? { message } : {}) };

  function nodeReasons(sid: string): string[] {
    const at = spec.nodes.get(sid);
    // The reasons for which `sheriff approve` refuses a sid, other than those concerning the node's owners (s-upkur92ry6332y5).
    if (!at) return ["no node in the files that the repository keeps holds this sid"];
    if (at.file.taken) return ["no node in the files that the repository keeps holds this sid: it names a node of the SpecSheriff guidelines or of a chosen extension, which this project takes from the plugin and which is approved only where it is written"];
    if (isContainer(at.node.kind)) return [`a ${at.node.kind === "header" ? "domain's header" : "section"}, whose status is built from the nodes under it, so nobody approves it`];
    const reasons: string[] = [];
    const approval = at.node.approval;
    if (strict) reasons.push("the specification's strict flag is on, so only an owner approves a node");
    const owners = ownersOf(spec, sid);
    if (!owners.length) reasons.push("no owner is named for this node");
    else if (!owners.includes(me)) reasons.push(`its owners are ${owners.join(", ")}, not ${me}`);
    if (approval?.withdrawnBy) reasons.push(`${approval.withdrawnBy} withdrew its last approval`);
    const time = approval ? approvedAt(root, sid, approval) : null;
    if (approval && !time) reasons.push("no commit records when its last approval was given");
    if (request.kind === "decision") {
      if (!message) reasons.push("the quoted message is not a message that was typed into one of the project's sessions, as Claude Code's transcripts record them");
      else if (time && Date.parse(time) > Date.parse(message.timestamp)) reasons.push(`its last approval was recorded at ${time}, after the quoted message was typed at ${message.timestamp}`);
    } else if (request.kind === "implements") {
      const rule = spec.nodes.get(request.rule);
      if (partOf(at.file.path).part !== "tech") reasons.push("it is not a node of the technical appendix");
      if (!rule || !isBaseRule(spec, request.rule)) reasons.push(`${request.rule} is not a rule of the base specification`);
      else if (rule.node.status !== "approved") reasons.push(`${request.rule} (${rule.node.location}) is a draft`);
      if (!at.node.refs.some((r) => r.type === "implements" && r.to === request.rule)) reasons.push(`it has no implements link to ${request.rule}`);
    } else if (!approval) {
      reasons.push("it has never been approved");
    }
    return reasons;
  }
}
