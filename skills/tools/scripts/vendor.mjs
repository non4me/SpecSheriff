// Writes vendor/ of the npm package `specsheriff` (s-vbj3whcmhceq69y): the files that the SpecSheriff tools need from other packages when
// they run, and LICENSES.txt with the licence of each package whose code those files contain. A package that the tools import is bundled
// into one file together with the packages that it needs in turn. The other files are copied.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";

const tools = fileURLToPath(new URL("..", import.meta.url));
const repo = join(tools, "../..");
const json = (path) => JSON.parse(readFileSync(path, "utf8"));

/**
 * The packages that the tools import, each bundled into the file in vendor/ that the field `imports` of the npm package's package.json names.
 * The default entry point of minimatch is minified and does not name the packages whose code it contains, so the bundle is made from `minimatch/raw`.
 */
const BUNDLES = {
  "ajv.js": 'export { Ajv2020 } from "ajv/dist/2020.js";',
  "minimatch.js": 'export { minimatch } from "minimatch/raw";',
  "mcp.js": 'export { fromJsonSchema, McpServer } from "@modelcontextprotocol/server"; export { serveStdio } from "@modelcontextprotocol/server/stdio"; export { memorySkillFiles, SkillsExtension } from "@modelcontextprotocol/server/ext/skills";',
};

/** The files that the tools read from other packages, copied to vendor/<package>/. */
const FILES = {
  "web-tree-sitter": ["web-tree-sitter.js", "web-tree-sitter.wasm"],
  "tree-sitter-typescript": ["tree-sitter-typescript.wasm", "tree-sitter-tsx.wasm"],
  "tree-sitter-javascript": ["tree-sitter-javascript.wasm"],
  "tree-sitter-python": ["tree-sitter-python.wasm"],
  "tree-sitter-json": ["tree-sitter-json.wasm"],
  "@tree-sitter-grammars/tree-sitter-yaml": ["tree-sitter-yaml.wasm"],
  "tree-sitter-css": ["tree-sitter-css.wasm"],
  "tree-sitter-bash": ["tree-sitter-bash.wasm"],
  "tree-sitter-powershell": ["tree-sitter-powershell.wasm"],
  d3: ["dist/d3.min.js"],
  "markmap-view": ["dist/browser/index.js"],
};

/** The field `imports` of the npm package's package.json, which maps each import of the tools to a file in vendor/. */
export const IMPORTS = {
  "#ajv": "./vendor/ajv.js",
  "#minimatch": "./vendor/minimatch.js",
  "#mcp": "./vendor/mcp.js",
  "#mcp/stdio": "./vendor/mcp.js",
  "#mcp/skills": "./vendor/mcp.js",
  "#web-tree-sitter": "./vendor/web-tree-sitter/web-tree-sitter.js",
};

/**
 * The licence of each package whose code is part of the d3 file or of the markmap-view file, keyed by the package's name and version. The versions are those from which
 * the authors of d3 and of markmap-view built each file. The versions come from yarn.lock in the repository of d3 and from pnpm-lock.yaml in the repository of markmap.
 * The packages installed in this repository can be newer.
 */
export function embeddedIn(name, version) {
  const file = new URL(`bundled-licences/${name}-${version}.json`, import.meta.url);
  if (!existsSync(file)) throw new Error(`${name} ${version}: record in ${fileURLToPath(file)} the licence of each package whose code its file contains`);
  return json(file);
}

/** Writes the folder `into`. `packages` is the field `packages` of this repository's package-lock.json. */
export function vendor(into, packages) {
  rmSync(into, { recursive: true, force: true });
  mkdirSync(into, { recursive: true });
  /** The licence of each package whose code vendor/ contains, keyed by the package's name and version. */
  const licences = new Map();
  /** The folder of an installed package, whose version must be the one that package-lock.json names. Records the package's licence. */
  const use = (name) => {
    const dir = join(repo, "node_modules", name);
    const { version } = json(join(dir, "package.json"));
    const locked = packages[`node_modules/${name}`]?.version;
    if (version !== locked) throw new Error(`${name} is installed at version ${version}, but package-lock.json names ${locked}: run npm install`);
    const file = readdirSync(dir).find((entry) => /^licen[cs]e(\.\w+)?$/i.test(entry));
    if (!file) throw new Error(`${name} ${version} has no licence file`);
    licences.set(`${name} ${version}`, readFileSync(join(dir, file), "utf8"));
    return dir;
  };
  /** Records the licence of a package whose code is part of another package's file. Where the package is not installed at that version, its licence is kept beside this script. */
  const embedded = (name, version) => {
    if (packages[`node_modules/${name}`]?.version === version) return void use(name);
    licences.set(`${name} ${version}`, readFileSync(new URL(`bundled-licences/${name.replace("/", "-")}-${version}`, import.meta.url), "utf8"));
  };

  for (const [name, contents] of Object.entries(BUNDLES)) {
    const { metafile } = buildSync({
      stdin: { contents, resolveDir: tools, loader: "js" },
      outfile: join(into, name),
      absWorkingDir: repo,
      bundle: true,
      format: "esm",
      platform: "node",
      target: `node${json(join(tools, "package.json")).engines.node.replace(/^>=\s*/, "")}`,
      metafile: true,
      logLevel: "warning",
    });
    const [{ inputs, imports }] = Object.values(metafile.outputs);
    // In a file that Node.js loads as an ES module, a call to require() fails when it runs.
    const required = imports.find(({ kind }) => kind === "require-call");
    if (required) throw new Error(`vendor/${name} calls require("${required.path}")`);
    for (const path of Object.keys(inputs).filter((input) => input !== "<stdin>" && inputs[input].bytesInOutput)) {
      const [, installed] = /^node_modules\/((?:@[^/]+\/)?[^/]+)\/(?!.*node_modules\/)/.exec(path) ?? [];
      if (!installed) throw new Error(`vendor/${name} contains ${path}, which is not a file of a package in this repository's node_modules/`);
      use(installed);
      // The files of the MCP SDK name each package whose code they contain, in comments such as `#region .../.pnpm/ajv@8.18.0/node_modules/ajv/...`.
      for (const [, scope = "", inner, version] of readFileSync(join(repo, path), "utf8").matchAll(/#region \S*\/\.pnpm\/(@[^/+]+\+)?([^/@]+)@([^/_]+)\S*\/node_modules\//g)) {
        embedded(scope.replace("+", "/") + inner, version);
      }
    }
  }
  for (const [name, files] of Object.entries(FILES)) for (const file of files) cpSync(join(use(name), file), join(into, name, file));
  for (const name of ["d3", "markmap-view"]) {
    for (const [release, licence] of Object.entries(embeddedIn(name, packages[`node_modules/${name}`].version))) licences.set(release, licence);
  }

  const sections = [...licences].sort(([a], [b]) => (a < b ? -1 : 1)).map(([title, text]) => `${"=".repeat(80)}\n${title}\n\n${text.replaceAll("\r\n", "\n").trim()}\n`);
  writeFileSync(join(into, "LICENSES.txt"), `The files in this folder contain code of the packages listed below. The licence of each package follows its name and version.\n\n${sections.join("\n")}`);
}
