// The packages whose code is already part of the files of d3 and of markmap-view that the map's web page includes.
import { readFileSync } from "node:fs";

const MODULES = new URL("../../../node_modules/", import.meta.url);

/** The names of the packages whose code d3's file contains: those that d3 needs, directly or through another package. The function omits the packages that only the command-line programs of d3-dsv use. */
export function packagesInD3(): string[] {
  const names = new Set<string>();
  const add = (name: string) => {
    const { dependencies = {} } = JSON.parse(readFileSync(new URL(`${name}/package.json`, MODULES), "utf8")) as { dependencies?: Record<string, string> };
    for (const needed of Object.keys(dependencies)) {
      if (["commander", "iconv-lite", "rw"].includes(needed) || names.has(needed)) continue;
      names.add(needed);
      add(needed);
    }
  };
  add("d3");
  return [...names];
}

/** Some of the releases whose code d3's file contains. d3 7.9.0 was built from them, and the releases of these packages that are installed in this repository are newer. */
export const RELEASES_IN_D3 = ["d3-array 3.2.4", "d3-geo 3.1.1", "d3-hierarchy 3.1.2", "delaunator 5.0.1", "robust-predicates 3.0.2"];

/** The releases whose code markmap-view's file contains, each with a piece of that release's code. d3-flextree needs an older release of d3-hierarchy than d3 does. */
export const RELEASES_IN_MARKMAP_VIEW: [release: string, code: RegExp][] = [
  ["markmap-common 0.18.9", /class Hook \{/],
  ["@gera2ld/jsx-dom 2.2.2", /@gera2ld\/jsx-dom v2\.2\.2/],
  ["d3-flextree 2.1.2", /const version\$?\d* = "2\.1\.2"/],
  ["d3-hierarchy 1.1.9", /function node_eachBefore\(/],
];

/** The text of markmap-view's file. */
export const markmapView = () => readFileSync(new URL("markmap-view/dist/browser/index.js", MODULES), "utf8");
