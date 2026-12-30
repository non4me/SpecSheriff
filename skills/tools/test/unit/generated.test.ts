import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createContext, runInContext } from "node:vm";
import { approve } from "../../src/approvals.ts";
import { exportMarkdown, guide, outline, render } from "../../src/generated.ts";
import { domainDiagram } from "../../src/model.ts";
import { approvedWordings } from "../../src/approved-wording.ts";
import { reindex } from "../../src/reindex.ts";
import { cellNodes, loadSpecification, type SpecNode } from "../../src/spec-files.ts";
import { loadConfig, ownerSettings, strictDefault } from "../../src/config.ts";
import { REPO } from "../repo.ts";
import { file, loc, node, OWNER, repo, sid, table, taking } from "../fixture.ts";
import { LEVELS_RULE } from "../../src/model.ts";
import { markmapView, packagesInD3, RELEASES_IN_D3, RELEASES_IN_MARKMAP_VIEW } from "../embedded.ts";

function project(): string {
  const root = repo({
    "specs/_guidelines/spec.json": file("_guidelines", "spec", node("base", { kind: "section", text: "The base.", children: [node("base rule", { reason: "Because." })] })),
    "specs/_guidelines/project.json": file("_guidelines", "project", node("project", { kind: "section", owners: [OWNER], text: "Ours.", children: [
      node("our levels", { refs: [{ type: "refines", to: LEVELS_RULE }], list: { of: "the levels", members: ["core", "auxiliary"] } }),
    ] })),
    "specs/contracts/c.json": file("contracts", "c", node("shared", { kind: "section", text: "Shared.", children: [node("shared rule")] })),
    "specs/zeta/00-zeta.json": file("zeta", "00-zeta", node("zeta", { kind: "header", level: "core", sections: [] })),
    "specs/zeta/z.json": file("zeta", "z", node("zeta section", { kind: "section", text: "Z.", children: [node("zeta rule")] })),
    "specs/alpha/00-alpha.json": file("alpha", "00-alpha", node("alpha", { kind: "header", level: "core", sections: [], refs: [{ type: "consumes", to: sid("zeta section") }] })),
    "specs/alpha/a.json": file("alpha", "a", node("alpha section", { kind: "section", text: "A.", children: [node("alpha rule")] })),
    "specs/helper/00-helper.json": file("helper", "00-helper", node("helper", { kind: "header", level: "auxiliary", sections: [] })),
    "specs/tech/stack.json": file("tech", "stack", node("stack", { kind: "section", text: "The stack.", children: [node("runtime")] })),
  });
  reindex(root);
  approve(root, [sid("base rule"), sid("our levels")], { me: OWNER });
  reindex(root);
  return root;
}

test("@spec s-zefk589ykh37b8u keeps the readable export and the map out of git", () => {
  const root = project();
  spawnSync("git", ["init", "-q"], { cwd: root });
  exportMarkdown(root);
  render(root);
  for (const path of ["md-version/contracts/c.md", "specs/_map/index.html"]) {
    assert.equal(spawnSync("git", ["check-ignore", "-q", path], { cwd: root }).status, 0, `${path} is ignored`);
  }
});

test("@spec s-jzm6qw992j3bnxt draws a row for each level that a domain's header contains, labelled with its number and its name, and an arrow for each use", () => {
  const spec = loadSpecification(project());
  const diagram = domainDiagram(spec, ["core", "auxiliary"]);
  assert.deepEqual(diagram.rows, [{ label: "1 core", domains: ["zeta", "alpha"] }, { label: "2 auxiliary", domains: ["helper"] }]);
  assert.deepEqual(diagram.arrows, [{ from: "alpha", to: "zeta" }]);
});

test("@spec s-jzm6qw992j3bnxt places first the domains of a row that have no link to another domain of that row, then each after the domains it uses, the domains of a cycle last, the order of their names deciding a tie", () => {
  const header = (name: string, uses: string[] = []) => file(name, `00-${name}`, node(name, { kind: "header", level: "core", sections: [], refs: uses.map((u) => ({ type: "consumes", to: sid(`${u} section`) })) }));
  const section = (name: string) => file(name, "s", node(`${name} section`, { kind: "section", text: "S.", children: [node(`${name} rule`)] }));
  const files: Record<string, unknown> = {};
  for (const [name, uses] of [["a", []], ["b", []], ["w", []], ["x", ["y"]], ["y", ["x"]], ["z", ["a"]]] as Array<[string, string[]]>) {
    files[`specs/${name}/00-${name}.json`] = header(name, uses);
    files[`specs/${name}/s.json`] = section(name);
  }
  const diagram = domainDiagram(loadSpecification(repo(files)), ["core"]);
  assert.deepEqual(diagram.rows, [{ label: "1 core", domains: ["b", "w", "a", "z", "y", "x"] }]);
});

