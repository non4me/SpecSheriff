// A large project: a specification of about 2,700 nodes in ten domains, with a history of about 900 commits that change
// the specification. The largest project known to use SpecSheriff has about 2,400 nodes and about 930 such commits.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { git } from "./agent.mjs";
import { must, sheriff } from "./setup.mjs";

const ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";
/** The rule of the Domains extension that a rule of the project's own guidelines refines by listing the levels of the domains. */
const LEVELS_RULE = "s-nkyty4dy9x2v2a4";
/**
 * The rule of the Domains extension about how the base specification is divided. Each rule that `makeBigProject` adds to the
 * project's own guidelines refines it, except the rule that lists the levels of the domains.
 */
const DECOMPOSITION_RULE = "s-h6h25ctd3yryudh";
const OWNER = "plugin-tests@example.com";

/** A source of sids that gives the same sequence of sids on every run, so that every run of a test reads the same specification. */
function sids() {
  let state = 2463534242;
  const next = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return state >>> 0;
  };
  return () => "s-" + Array.from({ length: 15 }, () => ALPHABET[next() % ALPHABET.length]).join("");
}

const write = (path, data) => (mkdirSync(join(path, ".."), { recursive: true }), writeFileSync(path, JSON.stringify(data, null, 2) + "\n"));
const read = (path) => JSON.parse(readFileSync(path, "utf8"));

/**
 * Turns the project in `dir`, which `sheriff init` has set up, into a large project, and commits it. The project chooses the
 * Domains extension. The parameters set the size of the project:
 * - `ownRules`: the number of approved rules that the project's own guidelines gain, one of which lists the levels of the
 *   domains;
 * - `domains`: the number of domains, each with a header;
 * - `files`: the number of files in each domain, each holding one section;
 * - `rules`: the number of rules in each section. For each domain, the technical appendix has one file with that many rules;
 * - `commits`: the number of commits that follow the first one. Each gives one rule of a domain a new wording, so that the
 *   history is as long as that of a large project.
 *
 * Every rule of the domains and of the appendix is a draft. The rules of the project's own guidelines stay approved
 * throughout, so the SpecSheriff tools look up in the project's history the commit that approved each of them.
 */
