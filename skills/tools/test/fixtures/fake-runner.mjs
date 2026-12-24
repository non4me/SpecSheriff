// Stands in for the CLI of either runner, `claude` or `codex`, when a test runs `sheriff request-approval` or `sheriff review`. The function
// `fakeRunners` of test/fake-runners.ts copies this file into a folder of its own. There, this program records in run.json what
// it was given. For each node to judge, it answers that the node falls under the case only if falls.json lists the node's sid.
import { readFileSync, writeFileSync } from "node:fs";

const here = (name) => new URL(name, import.meta.url);
const args = process.argv.slice(2);
const after = (option) => args[args.indexOf(option) + 1];
const codex = args.includes("exec");
const prompt = codex ? args.find((a) => a.startsWith("model_instructions_file='")).slice("model_instructions_file='".length, -1) : after("--system-prompt-file");
const schema = codex ? readFileSync(after("--output-schema"), "utf8") : after("--json-schema");

let input = "";
for await (const chunk of process.stdin.setEncoding("utf8")) input += chunk;
writeFileSync(here("run.json"), JSON.stringify({ runner: codex ? "codex" : "claude", prompt: readFileSync(prompt, "utf8"), schema, input }));

const falls = JSON.parse(readFileSync(here("falls.json"), "utf8"));
const given = new Set([...input.matchAll(/^## \S+ .*\((s-[2-9a-hjkmnp-z]{15})\)$/gm)].map((m) => m[1]));
const nodes = [...given].map((sid) => ({ sid, falls: falls.includes(sid), reasons: falls.includes(sid) ? [] : ["it states more than the decision settles"] }));
if (codex) writeFileSync(after("-o"), JSON.stringify({ nodes }));
else process.stdout.write(JSON.stringify({ structured_output: { nodes } }));