test("@spec s-jzm6qw992j3bnxt puts each domain whose header contains none of the listed levels in a row labelled No level, below the rows of the levels, and draws no row for a level that no header contains", () => {
  const spec = loadSpecification(project());
  assert.deepEqual(domainDiagram(spec, ["edge", "core"]).rows, [{ label: "2 core", domains: ["zeta", "alpha"] }, { label: "No level", domains: ["helper"] }]);
});

/** A project in which no Views extension is chosen. */
function withoutViews(): string {
  const root = project();
  const path = join(root, "sheriff.config.json");
  const settings = JSON.parse(readFileSync(path, "utf8"));
  settings.extensions = settings.extensions.filter((e: { name: string }) => e.name !== "views");
  writeFileSync(path, JSON.stringify(settings, null, 2) + "\n");
  return root;
}

test("@spec s-e3495enbc5h75c3 writes the export only where the project has chosen the Views extension, and otherwise refuses, naming it", () => {
  const root = withoutViews();
  assert.throws(() => exportMarkdown(root), /Views extension/);
  assert.ok(!existsSync(join(root, "md-version")));
});

test("@spec s-rpv4fkdqqguptqd writes the map only where the project has chosen the Views extension, and otherwise refuses, naming it", () => {
  const root = withoutViews();
  assert.throws(() => render(root), /Views extension/);
  assert.ok(!existsSync(join(root, "specs", "_map")));
});

test("@spec s-e3495enbc5h75c3 exports the files that the project takes from the plugin: those of the guidelines, of each chosen extension and of the appendix of the tools", () => {
  const root = taking({ "sheriff.config.json": { code: [], tests: [], extensions: [{ name: "views", chosen: true, by: OWNER }] } });
  reindex(root);
  const written = exportMarkdown(root);
  for (const path of ["md-version/_guidelines/spec.md", "md-version/_guidelines/tools.md", "md-version/_guidelines/extensions/views.md"]) assert.ok(written.includes(path), `${path}\n${written.join("\n")}`);
  assert.ok(!written.includes("md-version/_guidelines/extensions/domains.md"), written.join("\n"));
});

test("@spec s-e3495enbc5h75c3 exports every file of the specification to markdown, each node with its sid, text and reason", () => {
  const root = project();
  exportMarkdown(root);
  const md = readFileSync(join(root, "md-version", "_guidelines", "spec.md"), "utf8");
  const spec = loadSpecification(root);
  for (const name of ["base", "base rule"]) {
    const n = spec.nodes.get(sid(name))!.node;
    assert.ok(md.includes(n.sid) && md.includes(n.title) && md.includes(n.text), name);
  }
  assert.ok(md.includes("Because."));
  assert.ok(existsSync(join(root, "md-version", "alpha", "a.md")));
});

/** A specification whose nodes hold, between them, every kind of value a node's file can hold. */
function everything(): string {
  const root = repo({
    "specs/_guidelines/spec.json": file("_guidelines", "spec", node("base", { kind: "section", text: "The base.", children: [
      node("listed rule", {
        reason: "Because.",
        refs: [{ type: "implements", to: sid("base") }],
        list: { of: "the colours", members: ["red", "green"], valueList: { file: "src/colour.ts", symbol: "Colour" } },
        meta: {
          decisions: [{ date: "2026-11-02", problem: "Which colours.", ruling: "Two of them.", type: "textual" }],
          todos: [{ date: "2026-11-02", by: OWNER, text: "Add blue." }],
          comments: [{ date: "2026-11-02", by: OWNER, text: "Red reads badly on dark ground.", type: "problem" }],
          tests: ["test/colour.test.ts::lists the colours"],
        },
        children: [node("nested rule")],
      }),
    ] })),
    "specs/_guidelines/project.json": file("_guidelines", "project", node("project", { kind: "section", owners: [OWNER], text: "Ours.", children: [
      node("our levels", { refs: [{ type: "refines", to: LEVELS_RULE }], list: { of: "the levels", members: ["core"] } }),
    ] })),
    "specs/contracts/c.json": file("contracts", "c", node("shared", { kind: "section", text: "Shared.", children: [
      node("Invoice", { kind: "term", text: "A bill sent to a customer." }),
      node("customer", { kind: "term", text: "Whoever is billed.", refs: [{ type: "term-relation", to: sid("Invoice"), ratio: "1:0..*" }] }),
    ] })),
    "specs/alpha/00-alpha.json": file("alpha", "00-alpha", node("alpha", { kind: "header", owners: [OWNER], level: "core", sections: [] })),
    "specs/alpha/a.json": file("alpha", "a", node("alpha section", { kind: "section", text: "A.", children: [node("alpha rule")] })),
  });
  reindex(root);
  return root;
}

