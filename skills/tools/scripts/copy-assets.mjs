// Copies into the package what it carries beside its code — the SpecSheriff guidelines and their
// schema — and then lays the built tools out in the npm package `specsheriff`, with the files that they need from other packages, and packs that package
// into a tarball. Each of the two plugins gets a package.json and a package-lock.json at its root that name the npm package and the checksum of its
// tarball, and the wording of the guidelines. The plugin for
// Claude Code is the source of the skills and the agent hooks' scripts; the plugin for Codex CLI takes
// them from it, each skill with what Codex needs of its own.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { NOT_WORDING } from "../dist/spec-files.js";
import { CODEX, NPM_PACKAGE, OPENCODE_PI, writeSkills } from "./skills.mjs";
import { embeddedIn, IMPORTS, vendor } from "./vendor.mjs";

/**
 * The tarball of the npm package from an earlier release, where the environment variable SPECSHERIFF_TARBALL names it. `npm run release` names it for a
 * release that leaves the tools' version unchanged. The npm registry has that tarball and accepts no other for the same version, so the build then
 * takes the npm package from the tarball instead of making it anew.
 */
const earlier = process.env.SPECSHERIFF_TARBALL;
const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
if (earlier && basename(earlier) !== `specsheriff-${version}.tgz`) throw new Error(`${earlier} is not the tarball of version ${version} of the npm package specsheriff`);

const guidelines = new URL("../guidelines/", import.meta.url);
mkdirSync(guidelines, { recursive: true });
// Of the `meta` of each node of these files of the specification, including a node in a cell of a TableRule, only `readBefore` is copied (s-ja2ktbsdvk7svbx).
function forProjects(value) {
  if (Array.isArray(value)) value.forEach(forProjects);
  else if (value && typeof value === "object") {
    if (typeof value.sid === "string" && value.meta) {
      const { readBefore } = value.meta;
      if (readBefore) value.meta = { readBefore };
      else delete value.meta;
    }
    Object.values(value).forEach(forProjects);
  }
  return value;
}
const copyNodes = (from, to) => writeFileSync(to, JSON.stringify(forProjects(JSON.parse(readFileSync(from, "utf8"))), null, 2) + "\n");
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
// an npm package that the SpecSheriff tools need, and the tools read that file when they write the
// page. The build writes the licence notice of every library that each file contains, and the tools put the notice before the
// file. The npm package `specsheriff` holds a copy of each of these files in vendor/, taken from the same installed packages as the notices.
const map = new URL("../map/", import.meta.url);
rmSync(map, { recursive: true, force: true });
mkdirSync(map, { recursive: true });
/** The licence notices of the package `name` and of each package whose code is part of its file. */
const notices = (name) => {
  const { version } = JSON.parse(readFileSync(join(installedAt(name), "package.json"), "utf8"));
  const licences = { [`${name} ${version}`]: readFileSync(join(installedAt(name), "LICENSE"), "utf8"), ...embeddedIn(name, version) };
  return `/*!\n${Object.entries(licences).map(([release, licence]) => [` * ${release}`, " *", ...licence.trimEnd().split(/\r?\n/).map((line) => ` * ${line}`.trimEnd())].join("\n")).join("\n *\n")}\n */\n`;
};
for (const [notice, name, path] of [["d3-notice.txt", "d3", "dist/d3.min.js"], ["markmap-view-notice.txt", "markmap-view", "dist/browser/index.js"]]) {
  const text = notices(name);
  const file = readFileSync(join(installedAt(name), path), "utf8");
  // A script ends at the first `</script` the page holds, whatever the script's own syntax.
  if (/<\/script/i.test(text + file)) throw new Error(`the library whose notice is ${notice} contains </script and cannot be included in the map's web page`);
  writeFileSync(new URL(notice, map), text);
}

const pkg = fileURLToPath(new URL("..", import.meta.url));
const repo = join(pkg, "../..");
const claude = fileURLToPath(new URL("../../claude-code/", import.meta.url));
const codex = fileURLToPath(new URL("../../codex/", import.meta.url));
const json = (path) => JSON.parse(readFileSync(path, "utf8"));
const plugin = json(join(claude, ".claude-plugin/plugin.json")).version;
const writeJson = (path, data) => writeFileSync(path, JSON.stringify(data, null, 2) + "\n");

