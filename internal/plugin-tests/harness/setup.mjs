// What most tests start from. The stand-in for the model and the stand-in for GitHub are started, and the plugin for
// Claude Code or the plugin for Codex CLI is installed from the release under test. A project is then set up by the
// plugin's `sheriff init`.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startModel } from "./model.mjs";
import { makeProfile } from "./profile.mjs";
import { claude, git, run } from "./agent.mjs";
import { publishRelease, startGitHub } from "./release.mjs";
import { initProject, installCodexPlugin, installPlugin, toolsRoot } from "./install.mjs";

/**
 * Runs `body(profile, github, model)` with a new profile, the stand-in for the model and the stand-in for GitHub, and
 * closes both stand-ins afterwards. The stand-in for the model takes its answers from `scenario`, to which the test may
 * add steps after this function has started the stand-in.
 */
export async function withStandIns(scenario, body) {
  const model = await startModel(scenario);
  const profile = makeProfile(model.url);
  const github = await startGitHub(profile);
  try {
    await body(profile, github, model);
  } finally {
    await github.close();
    await model.close();
  }
}

/** Runs the installed plugin's `sheriff` with `args` in `dir`. */
export function sheriff(profile, dir, ...args) {
  return run(process.execPath, [join(toolsRoot(profile), "tools", "dist", "cli.js"), ...args], { cwd: dir, env: profile.env });
}

/** Waits for the result of a program, which `pending` will deliver, and returns the result. If the program's exit code is not 0, the function throws an error whose message includes `what` and the program's output. */
export async function must(pending, what) {
  const r = await pending;
  if (r.status !== 0) throw new Error(`${what} failed:\n${r.stdout}${r.stderr}`);
  return r;
}

/**
 * Publishes the release under test and installs the plugin as its guide says. Then sets up a project with one rule: this
 * function commits the rule, approves it as the project's owner and commits the approval. Returns the project's folder,
 * the path of the rule's file and the rule's sid.
 * - `settings` are added to the project's `sheriff.config.json` in the commit of the rule.
 * - `tags` are the tags that the release under test also gets.
 * - `agent` is `claude` for the plugin for Claude Code and `codex` for the plugin for Codex CLI.
 */
export async function projectWithRule(profile, github, { settings = {}, tags = [], agent = "claude" } = {}) {
  await publishRelease(profile, github, { tags });
  await (agent === "codex" ? installCodexPlugin(profile) : installPlugin(profile));
  const dir = await initProject(profile);
  const config = join(dir, "sheriff.config.json");
  writeFileSync(config, JSON.stringify({ ...JSON.parse(readFileSync(config, "utf8")), ...settings }, null, 2) + "\n");
  const file = join(dir, "specs", "base", "records.json");
  mkdirSync(join(dir, "specs", "base"), { recursive: true });
  const rule = { kind: "TextRule", title: "A record is kept", status: "draft", text: "The system keeps each record that a user sends.", reason: "A user relies on the record later.", refs: [] };
  const nodes = [{ kind: "section", title: "Records", text: "What the system keeps.", refs: [], children: [rule] }];
  writeFileSync(file, JSON.stringify({ schemaVersion: 2, scope: "base", section: "records", nodes }, null, 2) + "\n");
  await must(sheriff(profile, dir, "reindex"), "sheriff reindex");
  const sid = JSON.parse(readFileSync(file, "utf8")).nodes[0].children[0].sid;
  await must(git(profile, dir, "add", "-A"), "git add");
  await must(git(profile, dir, "commit", "-q", "-m", "Specification: the first rule"), "git commit");
  await must(sheriff(profile, dir, "approve", sid), "sheriff approve");
  await must(git(profile, dir, "commit", "-q", "-am", "Specification: the first rule approved"), "git commit");
  return { dir, file, sid };
}

/**
 * Starts a Claude Code session in `dir`. The session runs the session-start hook of the plugin for Claude Code. Among other
 * things, that hook tells the project's git hooks where the plugin's SpecSheriff tools are.
 */
export function startSession(profile, dir) {
  return must(claude(profile, dir, ["-p", "hello", "--output-format", "json"]), "claude -p");
}

/** The number of commit reviews requested from the stand-in for the model. Each review starts with a request that includes the tool for structured output. */
export function reviews(model) {
  const results = (r) => (r.body.messages ?? []).some((m) => Array.isArray(m.content) && m.content.some((c) => c.type === "tool_result"));
  return model.requests.filter((r) => (r.body.tools ?? []).some((t) => /structured/i.test(t.name)) && !results(r)).length;
}

/** The texts of all results of the agent's tool calls in the requests that the stand-in for the model received, joined into one string. */
export function toolResults(model) {
  return model.requests
    .flatMap((r) => r.body.messages ?? [])
    .flatMap((m) => (Array.isArray(m.content) ? m.content : []))
    .filter((c) => c.type === "tool_result")
    .map((c) => (typeof c.content === "string" ? c.content : JSON.stringify(c.content)))
    .join("\n");
}

/** Everything that the last request to the stand-in for the model contained, as JSON text. */
export function lastRequest(model) {
  return JSON.stringify(model.requests.at(-1)?.body ?? {});
}
