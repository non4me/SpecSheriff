// The script that the pre-push hook runs to find the commits that change the system's code and mark no step of the task file as done among those
// that a push sends (s-ytrb9nt89v5794k). Its arguments are the commits that the refs created or updated by the push point to. It writes the
// refusal or the warning to its standard error. It exits with status 3 if the push is refused, and with status 0 otherwise. Any other status
// means that the script failed.
import { configAt } from "./config.ts";
import { unmarkedCommits } from "./past-commits.ts";

const root = process.cwd();
const sent = process.argv.slice(2).map((commit) => ({ range: [commit, "--not", "--remotes"], entries: configAt(root, commit)?.strict.length ?? 0 }));
const findings = await unmarkedCommits(root, "push", sent);
for (const f of findings) process.stderr.write(`${f.where}: ${f.reported ? "reported: " : ""}${f.message}\n`);
process.exitCode = findings.some((f) => !f.reported) ? 3 : 0;