const npm = join(pkg, "npm", "package");
const tarballs = join(pkg, "npm", "tarball");
const tarball = `specsheriff-${version}.tgz`;
const { description, license, type, engines } = json(join(pkg, "package.json"));
for (const folder of [npm, tarballs]) rmSync(folder, { recursive: true, force: true });
mkdirSync(tarballs);
/** Runs `command` in skills/tools/npm/tarball/, through a shell, because on Windows npm is a .cmd script, which can be run only through one. */
function run(command) {
  const { status, stdout, stderr } = spawnSync(command, { cwd: tarballs, shell: true, encoding: "utf8", windowsHide: true });
  if (status !== 0) throw new Error(`\`${command}\` failed:\n${stdout}${stderr}`);
}

/**
 * Lays out the npm package `specsheriff` (s-vbj3whcmhceq69y) in skills/tools/npm/package/ and packs its tarball. The package contains the built
 * tools. It also contains, in skills/, the skills that the MCP server gives an agent, in plugin/, the plugin for OpenCode and Pi, and, in vendor/, the
 * files that the tools need from other packages.
 * Its package.json names no other package, and its field `imports` maps the imports of the tools to files in vendor/.
 */
function makePackage() {
  for (const part of ["dist", "languages", "guidelines", "assets", "hooks", "map", "removed"]) if (existsSync(join(pkg, part))) cpSync(join(pkg, part), join(npm, part), { recursive: true });
  // The hooks read the tools' version from the first line of the file `release`. The second line also names the version of the guidelines.
  writeFileSync(join(npm, "release"), `${version} built ${new Date().toISOString()}\nguidelines ${json(join(repo, "package.json")).guidelinesVersion}, tools ${version}\n`);
  writeSkills(join(npm, "skills"), NPM_PACKAGE, "the npm package");
  makePlugin(join(npm, "plugin"));
  vendor(join(npm, "vendor"), json(join(repo, "package-lock.json")).packages);
  writeJson(join(npm, "package.json"), {
    name: "specsheriff", version, description, license, type,
    homepage: "https://specsheriff.com",
    repository: { type: "git", url: "git+https://github.com/non4me/SpecSheriff.git" },
    bugs: { url: "https://github.com/non4me/SpecSheriff/issues" },
    bin: { specsheriff: "dist/npm.js", sheriff: "dist/npm.js" },
    engines, imports: IMPORTS,
  });
  cpSync(join(repo, "LICENSE"), join(npm, "LICENSE"));
  // The README.md names the version of the npm package that holds it (s-ghnh4dgx5aw8ddp).
  writeFileSync(join(npm, "README.md"), readFileSync(join(pkg, "npm", "README.md"), "utf8").replaceAll("<version>", version));
  run(`npm pack "${npm}" --ignore-scripts`);
}

/** Writes the plugin for OpenCode and Pi (s-54zv8kp3kapmcwy) to the folder `into`. The code that the harnesses load is in the package's dist/. */
function makePlugin(into) {
  for (const script of ["hook.mjs", "harness.mjs", "session-start.mjs"]) cpSync(join(claude, "hooks", script), join(into, "hooks", script));
  for (const name of ["opencode", "opencode-terminal", "pi"]) writeFileSync(join(into, `${name}.js`), `export { default } from "../dist/opencode-pi/${name}.js";\n`);
  writeSkills(join(into, "skills"), OPENCODE_PI, "the plugin for OpenCode and Pi");
}

/** Takes the npm package from the tarball of an earlier release: copies the tarball to skills/tools/npm/tarball/ and unpacks it into skills/tools/npm/package/. */
function takePackage() {
  cpSync(earlier, join(tarballs, tarball));
  // The name is relative, because the tar of Git for Windows takes the part of a path before a colon for the name of a machine.
  run(`tar -xzf ${tarball}`);
  renameSync(join(tarballs, "package"), npm);
}

if (earlier) takePackage();
else makePackage();
/** The checksum of the tarball, as a package-lock.json states it. */
const integrity = `sha512-${createHash("sha512").update(readFileSync(join(tarballs, tarball))).digest("base64")}`;

