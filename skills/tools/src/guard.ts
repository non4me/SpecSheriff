import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readCode, type Tag } from "./code.ts";
import { loadConfig, readsAs, type Config } from "./config.ts";
import { APPROVALS, CONFIRMATIONS, inForce, type Approval } from "./approvals.ts";
import { parentSpecification } from "./binding.ts";
import { trackedFiles } from "./diff.ts";
import { compareFiles } from "./versions.ts";
import { fingerprint, isContainer } from "./model.ts";
import { outside, patchedFiles, PatchError, patchPaths, readings, type EditedFile, type Locate } from "./patch.ts";
import { isArchive, missingExtensions, ruleKinds, versionRefusals } from "./schema.ts";
import { BINDINGS, parseBindings } from "./bindings.ts";

/** The keys of `sheriff.config.json` whose lists record the settings that only an owner of the specification changes (s-d3nkw9b6mn98vuw). */
const OWNER_LISTS = ["approvalStatus", "strict", "extensions"];
import { loadSpecification, nodesOf, readableSpecFile, type Located, type SpecFile, type SpecNode, type Specification } from "./spec-files.ts";

export interface Edit {
  old_string: string;
  new_string: string;
  replace_all?: boolean;
}

/**
 * The input an agent's harness hands a hook before a tool runs: the tool, what it is given, and the
 * directory the session works in. Claude Code's file tools name a file; Codex's `apply_patch` gives a
 * patch as its command.
 */
export interface HookInput {
  tool_name?: string;
  cwd?: string;
  /** The session's permission mode, which the check before a shell command reads. */
  permission_mode?: string;
  /**
   * Claude Code does not pass the fields `append` and `exact` (s-gp5r2hrv4bdjpyu). `append` says whether an edit made with `Write` adds its content
   * at the end of the file. `exact` says whether the check before an edit itself refuses an edit made with `Edit` or `MultiEdit` that would not apply.
   */
  tool_input?: { file_path?: string; content?: string; append?: boolean; exact?: boolean; edits?: Edit[]; command?: string } & Partial<Edit>;
}

/** An edit with the field `exact` that would not apply to the file (s-st6td4mua9uqt9z). */
class EditError extends Error {}

function apply(text: string, edit: Edit): string | null {
  if (!text.includes(edit.old_string)) return null;
  return edit.replace_all ? text.split(edit.old_string).join(edit.new_string) : text.replace(edit.old_string, () => edit.new_string);
}

/** The file as the edit would leave it, or null where the edit would not apply and the tool refuses it itself. */
function afterEdit(tool: string, input: NonNullable<HookInput["tool_input"]>, current: string): string | null {
  if (tool === "Write") return (input.append === true ? current + (current && !current.endsWith("\n") ? "\n" : "") : "") + (input.content ?? "");
  if (tool === "Edit") return apply(current, input as Edit);
  if (tool === "MultiEdit") {
    let text: string | null = current;
    for (const e of input.edits ?? []) text = text === null ? null : apply(text, e);
    return text;
  }
  return null;
}

/**
 * The text `text` of the file at `path` with all the replacements `edits` made at the same time, each text to replace being looked for in `text` itself.
 * Throws an EditError where one of them cannot be made, or can be made in more than one way.
 */
function replacedAtOnce(path: string, text: string, edits: Edit[]): string {
  const cannot = (why: string) => new EditError(`cannot apply the edit to ${path}: ${why}. Read the file again and give each text to replace exactly as the file contains it`);
  const places: Array<{ from: number; to: number; put: string }> = [];
  for (const { old_string: old, new_string: put, replace_all } of edits) {
    if (!old) throw cannot("a text to replace is empty");
    let from = text.indexOf(old);
    if (from < 0) throw cannot(`the file does not contain the text to replace ${JSON.stringify(old)}`);
    if (!replace_all && text.includes(old, from + 1)) throw cannot(`the file contains the text to replace ${JSON.stringify(old)} more than once`);
    for (; from >= 0; from = replace_all ? text.indexOf(old, from + old.length) : -1) places.push({ from, to: from + old.length, put });
  }
  places.sort((a, b) => a.from - b.from);
  let left = "";
  let at = 0;
  for (const { from, to, put } of places) {
    if (from < at) throw cannot("two of the replacements overlap");
    left += text.slice(at, from) + put;
    at = to;
  }
  return left + text.slice(at);
}

