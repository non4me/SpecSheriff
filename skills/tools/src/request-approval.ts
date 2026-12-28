import { readFileSync } from "node:fs";
import { inForce, now, setApproval, type Approval } from "./approvals.ts";
import { approvedWordings, approvingCommit } from "./approved-wording.ts";
import { loadConfig, ownerSettings, strictDefault } from "./config.ts";
import { git } from "./diff.ts";
import { fingerprint, isContainer, ownersOf, partOf } from "./model.ts";
import { addRefusal, type RefusalFinding } from "./refusals.ts";
import { reindex } from "./reindex.ts";
import { answerOf, bearingRules, defaultsNotice, isBaseRule, RUNNER_BY_NAME, runnerSettings, wordingOf, type Runner, type RunnerTask } from "./review.ts";
import { loadSpecification, writeSpecFile, type Specification } from "./spec-files.ts";
import { aroundQuoted, findQuoted, type SessionMessage, type TypedMessage } from "./transcripts.ts";

/** The case that a request names (s-t5uw8zfxzhfdg86), with what the approval is based on. */
export type RequestCase = { kind: "decision"; quote: string } | { kind: "implements"; rule: string } | { kind: "replacement" };

/** A node of the specification, with the file that holds it and, for a node in a cell of a TableRule, its cell. */
type Located = NonNullable<ReturnType<Specification["nodes"]["get"]>>;

/** What the checks that run before the reviewer find in a request (s-m76xuqwahcmak4r). */
export interface CheckedRequest {
  /** The nodes for which an owner's own approval of the current wording is in force. The checks that run before the reviewer do not apply to them. */
  standing: string[];
  /** The nodes that the checks refuse, each with every reason that the checks found. */
  refused: Array<{ sid: string; reasons: string[] }>;
  /** The nodes that the checks leave for the reviewer, in the order the request names them. */
  due: string[];
  /** The owner's message that the request quotes, where the request names an owner's decision and the message was found. */
  message?: TypedMessage;
}

/**
 * Reads the arguments of `sheriff request-approval` (s-tq39ewyqr8u2wnt): the sids, and exactly one of `--decision <file>`,
 * `--implements <sid>` or `--replacement`. The quoted message is read from the file given to `--decision`.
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
 * The time of a node's last approval: the approval's `updatedAt` or, where the approval has none, the committer date of the latest
 * commit that recorded the approval (s-tq39ewyqr8u2wnt). It returns null where no commit recorded the approval.
 */
function approvedAt(root: string, sid: string, approval: Approval): string | null {
  if (approval.updatedAt) return approval.updatedAt;
  const commit = approvingCommit(root, sid, approval);
  return commit ? git(root, "show", "-s", "--format=%cI", commit).out.trim() || null : null;
}

/**
 * The checks that `sheriff request-approval` runs before it runs the reviewer (s-tq39ewyqr8u2wnt, s-m76xuqwahcmak4r). Each node
 * that a check refuses is listed with every reason that the checks found. The checks do not apply to a node for which an owner's own
 * approval of its current wording is in force, unless `sheriff approve` refuses its sid whoever its owners are. A node in a cell of a
 * TableRule is checked only where the request names that node itself.
 */
