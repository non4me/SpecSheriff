// Copies into the package what it carries beside its code — the SpecSheriff guidelines and their
// schema, and the grammars it reads code with — and then lays the built tools out in the two plugins,
// with the packages they need at runtime, so that installing a plugin builds nothing. The plugin for
// Claude Code is the source of the skills and the agent hooks' scripts; the plugin for Codex CLI takes
// them from it, each skill with what Codex needs of its own.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants } from "node:zlib";
import { buildSync } from "esbuild";

const require = createRequire(import.meta.url);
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

// Each grammar is stored compressed with Brotli, because the official plugin directory run by Anthropic rejects a plugin that holds a file of 5 MiB or more.
// The SQL grammar is 12.75 MiB uncompressed and 0.49 MiB compressed.
const grammars = new URL("../grammars/", import.meta.url);
rmSync(grammars, { recursive: true, force: true });
mkdirSync(grammars, { recursive: true });
const compress = (from, name) =>
  writeFileSync(new URL(`${name}.br`, grammars), brotliCompressSync(readFileSync(from), { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } }));
for (const wasm of [
  "tree-sitter-typescript/tree-sitter-typescript.wasm",
  "tree-sitter-typescript/tree-sitter-tsx.wasm",
  "tree-sitter-javascript/tree-sitter-javascript.wasm",
  "tree-sitter-python/tree-sitter-python.wasm",
  "tree-sitter-json/tree-sitter-json.wasm",
]) {
  compress(require.resolve(wasm), basename(wasm));
}
// The grammars whose npm packages cannot be installed alongside the others are kept in the repository (vendor/grammars/README.md).
const vendored = new URL("../vendor/grammars/", import.meta.url);
for (const wasm of readdirSync(vendored).filter((n) => n.endsWith(".wasm"))) compress(new URL(wasm, vendored), wasm);

/** The directory a package is installed in, found as Node finds it, since a package's exports may hide its own files. */
function installedAt(name) {
  for (let at = fileURLToPath(new URL("..", import.meta.url)); ; at = dirname(at)) {
    if (existsSync(join(at, "node_modules", name, "package.json"))) return join(at, "node_modules", name);
    if (dirname(at) === at) throw new Error(`${name}: not installed; run npm install`);
  }
}

// The libraries the map's web page carries, so that it loads nothing from the network: each file starts with the
// licence notice of every library it holds. markmap-view's file holds two libraries no package installs, whose
// notices are kept beside this script; the build stops where the file holds another release of them.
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
const carried = {
  "d3.js": notices(["d3", "internmap", "delaunator", "robust-predicates"].map(installed)) + readFileSync(join(installedAt("d3"), "dist", "d3.min.js"), "utf8"),
  "markmap-view.js": notices([installed("markmap-view"), kept("@gera2ld/jsx-dom", "2.2.2"), kept("d3-flextree", "2.1.2")]) + view,
};
for (const [name, text] of Object.entries(carried)) {
  // A script ends at the first `</script` the page holds, whatever the script's own syntax.
  if (/<\/script/i.test(text)) throw new Error(`${name} holds </script and cannot be carried inside the map's web page`);
  writeFileSync(new URL(name, map), text);
}

const pkg = fileURLToPath(new URL("..", import.meta.url));
const claude = fileURLToPath(new URL("../../claude-code/", import.meta.url));
const codex = fileURLToPath(new URL("../../codex/", import.meta.url));
const json = (path) => JSON.parse(readFileSync(path, "utf8"));
const { version, engines } = json(join(pkg, "package.json"));
// The bundled tools run on the lowest version of Node.js that the engines field allows, so esbuild compiles for it.
const nodeTarget = `node${engines.node.replace(/^>=\s*/, "")}`;
const project = json(join(pkg, "../../package.json"));
const plugin = json(join(claude, ".claude-plugin/plugin.json")).version;
// The hooks read the tools' version from the first line of tools/release. The second line names the versions of the
// project and of each of its parts.
const built = `${version} built ${new Date().toISOString()}\nproject ${project.version}, guidelines ${project.guidelinesVersion}, tools ${version}, plugin ${plugin}\n`;

/** The modules that a plugin's hooks and skills run: each becomes a bundle of its own in the plugin's `tools/dist/`. */
const ENTRY_POINTS = ["cli.js", "glob.js", "viewer-session.js", "before-command.js", "own-tools.js", "push-mode.js", "place-ignored.js", "missing-extensions.js", "session-checks.js"];