/** The text of the file at `path` as an edit with the field `exact` leaves it, `current` being its text before the edit, or null where there is no such file. */
function afterExactEdit(path: string, tool: string, given: NonNullable<HookInput["tool_input"]>, current: string | null): string {
  if (current === null) throw new EditError(`cannot apply the edit to ${path}: no such file`);
  const lf = (text = "") => text.replaceAll("\r\n", "\n");
  const edits = (tool === "Edit" ? [given as Edit] : (given.edits ?? [])).map((e) => ({ ...e, old_string: lf(e.old_string), new_string: lf(e.new_string) }));
  const next = replacedAtOnce(path, lf(current), edits);
  return current.includes("\r\n") ? next.replaceAll("\n", "\r\n") : next;
}

/**
 * Judges an edit an agent is about to make, made with the file tools or as a patch in Codex's format:
 * the reason it is refused, or null where it may be made. It refuses an edit that would leave a node approved with a wording
 * for which no approval is in force, change a node's approval, write an approvals file of a release before 0.8.0, or change the
 * code of a rule whose SpecTag no test carries. It refuses the whole patch where it refuses one of the patch's files or cannot
 * read or apply the patch.
 */
export async function guard(root: string, input: HookInput): Promise<string | null> {
  const tool = input.tool_name ?? "";
  const given = input.tool_input;
  if (tool === "apply_patch") {
    const patch = given?.command ?? "";
    try {
      for (const located of readings(root, input.cwd ?? root, patchPaths(patch))) {
        const refused = await judge(root, patchedFiles(root, located, patch));
        if (refused) return refused;
      }
    } catch (error) {
      if (error instanceof PatchError) return error.message;
      throw error;
    }
    return null;
  }
  if (!given?.file_path || !["Write", "Edit", "MultiEdit"].includes(tool)) return null;
  try {
    for (const located of readings(root, root, [given.file_path])) {
      const refused = await judge(root, editedFile(root, located, tool, given));
      if (refused) return refused;
    }
  } catch (error) {
    if (error instanceof EditError) return error.message;
    throw error;
  }
  return null;
}

/** A list containing the file in the repository that an edit made with `Write`, `Edit` or `MultiEdit` changes. It is empty where there is no such file. Throws an EditError for an edit with the field `exact` that would not apply. */
export function editedFile(root: string, located: Locate, tool: string, given: NonNullable<HookInput["tool_input"]>): EditedFile[] {
  const path = located(given.file_path!);
  if (outside(path)) return [];
  const held = existsSync(join(root, path)) ? readFileSync(join(root, path), "utf8") : null;
  const current = held ?? "";
  if (given.exact === true && tool !== "Write") return [{ path, before: current, after: afterExactEdit(path, tool, given, held) }];
  // Claude Code's Edit and MultiEdit read a file's CRLF line endings as LF when they look for the text to replace. The file they write keeps CRLF.
  const crlf = tool !== "Write" && current.includes("\r\n");
  const next = afterEdit(tool, given, crlf ? current.replaceAll("\r\n", "\n") : current);
  return next === null ? [] : [{ path, before: current, after: crlf ? next.replace(/\r?\n/g, "\r\n") : next }];
}

/** Whether the file system treats two names that differ only in letter case as naming the same file, as it does on Windows and macOS. */
const IGNORES_CASE = process.platform === "win32" || process.platform === "darwin";

