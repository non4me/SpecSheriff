import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { implemented, implementing, parentSpecification, readCommit, type Commit } from "./binding.ts";
import type { Tag } from "./code.ts";
import { loadConfig, ownerSettings, readsAs, strictDefault, type Config } from "./config.ts";
import { fingerprint } from "./model.ts";
import { missingExtensions, ruleKinds } from "./schema.ts";
import { git, trackedFiles } from "./diff.ts";
import { notGenerated } from "./generators.ts";
import { unmarkedCommits } from "./past-commits.ts";
import { loadSpecification, type Specification } from "./spec-files.ts";
import { amending, unmarkedChange } from "./task.ts";
import type { Finding } from "./validate.ts";

const SID = /^s-[2-9a-hjkmnp-z]{15}$/;
const SIDS = /\bs-[2-9a-hjkmnp-z]{15}\b/g;
const SCISSORS = `${"-".repeat(24)} >8 ${"-".repeat(24)}`;

/** Git's comment character, or string, as the repository's configuration sets it: `#` by default, `auto` where git chooses it. */
export function commentOf(root: string): string {
  return git(root, "config", "--get", "core.commentString").out.trim() || git(root, "config", "--get", "core.commentChar").out.trim() || "#";
}

/**
 * The message's own text (s-qqs2svksmjct753). The function leaves out each line that starts with git's comment character. It also leaves out
 * the scissors line that `git commit --verbose` writes, and every line after it. Where the comment character is `auto`, the character
 * that git chooses cannot be reproduced, so a line made of any single character, a space and the scissors text counts as the scissors line.
 */
export function messageText(text: string, comment = "#"): string {
  const lines = text.split("\n");
  const scissors = (l: string) => (comment === "auto" ? l.length === SCISSORS.length + 2 && l.slice(1) === ` ${SCISSORS}` : l === `${comment} ${SCISSORS}`);
  const cut = lines.findIndex(scissors);
  const own = cut < 0 ? lines : lines.slice(0, cut);
  return own.filter((l) => !l.startsWith(comment === "auto" ? "#" : comment)).join("\n");
}

/**
 * The sids named by the `Implementation-Needs-No-Change: <sid>` trailers of a message (s-7gab4ptjt2khfr5). The trailers are read
 * as `git interpret-trailers --parse` reads them. Each key is spelled exactly as `Implementation-Needs-No-Change`, and each value is a single sid.
 */
export function noChangeTrailers(root: string, text: string): Set<string> {
  const run = spawnSync("git", ["interpret-trailers", "--parse"], { cwd: root, input: messageText(text, commentOf(root)), encoding: "utf8" });
  const sids = new Set<string>();
  for (const line of (run.stdout ?? "").split("\n")) {
    const at = line.indexOf(":");
    if (at < 0 || line.slice(0, at) !== "Implementation-Needs-No-Change") continue;
    const value = line.slice(at + 1).trim();
    if (SID.test(value)) sids.add(value);
  }
  return sids;
}

/** A parent of the commit being made: the parent's specification, and what the commit adds, changes and removes relative to that parent. */
interface Parent {
  spec: Specification | null;
  commit: Commit;
}

/** A symbol, a test or a file's own code that the commit adds, changes or removes relative to each of its parents. */
interface Touched {
  test: boolean;
  /** Its SpecTags as the commit leaves them. */
  now: Tag[];
  /** Its SpecTags in each parent, in the order of the parents. */
  was: Tag[][];
}

/**
 * What the commit adds, changes and removes. In a merge commit, only what it adds, changes or removes relative to every parent counts
 * (s-qqs2svksmjct753, s-txbwsthdqhvyzd2).
 */
function touchedIn(parents: Parent[]): Touched[] {
  const found: Touched[] = [];
  for (const [key, { kind, now }] of parents[0]!.commit.touched) {
    const versions = parents.flatMap((p) => p.commit.touched.get(key) ?? []);
    if (versions.length === parents.length) found.push({ test: kind === "test", now, was: versions.map((v) => v.was) });
  }
  return found;
}

/**
 * A commit's message contains the sid of each node to which a SpecTag binds code that the commit adds or changes
 * (s-qqs2svksmjct753). A refusal names each node whose sid the message lacks, by its file, its sid and its location. Where `env`,
 * the environment of the git hook, is given, the function also checks that a commit that changes code marks a step of the task file as
 * done (s-bgbj96w9bsupxqd). For a merge commit, it checks this for each merged commit instead (s-ytrb9nt89v5794k).
 */
export async function message(root: string, text: string, { env }: { env?: NodeJS.ProcessEnv } = {}): Promise<Finding[]> {
  // The check reads which kinds of node need code from the schemas of the chosen extensions, so it does not run while one of them is
  // missing from the plugin (s-mhsb6fjsq5xn6c9).
  const missing = missingExtensions(root);
  if (missing.length) return missing;
  const spec = loadSpecification(root);
  const named = new Set(messageText(text, commentOf(root)).match(SIDS) ?? []);
  const findings: Finding[] = [];
  const config = loadConfig(root);
  const [first, ...merged] = parentsOf(root, env);
  const parents: Parent[] = [];
  for (const ref of [first!, ...merged]) parents.push({ spec: parentSpecification(root, ref), commit: await readCommit(root, config, spec, ref) });
  const touched = touchedIn(parents);
  // The nodes to which SpecTags bind the code that the commit adds or changes. The SpecTags are read as the commit leaves them.
  for (const sid of new Set(touched.filter((u) => !u.test).flatMap((u) => u.now.flatMap((tag) => tag.sid ?? [])))) {
    if (named.has(sid)) continue;
    const at = spec.nodes.get(sid);
    const node = at ? `${sid} (${at.node.location}) in ${at.file.path}` : sid;
    findings.push({ where: "the message", message: `the commit adds or changes code bound to ${node}, and the message does not name it` });
  }
  const { approved, strict } = ownerSettings(config, strictDefault(root));
  if (approved) findings.push(...lagging(root, spec, config, parents, touched, text));
  // The commits that a merge commit brings into the current branch are one range of git's history for each merged branch.
  if (env && merged.length) findings.push(...await unmarkedCommits(root, "merge", merged.map((ref) => ({ range: [ref, "--not", first!], entries: config.strict.length }))));
  else if (env) findings.push(...await unmarkedChange(root, env, strict, async (parent) => changesCode(root, spec, config, parents[0]!.commit, parent)));
  return findings;
}

