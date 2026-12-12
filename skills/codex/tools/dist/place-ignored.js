import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);
import {
  placeIgnored
} from "./chunk-PUV4PTW5.js";
import "./chunk-DW76U43K.js";

// dist/place-ignored.js
var [root, dir] = process.argv.slice(2);
if (root && dir)
  placeIgnored(root, dir);
