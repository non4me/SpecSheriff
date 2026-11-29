import { randomInt } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { readCode } from "./code.js";
import { loadConfig, ownerSettings, readsAs, strictDefault } from "./config.js";
import { trackedFiles } from "./diff.js";
import { APPROVALS, CONFIRMATIONS, inForce, isUnionLine, journal, moveApprovals } from "./approvals.js";
import { mergeKeys } from "./json-text.js";
import { APPROVAL_RULE, builtStatuses, fingerprint, incoming, isContainer, locations, partOf, PROJECT, SID, statusNow, TESTS_PASS_RULE, testsRunRule } from "./model.js";
import { EXTENSION, isArchive, missingExtensions, schemaRefusals, unchosenExtensions } from "./schema.js";
import { fieldKey, gather, schemasWithin, sourcedFields } from "./values.js";
import { boundLists, readBound } from "./lists.js";
import { canonical, cellNodes, specificationOf, specPaths, withTaken, writesGuidelines } from "./spec-files.js";
/** The folder into which releases before 0.7.0 wrote the map. The map's folder `specs/_map/` replaced it. */
const EARLIER_MAP = "specs/_viewer/";
/**
 * Removes the folder into which an earlier release wrote the map (s-gb8s9657a65hqmv). Where the removal fails, the function returns
 * the folder together with the reason for the failure, and the reindex continues.
 */
export function removeEarlierMap(root, remove = (path) => rmSync(path, { recursive: true, force: true })) {
    const path = join(root, EARLIER_MAP);
    if (!existsSync(path))
        return { removed: [], failed: [] };
    try {
        remove(path);
        return { removed: [EARLIER_MAP], failed: [] };
    }
    catch (failure) {
        return { removed: [], failed: [{ path: EARLIER_MAP, reason: String(failure?.message ?? failure) }] };
    }
}
/**
 * An earlier release recorded the specification's approval through a rule of `project.json`. Where `sheriff.config.json`
 * holds no entry for the approval status, this function replaces that rule with an entry (s-gb8s9657a65hqmv). If that rule
 * is approved, the entry names the owner who last approved it, and the rule is moved to the archive. If that rule is a draft,
 * it is moved to the archive if it has ever been approved, and is deleted otherwise. If the rule is removed and no rule of
 * `project.json` refines the rule on when the tests must pass, the draft rule on when the tests run is added, and the
 * function returns true.
 */