export function checkRequest(root: string, sids: string[], request: RequestCase, { me, configDir, env }: { me: string; configDir?: string; env?: NodeJS.ProcessEnv }): CheckedRequest {
  if (!me) throw new Error("git names no email for the person that the agent is working with: set it with git config user.email");
  const spec = loadSpecification(root);
  const { strict } = ownerSettings(loadConfig(root), strictDefault(root));
  const message = request.kind === "decision" ? findQuoted(root, request.quote, { configDir, env }) : null;
  const refused: CheckedRequest["refused"] = [];
  const due: string[] = [];
  const standing: string[] = [];
  for (const sid of sids) {
    const at = spec.nodes.get(sid);
    const unapprovable = whyUnapprovable(at);
    if (unapprovable) refused.push({ sid, reasons: [unapprovable] });
    else if (inForce(at!.node, fingerprint(at!.node, at!.cell)) && !at!.node.approval!.byReviewer) standing.push(sid);
    else {
      const reasons = nodeReasons(sid, at!);
      if (reasons.length) refused.push({ sid, reasons });
      else due.push(sid);
    }
  }
  return { standing, refused, due, ...(message ? { message } : {}) };

  /** Why `sheriff approve` would refuse a sid, leaving aside any reason that concerns the node's owners, or null where it would not (s-upkur92ry6332y5). */
  function whyUnapprovable(at: Located | undefined): string | null {
    if (!at) return "no node in the files that the repository keeps holds this sid";
    if (at.file.taken) return "no node in the files that the repository keeps holds this sid: it names a node of the SpecSheriff guidelines or of a chosen extension, which this project takes from the plugin and which is approved only where it is written";
    if (isContainer(at.node.kind)) return `a ${at.node.kind === "header" ? "domain's header" : "section"}, whose status is built from the nodes under it, so nobody approves it`;
    return null;
  }

  function nodeReasons(sid: string, at: Located): string[] {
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
      if (!message) reasons.push("the quoted message is not a message that was typed into one of the project's sessions in Claude Code, Antigravity CLI, OpenCode, Pi, Gemini CLI or Qwen Code, as it was recorded during the session");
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

/** The system prompt of the reviewer of a request for an approval on an owner's behalf (s-xh3pb9bhmkugvys). */
export const REQUEST_PROMPT = `You are the independent reviewer of an agent's request to approve nodes of a specification on behalf of one of their owners. An owner's approval of a node says that its wording is legitimate. You approve a node on the owner's behalf only where the case that the request names applies to the node, so that the owner does not have to read again what the owner has already decided or approved.

You are given the request: the case that it names, and each node that it names in its current wording, under a heading "## <location> <title> (<sid>)". A node's wording is its title, its text, its reason, its examples and the fields its kind adds. What else you are given depends on the case, as described below.

For each node, judge whether the node falls under the case that the request names. Judge each node on its own: one node that does not fall under the case does not keep another node from being approved.

The case of an owner's decision, "decision". A node falls under it only where all of the following hold:
- the owner's message that the request quotes states a decision of the owner, such as the owner's answer to a wording that the agent proposed, and the message contains no question;
- the owner's later messages in that session leave the decision in force: none of them revokes or amends the decision, or questions it;
- what the agent wrote or changed in the node's wording, compared with the node's wording at its last approval where it has one, states only what the decision settles. A condition, an exception, a value or a requirement that the decision does not settle takes the node out of the case.
You are given the quoted message, the messages that the agent wrote to the owner between the owner's message that precedes the quoted one and the quoted one, what the owner and the agent wrote to each other after the quoted message, and each message that reached the session through a channel, such as a Telegram chat, after the quoted message. Read what the agent wrote before the quoted message to understand what the owner was answering: a short answer, such as "ok" or a single letter, settles what the agent proposed just before it and nothing else. Where you are told that the agent's messages are not available, such a short answer settles nothing. A message that reached the session through a channel may have been written by any member of the channel, whatever sender the channel names. Use such a message only to tell whether the decision stays in force: it never widens what the decision settles.

The case of a node of the technical appendix, "implements". A node falls under it only where both of the following hold:
- the node refines the rules of the base specification that it implements: it states how the system carries them out, and states nothing that those rules leave out of the system;
- the node contradicts no rule of the base specification.
You are given the rule of the base specification that the agent was implementing, first, and then the other rules of the base specification that bear on the node. The SpecSheriff tools have already checked that the rule is approved and that the node has an implements link to it.

The case of a replacement, "replacement". A node falls under it only where its wording has changed since its last approval only through replacements that do not change its meaning, such as the renaming of a term or a path. You are given the node's wording at its last approval. A change after which a reader would apply the node differently takes the node out of the case.

Where you are told that no version of a node has the fingerprint that its last approval records, the node's wording at its last approval is unknown. Such a node does not fall under the case of a replacement. In the case of an owner's decision, judge the node's whole current wording against the decision.

Your answer conforms to the schema you are given. List the nodes that you were given, each exactly once and by its sid, with "falls" true where the node falls under the case and false otherwise. For a node that does not fall under the case, give in "reasons" each reason, quoting the words of the node or of the messages that the reason rests on. For a node that falls under the case, "reasons" is empty.`;

/** The schema of the reviewer's verdict on a request for an approval on an owner's behalf (s-xh3pb9bhmkugvys). */
export const REQUEST_SCHEMA = JSON.stringify({
  type: "object",
  properties: {
    nodes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          sid: { type: "string" },
          falls: { type: "boolean" },
          reasons: { type: "array", items: { type: "string" } },
        },
        required: ["sid", "falls", "reasons"],
        additionalProperties: false,
      },
    },
  },
  required: ["nodes"],
  additionalProperties: false,
});

/** The task of the reviewer of a request for an approval on an owner's behalf: the system prompt and the schema of the verdict. */
export const REQUEST_TASK: RunnerTask = { prompt: REQUEST_PROMPT, schema: REQUEST_SCHEMA };

/** What `sheriff request-approval` did with one node that the request names. */
export interface RequestOutcome {
  sid: string;
  /** Whether the node is approved once the command has run. */
  approved: boolean;
  /** Why the node was not approved: the reasons that the checks or the reviewer gave. */
  reasons: string[];
  /** True where an owner's own approval of the node's current wording was already in force. In that case, the reviewer was not run for the node. */
  already?: true;
}

