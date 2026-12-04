import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);
import {
  approvedWordings,
  loadSpecification,
  rewritingTools
} from "./chunk-C3QDRRXJ.js";
import "./chunk-DW76U43K.js";

// dist/own-tools.js
var root = process.cwd();
var hook = process.argv[2] ?? "";
try {
  const spec = loadSpecification(root);
  for (const path of rewritingTools(spec, approvedWordings(root, spec), hook))
    process.stdout.write(`${path}
`);
} catch {
}
