import { existsSync, readdirSync, readFileSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import { readCode } from "./code.js";
import { loadConfig, readsAs } from "./config.js";
import { APPROVALS, CONFIRMATIONS, inForce } from "./approvals.js";
import { parentSpecification } from "./binding.js";
import { trackedFiles } from "./diff.js";
import { compareFiles } from "./versions.js";
import { fingerprint, isContainer, isProjectKind } from "./model.js";
import { patchedFiles, PatchError } from "./patch.js";
import { judgedHere } from "./reindex.js";
import { isArchive, missingExtensions, needsCode } from "./schema.js";
import { BINDINGS, parseBindings } from "./bindings.js";
/** The keys of `sheriff.config.json` whose lists record the settings that only an owner of the specification changes (s-d3nkw9b6mn98vuw). */
const OWNER_LISTS = ["approvalStatus", "strict", "extensions"];
import { loadSpecification, specificationOf, writesGuidelines } from "./spec-files.js";
function apply(text, edit) {
    if (!text.includes(edit.old_string))
        return null;
    return edit.replace_all ? text.split(edit.old_string).join(edit.new_string) : text.replace(edit.old_string, () => edit.new_string);
}
/** The file as the edit would leave it, or null where the edit would not apply and the tool refuses it itself. */
function afterEdit(tool, input, current) {
    if (tool === "Write")
        return input.content ?? "";
    if (tool === "Edit")
        return apply(current, input);
    if (tool === "MultiEdit") {
        let text = current;
        for (const e of input.edits ?? [])
            text = text === null ? null : apply(text, e);
        return text;
    }
    return null;
}
/**
 * Judges an edit an agent is about to make, made with the file tools or as a patch in Codex's format:
 * the reason it is refused, or null where it may be made. It refuses an edit that would leave a node approved with a wording
 * for which no approval is in force, change a node's approval, write an approvals file of a release before 0.8.0, or change the
 * code of a rule whose SpecTag no test carries. It refuses the whole patch where it refuses one of the patch's files or cannot
 * read or apply the patch.
 */
export async function guard(root, input) {
    const tool = input.tool_name ?? "";
    const given = input.tool_input;
    let files;
    if (tool === "apply_patch") {
        try {
            files = patchedFiles(root, input.cwd ?? root, given?.command ?? "");
        }
        catch (error) {
            if (error instanceof PatchError)
                return error.message;
            throw error;
        }
    }
    else {
        if (!given?.file_path || !["Write", "Edit", "MultiEdit"].includes(tool))
            return null;
        const path = relative(root, isAbsolute(given.file_path) ? given.file_path : join(root, given.file_path)).split(sep).join("/");
        if (path.startsWith(".."))
            return null;
        const current = existsSync(join(root, path)) ? readFileSync(join(root, path), "utf8") : "";
        const next = afterEdit(tool, given, current);
        if (next === null)
            return null;
        files = [{ path, before: current, after: next }];
    }
    return judge(root, files.filter((f) => !f.path.startsWith("..")).map((f) => ({ ...f, path: spelled(root, f.path) })));
}
/** Whether the file system treats two names that differ only in letter case as naming the same file, as it does on Windows and macOS. */
const IGNORES_CASE = process.platform === "win32" || process.platform === "darwin";
/**
 * The path with the letter case that the file system stores, where the file system ignores letter case. Each segment of the path
 * that names an existing directory entry is given that entry's letter case. An edit to `Specs/a.json` is thus judged as an edit to
 * `specs/a.json`, which is what it actually is.
 */
function spelled(root, path) {
    if (!IGNORES_CASE)
        return path;
    let dir = root;
    return path
        .split("/")
        .map((part) => {
        let entries = [];
        try {
            entries = readdirSync(dir);
        }
        catch {
            // a segment of the path under a directory that does not exist keeps the letter case it was written with
        }
        const name = entries.find((e) => e === part) ?? entries.find((e) => e.toLowerCase() === part.toLowerCase()) ?? part;
        dir = join(dir, name);
        return name;
    })
        .join("/");
}
/** Whether a path names one of the approvals files that releases before 0.8.0 used to write. Where the file system ignores letter case, so does this check. */
const isJournal = (path) => [APPROVALS, CONFIRMATIONS].some((j) => (IGNORES_CASE ? j.toLowerCase() === path.toLowerCase() : j === path));
/** Whether two approvals are the same: the same fingerprint, the same approver and the same withdrawal, if any. */
const sameApproval = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/**
 * The refusals for the nodes whose approval an edit changes (s-st6td4mua9uqt9z), since only `sheriff approve` records an approval and
 * its withdrawal. Each node that the edit leaves in the files that the repository keeps is compared with the same node as the working
 * tree held it before the edit or, where the working tree did not hold it, as the last commit holds it. An entry of the archive that the edit
 * adds or changes is compared with the node that the entry archives, that is, the node with the entry's location, kind and wording (s-j4webte36gkraju).
 */
function approvalEdits(root, spec, edited, after, written) {
    let last;
    const committed = () => (last === undefined ? (last = parentSpecification(root)) : last);
    const reasons = [];
    const refusal = "the edit changes its approval, which only sheriff approve records, together with each withdrawal of an approval";
    for (const [sid, { node, file }] of after.nodes) {
        if (!edited.has(file.path) || file.taken)
            continue;
        const before = spec.nodes.get(sid) ?? committed()?.nodes.get(sid);
        if (!sameApproval(node.approval, before?.node.approval))
            reasons.push(`${file.path}: ${sid} (${node.location}): ${refusal}`);
    }
    const key = (n) => `${n.location}\u0000${n.kind}\u0000${fingerprint(n)}`;
    const entry = (n) => `${key(n)}\u0000${JSON.stringify(n.approval ?? null)}`;
    const held = new Map();
    for (const f of spec.archive)
        if (edited.has(f.path))
            for (const n of f.data.nodes ?? [])
                held.set(entry(n), (held.get(entry(n)) ?? 0) + 1);
    for (const f of written.filter((w) => isArchive(w.path))) {
        for (const n of f.data.nodes ?? []) {
            const left = held.get(entry(n)) ?? 0;
            if (left) {
                held.set(entry(n), left - 1);
                continue;
            }
            const archived = [...spec.nodes.values(), ...(committed()?.nodes.values() ?? [])].find((at) => !at.file.taken && key(at.node) === key(n));
            if (!sameApproval(n.approval, archived?.node.approval))
                reasons.push(`${f.path}: ${n.location}: ${refusal}`);
        }
    }
    return reasons;
}
/** Judges the files an edit touches, each as it is and as the edit leaves it, together. */
async function judge(root, files) {
    // `sheriff reindex` moves into the nodes the approvals recorded in `specs/_approvals.jsonl` and `specs/_confirmations.jsonl`, files
    // that releases before 0.8.0 used to write. An agent's edit that creates, changes or removes either of the two files would
    // therefore record approvals without going through `sheriff approve` (s-st6td4mua9uqt9z).
    const journals = files.filter((f) => isJournal(f.path));
    if (journals.length)
        return journals.map((f) => `${f.path}: the edit writes approvals that only sheriff approve records`).join("\n");
    // Only `sheriff settings` changes the lists that record the settings only an owner changes (s-st6td4mua9uqt9z). A settings file
    // that is missing or is not valid JSON is treated as holding none of those lists.
    const settings = files.find((f) => f.path === "sheriff.config.json");
    if (settings) {
        const lists = (text) => {
            let value = {};
            try {
                value = (JSON.parse(text ?? "") ?? {});
            }
            catch {
                // treated as holding none of the lists
            }
            return OWNER_LISTS.map((key) => JSON.stringify(value[key] ?? []));
        };
        const was = lists(settings.before);
        const now = lists(settings.after);
        const changed = OWNER_LISTS.filter((_, i) => was[i] !== now[i]);
        if (changed.length)
            return `sheriff.config.json: the edit changes ${changed.join(", ")}, which an owner of the specification changes only with sheriff settings`;
    }
    const config = loadConfig(root);
    // Every edit is refused while a chosen extension of the guidelines is missing from the plugin (s-mhsb6fjsq5xn6c9).
    const missing = missingExtensions(root);
    if (missing.length)
        return missing.map((m) => `${m.where}: ${m.message}`).join("\n");
    const reasons = [];
    // The specification as the edit leaves it: each edited file of it read, a deleted one gone, one that is not JSON left to the checks after the edit.
    const edited = new Map();
    for (const f of files.filter((f) => f.path.startsWith("specs/") && f.path.endsWith(".json") && !f.path.startsWith("specs/_schema/"))) {
        if (f.after === null)
            edited.set(f.path, null);
        else {
            try {
                edited.set(f.path, JSON.parse(f.after));
            }
            catch {
                // judged by the checks after the edit
            }
        }
    }
    if (edited.size) {
        const spec = loadSpecification(root);
        const was = new Map();
        for (const [sid, at] of spec.nodes)
            if (edited.has(at.file.path))
                was.set(sid, at);
        const written = [...edited].flatMap(([path, data]) => (data ? [{ path, data }] : []));
        const after = specificationOf([...spec.files.filter((f) => !edited.has(f.path)), ...spec.archive.filter((f) => !edited.has(f.path)), ...written]);
        for (const [sid, { node, file, cell }] of after.nodes) {
            if (node.status !== "approved" || isContainer(node.kind) || !judgedHere(file.path, writesGuidelines(root)))
                continue;
            if (inForce(node, fingerprint(node, cell)))
                continue;
            const old = was.get(sid);
            // A node the edit leaves as it was is the reindex's to make a draft, not this edit's fault.
            const touched = edited.has(file.path) && (!old || old.node.status !== "approved" || fingerprint(old.node, old.cell) !== fingerprint(node, cell));
            if (touched)
                reasons.push(`${file.path}: ${sid} (${node.location}) would stand approved over a wording for which no approval is in force: leave it a draft for one of its owners to approve`);
        }
        reasons.push(...approvalEdits(root, spec, edited, after, written));
    }
    const code = files.filter((f) => readsAs(config, f.path) === "code");
    const bindingsEdit = files.find((f) => f.path === BINDINGS);
    if (code.length || bindingsEdit) {
        const instead = new Map(files.map((f) => [f.path, f.after]));
        // The SpecTags of each unit of code that the edit adds or changes: a symbol, the code outside every symbol, or a file bound as a
        // whole. The units are found by comparing the file before and after the edit, as s-2x58az67bm6cxq2 compares a file in a commit
        // with the same file in the commit's parent.
        const touched = [];
        for (const { path, before, after } of code) {
            const now = await readCode(path, after ?? "");
            if (!now)
                continue;
            const { added, changed } = compareFiles(await readCode(path, before), now);
            for (const u of [...added, ...changed])
                touched.push(u.tags);
        }
        // An entry of the bindings file that the edit adds or changes is treated as a change to the file that the entry names.
        if (bindingsEdit) {
            const was = parseBindings(bindingsEdit.before).entries;
            const now = parseBindings(bindingsEdit.after).entries;
            for (const [path, tags] of now)
                if (JSON.stringify(tags) !== JSON.stringify(was.get(path) ?? null))
                    touched.push(tags);
        }
        const spec = loadSpecification(root);
        // The kinds of node that a SpecTag names as a rule (s-5z5gnu7pahr82xp).
        const needs = needsCode(root);
        const isRule = (kind) => kind === "TextRule" || kind === "TableRule" || kind === "RecordType" || Boolean(kind && isProjectKind(kind) && needs(kind));
        const rules = new Set();
        for (const tags of touched)
            for (const g of tags)
                if (g.sid && isRule(spec.nodes.get(g.sid)?.node.kind))
                    rules.add(g.sid);
        if (rules.size) {
            // The tests as the edit leaves them: those the working tree holds, and those the edit writes.
            const tested = new Set();
            const bare = new Set();
            const tests = new Set([...trackedFiles(root), ...instead.keys()].filter((p) => readsAs(config, p) === "tests"));
            for (const p of tests) {
                const text = instead.has(p) ? instead.get(p) : existsSync(join(root, p)) ? readFileSync(join(root, p), "utf8") : null;
                if (text === null)
                    continue;
                const read = await readCode(p, text);
                for (const t of read?.tests ?? []) {
                    if (t.sid)
                        tested.add(t.sid);
                    else if (t.bare)
                        bare.add(t.bare);
                }
            }
            for (const sid of rules) {
                if (tested.has(sid))
                    continue;
                const reason = `no test carries the SpecTag of ${sid} (${spec.nodes.get(sid).node.location}), a rule whose code this edit changes`;
                // A test naming it by a bare sid, as an earlier release read it, is named with the command writing its SpecTag (s-utf4mbt7ref8g9c).
                reasons.push(bare.has(sid) ? `${reason}: a test names it by the bare sid, the form an earlier release read, and sheriff reindex writes its SpecTag` : `${reason}: write its test first`);
            }
        }
    }
    return reasons.length ? reasons.join("\n") : null;
}
