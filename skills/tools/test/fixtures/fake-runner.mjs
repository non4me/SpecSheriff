// Stands in for the CLI of any runner, `claude`, `codex`, `agy`, `gemini` or `qwen`, when a test runs `sheriff request-approval` or `sheriff review`. The function
// `fakeRunners` of test/fake-runners.ts copies this file into a folder of its own. There, this program records in run.json what
// it was given. For each node to judge, it answers that the node falls under the case only if falls.json lists the node's sid.
import { readFileSync, writeFileSync } from "node:fs";

const here = (name) => new URL(name, import.meta.url);
const args = process.argv.slice(2);
const after = (option) => args[args.indexOf(option) + 1];
const { GEMINI_SYSTEM_MD, QWEN_SYSTEM_MD } = process.env;
const runner = args.includes("exec") ? "codex" : args.includes("--agent") ? "agy" : GEMINI_SYSTEM_MD ? "gemini" : QWEN_SYSTEM_MD ? "qwen" : "claude";

/** The system prompt and the input in a file that holds the input in one code block after the system prompt. */
const inFile = (path) => {
  const [, prompt, , held] = /^([^]*?)\n\n(`{3,})\n([^]*)\n\2\n$/.exec(readFileSync(path, "utf8"));
  return { prompt, input: `${held}\n` };
};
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
  gemini: () => {
    const { modelConfigs } = JSON.parse(readFileSync(`${process.env.GEMINI_CLI_HOME}/.gemini/settings.json`, "utf8"));
    return { ...inFile(GEMINI_SYSTEM_MD), schema: JSON.stringify(modelConfigs.customOverrides[0].modelConfig.generateContentConfig.responseJsonSchema) };
  },
  qwen: () => ({ ...inFile(QWEN_SYSTEM_MD), schema: readFileSync(after("--json-schema").slice(1), "utf8") }),
}[runner]();
writeFileSync(here("run.json"), JSON.stringify({ runner, ...given }));

const falls = JSON.parse(readFileSync(here("falls.json"), "utf8"));
const sids = new Set([...given.input.matchAll(/^## \S+ .*\((s-[2-9a-hjkmnp-z]{15})\)$/gm)].map((m) => m[1]));
const nodes = [...sids].map((sid) => ({ sid, falls: falls.includes(sid), reasons: falls.includes(sid) ? [] : ["it states more than the decision settles"] }));
if (runner === "codex") writeFileSync(after("-o"), JSON.stringify({ nodes }));
else if (runner === "gemini") process.stdout.write(JSON.stringify({ response: JSON.stringify({ nodes }) }));
else if (runner === "qwen") process.stdout.write(JSON.stringify([{ type: "result", structured_result: { nodes } }]));
else process.stdout.write(JSON.stringify({ structured_output: { nodes } }));
