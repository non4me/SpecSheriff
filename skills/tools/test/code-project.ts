import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { approve } from "../src/approvals.ts";
import { reindex } from "../src/reindex.ts";
import { APPROVAL_RULE } from "../src/model.ts";
import { BASE, file, node, OWN, OWNER, repo, sid } from "./fixture.ts";

export const git = (root: string, ...args: string[]) => spawnSync("git", args, { cwd: root, encoding: "utf8" });

export const put = (root: string, path: string, text: string) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};

/** Changes the nodes of the project's contracts and reindexes. */
export const editSpec = (root: string, change: (data: any) => void) => {
  const path = join(root, "specs", "contracts", "c.json");
  const data = JSON.parse(readFileSync(path, "utf8"));
  change(data);
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
  reindex(root);
};

export const nodeIn = (data: any, name: string): any => data.nodes[0].children.find((n: any) => n.sid === sid(name));

export const OPEN = `/** @spec ${sid("open")} */\nexport function open(amount: number) {\n  return amount;\n}\n`;
/**
 * The code of `OPEN` with a symbol marked as technical added to it. A commit that adds this symbol to the project's code gives the reviewer a new
 * SpecTag to judge, so the commit is reviewed even if it marks no step of a task.
 */
export const OPEN_WITH_NEW_TAG = `${OPEN}\n/** @spec none the module loader finds the module by this name */\nexport const loadedAs = "open";\n`;
export const OPEN_TEST = `test("@spec ${sid("open")} opens an account", () => {});\n`;

/** Approves the specification (s-qzthyh7yqvfhsa2), or sets it back to draft, by means of an entry in sheriff.config.json that names `me` (s-d3nkw9b6mn98vuw). */
export function approveSpecification(root: string, { withdraw = false, me = OWNER } = {}): void {
  const path = join(root, "sheriff.config.json");
  const settings = JSON.parse(readFileSync(path, "utf8"));
  settings.approvalStatus = [...(settings.approvalStatus ?? []), { status: withdraw ? "draft" : "approved", by: me }];
  writeFileSync(path, JSON.stringify(settings, null, 2) + "\n");
  reindex(root);
}

/** A project whose code and tests agree with its specification, committed. */
export function codeProject(): string {
  const root = repo({
    "sheriff.config.json": { code: ["src/**"], tests: ["test/**"], writesSpecSheriffGuidelines: true },
    "specs/_guidelines/spec.json": BASE,
    "specs/_guidelines/project.json": OWN,
    "specs/contracts/c.json": file("contracts", "c", node("accounts", { kind: "section", text: "Accounts.", children: [
      node("open", { meta: { code: [{ file: "src/open.ts" }], tests: [`test/open.test.ts::@spec ${sid("open")} opens an account`] } }),
      node("draft"),
      node("states", { list: { of: "the states of an account", members: ["open", "closed"], valueList: { file: "src/states.ts", symbol: "State" } }, meta: { code: [{ file: "src/states.ts" }] } }),
    ] })),
    "src/open.ts": OPEN,
    "src/states.ts": `/** @spec ${sid("states")} */\nexport type State = "open" | "closed";\n`,
    "test/open.test.ts": OPEN_TEST,
    "README.md": `See §${sid("open")}.\n`,
  });
  reindex(root);
  approve(root, [sid("open"), sid("states")], { me: OWNER });
  reindex(root);
  git(root, "init", "-q");
  git(root, "config", "user.email", OWNER);
  git(root, "config", "user.name", "Owner");
  git(root, "add", "-A");
  git(root, "commit", "-qm", "first");
  return root;
}

/** Cites nodes, given by their names in the test, in the way that a task file does. */
export const cite = (...names: string[]) => names.map((name) => `§${sid(name)}`).join(", ");

/** A step of a task file with the given title, which implements `rules`. Unless the test says otherwise, it is marked as done and takes no node into account. */
export const stepText = (title: string, rules: string, { done = true, considered = "none" } = {}) =>
  `- [${done ? "x" : " "}] **${title}** The step is carried out.\n  Rules: ${rules}\n  Takes into account: ${considered}\n`;

/** The text of a task file with the given title and steps. */
export const taskText = (title: string, ...steps: string[]) =>
  `# ${title}\n\n## What is to be solved\n\nThe amounts are wrong.\n\n## Why\n\nPeople lose money.\n\n## Steps\n\n${steps.join("")}`;

/** Writes a task file with one step, which is marked as done and implements the rules with the given names, so that the commit being made marks this step. */
export const markStep = (root: string, ...rules: string[]) => put(root, "sheriff.task.md", taskText("Opening", stepText("The step of this commit.", cite(...rules))));

/** Runs `check` as git runs a hook while `git commit --amend` replaces the last commit. */
export async function whileAmending<T>(root: string, check: () => Promise<T>): Promise<T> {
  const authored = process.env.GIT_AUTHOR_DATE;
  process.env.GIT_AUTHOR_DATE = `@${git(root, "log", "-1", "--format=%ad", "--date=raw").stdout.trim()}`;
  try {
    return await check();
  } finally {
    if (authored === undefined) delete process.env.GIT_AUTHOR_DATE;
    else process.env.GIT_AUTHOR_DATE = authored;
  }
}

