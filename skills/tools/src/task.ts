// The task file: how it is read (s-x29efvyv77tv3qc), what `sheriff binding` refuses in it, the steps that a commit marks as done, and the commits of a finished task.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { git } from "./diff.ts";
import type { Specification } from "./spec-files.ts";
import type { Finding } from "./validate.ts";

/** The task file at the root of the repository (s-zefk589ykh37b8u). */
export const TASK_FILE = "sheriff.task.md";

const SOLVED = "What is to be solved";
const WHY = "Why";
const LEFT_OUT = "What the task leaves out";
const STEPS = "Steps";

/** The beginnings of the two lines of a step that cite nodes. */
const RULES = "Rules:";
const ACCOUNT = "Takes into account:";

interface Line {
  at: number;
  text: string;
  /** Whether the line is part of a fenced code block, where neither a heading nor a list item starts. */
  fenced: boolean;
}

interface Section {
  at: number;
  lines: Line[];
}

/** An item of a list, with the lines of its text. The first line comes without the item's marker. */
interface Item {
  at: number;
  lines: Line[];
}

/** A step of the task. Its title is empty where the step has none. */
export interface Step {
  at: number;
  /** The number of the step's last line. */
  last: number;
  done: boolean;
  title: string;
  /** What is to be done in the step: its text without its title, its `Rules:` lines and its `Takes into account:` lines. */
  description: string;
  /** Each `Rules:` line: its number and the text that follows `Rules:`. */
  rules: Array<{ at: number; text: string }>;
  /** Each `Takes into account:` line: its number and the text that follows `Takes into account:`. */
  account: Array<{ at: number; text: string }>;
  /** The whole text of the step apart from its checkbox, by which two versions of the step are compared. */
  text: string;
}

export interface TaskFile {
  title: string;
  sections: Map<string, Section>;
  steps: Step[];
}

const collapsed = (text: string) => text.replace(/\s+/g, " ").trim();
const saysSomething = (text: string) => /[\p{L}\p{N}]/u.test(text);
/** The sids that a text cites, each written as `§` followed by the sid. */
export const cited = (text: string) => [...new Set([...text.matchAll(/§(s-[2-9a-hjkmnp-z]{15})\b/g)].map((m) => m[1]!))];

/**
 * The items of the list that a section contains, and the first line of each paragraph outside them. An item goes on until the next item of
 * the same list, or until a line that follows a blank line and is indented less than the item's text. A list inside an item is part of the item.
 */
function itemsOf(lines: Line[]): { items: Item[]; outside: Line[] } {
  const items: Item[] = [];
  const outside: Line[] = [];
  let item: Item | null = null;
  let indent = 0;
  let afterBlank = true;
  for (const line of lines) {
    const blank = !line.text.trim();
    const marker = line.fenced ? null : /^( *)([-*+]|\d{1,9}[.)])(?:( {1,4})|$)/.exec(line.text);
    if (marker && marker[1]!.length < (item ? indent : 4)) {
      indent = marker[0].length;
      item = { at: line.at, lines: [{ ...line, text: line.text.slice(indent) }] };
      items.push(item);
    } else if (item && (blank || !afterBlank || /^ */.exec(line.text)![0].length >= indent)) item.lines.push(line);
    else {
      item = null;
      if (!blank && afterBlank) outside.push(line);
    }
    afterBlank = blank;
  }
  return { items, outside };
}

/** The step that a list item describes, or none where the item has no checkbox. */
function stepOf({ at, lines }: Item): Step[] {
  const box = /^\[([ xX])\](?: +|$)/.exec(lines[0]!.text);
  if (!box) return [];
  const own = [{ ...lines[0]!, text: lines[0]!.text.slice(box[0].length) }, ...lines.slice(1)];
  const begins = (l: Line, label: string) => l !== own[0] && !l.fenced && l.text.trimStart().startsWith(label);
  const after = (label: string) => own.filter((l) => begins(l, label)).map((l) => ({ at: l.at, text: l.text.trim().slice(label.length).trim() }));
  const body = own.filter((l) => !begins(l, RULES) && !begins(l, ACCOUNT)).map((l) => l.text).join("\n");
  const bold = /^(\*\*|__)(?=\S)((?:(?!\n\s*\n)[\s\S])*?\S)\1/.exec(body);
  return [{
    at,
    last: lines.at(-1)!.at,
    done: box[1] !== " ",
    title: collapsed(bold?.[2] ?? ""),
    description: collapsed(body.slice(bold?.[0].length ?? 0)),
    rules: after(RULES),
    account: after(ACCOUNT),
    text: collapsed(own.map((l) => l.text).join("\n")),
  }];
}

