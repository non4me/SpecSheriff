// The agent's hook that runs when a session starts runs this script with the root of the repository and an agent: `antigravity`, `opencode` or `pi` in
// the harness of that name, and otherwise the agent that the plugin's file `agent` names. The script runs the checks of the repository's setup for that agent,
// and has the agent tell the user about each check that fails (s-y8rg2exffxayph4, s-477gtdrkw34dzxw).
import { isAgent } from "./agents.ts";
import { setupChecks } from "./setup-checks.ts";

const [root = process.cwd(), agent = "claude"] = process.argv.slice(2);
try {
  const faults = setupChecks(root, isAgent(agent) ? agent : "claude").flatMap((check) => check.faults);
  if (faults.length) {
    process.stdout.write(`SpecSheriff: the checks of this repository's setup found the faults below. Tell the user about each of them.\n${faults.map((f) => `- ${f}\n`).join("")}`);
  }
} catch (error) {
  process.stdout.write(`SpecSheriff: the checks of this repository's setup could not be made: ${(error as Error).message}\n`);
}