function replaceApprovingRule(root, files, report) {
    const project = files.find((f) => f.path === PROJECT);
    const settingsPath = join(root, "sheriff.config.json");
    const settings = JSON.parse(readFileSync(settingsPath, "utf8"));
    if (!project || (Array.isArray(settings.approvalStatus) && settings.approvalStatus.length))
        return false;
    const removed = [];
    const refining = (n, to) => n.refs?.some((r) => r.type === "refines" && r.to === to);
    const strip = (ns) => ns.filter((n) => {
        if (refining(n, APPROVAL_RULE))
            return removed.push(n), false;
        if (n.children)
            n.children = strip(n.children);
        return true;
    });
    project.data.nodes = strip(project.data.nodes ?? []);
    if (!removed.length)
        return false;
    const archivePath = "specs/_archive/guidelines.json";
    const archive = () => {
        let f = files.find((x) => x.path === archivePath);
        if (!f)
            files.push((f = { path: archivePath, data: { schemaVersion: 1, scope: "_guidelines", section: "guidelines", nodes: [] } }));
        return f;
    };
    const date = new Date().toISOString().slice(0, 10);
    for (const rule of removed) {
        const { sid: _, refs, ...rest } = rule;
        const entry = (reason) => archive().data.nodes.push({ ...rest, refs: (refs ?? []).filter((r) => !r.from), archived: { date, reason } });
        if (statusNow(rule.status) === "approved" && rule.approval) {
            settings.approvalStatus = [{ status: "approved", by: rule.approval.by }];
            entry("Replaced by the entry in `sheriff.config.json` that records the specification's approval status");
        }
        else if (rule.approval)
            entry("The specification's approval status is recorded in `sheriff.config.json`");
    }
    if (settings.approvalStatus) {
        writeFileSync(settingsPath, JSON.stringify(settings, null, 2) + "\n");
        report.written.push("sheriff.config.json");
    }
    const all = [];
    const walk = (ns = []) => ns.forEach((n) => (all.push(n), walk(n.children)));
    walk(project.data.nodes);
    const top = project.data.nodes[0];
    if (!top || all.some((n) => refining(n, TESTS_PASS_RULE)))
        return false;
    top.children = [...(top.children ?? []), { location: "", ...testsRunRule() }];
    return true;
}
/** The sid of the draft rule on when the tests run, which `sheriff reindex` added to the project's own guidelines. */
function addedTestsRule(files) {
    const top = files.find((f) => f.path === PROJECT)?.data.nodes[0];
    return (top?.children ?? []).filter((n) => n.title === "When the tests run" && n.refs?.some((r) => r.type === "refines" && r.to === TESTS_PASS_RULE)).map((n) => n.sid).slice(-1);
}
const ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";
export function newSid(taken) {
    for (;;) {
        let sid = "s-";
        for (let i = 0; i < 15; i++)
            sid += ALPHABET[randomInt(ALPHABET.length)];
        if (!taken.has(sid))
            return taken.add(sid), sid;
    }
}
/** The keys earlier releases of the tools wrote under another name, each with its current name. */
const RENAMED_KEYS = { id: "location", rationale: "reason" };
/** The kinds of node that earlier releases wrote under another name, each with its current name. */
export const RENAMED_KINDS = { record: "RecordType", recordType: "RecordType", rule: "TextRule", domain: "header" };
/** The bounds that earlier releases allowed on a number and on a list, each kept under the same name in JSON Schema. */
const NUMBER_BOUNDS = ["minimum", "exclusiveMinimum", "maximum", "exclusiveMaximum"];
const LIST_BOUNDS = ["minItems", "maxItems"];
/**
 * The JSON Schema of a neutral type that an earlier release wrote (s-gb8s9657a65hqmv), as the table of s-4npdup7mjkva69y
 * gives it. It is null for the type of a field that has no such form: a field of type `variant`, a field whose values the
 * domains add, and a field whose own list of values is empty.
 */
function neutralSchema(t) {
    if (!t || typeof t !== "object")
        return null;
    const bounds = (keys) => Object.fromEntries(keys.filter((k) => k in t).map((k) => [k, t[k]]));
    switch (t.is) {
        case "text":
            return { type: "string" };
        case "email address":
            return { type: "string", format: "email" };
        case "instant":
            return { type: "string", format: "date-time" };
        case "date":
            return { type: "string", format: "date" };
        case "duration":
            return { type: "string", format: "duration" };
        case "whole number":
            return { type: "integer", ...bounds(NUMBER_BOUNDS) };
        case "number":
            return { type: "number", ...bounds(NUMBER_BOUNDS) };
        case "yes/no":
            return { type: "boolean" };
        case "any value":
            return {};
        case "record":
            return { $ref: `#${t.record}` };
        case "identifier of":
            return { identifierOf: t.record };
        case "one of":
            if (Array.isArray(t.values) && t.values.length)
                return { enum: t.values };
            if (t.from === "domainNames")
                return { enumSource: { from: "parts" } };
            if (t.from === "kindSids" && typeof t.kind === "string")
                return { enumSource: { from: "kind", kind: RENAMED_KINDS[t.kind] ?? t.kind } };
            return null;
        case "list of": {
            const of = neutralSchema(t.of);
            return of && { type: "array", items: of, ...bounds(LIST_BOUNDS) };
        }
        case "map of": {
            const of = neutralSchema(t.of);
            return of && { type: "object", additionalProperties: of };
        }
        default:
            return null;
    }
}
/**
 * The list as this release writes it, with each key kept in the position it had (s-gb8s9657a65hqmv). Earlier releases recorded,
 * in `declaredIn` under the key `declaration`, where a list is declared. Such a `declaredIn` is:
 * - removed, where it points to the field `kinds` of the project's extension of the schema;
 * - replaced by a `jsonSchema` entry with the key `pointer`, where the file that it names is a JSON file;
 * - replaced by a `valueList` entry with the key `symbol`, where it names a declaration in code.
 * In a `jsonSchema` or a `valueList` that an earlier release wrote, the key `declaration` becomes `pointer` or `symbol` respectively.
 */