/**
 * Whether the commit changes anything in the system's code but SpecTags and code generated from the specification (s-bgbj96w9bsupxqd). A file
 * that the commit removes counts as generated where the project's generators print it from the specification as the commit's parent contains it.
 * `parent` names that parent.
 */
function changesCode(root: string, spec: Specification, config: Config, commit: Commit, parent: string): boolean {
  return notGenerated(root, [...commit.changedBeyondTags], [spec, parentSpecification(root, parent)], config).length > 0;
}

/**
 * The parents of the commit being made: the last commit and, in a merge, the last commit of each merged branch. Git lists the last commits of the
 * merged branches in the file `MERGE_HEAD`. A commit that `git commit --amend` makes has the parents of the commit that it replaces. Only `env`, the
 * environment of the git hook, shows whether a commit is made in this way.
 */
function parentsOf(root: string, env?: NodeJS.ProcessEnv): string[] {
  const file = resolve(root, git(root, "rev-parse", "--git-path", "MERGE_HEAD").out.trim());
  const merged = existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean) : [];
  if (merged.length || !env || !amending(root, env)) return ["HEAD", ...merged];
  const replaced = git(root, "rev-list", "--parents", "-n", "1", "HEAD").out.trim().split(" ").slice(1);
  // The first commit of a repository has no parent, so `HEAD~1` names no commit there, and the commit is compared with an empty repository.
  return replaced.length ? replaced : ["HEAD~1"];
}

/**
 * The approved rules whose tests or code lag behind them after the commit (s-txbwsthdqhvyzd2). The commit is refused for each of them unless a
 * trailer in the message says that the rule's implementation needs no change (s-7gab4ptjt2khfr5). The tests lag where the commit changes the
 * rule's approved wording, tests were bound to it before, and the commit touches no test that is bound to it before or after the commit. The code lags
 * where the commit changes the wording or touches the rule's tests, code was bound to it before, and the commit touches no code that is bound to it
 * before or after the commit. Code and tests that are bound to the rule through chains of `implements` links count too. In a merge commit, the
 * wording counts as changed only where it differs from every parent's, and code and tests count as bound before the commit where any parent binds
 * them.
 */
function lagging(root: string, spec: Specification, config: Config, parents: Parent[], touched: Touched[], text: string): Finding[] {
  const isRule = ruleKinds(root);
  const kept = new Set(trackedFiles(root));
  // The rules to which the tests or the code that the commit adds, changes or removes are bound, after the commit or in a parent.
  const tests = new Set<string>();
  const code = new Set<string>();
  for (const unit of touched) {
    const bind = (tags: Tag[], state: Specification | null) => {
      for (const tag of tags) if (tag.sid) for (const rule of implemented(state ?? spec, tag.sid)) (unit.test ? tests : code).add(rule);
    };
    bind(unit.now, spec);
    unit.was.forEach((tags, i) => bind(tags, parents[i]!.spec));
  }
  // Bound before the commit: the lists of the rule and of the nodes that implement it, as a parent holds them. These lists also name the project's
  // own tools and their tests, which are no part of the system's code (s-hheus6f395ynqvc).
  const before = (sid: string, list: "code" | "tests") => parents.some(({ spec: was }) => was && [...implementing(was, sid)].some((s) => {
    const meta = was.nodes.get(s)?.node.meta as { code?: Array<{ file: string }>; tests?: string[] } | undefined;
    const paths = list === "code" ? meta?.code?.map((c) => c.file) : meta?.tests?.map((t) => t.split("::")[0]!);
    return Boolean(paths?.some((path) => readsAs(config, path) === list));
  }));
  const stated = noChangeTrailers(root, text);
  const found: Finding[] = [];
  for (const [sid, { node, file, cell }] of spec.nodes) {
    if (!kept.has(file.path) || node.status !== "approved" || !isRule(node.kind) || stated.has(sid)) continue;
    const now = fingerprint(node, cell);
    // The approved wording counts as changed where, for each parent, it differs from the last approval that the parent records for the rule.
    const reworded = parents.every(({ spec: was }) => {
      const last = was?.nodes.get(sid)?.node.approval;
      return last !== undefined && last.fingerprint !== now;
    });
    const testsLag = reworded && before(sid, "tests") && !tests.has(sid);
    const codeLags = (reworded || tests.has(sid)) && before(sid, "code") && !code.has(sid);
    if (!testsLag && !codeLags) continue;
    const what = testsLag && codeLags ? "its tests and its code lag" : testsLag ? "its tests lag" : "its code lags";
    found.push({ where: `${sid} (${node.location}) in ${file.path}`, message: `${what} behind it; where its implementation needs no change, the message says so with the trailer Implementation-Needs-No-Change: ${sid}` });
  }
  return found;
}
