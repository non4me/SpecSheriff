// Copies into the package what it carries beside its code — the SpecSheriff guidelines and their
// schema — and then lays the built tools out in the two plugins and in the npm package `specsheriff`. Each plugin gets a package.json and a
// package-lock.json at its root that name the packages the tools need at runtime. The npm package holds those packages itself. The plugin for
// Claude Code is the source of the skills and the agent hooks' scripts; the plugin for Codex CLI takes
// them from it, each skill with what Codex needs of its own.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const guidelines = new URL("../guidelines/", import.meta.url);
mkdirSync(guidelines, { recursive: true });
// Each node of these files of the specification, including a node in a cell of a TableRule, is copied without its `meta` (s-ja2ktbsdvk7svbx).
function withoutMeta(value) {
  if (Array.isArray(value)) value.forEach(withoutMeta);
  else if (value && typeof value === "object") {
    if (typeof value.sid === "string") delete value.meta;
    Object.values(value).forEach(withoutMeta);
  }
  return value;
}
const copyNodes = (from, to) => writeFileSync(to, JSON.stringify(withoutMeta(JSON.parse(readFileSync(from, "utf8"))), null, 2) + "\n");
for (const name of ["spec.json", "tools.json"]) copyNodes(new URL(`../../../specs/_guidelines/${name}`, import.meta.url), new URL(name, guidelines));
// The extensions of the guidelines, each in a file of its own under extensions/.
rmSync(new URL("extensions/", guidelines), { recursive: true, force: true });
mkdirSync(new URL("extensions/", guidelines));
for (const name of readdirSync(new URL("../../../specs/_guidelines/extensions/", import.meta.url))) {
  copyNodes(new URL(`../../../specs/_guidelines/extensions/${name}`, import.meta.url), new URL(`extensions/${name}`, guidelines));
}
// The schema's own files only, so that this repository's extension of it, were it to keep one, reaches no project.
mkdirSync(new URL("_schema/", guidelines), { recursive: true });
for (const name of ["node.schema.json", "section-file.schema.json", "archive-file.schema.json", "extension.schema.json", "config.schema.json"]) {
  cpSync(new URL(`../../../specs/_schema/${name}`, import.meta.url), new URL(`_schema/${name}`, guidelines));
}
// The schema of each extension of the guidelines that has one (s-zefk589ykh37b8u).
rmSync(new URL("_schema/extensions/", guidelines), { recursive: true, force: true });
cpSync(new URL("../../../specs/_schema/extensions/", import.meta.url), new URL("_schema/extensions/", guidelines), { recursive: true });

/** The directory a package is installed in, found as Node finds it, since a package's exports may hide its own files. */
function installedAt(name) {
  for (let at = fileURLToPath(new URL("..", import.meta.url)); ; at = dirname(at)) {
    if (existsSync(join(at, "node_modules", name, "package.json"))) return join(at, "node_modules", name);
    if (dirname(at) === at) throw new Error(`${name}: not installed; run npm install`);
  }
}

// The libraries that the map's web page includes, so that the page loads nothing from the network. Each library is a file of
// an npm package that the SpecSheriff tools need, and the tools read that file from the installed package when they write the
// page. The build writes the licence notice of every library that each file contains, and the tools put the notice before the
// file. markmap-view's file contains two libraries that no package installs, and their notices are kept beside this script.
// The build stops where the file contains another release of either library. A plugin installs the release of each package
// that this repository's package-lock.json names, so the build checks the files that the plugin's tools read.
const map = new URL("../map/", import.meta.url);
rmSync(map, { recursive: true, force: true });
mkdirSync(map, { recursive: true });
const installed = (name) => {
  const dir = installedAt(name);
  return { name, version: JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).version, licence: readFileSync(join(dir, "LICENSE"), "utf8") };
};
const kept = (name, version) => ({ name, version, licence: readFileSync(new URL(`bundled-licences/${name.replace("/", "-")}-${version}`, import.meta.url), "utf8") });
const notices = (libraries) =>
  `/*!\n${libraries.map((l) => [` * ${l.name} ${l.version}`, " *", ...l.licence.trimEnd().split(/\r?\n/).map((line) => ` * ${line}`.trimEnd())].join("\n")).join("\n *\n")}\n */\n`;