function rewrittenList(list) {
    const isObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
    const renamed = (v, to) => Object.fromEntries(Object.entries(v).map(([k, x]) => [k === "declaration" ? to : k, x]));
    return Object.fromEntries(Object.entries(list).flatMap(([k, v]) => {
        if (k === "declaredIn" && isObject(v)) {
            if (v.file === EXTENSION && typeof v.declaration === "string" && /^#?\/kinds$/.test(v.declaration))
                return [];
            return String(v.file).endsWith(".json") ? [["jsonSchema", renamed(v, "pointer")]] : [["valueList", renamed(v, "symbol")]];
        }
        if (k === "jsonSchema" && isObject(v))
            return [[k, renamed(v, "pointer")]];
        if (k === "valueList" && isObject(v))
            return [[k, renamed(v, "symbol")]];
        return [[k, v]];
    }));
}
/**
 * Rewrites a RecordType's `fields` and `unknown`, as an earlier release wrote them, as its `schema`, in place of
 * `fields` (s-gb8s9657a65hqmv). The schema begins with `"type": "object"`, unless the RecordType is a RecordType variant.
 * `unknown: "refused"` becomes `unevaluatedProperties: false`, and a RecordType variant loses its `unknown`. A RecordType
 * holding a field that has no form in JSON Schema is left unchanged, and the function returns the names of such fields.
 */
function rewriteFields(node) {
    const fields = node.fields;
    const unconverted = fields.filter((f) => neutralSchema(f.type) === null).map((f) => f.name);
    if (unconverted.length)
        return unconverted;
    const variant = "answersTo" in node;
    const properties = Object.fromEntries(fields.map((f) => [f.name, { ...neutralSchema(f.type), ...(f.text ? { description: f.text } : {}) }]));
    const required = fields.filter((f) => f.required === true).map((f) => f.name);
    const schema = {
        ...(variant ? {} : { type: "object" }),
        ...(fields.length ? { properties } : {}),
        ...(required.length ? { required } : {}),
        ...(node.unknown === "refused" && !variant ? { unevaluatedProperties: false } : {}),
    };
    const entries = Object.entries(node).flatMap(([k, v]) => (k === "fields" ? [["schema", schema]] : k === "unknown" ? [] : [[k, v]]));
    for (const k of Object.keys(node))
        delete node[k];
    Object.assign(node, Object.fromEntries(entries));
    return [];
}
/**
 * The project's extension with each kind it adds fields to under its name now, where an earlier release wrote another,
 * the order of its keys kept; null where it keeps no extension, cannot be read or renames nothing.
 */
function renamedExtension(root) {
    const path = join(root, EXTENSION);
    if (!existsSync(path))
        return null;
    let ext;
    try {
        ext = JSON.parse(readFileSync(path, "utf8"));
    }
    catch {
        // An extension that is no JSON is refused by the validation, which reads it itself.
        return null;
    }
    const fields = ext?.fields;
    if (!fields || typeof fields !== "object" || !Object.keys(fields).some((k) => RENAMED_KINDS[k]))
        return null;
    return { ...ext, fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [RENAMED_KINDS[k] ?? k, v])) };
}
/**
 * Renames, in every node of every file, including the archive, what an earlier release wrote under another name, each
 * key keeping its position. An old key is dropped if the node already has a key under its new name. Returns a line for each
 * RecordType that the function leaves as an earlier release wrote it, naming the fields that keep it in that form
 * (s-gb8s9657a65hqmv).
 */