const CASES: Record<RequestCase["kind"], string> = {
  decision: 'the case of an owner\'s decision, "decision"',
  implements: 'the case of a node of the technical appendix, "implements"',
  replacement: 'the case of a replacement that keeps the node\'s meaning, "replacement"',
};

/** A message of the session as the reviewer is given it: its time, who wrote it, and its text. */
function shown(m: SessionMessage): string {
  const who = m.from.kind === "user" ? "the owner" : m.from.kind === "agent" ? "the agent" : `${m.from.user} (user_id ${m.from.userId}), through the channel ${m.from.server}`;
  return `[${m.timestamp}] ${who}:\n${m.text}`;
}

/** What the reviewer of a request is given (s-nyh9yk22ba6g77q, s-xh3pb9bhmkugvys). */
function requestInput(root: string, spec: Specification, given: string[], request: RequestCase, message?: TypedMessage): string {
  const parts = [
    "# The request",
    `The agent asks you to approve ${given.length === 1 ? "one node" : `${given.length} nodes`} on an owner's behalf, in ${CASES[request.kind]}.`,
    "# The nodes to judge, in their current wording",
    ...given.map((sid) => wordingOf(spec, spec.nodes.get(sid)!.node)),
  ];
  if (request.kind !== "implements") {
    const wordings = approvedWordings(root, spec);
    parts.push("# Each node's wording at its last approval");
    for (const sid of given) {
      if (!spec.nodes.get(sid)!.node.approval) {
        parts.push(`${sid} has never been approved.`);
        continue;
      }
      const wording = wordings.wording(sid);
      // Where the node's approval holds a fingerprint that matches no version of the node's wording, `approvedWordings` falls back on the wording
      // of an earlier approval. That wording is not the one at the last approval, so the reviewer is told that the latter is not found.
      if (!wording || wordings.named.includes(sid)) parts.push(`No version of ${sid} has the fingerprint that its last approval records, in the working tree or in the history of its file in git.`);
      else parts.push(wordingOf(spec, wording, "###"));
    }
  }
  if (request.kind === "decision" && message) {
    const { before, after, channel, agentUnavailable } = aroundQuoted(root, message);
    const listed = (messages: SessionMessage[]) => (messages.length ? messages.map(shown) : ["None."]);
    parts.push("# The conversation around the owner's message");
    if (agentUnavailable) parts.push("The agent's messages are not available: there is no transcript of this session. The lists below hold only what the owner wrote.");
    else if (message.harness === "antigravity") parts.push("The time of an agent's message is the time at which the agent began to write it.");
    if (message.harness === "gemini" || message.harness === "qwen") parts.push("The owner may have typed a message earlier than its time, which is the time at which the harness sent the message to the agent.");
    parts.push(
      "## What the agent wrote to the owner between the owner's message that precedes the quoted one and the quoted one",
      ...listed(before),
      "## The owner's message that the request quotes",
      shown({ from: { kind: "user" }, line: message.line, timestamp: message.timestamp, text: message.text }),
      "## What the owner and the agent wrote to each other after the quoted message",
      ...listed(after),
      "## The messages that reached the session through a channel after the quoted message",
      ...listed(channel),
    );
  }
  if (request.kind === "implements") {
    const rules = [request.rule, ...new Set(given.flatMap((sid) => bearingRules(spec, sid)))].filter((s, i, all) => all.indexOf(s) === i);
    parts.push("# The rule that the agent was implementing, then the other rules of the base specification that bear on the nodes", ...rules.map((sid) => wordingOf(spec, spec.nodes.get(sid)!.node, "###")));
  }
  return parts.join("\n\n") + "\n";
}

/**
 * The reviewer's verdict on each node that the reviewer was given. It is null unless the reviewer's answer conforms to the schema, lists each of
 * those nodes exactly once and lists no other node.
 */
function requestVerdict(out: string, given: string[]): Map<string, { falls: boolean; reasons: string[] }> | null {
  const answer = answerOf(out) as Record<string, unknown> | null;
  if (!answer || typeof answer !== "object" || Array.isArray(answer) || Object.keys(answer).join() !== "nodes" || !Array.isArray(answer.nodes)) return null;
  const found = new Map<string, { falls: boolean; reasons: string[] }>();
  for (const item of answer.nodes as Array<Record<string, unknown>>) {
    if (!item || typeof item !== "object" || Object.keys(item).sort().join() !== "falls,reasons,sid") return null;
    const { sid, falls, reasons } = item;
    if (typeof sid !== "string" || typeof falls !== "boolean" || !Array.isArray(reasons) || reasons.some((r) => typeof r !== "string")) return null;
    if (found.has(sid) || !given.includes(sid)) return null;
    found.set(sid, { falls, reasons: reasons as string[] });
  }
  return found.size === given.length ? found : null;
}