export async function makeBigProject(profile, dir, { domains = 10, files = 4, rules = 53, ownRules = 20, commits = 900 } = {}) {
  const sid = sids();
  const config = read(join(dir, "sheriff.config.json"));
  config.extensions.push({ name: "domains", chosen: true, by: OWNER });
  write(join(dir, "sheriff.config.json"), config);

  const projectPath = join(dir, "specs", "_guidelines", "project.json");
  const project = read(projectPath);
  const own = [
    { sid: sid(), kind: "TextRule", title: "The levels of the domains", status: "draft", text: "The domains stand at two levels.", refs: [{ type: "refines", to: LEVELS_RULE }], list: { of: "the levels the domains stand at", members: ["service", "goods"] } },
    ...Array.from({ length: ownRules - 1 }, (_, i) => ({ sid: sid(), kind: "TextRule", title: `A rule of our own, number ${i + 1}`, status: "draft", text: `Each record of kind ${i + 1} names its author.`, reason: `A reader of a record of kind ${i + 1} asks who wrote it.`, refs: [{ type: "refines", to: DECOMPOSITION_RULE }] })),
  ];
  project.nodes[0].children.push(...own);
  write(projectPath, project);

  const base = [];
  const section = (title, children) => ({ sid: sid(), kind: "section", title, text: `What the system does for ${title.toLowerCase()}.`, refs: [], children });
  const rule = (place, r, before, refs = []) => ({
    sid: sid(),
    kind: "TextRule",
    title: `Record ${place}.${r}`,
    status: "draft",
    text: before ? `The system keeps record ${place}.${r} once record ${place}.${r - 1} is kept (§${before}).` : `The system keeps record ${place}.${r}.`,
    reason: `A user relies on record ${place}.${r} later.`,
    refs: [...(before ? [{ type: "cites", to: before }] : []), ...refs],
  });
  for (let d = 0; d < domains; d++) {
    const name = `area-${String(d).padStart(2, "0")}`;
    write(join(dir, "specs", name, `00-${name}.json`), { schemaVersion: 2, scope: name, section: `00-${name}`, nodes: [{ sid: sid(), kind: "header", title: name, text: `The records of ${name}.`, level: d % 2 ? "goods" : "service", refs: [] }] });
    for (let f = 0; f < files; f++) {
      const children = [];
      for (let r = 1; r <= rules; r++) children.push(rule(`${d}.${f}`, r, children.at(-1)?.sid));
      base.push(...children.map((c) => c.sid));
      write(join(dir, "specs", name, `${name}-${f}.json`), { schemaVersion: 2, scope: name, section: `${name}-${f}`, nodes: [section(`The records of group ${d}.${f}`, children)] });
    }
  }
  for (let d = 0; d < domains; d++) {
    const name = `area-${String(d).padStart(2, "0")}`;
    const children = [];
    for (let r = 1; r <= rules; r++) children.push(rule(`tech ${d}`, r, children.at(-1)?.sid, [{ type: "implements", to: base[(d * rules + r) % base.length] }]));
    write(join(dir, "specs", "tech", `${name}.json`), { schemaVersion: 2, scope: "tech", section: name, nodes: [section(`How ${name} is built`, children)] });
  }
  await must(sheriff(profile, dir, "reindex"), "sheriff reindex");
  await must(sheriff(profile, dir, "approve", ...own.map((r) => r.sid)), "sheriff approve");
  await must(git(profile, dir, "add", "-A"), "git add");
  await must(git(profile, dir, "commit", "-q", "-m", "Specification: a large one, with the rules of our own guidelines approved"), "git commit");

  // git fast-import writes all the commits of the history in one run, which takes seconds, whereas a run of `git commit` for
  // each commit would take minutes.
  const domainFiles = [];
  for (let d = 0; d < domains; d++) for (let f = 0; f < files; f++) domainFiles.push(`specs/area-${String(d).padStart(2, "0")}/area-${String(d).padStart(2, "0")}-${f}.json`);
  const held = new Map(domainFiles.map((path) => [path, read(join(dir, path))]));
  const head = spawnSync("git", ["rev-parse", "HEAD"], { cwd: dir, env: profile.env, encoding: "utf8", windowsHide: true }).stdout.trim();
  const parts = [];
  const blob = (text) => `data ${Buffer.byteLength(text)}\n${text}\n`;
  for (let k = 1; k <= commits; k++) {
    const path = domainFiles[k % domainFiles.length];
    const data = held.get(path);
    const changed = data.nodes[0].children[Math.floor(k / domainFiles.length) % rules];
    changed.text = changed.text.replace(/( It is kept for \d+ days\.)?$/, ` It is kept for ${k} days.`);
    const time = 1767225600 + k * 3600;
    parts.push(`commit refs/heads/main\ncommitter Plugin Tests <${OWNER}> ${time} +0000\n${blob(`Specification: rule ${changed.sid} reworded`)}`);
    if (k === 1) parts.push(`from ${head}\n`);
    parts.push(`M 100644 inline ${path}\n${blob(JSON.stringify(data, null, 2) + "\n")}\n`);
  }
  const imported = spawnSync("git", ["fast-import", "--quiet"], { cwd: dir, env: profile.env, input: parts.join(""), encoding: "utf8", windowsHide: true, maxBuffer: 1 << 26 });
  if (imported.status !== 0) throw new Error(`git fast-import failed:\n${imported.stderr}`);
  await must(git(profile, dir, "reset", "-q", "--hard"), "git reset");
  return { file: join(dir, domainFiles[0]) };
}
