// Stands in for the CLI of any runner, `claude`, `codex` or `agy`, when a test runs `sheriff request-approval` or `sheriff review`. The function
// `fakeRunners` of test/fake-runners.ts copies this file into a folder of its own. There, this program records in run.json what
// it was given. For each node to judge, it answers that the node falls under the case only if falls.json lists the node's sid.
import { readFileSync, writeFileSync } from "node:fs";

const here = (name) => new URL(name, import.meta.url);
const args = process.argv.slice(2);
const after = (option) => args[args.indexOf(option) + 1];
const runner = args.includes("exec") ? "codex" : args.includes("--agent") ? "agy" : "claude";

let input = "";
for await (const chunk of process.stdin.setEncoding("utf8")) input += chunk;
const given = {
  claude: () => ({ prompt: readFileSync(after("--system-prompt-file"), "utf8"), schema: after("--json-schema"), input }),
  codex: () => {
    const prompt = args.find((a) => a.startsWith("model_instructions_file='")).slice("model_instructions_file='".length, -1);
    return { prompt: readFileSync(prompt, "utf8"), schema: readFileSync(after("--output-schema"), "utf8"), input };
  },
  // The file of Antigravity CLI's agent holds the system prompt and, after it, the input in one code block.
  agy: () => {
    const agent = readFileSync(`${process.env.HOME}/.gemini/config/agents/${after("--agent")}.md`, "utf8");
    const [, prompt, , held] = /^---\n[^]*?\n---\n\n([^]*?)\n\n(`{3,})\n([^]*)\n\2\n$/.exec(agent);
    return { prompt, schema: readFileSync(after("--json-schema"), "utf8"), input: `${held}\n` };
  },
}[runner]();
writeFileSync(here("run.json"), JSON.stringify({ runner, ...given }));

const falls = JSON.parse(readFileSync(here("falls.json"), "utf8"));
const sids = new Set([...given.input.matchAll(/^## \S+ .*\((s-[2-9a-hjkmnp-z]{15})\)$/gm)].map((m) => m[1]));
const nodes = [...sids].map((sid) => ({ sid, falls: falls.includes(sid), reasons: falls.includes(sid) ? [] : ["it states more than the decision settles"] }));
if (runner === "codex") writeFileSync(after("-o"), JSON.stringify({ nodes }));
else process.stdout.write(JSON.stringify({ structured_output: { nodes } }));