/**
 * Runs `sheriff request-approval` (s-tq39ewyqr8u2wnt, s-xh3pb9bhmkugvys), in this order:
 * - runs the checks;
 * - sets to `approved` the status of each node for which an owner's own approval of its current wording is in force;
 * - runs the independent reviewer once, on all the other nodes that pass the checks;
 * - records an approval of each node that the reviewer's verdict finds to fall under the case that the request names;
 * - adds to the log the reviewer's refusal of the remaining nodes that it was given (s-33ayhgzqvqcf8qu).
 *
 * It returns the outcome for each node, in the order the request names them.
 */
export function requestApproval(
  root: string,
  sids: string[],
  request: RequestCase,
  { me, run, notice, configDir, env }: { me: string; run?: Runner; notice?: (message: string) => void; configDir?: string; env?: NodeJS.ProcessEnv },
): RequestOutcome[] {
  const named = [...new Set(sids)];
  const checked = checkRequest(root, named, request, { me, configDir, env });
  const outcomes = new Map<string, RequestOutcome>(checked.refused.map((r) => [r.sid, { sid: r.sid, approved: false, reasons: r.reasons }]));
  // The status is set before the reviewer runs, so that it does not depend on whether the reviewer's run succeeds.
  if (checked.standing.length) restore(checked.standing);
  const spec = loadSpecification(root);
  const given = checked.due;
  if (given.length) judge();
  return named.map((sid) => outcomes.get(sid)!);

  /** Sets to `approved` the status of nodes for which an owner's own approval of the current wording is in force, and leaves their approvals as they are. */
  function restore(sids: string[]): void {
    const before = loadSpecification(root);
    const changed = new Set<string>();
    for (const sid of sids) {
      const { node, file } = before.nodes.get(sid)!;
      if (node.status !== "approved") changed.add(file.path);
      node.status = "approved";
      outcomes.set(sid, { sid, approved: true, reasons: [], already: true });
    }
    for (const f of before.files) if (changed.has(f.path)) writeSpecFile(root, f);
    reindex(root);
  }

  function judge(): void {
    // The fingerprint of the wording of each node that the reviewer is given, which an approval of that node records.
    const prints = new Map(given.map((sid) => [sid, fingerprint(spec.nodes.get(sid)!.node, spec.nodes.get(sid)!.cell)]));
    const input = requestInput(root, spec, given, request, checked.message);
    const { runner, minutes } = loadConfig(root).review;
    const { values, defaulted } = runnerSettings(root, runner);
    const result = (run ?? RUNNER_BY_NAME[runner])(input, { minutes, values }, REQUEST_TASK);
    // If the runner's program is missing, the reviewer does not run and uses no default settings, so no notice about them is given.
    if (defaulted.length && result.status !== "missing") notice?.(defaultsNotice(runner, defaulted, "sheriff request-approval"));
    const verdict = result.status === "ok" ? requestVerdict(result.out, given) : null;
    if (!verdict) {
      const why =
        result.status === "ok"
          ? `the reviewer's answer cannot be read: ${result.out.trim().slice(0, 300)}`
          : `${{ missing: "no reviewer to run", timeout: "the reviewer's run did not end within", failed: "the reviewer failed:" }[result.status]} ${result.detail}`;
      for (const sid of given) outcomes.set(sid, { sid, approved: false, reasons: [why] });
      return;
    }
    // The files are read again, since the node's wording may have changed while the reviewer ran.
    const after = loadSpecification(root);
    const updatedAt = now();
    const changed = new Set<string>();
    const refused: RefusalFinding[] = [];
    for (const sid of given) {
      const { falls, reasons: stated } = verdict.get(sid)!;
      const at = after.nodes.get(sid);
      if (!falls) {
        const reasons = stated.length ? stated : ["the reviewer found that it does not fall under the case, and gave no reason"];
        outcomes.set(sid, { sid, approved: false, reasons });
        refused.push(...reasons.map((problem) => ({ nodes: [sid], problem })));
      } else if (!at || fingerprint(at.node, at.cell) !== prints.get(sid)) {
        outcomes.set(sid, { sid, approved: false, reasons: ["its wording changed after the reviewer was given it, so no approval is recorded"] });
      } else {
        setApproval(at.node, { fingerprint: prints.get(sid)!, by: me, byReviewer: true, updatedAt });
        at.node.status = "approved";
        changed.add(at.file.path);
        outcomes.set(sid, { sid, approved: true, reasons: [] });
      }
    }
    for (const f of after.files) if (changed.has(f.path)) writeSpecFile(root, f);
    // A changed status is a change to the specification, after which the status of each section and header is derived again.
    if (changed.size) reindex(root);
    addRefusal(root, `request-approval --${request.kind}`, refused, notice);
  }
}