export function renameEarlier(files) {
    const left = [];
    const rename = (n) => {
        // The files are validated only after this, so what is not a node is left for the validation to name.
        if (!n || typeof n !== "object" || Array.isArray(n))
            return n;
        const entries = Object.entries(n).flatMap(([k, v]) => {
            const now = RENAMED_KEYS[k];
            if (!now)
                return [[k, v]];
            return now in n ? [] : [[now, v]];
        });
        const node = Object.fromEntries(entries);
        if (RENAMED_KINDS[node.kind])
            node.kind = RENAMED_KINDS[node.kind];
        // Earlier releases wrote a draft as "" and an approval as "checked", and one owner where a list stands now.
        if (node.status === "")
            node.status = "draft";
        if (node.status === "checked")
            node.status = "approved";
        if (typeof node.owner === "string") {
            const renamed = Object.entries(node).map(([k, v]) => (k === "owner" ? ["owners", [v]] : [k, v]));
            for (const k of Object.keys(node))
                delete node[k];
            Object.assign(node, Object.fromEntries(renamed));
        }
        // A list declared in a JSON file or in the code is rewritten in the form that this release writes (s-gb8s9657a65hqmv).
        if (node.list && typeof node.list === "object" && !Array.isArray(node.list))
            node.list = rewrittenList(node.list);
        // A link of type `supersedes`, which earlier releases wrote, is removed (s-gb8s9657a65hqmv).
        if (Array.isArray(node.refs))
            node.refs = node.refs.filter((r) => !(r && r.type === "supersedes"));
        // A domain's header no longer says where the domain's code is, and a ratio ends in * where earlier releases wrote N (s-gb8s9657a65hqmv).
        if (node.kind === "header")
            delete node.code;
        if (Array.isArray(node.refs))
            for (const r of node.refs)
                if (r && typeof r.ratio === "string")
                    r.ratio = r.ratio.replaceAll("N", "*");
        // A RecordType's fields, as earlier releases wrote them, become its schema in JSON Schema form.
        if (node.kind === "RecordType" && Array.isArray(node.fields)) {
            const unconverted = rewriteFields(node);
            if (unconverted.length) {
                left.push(`${node.sid ?? node.title}: the RecordType "${node.title}" is left as an earlier release wrote it, since these of its fields have no form in JSON Schema: ${unconverted.map((f) => `"${f}"`).join(", ")}. A field of type variant, a field whose values the domains add and a field whose own list of values is empty are rewritten by hand.`);
            }
        }
        if (Array.isArray(node.children))
            node.children = node.children.map(rename);
        return node;
    };
    for (const f of files)
        if (Array.isArray(f.data.nodes))
            f.data.nodes = f.data.nodes.map(rename);
    // A node of the archive, as an earlier release wrote it, loses its sid and every link pointing at it (s-gb8s9657a65hqmv).
    for (const f of files.filter((f) => isArchive(f.path))) {
        for (const n of f.data.nodes ?? []) {
            if (!n || typeof n !== "object")
                continue;
            delete n.sid;
            if (Array.isArray(n.refs))
                n.refs = n.refs.filter((r) => !r.from);
        }
    }
    return left;
}
// Written in two pieces, so that the check of citations does not read it as a sid that names no node (s-m8nmfsxkcfu7cjp).
const A_SID = ["s", "222222222222222"].join("-");
/**
 * A copy of a file in which what the reindex writes itself holds a value the schema takes, so that the validation
 * leaves it out (s-xzcw3hv4hmxz7h7): the links pointing at a node everywhere; outside the archive, a sid a node lacks,
 * every location, a header's index of its sections, the values gathered beside a field and the status of a section and
 * of a domain's header.
 */
