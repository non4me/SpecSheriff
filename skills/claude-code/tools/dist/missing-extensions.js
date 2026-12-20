import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);
import {
  missingExtensions
} from "./chunk-3E2WAFZD.js";
import "./chunk-GUQWNYGV.js";
import "./chunk-UTF2GJGU.js";
import "./chunk-DW76U43K.js";

// dist/missing-extensions.js
try {
  for (const m of missingExtensions(process.argv[2] ?? process.cwd()))
    process.stdout.write(`SpecSheriff: ${m.message}
`);
} catch {
}