/** Every value a node's file holds for it, other than the text written as headings, links and children: each as the export writes it. */
function values(n: SpecNode): string[] {
  const { location, sid: s, kind, title, status, text, reason, refs, children, ...rest } = n;
  return [s, kind, title, text, ...(reason ? [reason] : []), ...Object.entries(rest).map(([k, v]) => (typeof v === "string" ? v : JSON.stringify(v, null, 2)))];
}

const exported = (root: string, part: string) => readFileSync(join(root, "md-version", `${part}.md`), "utf8");

test("@spec s-k4nqjr96ux7a5m7 the export writes a node with every value its file holds, each that is not text under its key as JSON", () => {
  const root = everything();
  exportMarkdown(root);
  const spec = loadSpecification(root);
  for (const [name, part] of [["listed rule", loc("_guidelines", "spec")], ["Invoice", "contracts/c"], ["customer", "contracts/c"], ["alpha", "alpha/00-alpha"]] as const) {
    const md = exported(root, part);
    for (const v of values(spec.nodes.get(sid(name))!.node)) assert.ok(md.includes(v), `${name}: ${v}`);
  }
  assert.ok(exported(root, loc("_guidelines", "spec")).includes(`**list:**\n\n\`\`\`json\n${JSON.stringify(spec.nodes.get(sid("listed rule"))!.node.list, null, 2)}\n\`\`\``));
});

test("@spec s-k4nqjr96ux7a5m7 the export writes each link with its type, its direction, its ratio and the sid, location and title of the node at the other end", () => {
  const root = everything();
  exportMarkdown(root);
  const spec = loadSpecification(root);
  const at = (name: string) => spec.nodes.get(sid(name))!.node;
  const md = exported(root, "contracts/c");
  assert.ok(md.includes(`- term-relation 1:0..* → ${sid("Invoice")} ${at("Invoice").location} Invoice`));
  assert.ok(md.includes(`- term-relation 0..*:1 ← ${sid("customer")} ${at("customer").location} customer`));
  assert.ok(exported(root, loc("_guidelines", "spec")).includes(`- implements ← ${sid("listed rule")} ${at("listed rule").location} listed rule`));
});

test("@spec s-k4nqjr96ux7a5m7 the export writes a node's children after it, each under a heading one level deeper than its parent's", () => {
  const root = everything();
  exportMarkdown(root);
  const spec = loadSpecification(root);
  const md = exported(root, loc("_guidelines", "spec"));
  const heading = (name: string, level: number) => {
    const n = spec.nodes.get(sid(name))!.node;
    const i = md.indexOf(`${"#".repeat(level)} ${n.location} ${n.title}\n`);
    assert.ok(i >= 0 && md[i - 1] !== "#", `${name} at level ${level}`);
    return i;
  };
  const order = [heading("base", 1), heading("listed rule", 2), heading("nested rule", 3)];
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
});

/** The settings that `sheriff guide` is given: the specification's approval status, its strict flag and the extensions that the project has chosen. */
const settingsOf = (root: string) => ownerSettings(loadConfig(root), strictDefault(root));

