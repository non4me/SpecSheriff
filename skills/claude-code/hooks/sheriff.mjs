// Runs `sheriff` from the SpecSheriff tools installed in the plugin's root, with the arguments that this script is given: `node sheriff.mjs
// <arguments>` (s-zh2vcr3xjumppg5, s-2pdy9gw2jrjvfb4). The plugin's skills and the scripts of the agent's hooks run this script. npm installs
// the SpecSheriff tools from the npm package `specsheriff`, which the package.json at the plugin's root names (s-9acdarufnkp3wkk).
import { fileURLToPath } from "node:url";

// The program is named by its path. Given the package's name, Node.js would also look in node_modules/ of every folder above the plugin's root,
// where it could find another version of the SpecSheriff tools.
const program = new URL("../node_modules/specsheriff/dist/cli.js", import.meta.url);
// Some commands of `sheriff` run other commands of it, each in a process of its own, with the script that the first process was started with.
process.argv[1] = fileURLToPath(program);
await import(program.href);
