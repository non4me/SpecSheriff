// What the session-start hook reads from a JSON file. It prints nothing where the file or the value is missing or cannot be read.
// - `settings.mjs option <file> <marketplace> <key>` prints the value of the plugin's option <key> that Claude Code's settings
//   file <file> holds under the plugin's id (s-zbetn7hsz4cp2xn). The id that names the marketplace exactly is taken first, and
//   otherwise an id whose marketplace reads the same once each character other than a letter, a digit, _ or - is replaced by -.
// - `settings.mjs runner <file>` prints the runner that review.runner names in the project's sheriff.config.json <file>.
import { readFileSync } from "node:fs";

const [command, file, market, key] = process.argv.slice(2);
try {
  const data = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  if (command === "option") {
    const configs = data.pluginConfigs ?? {};
    const ids = Object.keys(configs).filter((id) => id.startsWith("specsheriff@"));
    const id = ids.find((id) => id === `specsheriff@${market}`) ?? ids.find((id) => id.slice(12).replace(/[^A-Za-z0-9_-]/g, "-") === market);
    const value = configs[id]?.options?.[key];
    if (typeof value === "string") process.stdout.write(value);
  } else if (command === "runner") {
    process.stdout.write(String(data.review?.runner ?? ""));
  }
} catch {}