/** The licences of the packages that a bundle includes: each such licence requires its text to be shipped with the bundle. */
function licences(metafile) {
  // Each input path in esbuild's metafile is relative to the build's working directory. In the path of a file inside a
  // package, the segment right after the last node_modules/ names the package's folder. For a scoped package, the
  // two segments after the last node_modules/ name the folder: the scope and the name.
  const dirs = new Set();
  for (const input of Object.keys(metafile.inputs)) {
    const dir = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(input.replaceAll("\\", "/"))?.[1];
    if (dir) dirs.add(resolve(dir));
  }
  return [...dirs]
    .map((dir) => ({ dir, pkg: json(join(dir, "package.json")) }))
    .sort((a, b) => a.pkg.name.localeCompare(b.pkg.name))
    .map(({ dir, pkg }) => {
      const file = readdirSync(dir).find((n) => /^licen[cs]e/i.test(n));
      if (!file) throw new Error(`${pkg.name}: no licence file to ship with the bundle`);
      return `${pkg.name} ${pkg.version}\n\n${readFileSync(join(dir, file), "utf8").trimEnd()}\n`;
    })
    .join("\n----------------------------------------\n\n");
}

/** Lays the built tools out in a plugin's `tools/`, naming beside the release the agent whose runner they take. */
function layOut(plugin, agent) {
  const tools = join(plugin, "tools");
  rmSync(tools, { recursive: true, force: true });
  for (const part of ["package.json", "check-node.sh", "grammars", "languages", "guidelines", "assets", "hooks", "map", "removed"]) if (existsSync(join(pkg, part))) cpSync(join(pkg, part), join(tools, part), { recursive: true });

  // The tools are bundled together with the packages they need at runtime. Without bundling, a plugin would contain
  // hundreds of files from those packages, and the official plugin directory run by Anthropic flags such a plugin for
  // review. Each bundle is written to the plugin's tools/dist/, where the compiled modules used to be. So every path
  // that the tools resolve relative to their own location is unchanged.
  const dist = join(tools, "dist");
  const { metafile } = buildSync({
    entryPoints: ENTRY_POINTS.map((name) => join(pkg, "dist", name)),
    outdir: dist,
    bundle: true,
    splitting: true,
    format: "esm",
    platform: "node",
    target: nodeTarget,
    metafile: true,
    logLevel: "warning",
    // A package written as CommonJS loads Node's built-in modules with `require`, which an ES module lacks.
    banner: { js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);' },
  });
  // web-tree-sitter loads web-tree-sitter.wasm from the directory of the script that contains its code.
  cpSync(join(installedAt("web-tree-sitter"), "web-tree-sitter.wasm"), join(dist, "web-tree-sitter.wasm"));
  writeFileSync(join(dist, "LICENSES.txt"), licences(metafile));

  // The release the session start and the git hooks compare, and the agent whose runner the tools take.
  writeFileSync(join(tools, "release"), built);
  writeFileSync(join(tools, "agent"), `${agent}\n`);
}
layOut(claude, "claude");
layOut(codex, "codex");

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
  { skills: ["spec-init"], from: "its git hooks, the plugin declared for every clone,", to: "its git hooks, the agent's hooks for Codex," },
  { skills: ["spec-init"], from: 'sh "${CLAUDE_PLUGIN_ROOT}/tools/check-node.sh"', to: 'sh "<plugin>/tools/check-node.sh"' },
  {
    // The plugin for Codex CLI keeps no copy of the SpecSheriff tools and has no options.
    skills: ["spec-init"],
    from: /\nBefore step 1, run the following command with the Bash tool[\s\S]*?--plugin-only\n```\n/,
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

// The scripts the agent's hooks for Codex call; Codex reads its hooks from the project, never from the plugin.
rmSync(join(codex, "hooks"), { recursive: true, force: true });
mkdirSync(join(codex, "hooks"));
for (const script of ["session-start.sh", "guard.sh", "before-command.sh", "after-edit.sh", "changed.mjs", "settings.mjs"]) cpSync(join(claude, "hooks", script), join(codex, "hooks", script));

// The plugin's icon in OpenAI's plugin directory, which its manifest names: the SpecSheriff mark that README.md shows.
rmSync(join(codex, "assets"), { recursive: true, force: true });
mkdirSync(join(codex, "assets"));
cpSync(join(pkg, "../../.github/coin-dark.svg"), join(codex, "assets", "specsheriff.svg"));
