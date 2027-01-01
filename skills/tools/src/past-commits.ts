import { parentSpecification } from "./binding.ts";
import { configAt, ownerSettings, readsAs, strictDefault, type Config } from "./config.ts";
import { base, before, git } from "./diff.ts";
import { notGenerated } from "./generators.ts";
import { codeReader } from "./lists.ts";
import { addedBy, TASK_FILE, taskIn } from "./task.ts";
import type { Finding } from "./validate.ts";
import { changesMoreThanTags, compareFiles } from "./versions.ts";

/** A commit made in the past that changes the system's code and marks no step of the task file as done (s-ytrb9nt89v5794k). */
interface FoundCommit {
  hash: string;
  /** The first line of the commit's message. */
  subject: string;
  /** Whether the commit leaves a task file in the repository. */
  planned: boolean;
  /** Whether the `strict` flag is on as the commit leaves it. */
  strict: boolean;
  /** The number of entries for the `strict` flag in the settings as the commit leaves them. */
  entries: number;
}

/**
 * Commits that a merge brings in or a push sends: those in the range `range` of git's history. `entries` is the number of entries for the `strict`
 * flag in the settings as the merge commit, or the commit that the pushed ref points to, leaves them.
 */
export interface Incoming {
  range: string[];
  entries: number;
}

/** The files that a commit changes, each with the path that it had in the commit's parent. */
function changedFiles(root: string, parent: string, commit: string): Array<{ path: string; before: string }> {
  const listed = git(root, "diff", "--name-status", "-M", "-z", "--no-ext-diff", parent, commit);
  if (!listed.ok) throw new Error(`git could not compare the commit ${commit} with its parent`);
  const words = listed.out.split("\0");
  const files: Array<{ path: string; before: string }> = [];
  for (let i = 0; i + 1 < words.length; ) {
    const renamed = /^[RC]/.test(words[i++]!);
    const from = words[i++]!;
    files.push({ path: renamed ? words[i++]! : from, before: from });
  }
  return files;
}

/** Whether a past commit changes anything in the system's code but SpecTags and code generated from the specification (s-bgbj96w9bsupxqd). */
async function changedCode(root: string, commit: string, config: Config): Promise<boolean> {
  const parent = base(root, `${commit}~1`);
  const inCode = (path: string) => readsAs(config, path) !== null;
  const files = changedFiles(root, parent, commit).filter((f) => inCode(f.path) || inCode(f.before));
  const spec = files.length ? parentSpecification(root, commit) : null;
  if (!spec) return false;
  const read = codeReader(root, spec);
  // A file that the commit moves out of the system's code is removed from the code, and a file that it moves into the code is added to it.
  const at = async (path: string, ref: string) => {
    const text = inCode(path) ? before(root, path, ref) : null;
    return text === null ? null : read(path, text);
  };
  const changed: string[] = [];
  for (const f of files) {
    if (changesMoreThanTags(compareFiles(await at(f.before, parent), await at(f.path, commit), [f.path, f.before].some((p) => readsAs(config, p) === "tests")))) changed.push(inCode(f.path) ? f.path : f.before);
  }
  return notGenerated(root, changed, [spec, parentSpecification(root, parent)], config).length > 0;
}

/** The commit, if it changes the system's code and marks no step. Its settings, specification and task file are read as the commit leaves them. */
async function judged(root: string, hash: string): Promise<FoundCommit | null> {
  const config = configAt(root, hash);
  const { planned, marks } = taskIn(root, hash);
  if (!config || marks || !(await changedCode(root, hash, config))) return null;
  const subject = git(root, "log", "-1", "--format=%B", hash).out.split("\n")[0]!;
  return { hash, subject, planned, strict: ownerSettings(config, strictDefault(root)).strict, entries: config.strict.length };
}

/**
 * The finding on the commits that a merge brings in or a push sends, if any of them changes the system's code and marks no step of the task file
 * as done (s-ytrb9nt89v5794k). Only the first parent of each commit is followed, and merge commits themselves are not judged. The finding is a
 * refusal if the `strict` flag is on in at least one of the commits found and no entry for the flag has been added since that commit.
 */
export async function unmarkedCommits(root: string, operation: "merge" | "push", incoming: Incoming[]): Promise<Finding[]> {
  const results = new Map<string, FoundCommit | null>();
  let refused = false;
  for (const { range, entries } of incoming) {
    const listed = git(root, "rev-list", "--first-parent", "--no-merges", ...range);
    if (!listed.ok) throw new Error(`git could not list the commits of the ${operation}`);
    for (const hash of listed.out.split("\n").filter(Boolean)) {
      // Where neither a commit nor any of its ancestors added a task file, the same is true of every older commit in the list.
      if (!addedBy(root, hash)) break;
      if (!results.has(hash)) results.set(hash, await judged(root, hash));
      const found = results.get(hash);
      if (found?.strict && entries <= found.entries) refused = true;
    }
  }
  const found = [...results.values()].filter((c) => c !== null);
  if (!found.length) return [];
  const named = found.map((c) => `\n  ${c.hash} ${c.subject}: ${c.planned ? "marks no step of the task file as done" : "leaves no task file in the repository"}`).join("");
  const message = `the ${operation} ${operation === "merge" ? "brings in" : "sends"} commits that change the system's code and mark no step of the task file as done:${named}`;
  if (!refused) return [{ where: TASK_FILE, message, reported: true }];
  const way = `\nEither of the following lets the ${operation} pass:`
    + "\n  - the change that each of these commits makes is redone as a step of a task, on a branch that contains none of these commits;"
    + `\n  - an owner turns the strict flag off with sheriff settings strict off. After the ${operation}, an owner can turn it on again.`;
  return [{ where: TASK_FILE, message: message + way }];
}
