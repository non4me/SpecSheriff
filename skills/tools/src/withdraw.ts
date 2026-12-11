import { copyFileSync, existsSync, mkdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig, readsAs } from "./config.ts";
import { fingerprint, isDomain, locations, partOf, PROJECT } from "./model.ts";
import { newSid, reindex, renameEarlier, writeLists } from "./reindex.ts";
import { REMOVED, removalManifest, removedGenerator, type Thing } from "./removed.ts";
import { EXTENSION, readExtension, writtenVersion, type Extension } from "./schema.ts";
import { canonical, CARRIED, cellNodes, extensionDelivered, schemaDir, specificationOf, specPaths, writesGuidelines, type SpecFile, type SpecNode } from "./spec-files.ts";

/** The folder of the SpecSheriff tools, the one that contains `dist/` (s-zefk589ykh37b8u). */
const TOOLS = fileURLToPath(new URL("../", import.meta.url));
const CONFIG = "sheriff.config.json";
/** The rules of the SpecSheriff guidelines on a project's own guidelines, its own kinds of node and its own code generators. */
const OWN_GUIDELINES = "s-u7tw6m8npxmv5tu";
const OWN_KINDS = "s-vsh384ybt4w25a2";
const OWN_GENERATORS = "s-km4x4s26kv7pjze";

type Json = Record<string, any>;

/** Replaces what an extension adds in the files of the specification with its equivalents, and returns a refusal or null. */
type Convert = (work: Work) => string | null;

/**
 * For each extension that the plugin delivers, what its table on how a project stops using it states (s-6gy3zctp7ptkq3n). The table
 * of the Domains extension is s-xsuc8k8sj358z8f, and that of the Views extension is s-c63ufvy8z4ypkej.
 */
const EXITS: Record<string, { things: Thing[]; generated: string[]; converts?: Record<string, string>; convert?: Convert }> = {
  domains: {
    things: [
      { thing: "kind:header", states: "equivalent" },
      { thing: "property:header.owners", states: "equivalent" },
      { thing: "property:header.sections", states: "generated" },
      { thing: "property:header.level", states: "ask" },
      { thing: "link-type:consumes", states: "ask" },
    ],
    generated: [],
    converts: { header: "section" },
    convert: (work) => convertDomains(work),
  },
  views: { things: [], generated: ["specs/_map/", "md-version/"] },
};

/** One use of an extension in a project (s-tp6yqmw7mzcp6dd): the thing used, the name under which a question names it, and where the use is. */
export interface Use {
  thing?: string;
  where: string;
}

/** One question about withdrawing the choice of an extension (s-u5z2bkz75s42eqs). */
export interface Question {
  name: string;
  answers: [string, string];
  byDefault: string;
  uses: string[];
  /** What each answer does to the uses. */
  does: Record<string, string>;
}

/** What withdrawing the choice of an extension finds before it changes anything. */
export interface ExitPlan {
  uses: Use[];
  questions: Question[];
}

/** What the procedure reads about the extension, from the extension's file and schema or from its removal manifest. */
interface Source {
  name: string;
  nodes: Set<string>;
  schema: Extension;
  things: Thing[];
  generated: string[];
  listingRule?: string;
  generatorRule?: { text: string; reason: string };
  generator?: string;
  converts: Record<string, string>;
  convert?: Convert;
}

/** The files as the procedure reads and changes them. */
interface Work {
  root: string;
  files: SpecFile[];
  /** The paths of the files that the procedure deletes. */
  gone: Set<string>;
  /** The files whose nodes the procedure moves into another file, with the path of that file. */
  moves: Array<{ from: string[]; to: string }>;
  answers: Record<string, string>;
}

const isObject = (v: unknown): v is Json => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const propertiesOf = (schema: unknown): string[] => Object.keys((isObject(schema) && isObject(schema.properties) ? schema.properties : {}) as Json);
const byCodePoint = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The extension as the procedure reads it: from the extension's file and schema where the plugin delivers it, and otherwise from its removal manifest. */
function sourceOf(root: string, name: string, removed: string): Source | null {
  const nodeSids = (data: Json | undefined) => {
    const sids = new Set<string>();
    const walk = (ns: SpecNode[] = []) => ns.forEach((n) => (sids.add(n.sid), walk(n.children), walk(cellNodes(n).map((c) => c.node))));
    walk(data?.nodes);
    return sids;
  };
  if (extensionDelivered(root, name)) {
    const dir = writesGuidelines(root) ? join(root, "specs", "_guidelines", "extensions") : join(CARRIED, "extensions");
    const schemaPath = join(schemaDir(root), "extensions", `${name}.schema.json`);
    const exit = EXITS[name] ?? { things: [], generated: [] };
    const generatorRule = join(TOOLS, "generators", `${name}.json`);
    return {
      name,
      nodes: nodeSids(JSON.parse(readFileSync(join(dir, `${name}.json`), "utf8"))),
      schema: existsSync(schemaPath) ? JSON.parse(readFileSync(schemaPath, "utf8")) : {},
      things: exit.things,
      generated: exit.generated,
      converts: exit.converts ?? {},
      convert: exit.convert,
      ...(existsSync(generatorRule) ? { generatorRule: JSON.parse(readFileSync(generatorRule, "utf8")), generator: join(TOOLS, "generators", `${name}.mjs`) } : {}),
    };
  }
  const manifest = removalManifest(name, removed);
  if (!manifest) return null;
  return {
    name,
    nodes: nodeSids(manifest.file),
    schema: manifest.schema,
    things: manifest.things,
    generated: manifest.generated,
    listingRule: manifest.listingRule,
    generatorRule: manifest.generatorRule,
    generator: manifest.generatorRule ? removedGenerator(name, removed) : undefined,
    converts: {},
  };
}