/** A copy of `value`, part of a file of the specification, in which each node keeps only its sid, its wording without the kind, and the nodes under it. */
function wording(value) {
  if (Array.isArray(value)) return value.map(wording);
  if (!value || typeof value !== "object") return value;
  const kept = (key) => typeof value.sid !== "string" || key === "sid" || key === "children" || (key !== "kind" && !NOT_WORDING.has(key));
  return Object.fromEntries(Object.entries(value).filter(([key]) => kept(key)).map(([key, part]) => [key, wording(part)]));
}

/** The maximum size of a file in `guidelines/` of a plugin, in bytes. Anthropic's plugin directory has a person review a plugin with a file of 256 KiB or more. */
const LARGEST = 256 * 1024 - 1;

/**
 * Writes `guidelines/` at the root of the plugin in the folder `root`: the wording of each node of the guidelines in the npm package (s-fx3fej4vcdsuyxu).
 * A file that would be larger than LARGEST is divided into several, each of which holds some of the nodes directly under the top node.
 */
function writeWording(root) {
  const into = join(root, "guidelines");
  rmSync(into, { recursive: true, force: true });
  mkdirSync(into);
  const from = join(npm, "guidelines");
  for (const path of ["spec.json", "tools.json", ...readdirSync(join(from, "extensions")).map((name) => `extensions/${name}`)]) {
    const [{ children = [], ...top }, ...others] = wording(json(join(from, path)).nodes);
    if (others.length) throw new Error(`${path} has more than one top node`);
    const parts = [{ ...top, children: [] }];
    const size = (part) => Buffer.byteLength(JSON.stringify(part, null, 2)) + 1;
    for (const child of children) {
      if (size({ ...parts.at(-1), children: [...parts.at(-1).children, child] }) > LARGEST) parts.push({ children: [] });
      parts.at(-1).children.push(child);
    }
    parts.forEach((part, i) => {
      if (size(part) > LARGEST) throw new Error(`${path}: a node directly under the top node is too large for a file of ${LARGEST} bytes`);
      writeJson(join(into, path.replace("extensions/", "").replace(".json", parts.length > 1 ? `-${i + 1}.json` : ".json")), part);
    });
  }
}

// What each plugin holds to install the SpecSheriff tools: a package.json and a package-lock.json that name the npm package `specsheriff` at an
// exact version, with the checksum of its tarball (s-9acdarufnkp3wkk). The SpecSheriff tools recognize the plugin by the name in its package.json.
// In this repository, the build also puts into the plugin's root what an installation leaves there, so that the tests can run the plugin.
const dependencies = { specsheriff: version };
for (const [root, agent] of [[claude, "claude"], [codex, "codex"]]) {
  const manifest = { name: "specsheriff-plugin", version: plugin, private: true, license: "Apache-2.0", engines, dependencies };
  writeJson(join(root, "package.json"), manifest);
  writeJson(join(root, "package-lock.json"), {
    name: manifest.name, version: plugin, lockfileVersion: 3, requires: true,
    packages: {
      "": { name: manifest.name, version: plugin, license: manifest.license, dependencies, engines },
      "node_modules/specsheriff": { version, resolved: `https://registry.npmjs.org/specsheriff/-/specsheriff-${version}.tgz`, integrity, license },
    },
  });
  writeFileSync(join(root, "agent"), `${agent}\n`);
  writeWording(root);
  for (const installed of ["node_modules", "tools"]) rmSync(join(root, installed), { recursive: true, force: true });
  cpSync(npm, join(root, "node_modules", "specsheriff"), { recursive: true });
  if (agent !== "codex") continue;
  // The copy for the git hooks, which the plugin for Codex CLI makes when it installs the SpecSheriff tools (s-4mej6ccn7xu3d3p).
  cpSync(npm, join(root, "tools"), { recursive: true });
  cpSync(join(root, "agent"), join(root, "tools", "agent"));
}

writeSkills(join(codex, "skills"), CODEX, "the plugin for Codex CLI");

// The scripts that the agent's hooks for Codex call and those that the skills run. Codex reads its hooks from the project, never from the plugin.
rmSync(join(codex, "hooks"), { recursive: true, force: true });
mkdirSync(join(codex, "hooks"));
for (const script of ["hook.mjs", "harness.mjs", "session-start.mjs", "without-node.sh", "check-node.sh", "packages.mjs", "sheriff.mjs"]) cpSync(join(claude, "hooks", script), join(codex, "hooks", script));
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
