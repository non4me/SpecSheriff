// Sets up, with the SpecSheriff tools of the release under test, the neutral project in which the test cases of the
// SpecSheriff skills run. The neutral project is a small project that takes nothing from any real project. The script:
// - runs `sheriff init`;
// - runs `sheriff reindex`, which gives each node its sid;
// - replaces each SpecTag written as `@spec {{<title of a rule>}}` with the SpecTag that names that rule's sid;
// - approves every rule and the specification, as the project's owner;
// - runs `sheriff validate`, `sheriff binding`, `sheriff citations` and the project's tests;
// - stops if any of them fails, and otherwise makes the first commit.
//
//   node internal/skill-evals/setup-project.mjs <tools> <target> [<target without the plugin>]
//
// <tools> is the folder of the SpecSheriff tools that the build installs in the root of the plugin for Claude Code,
// skills/claude-code/node_modules/specsheriff. Each target is an empty folder or one that does not exist yet. The project in <target> is as
// `sheriff init` leaves it, including the plugin's declarations and SpecSheriff's block of instructions. The checks of the
// repository's setup therefore report no faults in the arm with the plugin. The copy in <target without the plugin>, for the
// arm without the plugin, lacks both.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const OWNER = "owner@example.org";
const TEMPLATE = join(dirname(fileURLToPath(import.meta.url)), "project");

function run(cwd, command, args) {
  const r = spawnSync(command, args, { cwd, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`${command} ${args.join(" ")} failed in ${cwd}:\n${r.stdout}${r.stderr}`);
  return r.stdout;
}

/** Every file under a folder, as paths relative to it. */
function files(root, dir = "") {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(root, join(dir, e.name)) : [join(dir, e.name)],
  );
}

/** The sid of each node in the specification's files, keyed by the node's title. */
function sidsByTitle(root) {
  const sids = new Map();
  const visit = (nodes) => {
    for (const n of nodes ?? []) {
      if (n.title && n.sid) sids.set(n.title, n.sid);
      visit(n.children);
    }
  };
  for (const path of files(join(root, "specs")).filter((p) => p.endsWith(".json") && !p.startsWith("_schema"))) {
    visit(JSON.parse(readFileSync(join(root, "specs", path), "utf8")).nodes);
  }
  return sids;
}

export function setupProject(tools, target) {
  if (existsSync(target) && readdirSync(target).length) throw new Error(`${target} is not empty`);
  const sheriff = (...args) => run(target, process.execPath, [join(resolve(tools), "dist", "cli.js"), ...args]);
  cpSync(TEMPLATE, target, { recursive: true });
  run(target, "git", ["init", "-q", "-b", "main"]);
  run(target, "git", ["config", "user.email", OWNER]);
  run(target, "git", ["config", "user.name", "Owner"]);
  sheriff("init", "--agent", "claude");
  sheriff("reindex");
  const sids = sidsByTitle(target);
  for (const path of [...files(target, "src"), ...files(target, "test")].map((p) => join(target, p))) {
    const text = readFileSync(path, "utf8").replace(/\{\{([^}]+)\}\}/g, (_, title) => {
      const sid = sids.get(title);
      if (!sid) throw new Error(`${path}: no node is titled "${title}"`);
      return sid;
    });
    writeFileSync(path, text);
  }
  sheriff("reindex");
  const rules = [];
  const visit = (nodes) => {
    for (const n of nodes ?? []) {
      if (n.kind !== "section" && n.kind !== "header") rules.push(n.sid);
      visit(n.children);
    }
  };
  for (const path of files(join(target, "specs")).filter((p) => p.endsWith(".json") && !p.startsWith("_schema"))) {
    visit(JSON.parse(readFileSync(join(target, "specs", path), "utf8")).nodes);
  }
  sheriff("approve", ...rules);
  sheriff("settings", "status", "approved", "--confirm");
  sheriff("reindex");
  for (const check of ["validate", "binding", "citations"]) sheriff(check);
  run(target, process.execPath, ["--test"]);
  run(target, "git", ["add", "-A"]);
  run(target, "git", ["commit", "-q", "--no-verify", "-m", "Records: the specification, the code and the tests"]);
  return { sids: Object.fromEntries(sids), rules };
}

/**
 * Copies the neutral project at `source` into `target`, the folder of the arm without the plugin. In the copy, it removes
 * what `sheriff init` writes for an agent:
 * - the plugin's declarations in `.claude/settings.json`;
 * - `CLAUDE.md`, which holds only SpecSheriff's block of instructions.
 * That block tells the agent to load a skill of the plugin, so an agent without the plugin could not carry it out. The project's
 * only commit is amended, so that the copy's history and working tree are as clean as the original's.
 */
export function withoutPlugin(source, target) {
  if (existsSync(target) && readdirSync(target).length) throw new Error(`${target} is not empty`);
  cpSync(source, target, { recursive: true });
  const settings = join(target, ".claude", "settings.json");
  const data = JSON.parse(readFileSync(settings, "utf8"));
  delete data.extraKnownMarketplaces;
  delete data.enabledPlugins;
  writeFileSync(settings, JSON.stringify(data, null, 2) + "\n");
  rmSync(join(target, "CLAUDE.md"));
  run(target, "git", ["add", "-A"]);
  run(target, "git", ["commit", "-q", "--amend", "--no-verify", "--no-edit"]);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [tools, target, bare] = process.argv.slice(2);
  if (!tools || !target) {
    console.error("usage: node internal/skill-evals/setup-project.mjs <tools> <target> [<target without the plugin>]");
    process.exit(2);
  }
  const result = setupProject(tools, target);
  if (bare) withoutPlugin(target, bare);
  console.log(JSON.stringify(result, null, 2));
}
