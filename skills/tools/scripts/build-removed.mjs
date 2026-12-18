// Writes, beside dist/, what the SpecSheriff tools keep for each extension removed from the SpecSheriff guidelines
// (s-se34aku98z34rcw). The removal manifest removed/<name>.json is decompressed from removed-src/<name>.json.br. The
// extension's generator removed/<name>.mjs is bundled from removed-src/<name>.ts into one file that Node runs without any other file.
//
// The source of a removal manifest is kept compressed with Brotli, because `sheriff citations` skips binary files. The manifest
// contains the sids of the removed extension's nodes. These sids no longer name nodes of the specification.
//
// Given a folder as its argument, the script writes there instead of into removed/.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliDecompressSync } from "node:zlib";
import { buildSync } from "esbuild";

const sources = fileURLToPath(new URL("../removed-src/", import.meta.url));
// A generator runs on the lowest version of Node.js that the engines field of the tools' package.json allows.
const nodeTarget = `node${JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).engines.node.replace(/^>=\s*/, "")}`;
const into = process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL("../removed/", import.meta.url));
// removed/ contains only what this script writes, so nothing is left there of a manifest whose source has been deleted.
if (!process.argv[2]) rmSync(into, { recursive: true, force: true });
mkdirSync(into, { recursive: true });

// When the SpecSheriff tools keep no removal manifest, removed-src/ does not exist, since git does not track empty folders.
const names = existsSync(sources) ? readdirSync(sources).filter((n) => n.endsWith(".json.br")).map((n) => n.slice(0, -".json.br".length)) : [];
for (const name of names) {
  const manifest = brotliDecompressSync(readFileSync(join(sources, `${name}.json.br`))).toString("utf8");
  JSON.parse(manifest);
  writeFileSync(join(into, `${name}.json`), manifest);
  const generator = join(sources, `${name}.ts`);
  if (!existsSync(generator)) continue;
  buildSync({
    entryPoints: [generator],
    outfile: join(into, `${name}.mjs`),
    bundle: true,
    format: "esm",
    platform: "node",
    target: nodeTarget,
    logLevel: "warning",
  });
}