/** The part of a Markdown text from a node's heading up to, but not including, the next heading of any level. */
const blockOf = (md: string, heading: string) => {
  const start = md.indexOf(`${heading}\n`);
  assert.ok(start >= 0, heading);
  const next = md.slice(start + heading.length).search(/^#/m);
  return next < 0 ? md.slice(start) : md.slice(start, start + heading.length + next);
};

/** The project `everything`, in which one rule is approved. */
function approved(): string {
  const root = everything();
  approve(root, [sid("listed rule")], { me: OWNER });
  reindex(root);
  return root;
}

test("@spec s-k4nqjr96ux7a5m7 sheriff guide leaves out each node's links, its approval and its metadata, all of which the export writes", () => {
  const root = approved();
  exportMarkdown(root);
  const out = guide(loadSpecification(root), settingsOf(root));
  const md = exported(root, loc("_guidelines", "spec"));
  for (const left of [`- implements ← ${sid("listed rule")}`, `- implements → ${sid("base")}`, "**Links:**", "**approval:**", "**meta:**", "Add blue."]) assert.ok(md.includes(left) && !out.includes(left), left);
});

test("@spec s-jk8v3srrved7ram sheriff guide writes each node of the guidelines as the export does, but without its links, its approval and its metadata", () => {
  const root = approved();
  exportMarkdown(root);
  const spec = loadSpecification(root);
  const out = guide(spec, settingsOf(root));
  const md = exported(root, loc("_guidelines", "spec"));
  const heading = (name: string) => `## ${spec.nodes.get(sid(name))!.node.location} ${name}`;
  const listed = blockOf(md, heading("listed rule"));
  /** The part of the node's export from the given key up to the next key or, where none follows, to the end of the export. */
  const value = (key: string) => {
    const found = new RegExp(`\\*\\*${key}:\\*\\*[^]*?(?=\\*\\*\\w+:\\*\\*|$)`).exec(listed)?.[0];
    assert.ok(found, key);
    return found;
  };
  const left = ["approval", "meta", "Links"].map(value);
  assert.ok(left[0]!.includes("fingerprint") && left[1]!.includes("Which colours.") && left[2]!.includes(`- implements → ${sid("base")}`));
  assert.equal(blockOf(out, heading("listed rule")).trimEnd(), left.reduce((text, each) => text.replace(each, ""), listed).trimEnd());
  assert.ok(out.includes("**list:**"));
});

test("@spec s-jk8v3srrved7ram sheriff guide prints the nodes of each extension that the project has chosen, and the name and purpose of each extension that the plugin delivers and the project has not chosen", () => {
  const root = taking({ "sheriff.config.json": { code: [], tests: [], extensions: [{ name: "views", chosen: true, by: OWNER }] } });
  const spec = loadSpecification(root);
  const out = guide(spec, settingsOf(root));
  const top = (name: string) => spec.files.find((f) => f.path === `specs/_guidelines/extensions/${name}.json`)!.data.nodes[0]!;
  assert.ok(out.includes(`\`${top("views").sid}\` ·`), "the chosen extension's nodes are printed");
  for (const name of ["domains"]) {
    assert.ok(!out.includes(`\`${top(name).sid}\` ·`), `${name}: its nodes are not printed`);
    assert.ok(out.includes(`- \`${name}\`: ${top(name).text}\n`), `${name}: its name and purpose are printed`);
  }
});

test("@spec s-jk8v3srrved7ram sheriff guide lists the nodes of the appendix of the tools after the guidelines, in the order of their locations, each with its location, title and sid", () => {
  const spec = loadSpecification(REPO);
  const out = guide(spec, settingsOf(REPO));
  const at = out.indexOf("\n# The appendix of the tools");
  assert.ok(at > out.indexOf(`\`${spec.files.find((f) => f.path === "specs/_guidelines/project.json")!.data.nodes[0]!.sid}\` ·`), "the list follows the guidelines");
  const appendix = out.slice(at + 1);
  assert.match(appendix.split("\n")[0]!, /^# The appendix of the tools, which is not part of the guidelines$/);
  assert.ok(appendix.includes("`sheriff show <sid>` prints each node of this list with every value that the node's file holds for it."), appendix.slice(0, 400));
  const tools = spec.files.find((f) => f.path === "specs/_guidelines/tools.json")!;
  const inOrder = (nodes: SpecNode[]): SpecNode[] => nodes.flatMap((n) => [n, ...inOrder([...(n.children ?? []), ...cellNodes(n).map((c) => c.node)])]);
  const expected = inOrder(tools.data.nodes);
  assert.deepEqual([...appendix.matchAll(/^- .* \((s-[a-z0-9]+)\)$/gm)].map((m) => m[1]), expected.map((n) => n.sid));
  for (const n of expected) {
    assert.ok(appendix.includes(`\n- ${n.location} ${n.title} (${n.sid})\n`), n.location);
    assert.ok(!out.includes(`\`${n.sid}\` ·`), `${n.location}: not printed in full`);
  }
});

test("@spec s-jk8v3srrved7ram sheriff guide prints whether the specification's strict flag is on", () => {
  const root = project();
  assert.match(guide(loadSpecification(root), { ...settingsOf(root), strict: false }), /^The specification's strict flag is off\.$/m);
  assert.match(guide(loadSpecification(root), { ...settingsOf(root), strict: true }), /^The specification's strict flag is on\.$/m);
});

test("@spec s-jsqxdx47wkkj7gp exporting again changes nothing, and leaves no export of a file that is gone", () => {
  const root = project();
  exportMarkdown(root);
  const once = readFileSync(join(root, "md-version", "_guidelines", "spec.md"), "utf8");
  rmSync(join(root, "specs", "tech"), { recursive: true });
  exportMarkdown(root);
  assert.equal(readFileSync(join(root, "md-version", "_guidelines", "spec.md"), "utf8"), once);
  assert.deepEqual(readdirSync(join(root, "md-version")).sort(), [".gitignore", "_guidelines", "alpha", "contracts", "helper", "zeta"]);
});

test("@spec s-jsqxdx47wkkj7gp the export and the map empty the folder they write into and keep the folder itself, which a running server may hold", () => {
  const root = project();
  for (const [dir, write] of [["md-version", exportMarkdown], [join("specs", "_map"), render]] as const) {
    mkdirSync(join(root, dir), { recursive: true });
    writeFileSync(join(root, dir, "stale.md"), "left by hand\n");
    const before = statSync(join(root, dir), { bigint: true }).ino;
    write(root);
    assert.equal(statSync(join(root, dir), { bigint: true }).ino, before, dir);
    assert.ok(!existsSync(join(root, dir, "stale.md")), dir);
  }
});

test("@spec s-rpv4fkdqqguptqd writes the map as a web page that draws it with markmap from an outline it holds no file of", () => {
  const root = project();
  render(root);
  const page = readFileSync(join(root, "specs", "_map", "index.html"), "utf8");
  assert.match(page, /markmap\.Markmap\.create\(/);
  assert.deepEqual(readdirSync(join(root, "specs", "_map")).sort(), [".gitignore", "index.html"]);
});

test("@spec s-rpv4fkdqqguptqd the map's page carries markmap and every library it needs, each with its licence notice, and loads nothing from the network", () => {
  const root = project();
  render(root);
  const page = readFileSync(join(root, "specs", "_map", "index.html"), "utf8");
  assert.doesNotMatch(page, /<script[^>]*\bsrc=|<link\b|@import|url\(\s*["']?https?:|\b(?:src|href)\s*=\s*["']?https?:/i);
  // d3's file and markmap-view's file contain the code of every library that markmap needs.
  for (const path of ["d3/dist/d3.min.js", "markmap-view/dist/browser/index.js"]) {
    assert.ok(page.includes(readFileSync(new URL(`../../../../node_modules/${path}`, import.meta.url), "utf8")), path);
  }
  // An address stands only as a namespace of XML or inside a library's notice, where nothing loads it.
  const hosts = new Set([...page.matchAll(/https?:\/\/([^/"'\s>)]+)/g)].map((m) => m[1]!));
  assert.deepEqual([...hosts].filter((h) => !["www.w3.org", "d3js.org", "unlicense.org", "www.apache.org"].includes(h)), []);
  // The two files contain the code of other packages too, and some of these packages have licences other than d3's.
  const noticed = [...page.matchAll(/^ \* (\S+ \d+\.\d+\.\d+)$/gm)].map((m) => m[1]!);
  const inView = RELEASES_IN_MARKMAP_VIEW.map(([release]) => release);
  for (const [release, code] of RELEASES_IN_MARKMAP_VIEW) assert.match(markmapView(), code, release);
  for (const release of [...RELEASES_IN_D3, ...inView]) assert.ok(noticed.includes(release), release);
  assert.deepEqual(noticed.filter((release) => !inView.includes(release)).map((release) => release.split(" ")[0]).sort(), ["d3", "markmap-view", ...packagesInD3()].sort());
  for (const notice of ["Mike Bostock", "Robert Penner", "Charles Karney", "Cynthia Brewer", "Observable, Inc.", "Gerald", "Mapbox", "unencumbered", "Sam Hocevar"]) assert.ok(page.includes(notice), notice);
});

test("@spec s-rpv4fkdqqguptqd the map's page reads a title as text, so that no title makes it load anything", () => {
  const root = project();
  const path = join(root, "specs", "zeta", "z.json");
  const data = JSON.parse(readFileSync(path, "utf8"));
  data.nodes[0].children[0].title = "Costs $x$ and <b>more</b>";
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
  render(root);
  const page = readFileSync(join(root, "specs", "_map", "index.html"), "utf8");
  assert.ok(!page.includes("<b>more"), "the title written as markup");
  assert.doesNotMatch(page, /katex/i);
  // The page's own scripts, the outline and the drawing, run against a markmap that keeps the tree it is given.
  const scripts = [...page.matchAll(/<script>([^]*?)<\/script>/g)].map((m) => m[1]!);
  const drawn: { tree?: any } = {};
  const context = createContext({ markmap: { Markmap: { create: (_svg: unknown, _options: unknown, tree: unknown) => (drawn.tree = tree) } } });
  for (const script of [scripts[0]!, scripts.at(-1)!]) runInContext(script.replace(/^const OUTLINE/, "var OUTLINE"), context);
  const plain = (content: string) => content.replace(/^<span class="node (?:draft|approved)">(.*)<\/span>$/, "$1");
  const titles = (n: any): string[] => [plain(n.content), ...n.children.flatMap(titles)];
  assert.equal(drawn.tree.content, "Specification");
  assert.ok(titles(drawn.tree).includes("Costs $x$ and &lt;b&gt;more&lt;/b&gt;"), titles(drawn.tree).join(" | "));
  const zeta = drawn.tree.children.find((c: any) => c.content === "Base specification").children.find((c: any) => plain(c.content) === "zeta");
  assert.deepEqual(titles(zeta), ["zeta", "zeta section", "Costs $x$ and &lt;b&gt;more&lt;/b&gt;"]);
});

test("@spec s-rpv4fkdqqguptqd draws each node's title in a frame, dotted for a draft and solid for an approved node, a branch standing for no node without one", () => {
  const root = project();
  render(root);
  const page = readFileSync(join(root, "specs", "_map", "index.html"), "utf8");
  const scripts = [...page.matchAll(/<script>([^]*?)<\/script>/g)].map((m) => m[1]!);
  const drawn: { tree?: any } = {};
  const context = createContext({ markmap: { Markmap: { create: (_svg: unknown, _options: unknown, tree: unknown) => (drawn.tree = tree) } } });
  for (const script of [scripts[0]!, scripts.at(-1)!]) runInContext(script.replace(/^const OUTLINE/, "var OUTLINE"), context);
  const all = (n: any): any[] => [n, ...n.children.flatMap(all)];
  const contents = all(drawn.tree).map((n) => n.content);
  assert.ok(contents.includes('<span class="node approved">base rule</span>'), contents.join(" | "));
  assert.ok(contents.includes('<span class="node approved">base</span>'), contents.join(" | "));
  assert.ok(contents.includes('<span class="node draft">zeta rule</span>'), contents.join(" | "));
  for (const branch of ["Guidelines", "Appendix of the tools", "Base specification", "Technical appendix"]) assert.ok(contents.includes(branch), branch);
  assert.match(page, /\.node \{[^}]*border: 1\.5px solid/);
  assert.match(page, /\.node\.draft \{ border-style: dotted; \}/);
});

test("@spec s-rpv4fkdqqguptqd apart from the border of its title, a node's branch is drawn in the same way whether the node is a draft or approved", () => {
  const root = project();
  /** What the page gives markmap to draw, and the page's text apart from the outline. */
  const drawing = () => {
    render(root);
    const page = readFileSync(join(root, "specs", "_map", "index.html"), "utf8");
    const scripts = [...page.matchAll(/<script>([^]*?)<\/script>/g)].map((m) => m[1]!);
    const given: { options?: unknown; tree?: any } = {};
    const context = createContext({ markmap: { Markmap: { create: (_svg: unknown, options: unknown, tree: unknown) => Object.assign(given, { options, tree }) } } });
    for (const script of [scripts[0]!, scripts.at(-1)!]) runInContext(script.replace(/^const OUTLINE/, "var OUTLINE"), context);
    return { ...given, rest: page.replace(scripts[0]!, "") };
  };
  const all = (n: any): any[] => [n, ...n.children.flatMap(all)];
  const mixed = drawing();
  const spec = loadSpecification(root);
  approve(root, [...spec.nodes.values()].filter(({ node: n }) => n.kind === "TextRule").map(({ node: n }) => n.sid), { me: OWNER });
  reindex(root);
  const approved = drawing();
  const statuses = (drawn: { tree?: any }) => new Set(all(drawn.tree).flatMap((n) => /class="node (\w+)"/.exec(n.content)?.[1] ?? []));
  assert.deepEqual([statuses(mixed), statuses(approved)], [new Set(["approved", "draft"]), new Set(["approved"])]);
  // The nodes' statuses change nothing on the page except the class names in the outline.
  assert.equal(approved.rest, mixed.rest);
  assert.deepEqual(all(approved.tree).map((n) => n.content), all(mixed.tree).map((n) => n.content.replace('class="node draft"', 'class="node approved"')));
  // markmap is given no option that could draw some branches differently, and nothing about a node except its content and its children.
  assert.equal(mixed.options, null);
  for (const n of all(mixed.tree)) assert.deepEqual(Object.keys(n).sort(), ["children", "content"]);
  // The only style that depends on a status is that of the border.
  assert.deepEqual(/<style>([^]*?)<\/style>/.exec(mixed.rest)![1]!.match(/[^{}]*\b(?:draft|approved)\b[^{}]*\{[^}]*\}/g)!.map((rule) => rule.trim()), [".node.draft { border-style: dotted; }"]);
});

test("@spec s-rpv4fkdqqguptqd the map holds the guidelines, the appendix of the tools, the base specification with the contracts first and then the domains row by row, and the technical appendix", () => {
  const root = project();
  const spec = loadSpecification(root);
  const page = outline(spec, approvedWordings(root, spec), new Set(["domains", "views"]));
  const at = (text: string) => {
    const i = page.indexOf(text);
    assert.ok(i >= 0, text);
    return i;
  };
  const order = ["- Guidelines", "base rule", "our levels", "- Appendix of the tools", "- Base specification", "shared rule", ">zeta<", "zeta rule", ">alpha<", "alpha rule", ">helper<", "- Technical appendix", "runtime"].map(at);
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  for (const gone of ["- Contracts", "1 core", "2 auxiliary", "No level listed"]) assert.ok(!page.includes(gone), gone);
});

test("@spec s-rpv4fkdqqguptqd sheriff map first removes everything in specs/_map/, then writes only index.html and a .gitignore that holds *, so that git ignores the folder whatever the repository's own ignore files say", () => {
  const root = project();
  spawnSync("git", ["init", "-q"], { cwd: root });
  writeFileSync(join(root, ".gitignore"), "!specs/_map/\n!specs/_map/**\n");
  const map = join(root, "specs", "_map");
  mkdirSync(join(map, "old"), { recursive: true });
  for (const left of ["old/page.html", "outline.md", ".hidden"]) writeFileSync(join(map, left), "left by an earlier release\n");
  const others = () => readdirSync(root, { recursive: true, encoding: "utf8" }).map((path) => path.replaceAll("\\", "/")).filter((path) => !/^(\.git|specs\/_map)(\/|$)/.test(path)).sort();
  const before = others();
  render(root);
  assert.deepEqual(readdirSync(map, { recursive: true }).sort(), [".gitignore", "index.html"]);
  assert.equal(readFileSync(join(map, ".gitignore"), "utf8").trim(), "*");
  for (const path of [".gitignore", "index.html"]) assert.equal(spawnSync("git", ["check-ignore", "-q", `specs/_map/${path}`], { cwd: root }).status, 0, path);
  assert.deepEqual(others(), before, "the outline is written to no file of its own");
});

test("@spec s-rpv4fkdqqguptqd the outline takes the files, the extensions and the domains in the order that the rule gives, and puts the other top-level nodes of a file under the file's first top-level node", () => {
  const root = project();
  const write = (path: string, ...nodes: object[]) => {
    const [, scope, section] = /^specs\/(.+)\/([^/]+)\.json$/.exec(path)!;
    mkdirSync(join(root, "specs", scope!), { recursive: true });
    writeFileSync(join(root, path), JSON.stringify(file(scope!, section!, ...nodes), null, 2) + "\n");
  };
  const section = (name: string, ...children: object[]) => node(name, { kind: "section", text: "S.", children });
  const base = JSON.parse(readFileSync(join(root, "specs/_guidelines/spec.json"), "utf8")).nodes;
  write("specs/_guidelines/spec.json", ...base, section("more base"));
  write("specs/_guidelines/tools.json", section("tools", node("tool rule")), section("more tools"));
  // In the order of the paths, audit-log.json would come before audit.json.
  write("specs/_guidelines/extensions/audit-log.json", section("the audit log"), section("more of the audit log"));
  write("specs/_guidelines/extensions/audit.json", section("the audit"));
  write("specs/contracts/a.json", section("contract a", table("checks table", [["first check", "refused"]], { children: [node("table child")] })));
  write("specs/contracts/a-b.json", section("contract a-b"));
  write("specs/zeta/a.json", section("first of zeta"));
  write("specs/aaa/00-aaa.json", node("aaa", { kind: "header", level: "unlisted", sections: [] }));
  write("specs/tech/a.json", section("first tech", node("tech rule")), section("second tech", node("second rule")));
  reindex(root);
  const spec = loadSpecification(root);
  const drawn = (chosen: string[]) => outline(spec, approvedWordings(root, spec), new Set(chosen)).replace(/<span class="\w+">(.*)<\/span>/g, "$1").trimEnd().split("\n");
  const cell = spec.nodes.get(sid("first check"))!.node.location;
  const from = (lines: string[], branch: string) => lines.slice(lines.indexOf(`- ${branch}`));
  const contracts = ["  - contract a-b", "  - contract a", "    - checks table", "      - table child", `      - ${cell}`, "  - shared", "    - shared rule"];
  const tech = ["- Technical appendix", "  - first tech", "    - tech rule", "    - second tech", "      - second rule", "  - stack", "    - runtime"];
  assert.deepEqual(drawn(["domains", "views"]), [
    "# Specification",
    "- Guidelines", "  - base", "    - base rule", "    - more base",
    "  - the audit", "  - the audit log", "    - more of the audit log",
    "  - project", "    - our levels",
    "- Appendix of the tools", "  - tools", "    - tool rule", "    - more tools",
    "- Base specification", ...contracts,
    "  - zeta", "    - first of zeta", "    - zeta section", "      - zeta rule",
    "  - alpha", "    - alpha section", "      - alpha rule",
    "  - helper",
    "  - aaa",
    ...tech,
  ]);
  // Without the Domains extension, the files of the other folders follow the contracts.
  assert.deepEqual(from(drawn(["views"]), "Base specification"), [
    "- Base specification", ...contracts,
    "  - aaa", "  - alpha", "  - alpha section", "    - alpha rule", "  - helper", "  - zeta", "  - first of zeta", "  - zeta section", "    - zeta rule",
    ...tech,
  ]);
});

test("@spec s-rpv4fkdqqguptqd the map contains the nodes of an extension of the guidelines only if the model of the specification contains them", () => {
  const top = loadSpecification(REPO).files.find((f) => f.path === "specs/_guidelines/extensions/domains.json")!.data.nodes[0]!.title;
  for (const chosen of [true, false]) {
    const root = taking({ "sheriff.config.json": { code: [], tests: [], extensions: [{ name: "domains", chosen, by: OWNER }, { name: "views", chosen: true, by: OWNER }] } });
    render(root);
    assert.equal(readFileSync(join(root, "specs", "_map", "index.html"), "utf8").includes(`>${top}\\u003c`), chosen);
  }
});

test("@spec s-rpv4fkdqqguptqd the map holds the nodes in the cells of a TableRule under it, each labelled with its location in a frame that shows its status", () => {
  const root = project();
  const path = join(root, "specs", "contracts", "c.json");
  const data = JSON.parse(readFileSync(path, "utf8"));
  data.nodes[0].children.push(table("checks table", [["first check", "refused"]]));
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
  reindex(root);
  const spec = loadSpecification(root);
  const page = outline(spec, approvedWordings(root, spec), new Set(["domains", "views"]));
  const cell = spec.nodes.get(sid("first check"))!.node.location;
  assert.ok(page.includes(`<span class="draft">${cell}</span>`), page);
  assert.ok(page.indexOf(`>${cell}<`) > page.indexOf(">checks table<"), page);
});

test("@spec s-zu8ne3wq84zchc4 the map shows the structure and each node's status only, nothing of a rule's text", () => {
  const root = project();
  render(root);
  assert.ok(!readFileSync(join(root, "specs", "_map", "index.html"), "utf8").includes("What zeta rule requires."));
});

test("@spec s-xtqebaxjrqjsjwn sheriff guide prints the number of nodes in each part of the specification, counted from the model of the specification each time it runs", () => {
  const root = project();
  const out = guide(loadSpecification(root), settingsOf(root));
  assert.match(out, /_guidelines: 4 nodes, 4 approved/);
  assert.match(out, /alpha: 3 nodes, 0 approved/);
});

test("@spec s-jk8v3srrved7ram sheriff guide prints the nodes of the guidelines and no node of the base specification, and whether the specification is approved", () => {
  const root = project();
  const out = guide(loadSpecification(root), settingsOf(root));
  for (const name of ["base", "base rule", "project", "our levels"]) assert.ok(out.includes(`\`${sid(name)}\` ·`), name);
  assert.ok(!out.includes(sid("shared rule")));
  assert.match(guide(loadSpecification(root), { ...settingsOf(root), approved: false }), /^The specification is a draft\.$/m);
  assert.match(guide(loadSpecification(root), { ...settingsOf(root), approved: true }), /^The specification is approved\.$/m);
});

test("@spec s-jk8v3srrved7ram sheriff guide prints how many nodes each part of the specification holds and how many of those nodes are approved, counting them each time it runs", () => {
  const root = project();
  const counts = () => [...guide(loadSpecification(root), settingsOf(root)).matchAll(/^- (\S+): (\d+) nodes, (\d+) approved$/gm)].map(([, part, nodes, approved]) => [part, Number(nodes), Number(approved)]);
  const expected = [["_guidelines", 4, 4], ["alpha", 3, 0], ["contracts", 2, 0], ["helper", 1, 1], ["tech", 2, 0], ["zeta", 3, 0]];
  assert.deepEqual(counts(), expected);
  approve(root, [sid("shared rule")], { me: OWNER });
  reindex(root);
  assert.deepEqual(counts(), expected.map((row) => (row[0] === "contracts" ? ["contracts", 2, 2] : row)), "the rule and the section that holds it are approved");
  rmSync(join(root, "specs", "helper"), { recursive: true });
  assert.deepEqual(counts().map(([part]) => part), ["_guidelines", "alpha", "contracts", "tech", "zeta"], "a part that is gone is no longer counted");
});

test("@spec s-jk8v3srrved7ram sheriff guide prints in full every node of the guidelines that this repository follows, lists every node of its appendix of the tools, and names every extension that it has not chosen", () => {
  const spec = loadSpecification(REPO);
  const settings = settingsOf(REPO);
  const out = guide(spec, settings);
  for (const [s, at] of spec.nodes) {
    const extension = at.file.path.match(/^specs\/_guidelines\/extensions\/(.+)\.json$/)?.[1];
    if (at.file.path === "specs/_guidelines/tools.json") assert.ok(out.includes(`(${s})\n`), `${s}: listed`);
    else if (extension && !settings.extensions.has(extension)) assert.ok(out.includes(`- \`${extension}\`: `), `${s}: its extension named`);
    else if (at.file.path.startsWith("specs/_guidelines/")) assert.ok(out.includes(`\`${s}\` ·`), `${s}: in full`);
  }
});