/**
 * The files of the specification and of its archive, read as `sheriff reindex` would convert them. The procedure converts a file
 * written in an earlier version of the structure, as `sheriff reindex` does (s-w4dgedsxjrq9fdh).
 */
export function readFiles(root: string): SpecFile[] {
  const files: SpecFile[] = specPaths(root).map((path) => ({ path, data: JSON.parse(readFileSync(join(root, path), "utf8")) }));
  renameEarlier(files);
  const writes = writtenVersion();
  for (const f of files) if (typeof f.data.schemaVersion === "number" && f.data.schemaVersion < writes) f.data.schemaVersion = writes;
  // Each node is identified by its location, which a file that `sheriff reindex` has not yet rewritten may lack.
  const ids = locations(specificationOf(files));
  eachNode(files.filter((f) => !f.path.startsWith("specs/_archive/")), (n) => ids.has(n.sid) && (n.location = ids.get(n.sid)!));
  return files;
}

/** The files whose nodes the procedure searches and changes. It leaves out the archive, the extension's own file and each copy of a file that the plugin delivers. */
function searched(root: string, files: SpecFile[], name: string): SpecFile[] {
  const own = writesGuidelines(root);
  return files.filter((f) => !f.path.startsWith("specs/_archive/") && f.path !== `specs/_guidelines/extensions/${name}.json` && (own || !partOf(f.path).specSheriffGuidelines));
}

/** Calls `visit` for each node of the files, passing the node and its file. It visits each node before its children and before the nodes in its cells. */
function eachNode(files: SpecFile[], visit: (n: SpecNode, f: SpecFile) => void): void {
  const walk = (ns: SpecNode[] = [], f: SpecFile) => ns.forEach((n) => (visit(n, f), walk(n.children, f), walk(cellNodes(n).map((c) => c.node), f)));
  for (const f of files) walk(f.data.nodes, f);
}

const named = (n: SpecNode, f: SpecFile) => `${f.path}: ${n.sid} (${n.location})`;

/** The members of the project's rule that implements the extension's listing rule: the paths of the generated files of the system's code. */
function listedPaths(files: SpecFile[], listingRule: string | undefined): string[] {
  if (!listingRule) return [];
  const out: string[] = [];
  eachNode(files, (n) => {
    if (!(n.refs ?? []).some((r) => r.type === "implements" && r.to === listingRule)) return;
    const list = n.list as { members?: unknown[]; property?: string } | undefined;
    for (const m of list?.members ?? []) {
      const path = typeof m === "string" ? m : isObject(m) ? m[list?.property ?? "name"] : undefined;
      if (typeof path === "string") out.push(path);
    }
  });
  return out;
}