function asValidated(f) {
    const archived = partOf(f.path).part.startsWith("_archive");
    const copy = structuredClone(f.data);
    const isObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
    const ungathered = (schema) => {
        for (const { schema: s } of schemasWithin(schema))
            if (isObject(s.enumSource))
                delete s.enumSource.gathered;
    };
    const visit = (n) => {
        if (!isObject(n))
            return;
        if (Array.isArray(n.refs))
            n.refs = n.refs.filter((r) => !(isObject(r) && "from" in r));
        if (!archived) {
            if (!("sid" in n))
                n.sid = A_SID;
            n.location = "x";
            if (n.kind === "header")
                n.sections = [];
            if (isContainer(n.kind))
                n.status = "draft";
            if (n.kind === "RecordType")
                ungathered(n.schema);
            // A node's `meta.code` and `meta.tests` lists are left out of the validation: `writeLists` rewrites them from the SpecTags in
            // the code and the tests (s-ztseyetus7np6br).
            if (isObject(n.meta)) {
                delete n.meta.code;
                delete n.meta.tests;
            }
        }
        if (Array.isArray(n.children))
            n.children.forEach(visit);
        if (Array.isArray(n.groups))
            for (const g of n.groups.filter(isObject))
                for (const r of (Array.isArray(g.rows) ? g.rows : []).filter(isObject)) {
                    for (const c of Object.values(isObject(r.cells) ? r.cells : {}))
                        if (isObject(c))
                            visit(c.node);
                }
    };
    if (Array.isArray(copy.nodes))
        copy.nodes.forEach(visit);
    return copy;
}
/** Gives a sid to every node without one, and puts every node's location and sid first. */
function giveSids(files) {
    const taken = new Set();
    const each = (nodes, visit) => {
        for (const n of nodes)
            visit(n), each(n.children ?? [], visit), each(cellNodes(n).map((c) => c.node), visit);
    };
    for (const f of files)
        each(f.data.nodes ?? [], (n) => typeof n.sid === "string" && taken.add(n.sid));
    const settle = (nodes) => nodes.map((n) => {
        const sid = typeof n.sid === "string" && SID.test(n.sid) ? n.sid : newSid(taken);
        const { location = "", sid: _, ...rest } = n;
        const settled = { location, sid, ...rest };
        if (settled.children)
            settled.children = settle(settled.children);
        // A node in a cell of a TableRule gets its location and sid in its cell.
        for (const g of settled.groups ?? []) {
            for (const r of g.rows)
                for (const c of Object.values(r.cells))
                    if (c.node)
                        c.node = settle([c.node])[0];
        }
        return settled;
    });
    for (const f of files)
        if (!partOf(f.path).part.startsWith("_archive"))
            f.data.nodes = settle(f.data.nodes ?? []);
}
/** Each domain's header and the sections its index lists. */
function headers(spec) {
    const parts = new Map();
    for (const f of spec.files) {
        const { part } = partOf(f.path);
        if (["_guidelines", "tech", "contracts"].includes(part))
            continue;
        if (!parts.has(part))
            parts.set(part, { sections: [] });
        const entry = parts.get(part);
        for (const n of f.data.nodes) {
            if (n.kind === "header") {
                entry.header = n;
                entry.sections.push(...(n.children ?? []).filter((c) => c.kind === "section"));
            }
            else if (n.kind === "section")
                entry.sections.push(n);
        }
    }
    return [...parts.values()].filter((e) => e.header).map((e) => ({ header: e.header, sections: e.sections }));
}
/** The index a header carries, as the domain's sections produce it. */
/** The index of a domain's sections that its header holds; none for a domain without sections (s-agc6fb3vx46pc23). */
export function headerIndex(spec, sections, built) {
    if (!sections.length)
        return undefined;
    return sections.map((s) => {
        const usedBy = (built.get(s.sid) ?? []).filter((r) => r.type === "consumes" && spec.nodes.get(r.from)?.node.kind === "header").map((r) => r.from);
        return { sid: s.sid, title: s.title, text: s.text, ...(usedBy.length ? { usedBy } : {}) };
    });
}
/**
 * Removes the files in which releases before 0.8.0 kept the approvals, once the approvals are in the nodes, and each line of
 * `.gitattributes` that told git to merge the approvals file with the union merge driver. It removes `.gitattributes` where the file is left holding nothing
 * but blank lines (s-gb8s9657a65hqmv).
 */
