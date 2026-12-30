// What an agent reads before it carries out a step of the task (s-e723hhg6yfj8jmb).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { LINKED, nodeMarkdown, type Written } from "./show.ts";
import type { Specification } from "./spec-files.ts";
import { cited, readTask, TASK_FILE } from "./task.ts";

/**
 * What `sheriff step` prints for the step with the given number or, without a number, for the first step that is not marked as done.
 * Throws where it refuses to run.
 */
export function stepText(root: string, spec: Specification, number?: string): string {
  const path = join(root, TASK_FILE);
  if (!existsSync(path)) throw new Error(`the repository holds no task file, ${TASK_FILE}`);
  const text = readFileSync(path, "utf8");
  const task = readTask(text);
  const step = task.steps.find((s, i) => (number === undefined ? !s.done : String(i + 1) === number));
  if (!step && number === undefined) return `Every step of ${TASK_FILE} is marked as done.\n`;
  if (!step) throw new Error(`${TASK_FILE} contains no step with the number ${number}`);
  const unknown = cited(step.text).filter((sid) => !spec.nodes.has(sid));
  if (unknown.length) throw new Error(`the step cites a sid that names no node: ${unknown.join(", ")}`);

  const node = (sid: string) => spec.nodes.get(sid)!.node;
  const rules = [...new Set(step.rules.flatMap((l) => cited(l.text)))];
  const account = [...new Set(step.account.flatMap((l) => cited(l.text)))].filter((sid) => !rules.includes(sid));
  // Each node that whoever plans the task considers because of its link with a rule that the step implements (s-s2cv5n62qe6zq3g).
  const linked = new Set(rules.flatMap((sid) => node(sid).refs.flatMap((r) => r.to ?? (r.type === "cites" ? [] : r.from!))));
  const others = [...linked].filter((sid) => spec.nodes.has(sid) && !rules.includes(sid) && !account.includes(sid)).map(node);

  const out = [`# ${task.title}`, text.split(/\r?\n/).slice(step.at - 1, step.last).join("\n").trimEnd()];
  const inFull = (heading: string, sids: string[], written: Written) => {
    if (sids.length) out.push(`# ${heading}`, ...sids.map((sid) => nodeMarkdown(spec, node(sid), 2, { ...written, children: false })));
  };
  inFull("The rules that the step implements", rules, { approval: false });
  inFull("The nodes that the step takes into account", account, LINKED);
  if (others.length) {
    const list = others.map((n) => `- ${n.sid} ${n.location}${n.title ? ` ${n.title}` : ""}`).join("\n");
    out.push(`# The other nodes linked with these rules\n\nThe step in ${TASK_FILE} is to name each of these nodes that it takes into account.\n\n${list}`);
  }
  return out.join("\n\n") + "\n";
}