/** Every use of the extension in the project (s-tp6yqmw7mzcp6dd). */
function usesOf(root: string, files: SpecFile[], source: Source): Use[] {
  const { schema, things } = source;
  const listed = new Set(things.map((t) => t.thing));
  const kinds = schema.kinds ?? {};
  const linkTypes = new Set(schema.linkTypes ?? []);
  const linkProps = propertiesOf(schema.link);
  const uses: Use[] = [];
  eachNode(searched(root, files, source.name), (n, f) => {
    const at = named(n, f);
    if (n.kind in kinds) {
      uses.push({ thing: `kind:${n.kind}`, where: at });
      for (const p of propertiesOf(kinds[n.kind]!.schema)) {
        if (p in n) uses.push({ thing: listed.has(`property:${n.kind}.${p}`) ? `property:${n.kind}.${p}` : `kind:${n.kind}`, where: `${at}: ${p}` });
      }
    }
    for (const p of propertiesOf(schema.fields?.[n.kind])) if (p in n) uses.push({ thing: `property:${n.kind}.${p}`, where: `${at}: ${p}` });
    for (const r of n.refs ?? []) {
      if (r.from) continue;
      if (linkTypes.has(r.type)) uses.push({ thing: `link-type:${r.type}`, where: `${at}: a link of the type ${r.type} to ${r.to}` });
      for (const p of linkProps) if (p in r) uses.push({ thing: `link-property:${p}`, where: `${at}: ${p} in its link to ${r.to}` });
      if (r.to && source.nodes.has(r.to)) uses.push({ where: `${at}: a link of the type ${r.type} to ${r.to}, a node of the extension` });
    }
    for (const s of citedIn(n)) if (source.nodes.has(s)) uses.push({ where: `${at}: a citation of ${s}, a node of the extension` });
  });
  for (const f of searched(root, files, source.name)) for (const p of propertiesOf(schema.file)) if (p in f.data) uses.push({ thing: `file-property:${p}`, where: `${f.path}: ${p}` });
  const project = readExtension(root);
  if (project) {
    const defs = new Set(Object.keys(schema.$defs ?? {}));
    const visit = (value: unknown, pointer: string) => {
      if (!value || typeof value !== "object") return;
      for (const [key, inner] of Object.entries(value)) {
        const at = `${pointer}/${key.replaceAll("~", "~0").replaceAll("/", "~1")}`;
        if (key === "$ref" && typeof inner === "string" && defs.has(inner.replace(/^.*#\/\$defs\//, ""))) uses.push({ where: `${EXTENSION}: ${at}` });
        visit(inner, at);
      }
    };
    visit(project, "");
    for (const kind of Object.keys(project.fields ?? {})) if (kind in kinds) uses.push({ thing: `kind:${kind}`, where: `${EXTENSION}: /fields/${kind}` });
  }
  for (const path of source.generated) if (existsSync(join(root, path))) uses.push({ where: path });
  for (const path of listedPaths(searched(root, files, source.name), source.listingRule)) uses.push({ thing: "generator", where: path });
  return uses;
}

/** The sids that a node cites in any of its fields but its links, its children and what `sheriff reindex` builds (s-cxtt6jvhqcey2k9). */
function citedIn(n: SpecNode): string[] {
  const out: string[] = [];
  eachText(n, (text) => {
    for (const m of text.matchAll(/§(s-[2-9a-hjkmnp-z]{15})(?![0-9a-z])/g)) out.push(m[1]!);
    return text;
  });
  return out;
}

/** Rewrites each string of a node in which a citation can appear: the text cells of a TableRule, and every field except the links, the children and the index of sections. */
function eachText(n: SpecNode, rewrite: (text: string) => string): void {
  const visit = (value: unknown): unknown => {
    if (typeof value === "string") return rewrite(value);
    if (Array.isArray(value)) return value.map(visit);
    if (isObject(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, visit(v)]));
    return value;
  };
  const node = n as Json;
  for (const key of Object.keys(node)) {
    if (["refs", "children", "sections", "sid", "location"].includes(key)) continue;
    if (key === "groups" && Array.isArray(node.groups)) {
      for (const g of node.groups) {
        if (typeof g.heading === "string") g.heading = rewrite(g.heading);
        for (const r of g.rows ?? []) for (const c of Object.values(r.cells ?? {}) as Json[]) if (typeof c.text === "string") c.text = rewrite(c.text);
      }
      continue;
    }
    node[key] = visit(node[key]);
  }
}

/** Deletes each citation of the node with the given sid from a text, as the rule on the links to an extension's nodes says (s-ffx7sr4aqdjszwp). */
export function withoutCitation(text: string, sid: string): string {
  const cite = `§${sid}`;
  const alone = /^§s-[2-9a-hjkmnp-z]{15}$/;
  const inParentheses = text.replace(/( ?)\(([^()]*)\)/g, (whole, space: string, inside: string) => {
    const items = inside.split(", ");
    if (!items.includes(cite) || !items.every((i) => alone.test(i))) return whole;
    const kept = items.filter((i) => i !== cite);
    return kept.length ? `${space}(${kept.join(", ")})` : "";
  });
  return inParentheses.split(cite).join("");
}

/** The questions that the uses raise (s-u5z2bkz75s42eqs), each with what each of its answers does (s-uaxjwt95syhebmw). */
function questionsOf(source: Source, uses: Use[]): Question[] {
  const asked = source.things.filter((t) => t.states === "ask").map((t) => t.thing);
  const out: Question[] = [];
  for (const name of asked) {
    const covered = uses.filter((u) => u.thing === name).map((u) => u.where);
    if (!covered.length) continue;
    const [kind, what] = name.split(/:(.*)/s) as [string, string];
    const thing = { kind: `the kind of node ${what}`, property: `the property ${what}`, "file-property": `the property ${what} of a file`, "link-type": `the type of link ${what}`, "link-property": `the property ${what} of a link` }[kind] ?? name;
    out.push({
      name,
      answers: ["keep", "delete"],
      byDefault: "keep",
      uses: covered,
      does: {
        keep: `declares ${thing} in ${EXTENSION} as the project's own, and keeps each use of it`,
        delete: kind === "kind" ? `deletes each node of ${thing}, putting its children in its place, and each link to such a node` : `deletes each use of ${thing}`,
      },
    });
  }
  const generated = uses.filter((u) => u.thing === "generator").map((u) => u.where);
  if (generated.length) {
    out.push({
      name: "generator",
      answers: ["take-over", "keep-files"],
      byDefault: "take-over",
      uses: generated,
      does: {
        "take-over": `writes the extension's generator to tools/specsheriff-${source.name}.mjs, adds a rule that lists it to the project's own guidelines, and adds it to the generators in ${CONFIG}`,
        "keep-files": "keeps the generated files, which are then edited by hand",
      },
    });
  }
  return out;
}

/** What withdrawing the choice of an extension finds, and the questions that it asks (s-tp6yqmw7mzcp6dd, s-u5z2bkz75s42eqs). It is null where the plugin delivers neither the extension's file nor its removal manifest. */
export function exitPlan(root: string, name: string, { removed = REMOVED }: { removed?: string } = {}): ExitPlan | null {
  const source = sourceOf(root, name, removed);
  if (!source) return null;
  const uses = usesOf(root, readFiles(root), source);
  return { uses, questions: questionsOf(source, uses) };
}

/** Every question, answered or not, with its name, the uses that it covers, its answers, what each does and the default (s-uaxjwt95syhebmw). */
export function questionText(q: Question, answer?: string): string {
  return [
    `${q.name}${answer ? ` (answered: ${answer})` : ""}`,
    "  uses:",
    ...q.uses.map((u) => `    ${u}`),
    ...q.answers.map((a) => `  ${a}: ${q.does[a]}`),
    `  default: ${q.byDefault}`,
  ].join("\n");
}

/** Asks, at a terminal, each question that no argument answers, one at a time; pressing Enter gives the default answer (s-uaxjwt95syhebmw). */
export async function answerAtTerminal(questions: Question[], given: Record<string, string>, ask: (prompt: string) => Promise<string>): Promise<Record<string, string>> {
  const answers = { ...given };
  for (const q of questions) {
    while (!(q.name in answers)) {
      const reply = (await ask(`${questionText(q)}\nAnswer ${q.answers.join(" or ")}, or press Enter for ${q.byDefault}: `)).trim();
      if (!reply) answers[q.name] = q.byDefault;
      else if (q.answers.includes(reply)) answers[q.name] = reply;
    }
  }
  return answers;
}

/** What the procedure changed (s-n4ny597qdv9c9bu). `nodes` lists first the nodes that an owner must approve. */
export interface Report {
  created: string[];
  deleted: string[];
  moved: string[];
  rewritten: string[];
  nodes: string[];
}

export interface Withdrawal {
  recorded: boolean;
  refused: string[];
  /** The text of every question, answered or not; present only where a question is left unanswered. */
  unanswered?: string[];
  report: Report;
}

const empty = (): Report => ({ created: [], deleted: [], moved: [], rewritten: [], nodes: [] });

/**
 * Withdraws the choice of an extension of the guidelines (s-n4ny597qdv9c9bu). It finds each use of the extension and gets an answer
 * to each question. It then handles each use in the files, records in `sheriff.config.json` the entry that withdraws the choice and
 * has `sheriff reindex` rewrite the files. It either completes every step or leaves every file as it was.
 */
export async function withdraw(root: string, name: string, { me, answers = {}, defaults = false, removed = REMOVED }: { me: string; answers?: Record<string, string>; defaults?: boolean; removed?: string }): Promise<Withdrawal> {
  const refuse = (...refused: string[]): Withdrawal => ({ recorded: false, refused, report: empty() });
  const source = sourceOf(root, name, removed);
  if (!source) return refuse(`the installed SpecSheriff plugin delivers neither the file nor the removal manifest of the extension "${name}"`);
  const files = readFiles(root);
  const uses = usesOf(root, files, source);
  const questions = questionsOf(source, uses);

  const wrong = Object.entries(answers).flatMap(([q, a]) => {
    const question = questions.find((x) => x.name === q);
    if (!question) return [`--answer ${q}=${a}: no question of that name is asked; the questions are ${questions.map((x) => x.name).join(", ") || "none"}`];
    return question.answers.includes(a) ? [] : [`--answer ${q}=${a}: the answers to ${q} are ${question.answers.join(" and ")}`];
  });
  if (wrong.length) return refuse(...wrong);
  const chosen: Record<string, string> = { ...answers };
  for (const q of questions) if (!(q.name in chosen) && defaults) chosen[q.name] = q.byDefault;
  if (questions.some((q) => !(q.name in chosen))) {
    return { recorded: false, refused: [], unanswered: questions.map((q) => questionText(q, answers[q.name])), report: empty() };
  }

  const tool = `tools/specsheriff-${name}.mjs`;
  const config = loadConfig(root);
  if (chosen.generator === "take-over") {
    if (existsSync(join(root, tool))) return refuse(`${tool}: a file already exists at the path to which the extension's generator would be written`);
    if (readsAs(config, tool) !== null) return refuse(`${tool}: the path matches a glob pattern of the system's code or its tests in ${CONFIG}, and a project's own generator is not part of the system's code`);
  }

  const before = snapshot(root, name);
  const prints = new Map<string, string>();
  eachNode(files, (n) => prints.set(n.sid, fingerprint(n)));
  const work: Work = { root, files, gone: new Set(), moves: [], answers: chosen };
  const ownFiles = () => searched(root, work.files, name);
  const ext: Json = readExtension(root) ?? {};
  const settings = JSON.parse(readFileSync(join(root, CONFIG), "utf8")) as Json;
  const taken = new Set<string>();
  eachNode(work.files, (n) => taken.add(n.sid));
  for (const s of source.nodes) taken.add(s);

  // The answers that delete a use are applied first, to the things under the names that the extension gives them.
  for (const [q, a] of Object.entries(chosen)) if (a === "delete") deleteUses(work, ownFiles(), q, name);
  // A link to a node of the extension is deleted, and so is each citation of that node in the node that held the link (s-ffx7sr4aqdjszwp).
  for (const f of ownFiles()) {
    eachNode([f], (n) => {
      const dropped = (n.refs ?? []).filter((r) => !r.from && r.to && source.nodes.has(r.to));
      if (!dropped.length && !citedIn(n).some((s) => source.nodes.has(s))) return;
      const refined = (n.refs ?? []).some((r) => r.type === "refines");
      n.refs = (n.refs ?? []).filter((r) => !dropped.includes(r));
      for (const s of new Set(citedIn(n))) if (source.nodes.has(s)) eachText(n, (t) => withoutCitation(t, s));
      if (f.path === PROJECT && n.kind !== "section" && refined && !n.refs.some((r) => r.type === "refines")) n.refs.push({ type: "refines", to: OWN_GUIDELINES });
    });
  }
  // The equivalents that the extension's table names.
  if (source.convert) {
    const refusal = source.convert(work);
    if (refusal) return refuse(refusal);
  }

  // What the answers keep is declared in the project's extension of the schema (s-mrhytjapdgd9esz).
  const kept = declareKept(ext, source, chosen);
  if (kept.length) {
    addRule(work, taken, {
      title: `The kinds of node kept from the ${name} extension`,
      text: `The project keeps these kinds of node, which the ${name} extension added, as its own.`,
      reason: `The project's nodes of these kinds keep their meaning after the project stops using the ${name} extension.`,
      refines: OWN_KINDS,
      list: { of: `the kinds of node kept from the ${name} extension`, property: "name", members: kept.map((k) => ({ name: k, needsCode: source.schema.kinds![k]!.needsCode })) },
    });
  }
  // The extension's generator is taken over as one of the project's own (s-6v94ked34hvkb7n).
  if (chosen.generator === "take-over" && source.generator && source.generatorRule) {
    const rule = addRule(work, taken, {
      title: `The generator kept from the ${name} extension`,
      text: source.generatorRule.text,
      reason: source.generatorRule.reason,
      refines: OWN_GENERATORS,
      list: { of: `the generators kept from the ${name} extension`, property: "name", members: [{ name }] },
    });
    const paths = uses.filter((u) => u.thing === "generator").map((u) => (/\s/.test(u.where) ? JSON.stringify(u.where) : u.where));
    settings.generators = [...(Array.isArray(settings.generators) ? settings.generators : []), { rule, name, command: ["node", tool, ...paths].join(" "), code: [tool] }];
  }
  settings.extensions = [...(Array.isArray(settings.extensions) ? settings.extensions : []), { name, chosen: false, by: me }];

  try {
    for (const path of work.gone) rmSync(join(root, path), { force: true });
    for (const f of work.files) if (!work.gone.has(f.path)) put(root, f.path, canonical(f.data));
    if (Object.keys(ext).length) put(root, EXTENSION, canonical(ext));
    else rmSync(join(root, EXTENSION), { force: true });
    if (chosen.generator === "take-over" && source.generator) {
      mkdirSync(join(root, "tools"), { recursive: true });
      copyFileSync(source.generator, join(root, tool));
    }
    put(root, CONFIG, JSON.stringify(settings, null, 2) + "\n");
    for (const path of work.gone) removeEmptyFolders(root, dirname(path));
    // The files are rewritten as `sheriff reindex` writes them, the lists of each node's code and tests included (s-ztseyetus7np6br).
    reindex(root);
    await writeLists(root);
  } catch (error) {
    restore(root, before);
    if (existsSync(join(root, tool)) && !before.has(tool)) rmSync(join(root, tool));
    return refuse(`nothing is changed: ${(error as Error).message}`);
  }
  // What the SpecSheriff tools generated for the extension, other than the system's code, is deleted once every other step is done.
  const deletedGenerated = source.generated.filter((path) => existsSync(join(root, path)));
  for (const path of deletedGenerated) rmSync(join(root, path), { recursive: true, force: true });
  return { recorded: true, refused: [], report: reportOf(root, name, before, deletedGenerated, prints, work.moves) };
}

/** Deletes the uses of the thing that a question names, where the answer is to delete them (s-u5z2bkz75s42eqs). */
function deleteUses(work: Work, files: SpecFile[], question: string, name: string): void {
  const [kind, what] = question.split(/:(.*)/s) as [string, string];
  if (kind === "kind") {
    const doomed = new Set<string>();
    eachNode(files, (n) => n.kind === what && doomed.add(n.sid));
    eachNode(files, (n) => {
      const dropped = (n.refs ?? []).filter((r) => !r.from && r.to && doomed.has(r.to));
      if (!dropped.length) return;
      n.refs = (n.refs ?? []).filter((r) => !dropped.includes(r));
      for (const r of dropped) eachText(n, (t) => withoutCitation(t, r.to!));
    });
    const date = new Date().toISOString().slice(0, 10);
    for (const f of files) {
      const replace = (ns: SpecNode[] = []): SpecNode[] => ns.flatMap((n) => {
        if (n.children) n.children = replace(n.children);
        if (!doomed.has(n.sid)) return [n];
        if (n.approval || n.status === "approved") archive(work, f, n, date, `The project stopped using the ${name} extension, and the nodes of the kind ${what} were deleted.`);
        return n.children ?? [];
      });
      f.data.nodes = replace(f.data.nodes);
    }
    return;
  }
  if (kind === "property") {
    const [owner, prop] = what.split(/\.(.*)/s) as [string, string];
    eachNode(files, (n) => n.kind === owner && delete (n as Json)[prop]);
  }
  if (kind === "file-property") for (const f of files) delete (f.data as Json)[what];
  if (kind === "link-type") {
    eachNode(files, (n) => {
      const dropped = (n.refs ?? []).filter((r) => !r.from && r.type === what);
      if (!dropped.length) return;
      n.refs = (n.refs ?? []).filter((r) => !dropped.includes(r));
      for (const r of dropped) if (r.to && !(n.refs ?? []).some((x) => x.to === r.to)) eachText(n, (t) => withoutCitation(t, r.to!));
    });
  }
  if (kind === "link-property") eachNode(files, (n) => (n.refs ?? []).forEach((r) => delete (r as Json)[what]));
}

/** Moves a node that has ever been approved to the archive of its part of the specification (s-f2b5zvc565s242f). */
function archive(work: Work, from: SpecFile, n: SpecNode, date: string, reason: string): void {
  const part = partOf(from.path).part.replace(/^_/, "");
  const path = `specs/_archive/${part}.json`;
  let file = work.files.find((f) => f.path === path);
  if (!file) work.files.push((file = { path, data: { schemaVersion: writtenVersion(), scope: partOf(from.path).part, section: part, nodes: [] } }));
  const { sid: _, children: __, refs, ...rest } = n;
  file.data.nodes.push({ ...rest, refs: (refs ?? []).filter((r) => !r.from), archived: { date, reason } } as unknown as SpecNode);
}

/**
 * Declares in the project's extension of the schema each thing that the answers keep (s-mrhytjapdgd9esz). It also declares each
 * definition of the extension's schema to which the project's extension of the schema refers. Returns the kinds of node that it keeps.
 */
function declareKept(ext: Json, source: Source, answers: Record<string, string>): string[] {
  const schema = source.schema;
  const after = (kind: string) => source.converts[kind] ?? kind;
  const keptKinds: string[] = [];
  const section = (key: string): Json => (ext[key] ??= {});
  const fieldOf = (kind: string): Json => ((section("fields")[kind] ??= {}).properties ??= {});
  // The fields that the project declares for a converted kind move into the entry of the kind that replaces the converted kind. The fields of a deleted kind are deleted.
  for (const kind of Object.keys(ext.fields ?? {})) {
    if (answers[`kind:${kind}`] === "delete") delete ext.fields[kind];
    else if (source.converts[kind]) {
      const moved = ext.fields[kind];
      delete ext.fields[kind];
      Object.assign(fieldOf(after(kind)), moved?.properties ?? {});
    }
  }
  for (const [q, a] of Object.entries(answers)) {
    if (a !== "keep") continue;
    const [kind, what] = q.split(/:(.*)/s) as [string, string];
    if (kind === "kind") {
      section("kinds")[what] = schema.kinds![what];
      keptKinds.push(what);
    } else if (kind === "property") {
      const [owner, prop] = what.split(/\.(.*)/s) as [string, string];
      const def = (schema.fields?.[owner] as Json | undefined)?.properties?.[prop] ?? (schema.kinds?.[owner]?.schema as Json | undefined)?.properties?.[prop];
      if (def !== undefined && answers[`kind:${owner}`] !== "keep") fieldOf(after(owner))[prop] = def;
    } else if (kind === "file-property") (section("file").properties ??= {})[what] = (schema.file as Json).properties[what];
    else if (kind === "link-type") ext.linkTypes = [...(Array.isArray(ext.linkTypes) ? ext.linkTypes : []), what];
    else if (kind === "link-property") (section("link").properties ??= {})[what] = (schema.link as Json).properties[what];
  }
  // Each definition of the extension's schema to which the project's extension now refers, followed through the definitions that it adds.
  const defs = (schema.$defs ?? {}) as Json;
  for (let added = true; added; ) {
    added = false;
    const refs = JSON.stringify(ext).matchAll(/"\$ref":"#\/\$defs\/([^"/]+)"/g);
    for (const [, def] of refs) {
      if (def! in defs && !(def! in (ext.$defs ?? {}))) {
        section("$defs")[def!] = defs[def!];
        added = true;
      }
    }
  }
  for (const key of Object.keys(ext)) if (isObject(ext[key]) && !Object.keys(ext[key]).length) delete ext[key];
  if (isObject(ext.fields)) for (const kind of Object.keys(ext.fields)) if (isObject(ext.fields[kind]?.properties) && !Object.keys(ext.fields[kind].properties).length) delete ext.fields[kind];
  if (isObject(ext.fields) && !Object.keys(ext.fields).length) delete ext.fields;
  return keptKinds;
}

/** Adds a rule at the end of the project's own guidelines, with a sid of its own, and returns that sid. */
function addRule(work: Work, taken: Set<string>, rule: { title: string; text: string; reason: string; refines: string; list: Json }): string {
  let file = work.files.find((f) => f.path === PROJECT);
  if (!file) work.files.push((file = { path: PROJECT, data: { schemaVersion: writtenVersion(), scope: "_guidelines", section: "project", nodes: [] } }));
  const sid = newSid(taken);
  const node = { location: "", sid, kind: "TextRule", title: rule.title, status: "draft", text: rule.text, reason: rule.reason, list: rule.list, refs: [{ type: "refines", to: rule.refines }] } as unknown as SpecNode;
  const top = file.data.nodes[0];
  if (top) top.children = [...(top.children ?? []), node];
  else file.data.nodes.push(node);
  return sid;
}

/**
 * Converts each domain of a project that stops using the Domains extension (s-3vae4cvszzyq6xt). Returns a refusal where a domain's
 * folder holds no header.
 */
function convertDomains(work: Work): string | null {
  const version = writtenVersion();
  const files = work.files.filter((f) => !f.path.startsWith("specs/_archive/"));
  const domains = [...new Set(files.map((f) => partOf(f.path).part).filter(isDomain))].sort(byCodePoint);
  const deleteLevel = work.answers["property:header.level"] === "delete";
  const terms: SpecNode[] = [];
  const techMoves: Array<{ title: string; file: SpecFile }> = [];
  for (const domain of domains) {
    const own = files.filter((f) => partOf(f.path).part === domain);
    const header = own.flatMap((f) => f.data.nodes ?? []).find((n) => n.kind === "header");
    if (!header) return `specs/${domain}/: the folder contains no header of a domain, so the domain cannot be converted into a section of the base specification`;
    const children = own.flatMap((f) => (f.data.nodes ?? []).flatMap((n) => (n === header ? (header.children ?? []) : [n])));
    const section = Object.fromEntries(
      Object.entries(header)
        .filter(([k]) => k !== "sections" && !(k === "level" && deleteLevel))
        .map(([k, v]) => [k, k === "kind" ? "section" : k === "children" ? children : v]),
    ) as SpecNode;
    section.children = children;
    // Each term of the domain moves to the contracts section; a section that the move leaves with no nodes is deleted.
    const lift = (ns: SpecNode[]): SpecNode[] => ns.flatMap((n) => {
      if (n.kind === "term") return terms.push(n), [];
      if (!n.children) return [n];
      const had = n.children.length;
      n.children = lift(n.children);
      return n.kind === "section" && had && !n.children.length ? [] : [n];
    });
    section.children = lift(section.children);
    for (const f of own) work.gone.add(f.path);
    work.files.push({ path: `specs/base/${domain}.json`, data: { schemaVersion: version, scope: "base", section: domain, nodes: [section] } });
    work.moves.push({ from: own.map((f) => f.path), to: `specs/base/${domain}.json` });
    const tech = work.files.find((f) => f.path === `specs/tech/${domain}.json`);
    if (tech) techMoves.push({ title: header.title, file: tech });
  }
  if (terms.length) {
    let contracts = work.files.filter((f) => f.path.startsWith("specs/contracts/") && !work.gone.has(f.path)).sort((a, b) => byCodePoint(a.path, b.path))[0];
    if (!contracts?.data.nodes?.[0]) {
      contracts = { path: "specs/contracts/terms.json", data: { schemaVersion: version, scope: "contracts", section: "terms", nodes: [container("Terms", "The terms that the specification defines.")] } };
      work.files.push(contracts);
    }
    const top = contracts.data.nodes[0]!;
    top.children = [...(top.children ?? []), ...terms];
  }
  if (techMoves.length) {
    let base = work.files.find((f) => f.path === "specs/tech/base.json");
    if (!base?.data.nodes?.[0]) {
      base = { path: "specs/tech/base.json", data: { schemaVersion: version, scope: "tech", section: "base", nodes: [container("base", "How the base specification is built.")] } };
      work.files.push(base);
    }
    const top = base.data.nodes[0]!;
    for (const { title, file } of techMoves) {
      const [first, ...more] = file.data.nodes ?? [];
      if (!first) continue;
      top.children = [...(top.children ?? []), { ...first, kind: "section", title, children: [...(first.children ?? []), ...more] }];
      work.gone.add(file.path);
      work.moves.push({ from: [file.path], to: base.path });
    }
  }
  return null;
}

/** A section that the procedure writes, to which `sheriff reindex` gives a sid. */
const container = (title: string, text: string) => ({ location: "", kind: "section", title, status: "draft", text, refs: [], children: [] }) as unknown as SpecNode;

/** The text of each file that the procedure or `sheriff reindex` may change, or null for a file that does not exist. */
function snapshot(root: string, name: string): Map<string, string | null> {
  const out = new Map<string, string | null>();
  for (const path of [...specPaths(root), EXTENSION, CONFIG, "sheriff.bindings.json", `tools/specsheriff-${name}.mjs`]) out.set(path, existsSync(join(root, path)) ? readFileSync(join(root, path), "utf8") : null);
  return out;
}

function restore(root: string, before: Map<string, string | null>): void {
  for (const path of specPaths(root)) if (!before.has(path)) rmSync(join(root, path), { force: true });
  for (const [path, text] of before) {
    if (text === null) rmSync(join(root, path), { force: true });
    else put(root, path, text);
  }
  for (const path of specPaths(root)) removeEmptyFolders(root, dirname(path));
  removeEmptyFolders(root, "specs/base");
  removeEmptyFolders(root, "specs/_archive");
  removeEmptyFolders(root, "tools");
}

function put(root: string, path: string, text: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
}

/** Deletes a folder under the root, and each folder above it, that is left empty. */
function removeEmptyFolders(root: string, folder: string): void {
  for (let at = folder; at && at !== "." && at !== "specs"; at = dirname(at)) {
    try {
      rmdirSync(join(root, at));
    } catch {
      return;
    }
  }
}

/**
 * What the procedure changed, with the nodes that an owner must approve listed first: those of the project's own guidelines
 * (s-n4ny597qdv9c9bu). A file whose nodes the procedure moves into another file is reported as moved, not as deleted or created.
 */
function reportOf(root: string, name: string, before: Map<string, string | null>, generated: string[], prints: Map<string, string>, moves: Work["moves"]): Report {
  const report = empty();
  const after = snapshot(root, name);
  const movedFrom = new Set(moves.flatMap((m) => m.from));
  const movedTo = new Set(moves.map((m) => m.to));
  for (const m of moves) report.moved.push(`${m.from.join(", ")} -> ${m.to}`);
  for (const path of new Set([...before.keys(), ...after.keys()])) {
    const [was, now] = [before.get(path) ?? null, after.get(path) ?? null];
    if (movedFrom.has(path) || movedTo.has(path)) continue;
    if (was === null && now !== null) report.created.push(path);
    else if (was !== null && now === null) report.deleted.push(path);
    else if (was !== now) report.rewritten.push(path);
  }
  for (const path of generated) report.deleted.push(path);
  const first: string[] = [];
  const rest: string[] = [];
  eachNode(readFiles(root), (n, f) => {
    if (f.path.startsWith("specs/_archive/")) return;
    const was = prints.get(n.sid);
    const line = was === undefined ? `${named(n, f)}: created` : was !== fingerprint(n) ? `${named(n, f)}: its wording changed` : null;
    if (line) (f.path === PROJECT ? first : rest).push(f.path === PROJECT ? `${line}; an owner must approve it before a commit containing these changes is accepted` : line);
  });
  report.nodes = [...first, ...rest];
  return report;
}