function removeJournal(root, report) {
    for (const path of [APPROVALS, CONFIRMATIONS]) {
        if (!existsSync(join(root, path)))
            continue;
        rmSync(join(root, path));
        report.removedJournal.push(path);
    }
    const attributes = join(root, ".gitattributes");
    if (!existsSync(attributes))
        return;
    const lines = readFileSync(attributes, "utf8").split(/(?<=\n)/);
    const kept = lines.filter((l) => !isUnionLine(l));
    if (kept.length === lines.length)
        return;
    if (kept.join("").trim()) {
        writeFileSync(attributes, kept.join(""));
        report.rewritten.push(".gitattributes");
    }
    else {
        rmSync(attributes);
        report.removedJournal.push(".gitattributes");
    }
}
/** Whether a node's status is judged by the approvals here, rather than taken with the SpecSheriff guidelines at their version. */
export function judgedHere(path, writesSpecSheriffGuidelines) {
    return writesSpecSheriffGuidelines || !partOf(path).specSheriffGuidelines;
}
export function reindex(root) {
    loadConfig(root);
    // Nothing is written while a chosen extension of the guidelines is missing from the plugin (s-mhsb6fjsq5xn6c9).
    const missing = missingExtensions(root);
    if (missing.length)
        throw new Error(`the installed plugin lacks a chosen extension, so the reindex writes no file:\n${missing.map((m) => `${m.where}: ${m.message}`).join("\n")}`);
    const writesSpecSheriffGuidelines = writesGuidelines(root);
    const report = { merged: [], drafted: [], written: [], added: [], rewritten: [], removed: [], notRemoved: [], removedJournal: [] };
    const texts = new Map();
    const files = specPaths(root).map((path) => {
        const text = readFileSync(join(root, path), "utf8");
        texts.set(path, text);
        try {
            const { value, merged } = mergeKeys(text);
            report.merged.push(...merged.map((m) => ({ file: path, ...m })));
            return { path, data: value };
        }
        catch (error) {
            throw new Error(`${path}: ${error.message}`);
        }
    });
    const earlier = files.map((f) => JSON.stringify(f.data));
    const left = renameEarlier(files);
    // The approvals that a release before 0.8.0 kept in a file of their own are moved into the nodes, before the rule of `project.json` on the
    // specification's approval status is replaced, since the entry that replaces it names the owner who last approved that rule (s-gb8s9657a65hqmv).
    const journalled = [APPROVALS, CONFIRMATIONS].some((path) => existsSync(join(root, path)));
    if (journalled)
        moveApprovals(specificationOf(files), journal(root));
    files.forEach((f, i) => JSON.stringify(f.data) !== earlier[i] && report.rewritten.push(f.path));
    const extension = renamedExtension(root);
    // Validated once what an earlier release wrote is changed, and before anything is computed (s-xzcw3hv4hmxz7h7).
    const refused = schemaRefusals(root, files.map((f) => ({ path: f.path, data: asValidated(f) })), extension ?? undefined);
    // Each extension of the guidelines that the project has not chosen, and whose kinds of node or types of link occur in the files of the specification, is named on a line of its own.
    // In the error message, those lines come before the lines that report the schema's refusals (s-gb8s9657a65hqmv).
    if (refused.length)
        throw new Error(`the schema refuses what the reindex reads, so it writes no file:\n${[...unchosenExtensions(root, files), ...left, ...refused.map((r) => `${r.where}: ${r.message}`)].join("\n")}`);
    const testsRun = replaceApprovingRule(root, files, report);
    giveSids(files);
    if (testsRun)
        report.added.push(...addedTestsRule(files));
    const spec = withTaken(root, files);
    const ids = locations(spec);
    const built = incoming(spec);
    for (const [sid, { node }] of spec.nodes) {
        if (ids.has(sid))
            node.location = ids.get(sid);
        node.refs = [...(node.refs ?? []).filter((r) => !r.from), ...(built.get(sid) ?? [])];
    }
    // A node of the archive holds no link pointing at it.
    const unlinked = (nodes) => nodes.forEach((n) => ((n.refs = (n.refs ?? []).filter((r) => !r.from)), unlinked(n.children ?? [])));
    for (const f of spec.archive)
        unlinked(f.data.nodes ?? []);
    for (const { header, sections } of headers(spec)) {
        const index = headerIndex(spec, sections, built);
        if (index)
            header.sections = index;
        else
            delete header.sections;
    }
    // Where the RecordType extension is chosen, the values gathered from the source of each field with enumSource are written beside the field (s-ju5vcanbjph7mgh, s-5nf87c3e3jg9v7c).
    const chosen = ownerSettings(loadConfig(root), strictDefault(root)).extensions;
    if (chosen.has("recordtype")) {
        const gathered = gather(spec, { domains: chosen.has("domains") });
        for (const [, { node }] of spec.nodes) {
            if (node.kind !== "RecordType")
                continue;
            for (const { pointer, source } of sourcedFields(node))
                source.gathered = gathered.get(fieldKey(node, pointer)) ?? [];
        }
    }
    // An approved node whose wording no approval stands for is a draft (s-5ah25f6gy99panq); a section's and a domain's
    // header's status is then built from the nodes under it (s-9kfdycuq34beqvs).
    for (const [sid, { node, file, cell }] of spec.nodes) {
        if (isContainer(node.kind) || !judgedHere(file.path, writesSpecSheriffGuidelines))
            continue;
        if (node.status === "approved" && !inForce(node, fingerprint(node, cell))) {
            node.status = "draft";
            report.drafted.push(sid);
        }
    }
    for (const [sid, status] of builtStatuses(spec)) {
        const at = spec.nodes.get(sid);
        if (judgedHere(at.file.path, writesSpecSheriffGuidelines))
            at.node.status = status;
    }
    // Only the repository's own files are written, never the SpecSheriff guidelines it takes from the tools.
    for (const f of [...spec.files, ...spec.archive]) {
        if (!files.includes(f))
            continue;
        const text = canonical(f.data);
        if (text !== texts.get(f.path)) {
            mkdirSync(dirname(join(root, f.path)), { recursive: true });
            writeFileSync(join(root, f.path), text);
            report.written.push(f.path);
        }
    }
    if (extension) {
        writeFileSync(join(root, EXTENSION), canonical(extension));
        report.written.push(EXTENSION);
    }
    // An earlier release recognized the repository where the SpecSheriff guidelines are written by means of a setting, which `sheriff reindex` removes (s-gb8s9657a65hqmv).
    const settings = join(root, "sheriff.config.json");
    const raw = JSON.parse(readFileSync(settings, "utf8"));
    if ("writesSpecSheriffGuidelines" in raw) {
        delete raw.writesSpecSheriffGuidelines;
        writeFileSync(settings, JSON.stringify(raw, null, 2) + "\n");
        report.written.push("sheriff.config.json");
    }
    if (journalled)
        removeJournal(root, report);
    const { removed, failed } = removeEarlierMap(root);
    report.removed.push(...removed);
    report.notRemoved.push(...failed);
    return report;
}
const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/**
 * Writes each node's `meta.code` and `meta.tests` as the lists that the SpecTags of the code and of the tests produce
 * (s-ztseyetus7np6br, s-rwqzepmrt77rv35). It writes them in the files of the specification that the repository keeps, for every
 * node, including the nodes in the cells of a TableRule. A list that no SpecTag produces is removed. Returns the path of each
 * file that it writes.
 */
