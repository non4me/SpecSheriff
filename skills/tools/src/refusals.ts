import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { now } from "./approvals.ts";
import { git } from "./diff.ts";

/** One finding of the reviewer that led to a refusal (s-33ayhgzqvqcf8qu). A finding on a commit also holds the judgement that it belongs to and the place in the code. */
export interface RefusalFinding {
  nodes: string[];
  problem: string;
  judgement?: string;
  file?: string | null;
  line?: number | null;
}

/** What the reviewer judged, by which a later review finds the refusal. */
export interface Judged {
  /** Only in a refusal of a task: the commit whose files the reviewer judged. */
  commit?: string;
  /** The title of the step. Like `parent` and `tree`, it is present only in a refusal of a commit that marks a step of a task as done and that has a parent. */
  step?: string;
  /** The hash of the commit's parent. */
  parent?: string;
  /** The hash of the git tree that holds the files of the refused commit. */
  tree?: string;
}

/** A line of the log that holds a refusal. */
export interface Refusal extends Judged {
  at: string;
  subject: string;
  findings: RefusalFinding[];
}

/** One item of the result of an analysis (s-7exdet2mtdzhsq7). A line of the log holds it together with the time at which it was recorded. */
interface AnalysisItem {
  cause: string | number;
  findings?: string[];
  correctiveAction?: string;
  carriedOut?: true;
}

/** A recorded cause, with the corrective actions recorded for it. `carriedOut` is the time at which an action was recorded as carried out. */
interface Cause {
  text: string;
  actions: Array<{ text: string; carriedOut?: string }>;
}

/** What the log holds. A refusal and a cause are each numbered by their place in their list, from 1. */
export interface RefusalLog {
  refusals: Refusal[];
  causes: Cause[];
  /** The number of the cause that applies to a finding, keyed by the finding's number, such as `12.1`. */
  causeOf: Map<string, number>;
}

const ITEM_PROPERTIES = ["cause", "findings", "correctiveAction", "carriedOut"];

/** The path of the log: `specsheriff/refusals.jsonl` in the git directory that all the working trees of a clone share (s-33ayhgzqvqcf8qu). */
export function refusalsFile(root: string): string {
  const common = git(root, "rev-parse", "--git-common-dir");
  if (!common.ok) throw new Error(`${root} is not in a git repository`);
  return join(resolve(root, common.out.trim()), "specsheriff", "refusals.jsonl");
}

function addLines(root: string, lines: object[]): void {
  const file = refusalsFile(root);
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, lines.map((line) => JSON.stringify(line) + "\n").join(""));
}

/**
 * Adds a refusal to the log (s-33ayhgzqvqcf8qu), given the findings that led to it. With no such finding, there is no refusal, and nothing
 * is added. `judged` is given only where a task or a step of a task is refused. Where the line cannot be added, `notice` is told why, and
 * the function returns as usual, so the refusal itself is unaffected.
 */
export function addRefusal(root: string, subject: string, findings: RefusalFinding[], notice?: (message: string) => void, judged: Judged = {}): void {
  if (!findings.length) return;
  try {
    addLines(root, [{ at: now(), subject, ...judged, findings }]);
  } catch (error) {
    notice?.(`sheriff: this refusal could not be added to the log of the reviewer's refusals: ${(error as Error).message}\n`);
  }
}

/** The findings of a refusal, each with its number, given the refusal's place in the list of refusals. */
const numbered = (refusal: Refusal, index: number) => refusal.findings.map((finding, i) => ({ number: `${index + 1}.${i + 1}`, finding }));

/** Reads the log. A clone without the file has an empty log. */
export function readRefusals(root: string): RefusalLog {
  const file = refusalsFile(root);
  const log: RefusalLog = { refusals: [], causes: [], causeOf: new Map() };
  if (!existsSync(file)) return log;
  for (const text of readFileSync(file, "utf8").split("\n").filter(Boolean)) {
    const line = JSON.parse(text) as Refusal | (AnalysisItem & { at: string });
    if ("subject" in line) log.refusals.push(line);
    else apply(log, line);
  }
  return log;
}

/**
 * Finds an earlier refusal of a task in the log (s-7sawgstferpc5ja): the latest refusal whose subject is the given title and whose commit is an
 * ancestor of the commit `judged`, or is that commit itself. Returns undefined where the log contains no such refusal.
 */
