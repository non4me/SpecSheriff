import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);
import {
  setupChecks
} from "./chunk-LBBM3TWA.js";
import "./chunk-ECNMQE6Y.js";
import "./chunk-V5EVL5CV.js";
import "./chunk-PUV4PTW5.js";
import "./chunk-3E2WAFZD.js";
import "./chunk-GUQWNYGV.js";
import "./chunk-UTF2GJGU.js";
import "./chunk-DW76U43K.js";

// dist/session-checks.js
var [root = process.cwd(), agent = "claude"] = process.argv.slice(2);
try {
  const faults = setupChecks(root, agent.trim() === "codex" ? "codex" : "claude").flatMap((check) => check.faults);
  if (faults.length) {
    process.stdout.write(`SpecSheriff: the checks of this repository's setup found the faults below. Tell the user about each of them.
${faults.map((f) => `- ${f}
`).join("")}`);
  }
} catch (error) {
  process.stdout.write(`SpecSheriff: the checks of this repository's setup could not be made: ${error.message}
`);
}