export async function writeLists(root) {
    const config = loadConfig(root);
    const spec = withTaken(root, specPaths(root).map((path) => ({ path, data: JSON.parse(readFileSync(join(root, path), "utf8")) })));
    const { codeFiles, testFiles } = await readBound(root, config, spec);
    const lists = boundLists(codeFiles, testFiles);
    const written = [];
    for (const f of spec.files.filter((f) => !f.taken && !isArchive(f.path))) {
        const before = canonical(f.data);
        const visit = (n) => {
            const meta = { ...(n.meta ?? {}) };
            const code = [...(lists.code.get(n.sid) ?? [])].sort();
            const tests = [...(lists.tests.get(n.sid) ?? [])].sort();
            if (code.length)
                meta.code = code.map((file) => ({ file }));
            else
                delete meta.code;
            if (tests.length)
                meta.tests = tests;
            else
                delete meta.tests;
            if (Object.keys(meta).length)
                n.meta = meta;
            else
                delete n.meta;
            (n.children ?? []).forEach(visit);
            cellNodes(n).forEach(({ node }) => visit(node));
        };
        (f.data.nodes ?? []).forEach(visit);
        if (canonical(f.data) !== before) {
            writeFileSync(join(root, f.path), canonical(f.data));
            written.push(f.path);
        }
    }
    return written;
}
/**
 * Rewrites each test that names its node by a bare sid, which an earlier release of the SpecSheriff tools read. The sid opens
 * the test's name or stands alone as the argument of its mark. `@spec ` is put before that sid in the files that the settings
 * name as the tests of the system's code or of a project's own check or generator. Each node's list of tests then names the
 * test by its new name. Returns each file it rewrote, the files of the specification included (s-f5rz6b7dhxejjts). A file of
 * the specification is read with every value of a key written twice merged, so that rewriting it drops none (s-w5wg69pvvhedsws).
 */