/**
 * Commits everything in the working tree, without the git hooks, and returns the commit's hash. The commit gets an earlier author date. Otherwise, the
 * next commit could get the same one, and the hooks would take it for a commit that `git commit --amend` makes.
 */
export function commitAll(root: string, message: string): string {
  git(root, "add", "-A");
  const run = git(root, "commit", "-qnm", message, "--date=2026-01-01T00:00:00Z");
  if (run.status !== 0) throw new Error(run.stdout + run.stderr);
  return git(root, "rev-parse", "HEAD").stdout.trim();
}

/** Deletes from the repository the content of a file as a commit holds it, so that git can no longer read it. */
export function forget(root: string, commit: string, path: string): void {
  const blob = git(root, "rev-parse", `${commit}:${path}`).stdout.trim();
  rmSync(join(root, ".git", "objects", blob.slice(0, 2), blob.slice(2)), { force: true });
}

/** Settings that make git hide changes to submodules or print them as a list of commits. */
export const SUBMODULE_SETTINGS = [["diff.ignoreSubmodules", "all"], ["diff.submodule", "log"]] as const;

/** Stages a new submodule at `path`. Its commit does not exist, and git does not check that it does. */
export function stageSubmodule(root: string, path: string): void {
  mkdirSync(join(root, path), { recursive: true });
  git(root, "update-index", "--add", "--cacheinfo", `160000,${"1".repeat(40)},${path}`);
}

/** The base's rule on a project's own generators, which the rule listing them refines. */
export const OWN_GENERATORS = "s-km4x4s26kv7pjze";

/**
 * Adds to a project a generator listed by a rule of its own guidelines: it prints, for the node named `from`, a file at
 * `path` holding that node's title, or a path under specs/ where `path` says so. The rule is approved.
 */
/** What the generator that `withGenerator` adds prints for a node: its SpecTag at the start, then its title. */
export const titlesOf = (from = "open", title = from) => `# @spec ${sid(from)}\n${title}\n`;

export function withGenerator(root: string, path = "gen/titles.txt", from = "open"): void {
  const project = join(root, "specs", "_guidelines", "project.json");
  const data = JSON.parse(readFileSync(project, "utf8"));
  data.nodes[0].children = [...(data.nodes[0].children ?? []), node("our generators", {
    refs: [{ type: "refines", to: OWN_GENERATORS }],
    list: { of: "the project's own generators", property: "name", members: [{ name: "titles" }] },
  })];
  writeFileSync(project, JSON.stringify(data, null, 2) + "\n");
  writeFileSync(join(root, "gen.mjs"), [
    'let input = "";',
    'process.stdin.on("data", (c) => (input += c)).on("end", () => {',
    `  const open = JSON.parse(input).nodes.find((n) => n.sid === "${sid(from)}");`,
    `  console.log(JSON.stringify([{ path: "${path}", content: "# @spec " + open.sid + "\\n" + open.title + "\\n", sids: [open.sid] }]));`,
    '});',
  ].join("\n"));
  const config = JSON.parse(readFileSync(join(root, "sheriff.config.json"), "utf8"));
  // What a generator prints is the system's code (s-y5yk7eu6h4zrjpr).
  if (!config.code.includes("gen/**")) config.code = [...config.code, "gen/**"];
  config.generators = [{ rule: sid("our generators"), name: "titles", command: "node gen.mjs", code: ["gen.mjs"], tests: [] }];
  writeFileSync(join(root, "sheriff.config.json"), JSON.stringify(config));
  reindex(root);
  approve(root, [sid("our generators")], { me: OWNER });
  reindex(root);
}

/** Makes the generator that `withGenerator` adds print so many files, all under `gen/many/`, that their paths do not fit into one command line on Windows. */
export function generatingMany(root: string): void {
  const gen = join(root, "gen.mjs");
  const all = '...Array.from({ length: 900 }, (_, i) => ({ path: `gen/many/${"title-".repeat(6)}${i}.txt`, content: "# @spec " + open.sid + "\\n", sids: [open.sid] }))';
  writeFileSync(gen, readFileSync(gen, "utf8").replace("JSON.stringify([", `JSON.stringify([${all}, `));
}

/**
 * Makes the generator that `withGenerator` adds import a library installed for the project in `node_modules/`, a directory that
 * git ignores, and end the title that it prints with the string `mark` that the library exports, "!".
 */
export function withLibrary(root: string): void {
  put(root, "node_modules/marks/package.json", JSON.stringify({ name: "marks", type: "module", exports: "./index.js" }) + "\n");
  put(root, "node_modules/marks/index.js", 'export const mark = "!";\n');
  const ignored = join(root, ".gitignore");
  writeFileSync(ignored, (existsSync(ignored) ? readFileSync(ignored, "utf8") : "") + "node_modules/\n");
  const gen = join(root, "gen.mjs");
  writeFileSync(gen, 'import { mark } from "marks";\n' + readFileSync(gen, "utf8").replace('open.title + "\\n"', 'open.title + mark + "\\n"'));
}
