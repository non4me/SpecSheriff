import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);
import {
  approvedWordings
} from "./chunk-ECNMQE6Y.js";
import "./chunk-V5EVL5CV.js";
import {
  rewritingTools
} from "./chunk-3E2WAFZD.js";
import {
  loadSpecification
} from "./chunk-GUQWNYGV.js";
import "./chunk-UTF2GJGU.js";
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
