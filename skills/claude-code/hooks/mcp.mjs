// Starts the MCP server of the SpecSheriff tools in the plugin, `sheriff mcp` (s-xhu2jh3a22gv8xs). The harness runs this script, as the
// file .mcp.json at the plugin's root declares (s-dpzk6pfa3mjt5xa). In Codex, the declaration contains a program that finds this script and
// imports it (s-bhmr2v2hhc2tfhr).
//
// The script installs nothing and waits for nothing. Where the server cannot run, the script says why on its standard error and exits
// with 1. A harness such as Copilot CLI runs the hook that installs the packages only after the server has started or failed.
import { pathToFileURL } from "node:url";
import { missing, needed, newer, plugin } from "./harness.mjs";

/** Why the server cannot run, or "" where it can. */
function obstacle() {
  const [lowest, version] = [needed(`${plugin}/tools`), process.versions.node];
  if (newer(lowest, version)) return `the SpecSheriff tools need Node.js ${lowest} or later, and this is Node.js ${version}.`;
  const lacking = missing(plugin).map(([path, entry]) => `${path.replace(/^.*node_modules\//, "")} ${entry.version}`);
  if (!lacking.length) return "";
  return `the plugin's folder ${plugin} lacks packages that the SpecSheriff tools need: ${lacking.join(", ")}. The hook that runs when a session starts or the skill spec-init installs them. The MCP server will start in the first session that begins once they are installed.`;
}

const why = obstacle();
if (why) {
  console.error(`The MCP server of SpecSheriff cannot start: ${why}`);
  process.exit(1);
}
// Some harnesses start the server in the plugin's folder, which is not the folder of the user's project (s-kfppcmny6fppx6d).
process.env.SPECSHERIFF_PLUGIN_ROOT = plugin;
const cli = `${plugin}/tools/dist/cli.js`;
process.argv = [process.execPath, cli, "mcp"];
// The server starts each `sheriff` with the options of this process. In Codex those are `-e` and the program in the declaration, which
// `sheriff` must not get.
process.execArgv = [];
await import(pathToFileURL(cli).href);
