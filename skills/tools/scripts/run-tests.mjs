// Runs the test files that match a glob pattern, as `npm run test:unit` and `npm run test:e2e` do:
//   node scripts/run-tests.mjs <pattern>
// The tests make thousands of temporary folders and delete almost none of them. So the whole run is given one temporary
// folder of its own, which is deleted once every test has passed. If a test fails, the folder is kept for inspection.
import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";

/** The maximum number of test files that run at a time. Each file also starts git and other programs, so a higher number would overload the processor. */
const MOST = 12;

const temp = mkdtempSync(join(tmpdir(), "t-"));
const env = { ...process.env, TEMP: temp, TMP: temp, TMPDIR: temp.replaceAll("\\", "/") };
const files = Math.max(1, Math.min(MOST, availableParallelism() - 1));
const run = spawnSync(process.execPath, ["--test", `--test-concurrency=${files}`, process.argv[2]], { env, stdio: "inherit" });
if (run.status === 0) {
  await rm(temp, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }).catch((error) => console.error(`${temp} could not be deleted: ${error.message}`));
} else {
  console.error(`The temporary folders of the tests are kept in ${temp}`);
}
process.exitCode = run.status ?? 1;