/** Reads a task file. Whatever the file lacks is empty or absent in the result. This function refuses nothing. An HTML comment is read as blank. */
export function readTask(text: string): TaskFile {
  const task: TaskFile = { title: "", sections: new Map(), steps: [] };
  const shown = text.replace(/\r\n/g, "\n").replace(/\t/g, "    ").replace(/<!--[\s\S]*?-->/g, (comment) => comment.replace(/[^\n]/g, ""));
  let section: Section | null = null;
  let fence = "";
  shown.split("\n").forEach((raw, i) => {
    const mark = /^\s*(`{3,}|~{3,})/.exec(raw)?.[1];
    const line = { at: i + 1, text: raw, fenced: Boolean(fence || mark) };
    if (mark && !fence) fence = mark;
    else if (mark && mark.startsWith(fence)) fence = "";
    const heading = line.fenced ? null : /^ {0,3}(#{1,2})(?: +(.*?))??(?: +#+)? *$/.exec(raw);
    if (!heading) section?.lines.push(line);
    else if (heading[1] === "#") {
      task.title ||= collapsed(heading[2] ?? "");
      section = null;
    } else {
      section = { at: line.at, lines: [] };
      const name = collapsed(heading[2] ?? "");
      if (!task.sections.has(name)) task.sections.set(name, section);
    }
  });
  task.steps = itemsOf(task.sections.get(STEPS)?.lines ?? []).items.flatMap(stepOf);
  return task;
}

/** A step as it is written in the text of the task file. */
export const linesOf = (text: string, step: Step) => text.split(/\r?\n/).slice(step.at - 1, step.last).join("\n").trimEnd();

/** The task file as the commit leaves it, or nothing where the repository holds none. */
function taskNow(root: string): TaskFile | null {
  const path = join(root, TASK_FILE);
  return existsSync(path) ? readTask(readFileSync(path, "utf8")) : null;
}

const named = (step: Step) => (step.title ? `the step "${step.title}"` : "the step");

/**
 * What the task file lacks (s-kbb9uqt5pthmgar), one refusal for each thing missing or wrong. A sid that names no node is left to
 * `sheriff citations`.
 */
export function incompleteTask(root: string, spec: Specification, isRule: (kind?: string) => boolean): Finding[] {
  const task = taskNow(root);
  if (!task) return [];
  const found: Finding[] = [];
  const refuse = (at: number | null, message: string) => found.push({ where: at === null ? TASK_FILE : `${TASK_FILE}:${at}`, message });
  const notRules = (at: number, sids: string[]) => {
    for (const sid of sids) if (spec.nodes.has(sid) && !isRule(spec.nodes.get(sid)!.node.kind)) refuse(at, `${sid} names a node of the kind ${spec.nodes.get(sid)!.node.kind}, which is not a rule`);
  };

  if (!task.title) refuse(null, 'the title of the task is missing: it is a first-level heading, "# <title>"');
  for (const name of [SOLVED, WHY]) {
    const section = task.sections.get(name);
    if (!section) refuse(null, `the task file lacks the section "## ${name}"`);
    else if (!section.lines.some((l) => l.text.trim())) refuse(section.at, `the section "## ${name}" is empty`);
  }

  const left = task.sections.get(LEFT_OUT);
  if (left) {
    const { items, outside } = itemsOf(left.lines);
    if (!items.length && !outside.length) refuse(left.at, `the section "## ${LEFT_OUT}" is empty: leave the section out where the task implements each of its rules in full`);
    for (const line of outside) refuse(line.at, `the section "## ${LEFT_OUT}" is a list with one item for each part of a rule that is left out, and this line is in no item`);
    const todos = [...spec.nodes.values()].flatMap(({ node }) => ((node.meta?.todos ?? []) as Array<{ text: string }>).map((todo) => ({ sid: node.sid, cites: cited(todo.text) })));
    for (const { at, lines } of items) {
      const text = lines.map((l) => l.text).join("\n");
      const sids = cited(text);
      if (!sids.length) refuse(at, "the item cites no rule: name the rule that the task implements only in part, by § followed by its sid");
      else if (!saysSomething(text.replace(/§s-[2-9a-z]+/g, ""))) refuse(at, "the item only cites a rule: say which part of the rule is left out, and name the thing that this part depends on and that the system does not have yet, and the later task that implements this part");
      notRules(at, sids);
      for (const sid of sids) {
        if (!isRule(spec.nodes.get(sid)?.node.kind) || todos.some((todo) => todo.sid === sid || todo.cites.includes(sid))) continue;
        refuse(at, `the task implements ${sid} only in part, and the rule neither has a todo nor is cited in one: add a todo on the part that is left out`);
      }
    }
  }

  const steps = task.sections.get(STEPS);
  if (!steps) refuse(null, `the task file lacks the section "## ${STEPS}"`);
  else if (!task.steps.length) refuse(steps.at, `the section "## ${STEPS}" contains no step: each step is a list item with a checkbox, "- [ ] **<title>** <what is to be done>"`);
  const first = new Map<string, Step>();
  for (const step of task.steps) {
    if (!step.title) refuse(step.at, "the step lacks a title: it stands in bold at the start of the step");
    else if (first.has(step.title)) refuse(step.at, `${named(step)} has the same title as the step in line ${first.get(step.title)!.at}`);
    else first.set(step.title, step);
    if (!saysSomething(step.description)) refuse(step.at, `${named(step)} does not say what is to be done in it`);
    if (!step.rules.length) refuse(step.at, `${named(step)} lacks the line "${RULES}", which cites each rule that the step implements`);
    for (const { at, text } of step.rules) {
      const sids = cited(text);
      if (!sids.length && !/^none, because\s+\S/.test(text)) refuse(at, `the line "${RULES}" of ${named(step)} neither cites a rule, by § followed by its sid, nor says why the step is needed, as "${RULES} none, because <reason>"`);
      notRules(at, sids);
    }
    if (!step.account.length) refuse(step.at, `${named(step)} lacks the line "${ACCOUNT}", which cites each node that the step takes into account, or is "${ACCOUNT} none"`);
    for (const { at, text } of step.account) {
      if (!cited(text).length && text !== "none") refuse(at, `the line "${ACCOUNT}" of ${named(step)} neither cites a node, by § followed by its sid, nor is "${ACCOUNT} none"`);
    }
  }
  return found;
}

/**
 * Whether `git commit --amend` makes the commit, so that the commit replaces the one that `HEAD` names (s-7yxhhxff68hbedh). Git gives its
 * hooks the author date of the commit being made, and a commit that replaces another keeps the author date of the commit that it replaces.
 */
export function amending(root: string, env: NodeJS.ProcessEnv): boolean {
  const authored = env.GIT_AUTHOR_DATE?.replace(/^@/, "");
  return Boolean(authored) && git(root, "log", "-1", "--format=%ad", "--date=raw", "HEAD").out.trim() === authored;
}

/** Whether the commit being made is a merge commit. Where it replaces a merge commit, git sets no `MERGE_HEAD`, and `HEAD` has a second parent. */
export const merging = (root: string, env: NodeJS.ProcessEnv) =>
  git(root, "rev-parse", "-q", "--verify", "MERGE_HEAD").ok || (amending(root, env) && git(root, "rev-parse", "-q", "--verify", "HEAD^2").ok);

/** The parent of the commit being made. The parent of a commit that `git commit --amend` makes is that of the commit that it replaces. */
const parentOf = (root: string, env: NodeJS.ProcessEnv) => (amending(root, env) ? "HEAD~1" : "HEAD");

/**
 * The version of the task file before a commit whose parent is `parent` (s-7yxhhxff68hbedh): the one in that parent or, where the parent has
 * none, the one deleted by the latest commit that deleted the task file, provided that this version gives the task the same title.
 */
function taskBefore(root: string, now: TaskFile, parent: string): TaskFile | null {
  const held = git(root, "show", `${parent}:${TASK_FILE}`);
  if (held.ok) return readTask(held.out);
  // With --full-history, git also follows a merged branch, even if the task file existed only on that branch.
  const deleting = git(root, "log", "-1", "--full-history", "--diff-filter=D", "--format=%H", parent, "--", TASK_FILE).out.trim();
  const deleted = deleting ? git(root, "show", `${deleting}~1:${TASK_FILE}`) : { ok: false, out: "" };
  const was = deleted.ok ? readTask(deleted.out) : null;
  return was?.title === now.title ? was : null;
}

/** A task whose task file a commit deleted (s-kmy56vbupvjbqtc). */
export interface FinishedTask {
  /** The last commit of the task: the one that deleted the task file. */
  last: string;
  /** The task file as it was just before that commit: its text, and what was read from it. */
  text: string;
  file: TaskFile;
  /** The commits of the task, each after its ancestors. */
  commits: string[];
}

/**
 * The commits that added the task file (`A`) or deleted it (`D`) in the given range of the history, the latest first. With --full-history, git
 * also follows a merged branch, even if the task file existed only on that branch.
 */
function commitsWith(root: string, change: "A" | "D", ...range: string[]): string[] {
  const found = git(root, "log", "--full-history", `--diff-filter=${change}`, "--format=%H", ...range, "--", TASK_FILE);
  if (!found.ok) throw new Error(`git could not read the history of ${TASK_FILE}`);
  return found.out.split("\n").filter(Boolean);
}

/** The text of the task file in the given commit. */
const textAt = (root: string, commit: string) => git(root, "show", `${commit}:${TASK_FILE}`).out;

/**
 * Returns the commit that deleted the file of the task that the commit `added` continues (s-kmy56vbupvjbqtc), or nothing if `added` begins a
 * new task. The commit `added` added a task file. It continues a task if the latest of its ancestors that deleted a task file deleted one with
 * the same title as the file that `added` added.
 */
function continuedFrom(root: string, added: string): string | undefined {
  const deleting = commitsWith(root, "D", "-1", added)[0];
  return deleting && readTask(textAt(root, `${deleting}~1`)).title === readTask(textAt(root, added)).title ? deleting : undefined;
}

/** The task that the commit `last` finished by deleting the task file, with the commits of the task (s-kmy56vbupvjbqtc). */
export function finishedTask(root: string, last: string): FinishedTask {
  const text = textAt(root, `${last}~1`);
  const commits: string[] = [];
  for (let deleting: string | undefined = last; deleting; ) {
    // Another task that a merge brought into the branch may have been added later than this one. Its file was deleted before `deleting`.
    const added: string | undefined = commitsWith(root, "A", deleting).find((commit) => commitsWith(root, "D", "--ancestry-path", `${commit}..${deleting}`).length === 1);
    if (!added) break;
    const later = git(root, "rev-list", "--reverse", "--topo-order", "--ancestry-path", "--no-merges", `${added}..${deleting}`).out.split("\n").filter(Boolean);
    commits.unshift(added, ...later);
    deleting = continuedFrom(root, added);
  }
  return { last, text, file: readTask(text), commits };
}

/**
 * The tasks that a push finishes (s-3bupkra3tg7wd6c): those that have at least one step marked as done, and whose last commit is reachable
 * from one of the given commits and is contained in no remote-tracking branch. The given commits are those that the refs of the push point to, in the
 * order in which git passes the refs to the hook. Each task is returned with the first of these commits from which its last commit is
 * reachable. The reviewer judges the files of that commit.
 */
export function finishedTasks(root: string, pushed: string[]): Array<{ last: string; judged: string }> {
  const judged = new Map<string, string>();
  for (const commit of pushed) for (const last of commitsWith(root, "D", commit, "--not", "--remotes")) if (!judged.has(last)) judged.set(last, commit);
  if (!judged.size) return [];
  // Where the push also sends a commit that continues a task, the commit that deleted the task file before is not the task's last commit, even if
  // the task has not been finished again.
  const continued = new Set(commitsWith(root, "A", ...pushed, "--not", "--remotes").map((added) => continuedFrom(root, added)));
  return [...judged].map(([last, commit]) => ({ last, judged: commit }))
    .filter(({ last }) => !continued.has(last) && readTask(textAt(root, `${last}~1`)).steps.some((step) => step.done));
}

/** The steps that a commit marks as done (s-7yxhhxff68hbedh), given the versions of the task file after it and before it. */
const marked = (now: TaskFile, before: TaskFile | null) => now.steps.filter((s) => s.done && !before?.steps.some((b) => b.done && b.title === s.title));

/** What a past commit does with the task file: whether it leaves one in the repository, and whether it marks a step in that file as done. */
export function taskIn(root: string, commit: string): { planned: boolean; marks: boolean } {
  const held = git(root, "show", `${commit}:${TASK_FILE}`);
  if (!held.ok) return { planned: false, marks: false };
  const now = readTask(held.out);
  return { planned: true, marks: marked(now, taskBefore(root, now, `${commit}~1`)).length > 0 };
}

/** Whether the given commit or one of its ancestors added a task file. */
export const addedBy = (root: string, commit: string) => commitsWith(root, "A", "-1", commit).length > 0;

/** The step of a task that the commit being made carries out. */
export interface CarriedOut {
  /** The task file as the commit leaves it. */
  text: string;
  /** The title of the step. */
  title: string;
  /** The step as it is written in the task file. */
  step: string;
  /** The sids of the rules that the step implements. */
  rules: string[];
  /** The sids of the nodes that the step takes into account. */
  account: string[];
  /** The parent of the commit. */
  parent: string;
}

/** The step that the commit being made marks as done, or nothing if the commit marks none or is a merge commit. */
export function carriedOut(root: string, env: NodeJS.ProcessEnv): CarriedOut | null {
  const now = taskNow(root);
  if (!now || merging(root, env)) return null;
  const step = marked(now, taskBefore(root, now, parentOf(root, env)))[0];
  if (!step) return null;
  const text = readFileSync(join(root, TASK_FILE), "utf8");
  const citedIn = (lines: Step["rules"]) => [...new Set(lines.flatMap((line) => cited(line.text)))];
  return { text, title: step.title, step: linesOf(text, step), rules: citedIn(step.rules), account: citedIn(step.account), parent: parentOf(root, env) };
}

/**
 * Refuses a commit that marks more than one step as done, and a commit that leaves a task file in the repository but changes or removes in it a
 * step that was marked as done before the commit (s-7yxhhxff68hbedh). A merge commit is refused in neither case.
 */
export function markedSteps(root: string, env: NodeJS.ProcessEnv): Finding[] {
  const now = taskNow(root);
  if (!now || merging(root, env)) return [];
  const before = taskBefore(root, now, parentOf(root, env));
  const found: Finding[] = [];
  const steps = marked(now, before);
  if (steps.length > 1) {
    found.push({ where: TASK_FILE, message: `the commit marks ${steps.length} steps as done, ${steps.map((s) => `"${s.title}"`).join(" and ")}: each step is carried out in a commit of its own` });
  }
  for (const was of before?.steps ?? []) {
    if (!was.done) continue;
    const kept = now.steps.find((s) => s.title === was.title);
    if (kept?.done && kept.text === was.text) continue;
    const how = !kept ? "is removed" : kept.done ? "is changed" : "is no longer marked as done";
    found.push({ where: kept ? `${TASK_FILE}:${kept.at}` : TASK_FILE, message: `${named(was)} was marked as done before the commit and ${how}: such a step stays as it is` });
  }
  return found;
}

/**
 * The environment variables that the agents' harnesses set for the shell commands that the agents run (s-fhm9dj8sze74tkv). Git passes them on
 * to its hooks. A harness without a variable of its own in this list is recognised by `AI_AGENT`.
 */
export const HARNESS_VARIABLES = [
  "CLAUDECODE", "CODEX_THREAD_ID", "COPILOT_CLI", "COPILOT_AGENT", "CURSOR_AGENT", "GROK_AGENT",
  "ANTIGRAVITY_AGENT", "GEMINI_CLI", "QWEN_CODE", "OPENCODE", "PI_CODING_AGENT", "AI_AGENT",
];

/** Whether an agent makes the commit, judged by the environment of the git hook (s-fhm9dj8sze74tkv). Grok Build sets its variable to `1`. */
const madeByAgent = (env: NodeJS.ProcessEnv) => HARNESS_VARIABLES.some((name) => (name === "GROK_AGENT" ? env[name] === "1" : env[name] !== undefined));

/**
 * The finding on a commit that changes the system's code and marks no step of the task file as done (s-bgbj96w9bsupxqd): a refusal where an
 * agent makes the commit or where the `strict` flag is on as the commit leaves it, and a warning otherwise. `changesCode` says whether the
 * commit, compared with the given parent, changes anything in the system's code but SpecTags and generated code. `changesCode` is called
 * only where the commit marks no step. For a merge commit, the merged commits are judged instead (s-ytrb9nt89v5794k).
 */
export async function unmarkedChange(root: string, env: NodeJS.ProcessEnv, strict: boolean, changesCode: (parent: string) => Promise<boolean>): Promise<Finding[]> {
  const now = taskNow(root);
  if ((now && marked(now, taskBefore(root, now, parentOf(root, env))).length) || !(await changesCode(parentOf(root, env)))) return [];
  const message = now
    ? "the commit changes the system's code and marks no step of the task file as done: mark the step that the commit carries out"
    : "the commit changes the system's code, and the repository holds no task file: write one, with the step that the commit carries out marked as done";
  return [{ where: TASK_FILE, message, ...(strict || madeByAgent(env) ? {} : { reported: true as const }) }];
}