export async function rewriteTests(root) {
    const config = loadConfig(root);
    const own = [...config.checks, ...config.generators].flatMap((t) => t.tests);
    const isTests = (p) => readsAs(config, p) === "tests" || own.some((g) => posix.matchesGlob(p, g));
    const renamed = new Map();
    const rewritten = [];
    for (const path of trackedFiles(root).filter((p) => isTests(p) && existsSync(join(root, p)))) {
        const text = readFileSync(join(root, path), "utf8");
        const file = await readCode(path, text);
        const bare = (file?.tests ?? []).filter((t) => t.bare);
        if (!bare.length)
            continue;
        const lines = text.split("\n");
        for (const t of bare) {
            const at = t.at - 1;
            const sid = new RegExp(`(["'\`])${escaped(t.bare)}(?=[\\s"'\`])`);
            if (!sid.test(lines[at] ?? ""))
                continue;
            lines[at] = lines[at].replace(sid, `$1@spec ${t.bare}`);
            if (t.name.startsWith(t.bare))
                renamed.set(`${path}::${t.name}`, `${path}::@spec ${t.name}`);
        }
        const now = lines.join("\n");
        if (now === text)
            continue;
        writeFileSync(join(root, path), now);
        rewritten.push(path);
    }
    if (renamed.size) {
        for (const path of specPaths(root)) {
            const data = mergeKeys(readFileSync(join(root, path), "utf8")).value;
            let changed = false;
            const walk = (nodes = []) => nodes.forEach((n) => {
                const meta = n.meta;
                if (Array.isArray(meta?.tests)) {
                    meta.tests = meta.tests.map((t) => {
                        const to = renamed.get(t);
                        if (to)
                            changed = true;
                        return to ?? t;
                    });
                }
                walk(n.children);
            });
            walk(data.nodes);
            if (changed) {
                writeFileSync(join(root, path), canonical(data));
                rewritten.push(path);
            }
        }
    }
    return rewritten.sort();
}