/** Whether a path names one of the approvals files that releases before 0.8.0 used to write. Where the file system ignores letter case, so does this check. */
const isJournal = (path: string) => [APPROVALS, CONFIRMATIONS].some((j) => (IGNORES_CASE ? j.toLowerCase() === path.toLowerCase() : j === path));

/** How a refusal names a node: by its sid and location, or by its title if the reindex has not yet given it a sid. */
const named = (node: SpecNode) => (node.sid ? `${node.sid} (${node.location})` : `the node "${node.title}", which has no sid yet`);

/** Whether two approvals are the same: the same fingerprint, the same approver and the same withdrawal, if any. */
const sameApproval = (a?: Approval, b?: Approval) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * The refusals concerning the nodes whose approval an edit changes (s-st6td4mua9uqt9z). Only `sheriff approve` and `sheriff request-approval`
 * record an approval, and only `sheriff approve` records its withdrawal. Each node that the edit leaves in the files that the repository
 * keeps is compared with that node as the working tree held it before the edit or, where the working tree did not hold it, as the last
 * commit holds it. An entry of the archive that the edit adds or changes is compared with the node that the entry archives, that is, the
 * node with the entry's location, kind and wording (s-j4webte36gkraju).
 */
function approvalEdits(root: string, spec: Specification, edited: Map<string, unknown>, written: SpecFile[]): string[] {
  let last: Specification | null | undefined;
  const committed = () => (last === undefined ? (last = parentSpecification(root)) : last);
  const reasons: string[] = [];
  const refusal =
    "the edit changes its approval. Only sheriff approve records an owner's own approval and each withdrawal of an approval, " +
    "and only sheriff request-approval records an approval that the independent reviewer gives";
  for (const { node, file } of written.filter((f) => !isArchive(f.path)).flatMap(nodesOf)) {
    // A node without a sid matches no node before the edit.
    const before = node.sid ? (spec.nodes.get(node.sid) ?? committed()?.nodes.get(node.sid)) : undefined;
    if (!sameApproval(node.approval, before?.node.approval)) reasons.push(`${file.path}: ${named(node)}: ${refusal}`);
  }
  const key = (n: SpecNode) => `${n.location}\u0000${n.kind}\u0000${fingerprint(n)}`;
  const entry = (n: SpecNode) => `${key(n)}\u0000${JSON.stringify(n.approval ?? null)}`;
  const held = new Map<string, number>();
  for (const f of spec.archive) if (edited.has(f.path)) for (const n of f.data.nodes ?? []) held.set(entry(n), (held.get(entry(n)) ?? 0) + 1);
  for (const f of written.filter((w) => isArchive(w.path))) {
    for (const n of f.data.nodes ?? []) {
      const left = held.get(entry(n)) ?? 0;
      if (left) {
        held.set(entry(n), left - 1);
        continue;
      }
      const archived = [...spec.nodes.values(), ...(committed()?.nodes.values() ?? [])].find((at) => !at.file.taken && key(at.node) === key(n));
      if (!sameApproval(n.approval, archived?.node.approval)) reasons.push(`${f.path}: ${n.location}: ${refusal}`);
    }
  }
  return reasons;
}

/** Judges the files an edit touches, each as it is and as the edit leaves it, together. */
async function judge(root: string, files: EditedFile[]): Promise<string | null> {
  if (!files.length) return null;
  try {
    return await judgeAll(root, files);
  } catch (error) {
    if (error instanceof Unjudged) return error.message;
    throw error;
  }
}

/** Thrown when `sheriff hook before-edit` cannot read a file that it needs in order to judge the edit. */
class Unjudged extends Error {}