const view = readFileSync(join(installedAt("markmap-view"), "dist", "browser", "index.js"), "utf8");
if (!view.includes("@gera2ld/jsx-dom v2.2.2")) throw new Error("markmap-view holds another release of @gera2ld/jsx-dom: keep its notice in scripts/bundled-licences/");
if (!/const version\$?\d* = "2\.1\.2";[^]{0,1000}?function flextree\(/.test(view)) throw new Error("markmap-view holds another release of d3-flextree: keep its notice in scripts/bundled-licences/");
// d3's file contains the code of every package that d3 needs, and some of them have licences other than d3's.
const { dependencies: d3Packages } = JSON.parse(readFileSync(join(installedAt("d3"), "package.json"), "utf8"));
const carried = [
  { notice: "d3-notice.txt", text: notices(["d3", ...Object.keys(d3Packages), "internmap", "delaunator", "robust-predicates"].map(installed)), file: readFileSync(join(installedAt("d3"), "dist", "d3.min.js"), "utf8") },
  { notice: "markmap-view-notice.txt", text: notices([installed("markmap-view"), installed("markmap-common"), kept("@gera2ld/jsx-dom", "2.2.2"), kept("d3-flextree", "2.1.2")]), file: view },
];
for (const { notice, text, file } of carried) {
  // A script ends at the first `</script` the page holds, whatever the script's own syntax.
  if (/<\/script/i.test(text + file)) throw new Error(`the library whose notice is ${notice} contains </script and cannot be included in the map's web page`);
  writeFileSync(new URL(notice, map), text);
}

const pkg = fileURLToPath(new URL("..", import.meta.url));
const repo = join(pkg, "../..");
const claude = fileURLToPath(new URL("../../claude-code/", import.meta.url));
const codex = fileURLToPath(new URL("../../codex/", import.meta.url));
const json = (path) => JSON.parse(readFileSync(path, "utf8"));
const { version } = json(join(pkg, "package.json"));
const project = json(join(repo, "package.json"));
const plugin = json(join(claude, ".claude-plugin/plugin.json")).version;
// The hooks read the tools' version from the first line of tools/release. The second line names the versions of the
// project and of each of its parts.
const built = `${version} built ${new Date().toISOString()}\nproject ${project.version}, guidelines ${project.guidelinesVersion}, tools ${version}, plugin ${plugin}\n`;

/** Lays the built tools out in the folder `tools`. */
function layOut(tools) {
  rmSync(tools, { recursive: true, force: true });
  for (const part of ["package.json", "check-node.sh", "dist", "languages", "guidelines", "assets", "hooks", "map", "removed"]) if (existsSync(join(pkg, part))) cpSync(join(pkg, part), join(tools, part), { recursive: true });
  // The release the session start and the git hooks compare.
  writeFileSync(join(tools, "release"), built);
}
for (const [plugin, agent] of [[claude, "claude"], [codex, "codex"]]) {
  const tools = join(plugin, "tools");
  layOut(tools);
  // The agent whose runner the plugin's tools take.
  writeFileSync(join(tools, "agent"), `${agent}\n`);
  // The program that only the commands of the npm package run.
  rmSync(join(tools, "dist", "npm.js"));
}

/**
 * The packages that the SpecSheriff tools need when they run, as this repository's package-lock.json pins them. They are the
 * dependencies of the tools' package.json and each package that one of those needs in turn, except optional peer dependencies.
 * The map is keyed by each package's path relative to a plugin's root, and each value is the path relative to this
 * repository's root at which npm installed that package.
 */
function runtimePackages() {
  const { packages } = json(join(repo, "package-lock.json"));
  const workspace = "skills/tools";
  // Node looks for a package that the code in the folder `from` imports in node_modules/ of `from` and of each folder above it.
  const find = (from, name) => {
    for (let at = from; ; ) {
      const path = at ? `${at}/node_modules/${name}` : `node_modules/${name}`;
      if (packages[path]) return path;
      if (!at) return null;
      at = at.replace(/(^|\/)(?:node_modules\/)?(?:@[^/]+\/)?[^/]+$/, "");
    }
  };
  const found = new Map();
  const queue = Object.keys(packages[workspace].dependencies).map((name) => [workspace, name]);
  while (queue.length) {
    const [from, name] = queue.shift();
    const path = find(from, name);
    if (!path) throw new Error(`${name}, which ${from} needs, is not in package-lock.json: run npm install`);
    const key = path.startsWith(`${workspace}/`) ? path.slice(workspace.length + 1) : path;
    if (found.has(key)) {
      if (found.get(key) !== path) throw new Error(`${key} is installed both at ${found.get(key)} and at ${path}`);
      continue;
    }
    found.set(key, path);
    const entry = packages[path];
    const optionalPeers = Object.entries(entry.peerDependenciesMeta ?? {}).filter(([, meta]) => meta.optional).map(([peer]) => peer);
    for (const dependency of Object.keys({ ...entry.dependencies, ...entry.peerDependencies })) if (!optionalPeers.includes(dependency)) queue.push([path, dependency]);
    for (const dependency of Object.keys(entry.optionalDependencies ?? {})) if (find(path, dependency)) queue.push([path, dependency]);
  }
  return { packages, found };
}

// Each plugin's package.json and package-lock.json name each package that the SpecSheriff tools need at an exact version
// (s-9acdarufnkp3wkk). In this repository the build also installs those packages into each plugin's node_modules/, copied
// from this repository's node_modules/, so that the tests can run the plugins' tools. The copy leaves out the native code
// and the sources of the grammars, which the tools never load: they read each grammar's WebAssembly file.
const { packages, found } = runtimePackages();
const dependencies = Object.fromEntries(Object.keys(packages["skills/tools"].dependencies).sort().map((name) => [name, packages[found.get(`node_modules/${name}`)].version]));
const manifest = { name: "specsheriff", version: plugin, private: true, license: "Apache-2.0", dependencies };
const lock = {
  name: manifest.name, version: plugin, lockfileVersion: 3, requires: true,
  packages: {
    "": { name: manifest.name, version: plugin, license: manifest.license, dependencies },
    ...Object.fromEntries([...found.keys()].sort().map((key) => {
      const { dev, devOptional, ...entry } = packages[found.get(key)];
      return [key, entry];
    })),
  },
};
const UNUSED = new Set(["prebuilds", "src", "bindings", "build", "debug"]);
/** Copies the packages that the SpecSheriff tools need into node_modules/ in the folder `root`. */
function copyPackages(root) {
  rmSync(join(root, "node_modules"), { recursive: true, force: true });
  for (const [key, path] of found) {
    const from = join(repo, path);
    const grammar = /^tree-sitter-|^@tree-sitter-grammars\//.test(key.replace(/^.*node_modules\//, ""));
    cpSync(from, join(root, key), {
      recursive: true,
      filter: (source) => {
        const inside = relative(from, source).split(sep);
        return inside[0] !== "node_modules" && !(grammar && inside.some((part) => UNUSED.has(part)));
      },
    });
  }
}
for (const root of [claude, codex]) {
  writeFileSync(join(root, "package.json"), JSON.stringify(manifest, null, 2) + "\n");
  writeFileSync(join(root, "package-lock.json"), JSON.stringify(lock, null, 2) + "\n");
  copyPackages(root);
}

// The npm package `specsheriff` (s-vbj3whcmhceq69y): the built tools, and in node_modules/ every package that they need. Its package.json
// names those packages in bundleDependencies, so that npm puts them into the archive and downloads none of them.
const npm = join(pkg, "npm", "package");
layOut(npm);
copyPackages(npm);
const bundled = {};
for (const key of [...found.keys()].sort()) {
  const { version: installedVersion, hasInstallScript } = packages[found.get(key)];
  if (key.lastIndexOf("node_modules/") === 0) bundled[key.slice("node_modules/".length)] = installedVersion;
  if (!hasInstallScript) continue;
  // The install scripts of the grammars compile native code that the tools never load. npm runs such a script itself where it finds binding.gyp.
  const { scripts, ...entry } = json(join(npm, key, "package.json"));
  writeFileSync(join(npm, key, "package.json"), JSON.stringify({ ...entry, gypfile: false }, null, 2) + "\n");
  rmSync(join(npm, key, "binding.gyp"), { force: true });
}
const { description, license, type, engines } = json(join(pkg, "package.json"));
writeFileSync(join(npm, "package.json"), JSON.stringify({
  name: "specsheriff", version, description, license, type,
  homepage: "https://specsheriff.com",
  repository: { type: "git", url: "git+https://github.com/non4me/SpecSheriff.git" },
  bugs: { url: "https://github.com/non4me/SpecSheriff/issues" },
  bin: { specsheriff: "dist/npm.js", sheriff: "dist/npm.js" },
  engines, dependencies: bundled, bundleDependencies: Object.keys(bundled),
}, null, 2) + "\n");
cpSync(join(repo, "LICENSE"), join(npm, "LICENSE"));
// The README.md names the version of the npm package that holds it (s-ghnh4dgx5aw8ddp).
writeFileSync(join(npm, "README.md"), readFileSync(join(pkg, "npm", "README.md"), "utf8").replaceAll("<version>", version));

/**
 * What a skill of the plugin for Codex CLI holds in place of what the same skill of the plugin for Claude Code holds.
 * The text or pattern that each overlay replaces must occur exactly once in each skill that the overlay names. So a change to a skill
 * that leaves an overlay out of date stops the build rather than slipping through unnoticed.
 */
const SHERIFF = '`node "${CLAUDE_PLUGIN_ROOT}/tools/dist/cli.js"`';
const OVERLAYS = [
  {
    skills: ["spec", "spec-review", "spec-adopt", "spec-init", "spec-remove", "spec-settings", "spec-doctor"],
    from: SHERIFF,
    to: '`node "<plugin>/tools/dist/cli.js"`, `<plugin>` being the directory\nof this plugin, which holds this skill as `<plugin>/skills/<skill>/SKILL.md`',
  },
  {
    // Codex fills in no path, so the text above already tells the agent where the plugin's root is.
    skills: ["spec", "spec-review", "spec-adopt", "spec-init", "spec-remove", "spec-settings", "spec-doctor"],
    from: /\nIf the path in that command begins with `\$`[\s\S]*?is the plugin's root\.\n/,
    to: "",
  },
  { skills: ["spec-init"], from: "its git hooks, the plugin declared for every clone,", to: "its git hooks, the agent's hooks for Codex," },
  { skills: ["spec-init"], from: 'sh "${CLAUDE_PLUGIN_ROOT}/tools/check-node.sh"', to: 'sh "<plugin>/tools/check-node.sh"' },
  { skills: ["spec-init"], from: 'node "${CLAUDE_PLUGIN_ROOT}/hooks/packages.mjs" "${CLAUDE_PLUGIN_ROOT}"', to: 'node "<plugin>/hooks/packages.mjs" "<plugin>"' },
  {
    // The plugin for Codex CLI keeps no copy of the SpecSheriff tools and has no options.
    skills: ["spec-init"],
    from: /\nBefore step 1, run the command just above step 1[\s\S]*?--plugin-only[^\n]*\n```\n/,
    to: "",
  },
  { skills: ["spec-init"], from: "Run `sheriff init` at the root", to: "Run `sheriff init --agent codex` at the root" },
  { skills: ["spec-doctor"], from: "run `sheriff init` once.", to: "run `sheriff init --agent codex` once." },
  {
    skills: ["spec-init"],
    from: "For this plugin's\n   runner, `claude`, the settings are `specsheriff.review.claudeModel` (default `opus`),\n   `specsheriff.review.claudeFallbackModel` (default `sonnet`) and `specsheriff.review.claudeEffort`\n   (default `high`), and the flag that records that the user has been asked about these settings is\n   `specsheriff.review.claudeAsked`.",
    to: "For this plugin's\n   runner, `codex`, the settings are `specsheriff.review.codexModel` (default empty, the model Codex\n   chooses for the signed-in account) and `specsheriff.review.codexEffort` (default `high`), and the\n   flag that records that the user has been asked about these settings is\n   `specsheriff.review.codexAsked`.",
  },
  {
    skills: ["spec-init"],
    from: " A setting that the user set as an option of this plugin must be changed\n   in `/config`, since at the start of each session the plugin overwrites that setting in the git\n   configuration with the option's value.",
    to: "",
  },
  {
    // `sheriff request-approval` reads only Claude Code's transcripts, which contain no message typed in Codex CLI (s-kjb577kk334zqaa).
    skills: ["spec-review"],
    from: "`sheriff request-approval` finds such a message only in the transcripts that\n  Claude Code keeps. Use this option only for a decision that the owner made in a Claude Code session.",
    to: "`sheriff request-approval` cannot find a message that the owner typed in\n  Codex CLI. Never use this option for a decision that the owner made in a Codex CLI session.",
  },
  {
    skills: ["spec-review"],
    from: "Claude Code asks the user to confirm the shell command before it runs.",
    to: "The hook that runs before a shell command refuses such a command, and you ask the user to run it.",
  },
  { skills: ["spec-remove"], from: "its git hooks, the plugin declared for every clone", to: "its git hooks, the agent's hooks for Codex" },
  {
    skills: ["spec-remove"],
    from: "2. Also offer to remove the plugin from this machine. If the user agrees, run these commands at the root of\n   the repository:\n   - `claude plugin uninstall <id> --scope project`, which removes the plugin from this project's scope. Claude\n     Code installs it there when a session starts in this project if the plugin is installed in the user scope;\n   - `claude plugin uninstall <id>`, which removes the plugin from the user scope.\n\n   `<id>` is the id that `claude plugin list` shows for the plugin `specsheriff`. That id is\n   `specsheriff@specsheriff-marketplace`, unless the plugin was installed from another marketplace, such as\n   Anthropic's plugin directory. Any other project whose Claude Code settings declare the plugin keeps the plugin\n   installed in its own scope, and the git hooks of such a project keep running the SpecSheriff tools.",
    to: "2. Offer to remove the plugin from this machine as well, with `codex plugin remove specsheriff@<marketplace>`,\n   and run that command only if the user agrees. `<marketplace>` is the name of the marketplace from which the\n   plugin was installed. That name is the name of the folder that holds `specsheriff/` in `plugins/cache/` of Codex's\n   home, `$CODEX_HOME` or `~/.codex`. It is `specsheriff-marketplace`, unless the plugin was installed from another\n   marketplace, such as OpenAI's plugin directory. The plugin is installed for the user, not only for this project,\n   so uninstalling it also takes it away from every other project that uses SpecSheriff on this machine.",
  },
];

rmSync(join(codex, "skills"), { recursive: true, force: true });
for (const skill of readdirSync(join(claude, "skills"))) {
  let text = readFileSync(join(claude, "skills", skill, "SKILL.md"), "utf8");
  for (const overlay of OVERLAYS.filter((o) => o.skills.includes(skill))) {
    const found = text.split(overlay.from).length - 1;
    if (found !== 1) throw new Error(`skills/${skill}/SKILL.md holds ${found} times what the plugin for Codex CLI replaces: ${overlay.from}`);
    text = text.replace(overlay.from, () => overlay.to);
  }
  mkdirSync(join(codex, "skills", skill), { recursive: true });
  writeFileSync(join(codex, "skills", skill, "SKILL.md"), text);
}

// The scripts the agent's hooks for Codex call, and mcp.mjs, which starts the MCP server. Codex reads its hooks from the project, never
// from the plugin.
rmSync(join(codex, "hooks"), { recursive: true, force: true });
mkdirSync(join(codex, "hooks"));
for (const script of ["hook.mjs", "harness.mjs", "session-start.mjs", "without-node.sh", "packages.mjs", "mcp.mjs"]) cpSync(join(claude, "hooks", script), join(codex, "hooks", script));
// The entries that `sheriff init` writes into a project's .codex/hooks.json call the scripts below. Codex asks the user to trust a
// hook again whenever its entry changes, so the names of these scripts stay as they are.
for (const [script, kind] of Object.entries({ "session-start.sh": "session-start", "guard.sh": "before-edit", "before-command.sh": "before-command", "after-edit.sh": "after-edit" })) {
  writeFileSync(join(codex, "hooks", script), `#!/bin/sh
# Runs the agent's hook ${kind} with Node.js, or without it where Node.js cannot run the hook's script.
here=$(dirname "$0")
node "$here/hook.mjs" ${kind} || sh "$here/without-node.sh" ${kind}
`);
}

// The plugin's icon in OpenAI's plugin directory, which its manifest names: the SpecSheriff mark that README.md shows.
rmSync(join(codex, "assets"), { recursive: true, force: true });
mkdirSync(join(codex, "assets"));
cpSync(join(pkg, "../../.github/coin-dark.svg"), join(codex, "assets", "specsheriff.svg"));