export function earlierRefusal(root: string, title: string, judged: string): Refusal | undefined {
  return readRefusals(root).refusals.findLast(({ subject, commit }) => subject === title && commit !== undefined && git(root, "merge-base", "--is-ancestor", commit, judged).ok);
}

/**
 * Finds an earlier refusal of a step in the log (s-syq7zumxwe573jt). Of the refusals of commits that marked the step with the given title and
 * had the given parent, it returns the latest one whose tree, which holds the files of the refused commit, is still in the repository. Returns
 * undefined where the log contains no such refusal.
 */
export function earlierStepRefusal(root: string, title: string, parent: string): Refusal | undefined {
  return readRefusals(root).refusals.findLast((refusal) => refusal.step === title && refusal.parent === parent && git(root, "cat-file", "-e", `${refusal.tree}^{tree}`).ok);
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** Adds one item of an analysis, recorded at the time `at`, to what the log holds. It returns the number of the item's cause. */
function apply(log: RefusalLog, { at, cause, findings = [], correctiveAction, carriedOut }: AnalysisItem & { at: string }): number {
  const number = typeof cause === "number" ? cause : log.causes.push({ text: cause, actions: [] });
  const { actions } = log.causes[number - 1]!;
  if (correctiveAction !== undefined) actions.push({ text: correctiveAction });
  if (carriedOut) actions.at(-1)!.carriedOut = at;
  for (const finding of findings) log.causeOf.set(finding, number);
  return number;
}

/** What is wrong with an item of an analysis, given what the log holds, or null where the item can be recorded (s-7exdet2mtdzhsq7). */
function itemProblem(item: unknown, log: RefusalLog): string | null {
  if (!isObject(item)) return "it is not a JSON object";
  const { cause, findings, correctiveAction, carriedOut } = item;
  const unknown = Object.keys(item).filter((key) => !ITEM_PROPERTIES.includes(key));
  if (unknown.length) return `an item has no property ${unknown.join(", ")}: its properties are ${ITEM_PROPERTIES.join(", ")}`;
  if (typeof cause === "string" ? !cause.trim() : !Number.isInteger(cause)) return "cause must be the description of a new cause or the number of a recorded one";
  if (correctiveAction !== undefined && (typeof correctiveAction !== "string" || !correctiveAction.trim())) return "correctiveAction must be a text that describes the action";
  if (carriedOut !== undefined && carriedOut !== true) return "carriedOut can only be true";
  if (findings === undefined) {
    if (typeof cause === "string" || (correctiveAction === undefined && !carriedOut)) return "findings can be left out only where cause is the number of a recorded cause and the item holds correctiveAction or carriedOut";
  } else if (!Array.isArray(findings) || !findings.length || findings.some((f) => typeof f !== "string")) {
    return 'findings must be an array of the numbers of findings, each a string such as "12.1"';
  }
  const recorded = typeof cause === "number" ? log.causes[cause - 1] : undefined;
  if (typeof cause === "number" && !recorded) return `the log holds no cause ${cause}`;
  const known = new Set(log.refusals.flatMap((r, i) => numbered(r, i).map((f) => f.number)));
  const missing = ((findings ?? []) as string[]).filter((f) => !known.has(f));
  if (missing.length) return missing.map((f) => `the log holds no finding ${f}`).join("; ");
  if (carriedOut && correctiveAction === undefined && !recorded?.actions.length) return "no corrective action is recorded for the cause, so none can be recorded as carried out";
  return null;
}

/**
 * Records the result of an analysis, given as the text of a JSON array (s-7exdet2mtdzhsq7). It returns the number of the cause of each item. If
 * any item cannot be recorded, it adds nothing to the log and returns what is wrong with each such item.
 */
export function recordAnalysis(root: string, text: string): { problems: string[]; recorded: Array<{ number: number; cause: string }> } {
  let items: unknown;
  try {
    items = JSON.parse(text);
  } catch {
    // Refused below, like any other text that is not a JSON array.
  }
  if (!Array.isArray(items)) return { problems: ["the file does not hold a JSON array"], recorded: [] };
  const log = readRefusals(root);
  const problems = items.flatMap((item, i) => {
    const problem = itemProblem(item, log);
    return problem ? [`item ${i + 1}: ${problem}`] : [];
  });
  if (problems.length || !items.length) return { problems, recorded: [] };
  const at = now();
  const lines = (items as AnalysisItem[]).map((item) => ({ at, ...item }));
  addLines(root, lines);
  return { problems, recorded: lines.map((line) => apply(log, line)).map((number) => ({ number, cause: log.causes[number - 1]!.text })) };
}

/** The findings for which no cause is recorded, each with its number. They are grouped by refusal, and each refusal has its number. */
export function waitingFindings(log: RefusalLog): Array<{ number: number; refusal: Refusal; findings: Array<{ number: string; finding: RefusalFinding }> }> {
  return log.refusals
    .map((refusal, i) => ({ number: i + 1, refusal, findings: numbered(refusal, i).filter((f) => !log.causeOf.has(f.number)) }))
    .filter((r) => r.findings.length);
}

const HOW = `How to analyse the findings and record the result:

  1. For each finding above that has no recorded cause, find its cause: what in the way the work is done led to the problem or,
     where the finding is mistaken, what misled the reviewer. The missing test or the wrong line is what the reviewer found, not
     the cause. Several findings can have the same cause.
  2. Explain each cause to the person that you are working with, and name the nodes and the places in the code that its findings
     concern. Where the cause is already recorded and a corrective action for that cause has already been carried out, say so: the
     action did not prevent these findings.
  3. For each cause, propose corrective actions, that is, actions that keep the cause from leading to further refusals. The
     person chooses one of them or none.
  4. Write the result into a file outside the repository, as a JSON array with one object for each cause, and run
     \`sheriff refusals --record <file>\` in the same way as you ran \`sheriff refusals\`. Leave out correctiveAction where the person chose
     none. Where the cause is already recorded, record the finding under that cause: give the number of the cause in place of
     its description. For example:
     [{"cause": "The tests of a rule are written without a list of what the rule requires", "findings": ["2.1", "3.1"], "correctiveAction": "Have the instructions for agents ask for such a list"}, {"cause": 1, "findings": ["3.2"]}]
  5. Once a corrective action has been carried out, record that too, with the number of its cause. For example:
     [{"cause": 2, "carriedOut": true}]
`;

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/** What `sheriff refusals` prints (s-7exdet2mtdzhsq7). */
export function refusalsReport(root: string): string {
  const log = readRefusals(root);
  const waiting = waitingFindings(log);
  const parts: string[] = [];
  if (!log.refusals.length) parts.push("The log holds no refusal.\n");
  else if (!waiting.length) parts.push("No finding waits for its cause.\n");
  else {
    const lines = waiting.flatMap(({ number, refusal, findings }) => [
      `${number}. ${refusal.at} ${oneLine(refusal.subject)}`,
      ...findings.map(({ number: n, finding: f }) => {
        const place = f.file ? (f.line ? `${f.file}:${f.line}` : f.file) : undefined;
        return `   ${n} ${[f.judgement, f.nodes.join(", "), place].filter(Boolean).join("; ")}: ${oneLine(f.problem)}`;
      }),
    ]);
    parts.push(`Findings with no recorded cause, each under the refusal that it belongs to:\n\n${lines.join("\n")}\n`);
  }
  if (log.causes.length) {
    const times = new Map(log.refusals.flatMap((r, i) => numbered(r, i).map((f) => [f.number, r.at] as const)));
    const lines = log.causes.flatMap(({ text, actions }, i) => {
      const found = [...log.causeOf].filter(([, cause]) => cause === i + 1).map(([finding]) => times.get(finding)!);
      return [
        `${i + 1}. ${oneLine(text)}`,
        `   findings: ${found.length}`,
        ...(actions.length ? [] : ["   corrective action: none"]),
        ...actions.flatMap((a) => [
          `   corrective action: ${oneLine(a.text)}`,
          a.carriedOut ? `     carried out: recorded at ${a.carriedOut}; findings from later refusals: ${found.filter((at) => at > a.carriedOut!).length}` : "     not recorded as carried out",
        ]),
      ];
    });
    parts.push(`Recorded causes:\n\n${lines.join("\n")}\n`);
  }
  return [...parts, HOW].join("\n");
}