async function judgeAll(root: string, files: EditedFile[]): Promise<string | null> {
  // `sheriff reindex` moves into the nodes the approvals recorded in `specs/_approvals.jsonl` and `specs/_confirmations.jsonl`, files
  // that releases before 0.8.0 used to write. An agent's edit that creates, changes or removes either of the two files would
  // therefore record approvals without going through `sheriff approve` (s-st6td4mua9uqt9z).
  const journals = files.filter((f) => isJournal(f.path));
  if (journals.length) return journals.map((f) => `${f.path}: the edit writes approvals that only sheriff approve records`).join("\n");
  // Only `sheriff settings` changes the lists that record the settings only an owner changes (s-st6td4mua9uqt9z). A settings file
  // that is missing or is not valid JSON is treated as holding none of those lists.
  const settings = files.find((f) => f.path === "sheriff.config.json");
  if (settings) {
    const lists = (text: string | null) => {
      let value: Record<string, unknown> = {};
      try {
        value = (JSON.parse(text ?? "") ?? {}) as Record<string, unknown>;
      } catch {
        // treated as holding none of the lists
      }
      return OWNER_LISTS.map((key) => JSON.stringify(value[key] ?? []));
    };
    const was = lists(settings.before);
    const now = lists(settings.after);
    const changed = OWNER_LISTS.filter((_, i) => was[i] !== now[i]);
    if (changed.length) return `sheriff.config.json: the edit changes ${changed.join(", ")}, which an owner of the specification changes only with sheriff settings`;
  }
  // The edit is judged as if it did not write a file that cannot be read in the state it is in before the edit. The agent can then repair
  // that file. A file that cannot be read and that the edit does not write makes the guard refuse the edit and name the file
  // (s-st6td4mua9uqt9z).
  const isSpecFile = (path: string) => path.startsWith("specs/") && path.endsWith(".json") && !path.startsWith("specs/_schema/");
  const unreadable = new Set(files.filter((f) => isSpecFile(f.path) && existsSync(join(root, f.path)) && !readableSpecFile(root, f.path)).map((f) => f.path));
  let config: Config;
  try {
    config = loadConfig(root);
  } catch (error) {
    if (!settings) return `${(error as Error).message}: sheriff hook before-edit cannot read sheriff.config.json, which it needs to judge the edit`;
    // The edit writes the settings, which have been judged above by the lists that an owner changes.
    unreadable.add(settings.path);
    if (files.every((f) => unreadable.has(f.path))) return null;
    return `${(error as Error).message}: sheriff hook before-edit cannot read sheriff.config.json, which it needs to judge the rest of the edit`;
  }
  files = files.filter((f) => !unreadable.has(f.path));
  const specification = (): Specification => {
    try {
      return loadSpecification(root, unreadable);
    } catch (error) {
      throw new Unjudged(`${(error as Error).message}: sheriff hook before-edit cannot read this file of the specification, which it needs to judge the edit`);
    }
  };
  // Every edit is refused while a chosen extension of the guidelines is missing from the plugin (s-mhsb6fjsq5xn6c9).
  const missing = missingExtensions(root);
  if (missing.length) return missing.map((m) => `${m.where}: ${m.message}`).join("\n");
  // Every edit is refused while a file states a version of the structure other than the one that this release writes (s-w4dgedsxjrq9fdh).
  const versions = versionRefusals(root);
  if (versions.length) return versions.map((m) => `${m.where}: ${m.message}`).join("\n");
  const reasons: string[] = [];

  // The specification as the edit leaves it: each edited file of it read, a deleted one gone, one that is not JSON left to the checks after the edit.
  const edited = new Map<string, SpecFile["data"] | null>();
  for (const f of files.filter((f) => f.path.startsWith("specs/") && f.path.endsWith(".json") && !f.path.startsWith("specs/_schema/"))) {
    if (f.after === null) edited.set(f.path, null);
    else {
      try {
        edited.set(f.path, JSON.parse(f.after));
      } catch {
        // judged by the checks after the edit
      }
    }
  }
  if (edited.size) {
    const spec = specification();
    const was = new Map<string, Located>();
    for (const [sid, at] of spec.nodes) if (edited.has(at.file.path)) was.set(sid, at);
    // A file that the SpecSheriff tools read from the plugin instead is not judged. Every other file is judged. Otherwise, a node with a
    // forged approval could be written to a file that is not judged, and then be moved from there as an approved node.
    const delivered = new Set(spec.files.filter((f) => f.taken).map((f) => f.path));
    const written = [...edited].flatMap(([path, data]) => (data && !delivered.has(path) ? [{ path, data }] : []));
    // The guard judges each node of the written files, not each sid. A node without a sid and a node with another node's sid are thus judged too.
    for (const { node, file, cell } of written.filter((f) => !isArchive(f.path)).flatMap(nodesOf)) {
      if (node.status !== "approved" || isContainer(node.kind)) continue;
      if (inForce(node, fingerprint(node, cell))) continue;
      const old = node.sid ? was.get(node.sid) : undefined;
      // A node the edit leaves as it was is the reindex's to make a draft, not this edit's fault.
      const touched = !old || old.node.status !== "approved" || fingerprint(old.node, old.cell) !== fingerprint(node, cell);
      if (touched) reasons.push(`${file.path}: ${named(node)} would stand approved over a wording for which no approval is in force: leave it a draft for one of its owners to approve`);
    }
    reasons.push(...approvalEdits(root, spec, edited, written));
  }

  const code = files.filter((f) => readsAs(config, f.path) === "code");
  const bindingsEdit = files.find((f) => f.path === BINDINGS);
  if (code.length || bindingsEdit) {
    const instead = new Map(files.map((f) => [f.path, f.after]));
    // The SpecTags of each unit of code that the edit adds or changes: a symbol, the code outside every symbol, or a file bound as a
    // whole. The units are found by comparing the file before and after the edit, as s-2x58az67bm6cxq2 compares a file in a commit
    // with the same file in the commit's parent.
    const touched: Tag[][] = [];
    for (const { path, before, after } of code) {
      const now = await readCode(path, after ?? "");
      if (!now) continue;
      const { added, changed } = compareFiles(await readCode(path, before), now);
      for (const u of [...added, ...changed]) touched.push(u.tags);
    }
    // An entry of the bindings file that the edit adds or changes is treated as a change to the file that the entry names.
    if (bindingsEdit) {
      const was = parseBindings(bindingsEdit.before).entries;
      const now = parseBindings(bindingsEdit.after).entries;
      for (const [path, tags] of now) if (JSON.stringify(tags) !== JSON.stringify(was.get(path) ?? null)) touched.push(tags);
    }
    const spec = specification();
    // The kinds of node that a SpecTag names as a rule (s-5z5gnu7pahr82xp).
    const isRule = ruleKinds(root);
    const rules = new Set<string>();
    for (const tags of touched) for (const g of tags) if (g.sid && isRule(spec.nodes.get(g.sid)?.node.kind)) rules.add(g.sid);
    if (rules.size) {
      // The tests as the edit leaves them: those the working tree holds, and those the edit writes.
      const tested = new Set<string>();
      const bare = new Set<string>();
      const tests = new Set([...trackedFiles(root), ...instead.keys()].filter((p) => readsAs(config, p) === "tests"));
      for (const p of tests) {
        const text = instead.has(p) ? instead.get(p)! : existsSync(join(root, p)) ? readFileSync(join(root, p), "utf8") : null;
        if (text === null) continue;
        const read = await readCode(p, text);
        for (const t of read?.tests ?? []) {
          if (t.sid) tested.add(t.sid);
          else if (t.bare) bare.add(t.bare);
        }
      }
      for (const sid of rules) {
        if (tested.has(sid)) continue;
        const reason = `no test carries the SpecTag of ${sid} (${spec.nodes.get(sid)!.node.location}), a rule whose code this edit changes`;
        // A test naming it by a bare sid, as an earlier release read it, is named with the command writing its SpecTag (s-utf4mbt7ref8g9c).
        reasons.push(bare.has(sid) ? `${reason}: a test names it by the bare sid, the form an earlier release read, and sheriff reindex writes its SpecTag` : `${reason}: write its test first`);
      }
    }
  }
  return reasons.length ? reasons.join("\n") : null;
}
