import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { agyArgs, agyRunner, defaultsNotice, REVIEW_TASK, runnerSettings, SYSTEM_PROMPT, VERDICT_SCHEMA, type RunResult } from "../../src/review.ts";
import { spawnSync } from "node:child_process";
import { gitConfig } from "../repo.ts";
import { codeProject } from "../code-project.ts";

const TOKEN = ".gemini/antigravity-cli/antigravity-oauth-token";
const SETTINGS = ".gemini/antigravity-cli/settings.json";
const GOOGLE_CLOUD = ".config/gcloud/application_default_credentials.json";
const AGENT = ".gemini/config/agents/specsheriff-reviewer.md";
const VALUES = { agyModel: "", agyEffort: "high" };
const PASS = { verdict: "pass", findings: [] };

/** What the stand-in for Antigravity CLI records of its run. `files` maps the path of each file in its home directory to the file's text. */
interface Seen {
  args: string[];
  env: Record<string, string>;
  files: Record<string, string>;
  cwd: string[];
  schema: string;
}

/**
 * A machine whose user has the files `held` in their home directory, and on which `agy` is a stand-in for Antigravity CLI. The stand-in
 * records what it was given, then runs `body`, and ends by printing the JSON object that Antigravity CLI prints, with an answer that lets the commit through.
 */
function machine(held: Record<string, string> = {}, body = "") {
  const user = mkdtempSync(join(tmpdir(), "sheriff-user-home-"));
  const put = (path: string, text: string) => {
    mkdirSync(dirname(join(user, path)), { recursive: true });
    writeFileSync(join(user, path), text);
  };
  for (const [path, text] of Object.entries(held)) put(path, text);
  const bin = mkdtempSync(join(tmpdir(), "sheriff-fake-agy-"));
  const log = join(bin, "log.json");
  writeFileSync(join(bin, "fake.mjs"), [
    'import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";',
    "const args = process.argv.slice(2);",
    "const home = process.env.HOME;",
    `const user = ${JSON.stringify(user)};`,
    "const files = {};",
    "const walk = (path) => {",
    '  for (const name of readdirSync(home + "/" + path)) {',
    '    const inner = path ? path + "/" + name : name;',
    '    if (statSync(home + "/" + inner).isDirectory()) walk(inner);',
    '    else files[inner] = readFileSync(home + "/" + inner, "utf8");',
    "  }",
    "};",
    'walk("");',
    'const schema = readFileSync(args[args.indexOf("--json-schema") + 1], "utf8");',
    `writeFileSync(${JSON.stringify(log)}, JSON.stringify({ args, env: process.env, files, cwd: readdirSync(process.cwd()), schema }));`,
    body,
    `console.log(JSON.stringify({ conversation_id: "c", status: "SUCCESS", response: "Done.", structured_output: ${JSON.stringify(PASS)} }));`,
  ].join("\n"));
  writeFileSync(join(bin, "agy"), '#!/bin/sh\nexec node "$(dirname "$0")/fake.mjs" "$@"\n', { mode: 0o755 });
  writeFileSync(join(bin, "agy.cmd"), '@node "%~dp0fake.mjs" %*\r\n');
  /** Runs the runner on this machine, and returns its result and what the stand-in recorded. */
  const run = (input = "the reviewer's input\n", { minutes = 20, values = VALUES, platform = "linux" as NodeJS.Platform } = {}): { result: RunResult; seen: Seen } => {
    const saved = { PATH: process.env.PATH, HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
    Object.assign(process.env, { PATH: [bin, process.env.PATH].join(delimiter), HOME: user, USERPROFILE: user });
    try {
      return { result: agyRunner(input, { minutes, values }, REVIEW_TASK, platform), seen: JSON.parse(readFileSync(log, "utf8")) };
    } finally {
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  };
  return { user, put, run, held: (path: string) => readFileSync(join(user, path), "utf8") };
}

test("@spec s-9rbcbua7cex8uty runs Antigravity CLI in print mode with a home directory of its own, which contains only copies of the user's credentials files, the setting modelProvider and the file that defines the reviewer as an agent, and which is deleted after the run", () => {
  const { user, run } = machine({
    [TOKEN]: '{"token":"t"}',
    [GOOGLE_CLOUD]: '{"client_id":"c"}',
    [SETTINGS]: '{ "modelProvider": "gemini", "notifications": true, "hooks": {} }',
    ".gemini/GEMINI.md": "Be someone.\n",
    ".gemini/config/hooks.json": "{}",
    ".gemini/config/agents/other.md": "another agent",
    ".config/gcloud/properties": "account = someone",
  });
  const { result, seen } = run();
  assert.equal(result.status, "ok", JSON.stringify(result));
  assert.deepEqual(Object.keys(seen.files).sort(), [TOKEN, SETTINGS, GOOGLE_CLOUD, AGENT].sort());
  assert.equal(seen.files[TOKEN], '{"token":"t"}');
  assert.equal(seen.files[GOOGLE_CLOUD], '{"client_id":"c"}');
  assert.deepEqual(JSON.parse(seen.files[SETTINGS]!), { modelProvider: "gemini" });
  assert.ok(seen.args.some((a) => a.startsWith("--print=")), seen.args.join(" "));
  assert.equal(seen.env.USERPROFILE, seen.env.HOME);
  assert.notEqual(seen.env.HOME, user);
  assert.ok(!existsSync(seen.env.HOME!), "the home directory of the run is deleted after the run");
});

test("@spec s-9rbcbua7cex8uty puts into the home directory of the run no credentials file that the user does not have, and no settings where the user's settings file is missing, cannot be read or lacks modelProvider", () => {
  for (const held of [{}, { [SETTINGS]: '{ "notifications": true }' }, { [SETTINGS]: "not JSON" }] as Array<Record<string, string>>) {
    const { result, seen } = machine(held).run();
    assert.equal(result.status, "ok", JSON.stringify(result));
    assert.deepEqual(Object.keys(seen.files), [AGENT], JSON.stringify(held));
  }
});

test("@spec s-9rbcbua7cex8uty on macOS alone, links Library/Keychains in the home directory of the run to the user's own Library/Keychains, and leaves the user's Library/Keychains unchanged when it deletes the home directory of the run", () => {
  const { run, held } = machine({ "Library/Keychains/login.keychain-db": "keys" });
  const { result, seen } = run(undefined, { platform: "darwin" });
  assert.equal(result.status, "ok", JSON.stringify(result));
  assert.equal(seen.files["Library/Keychains/login.keychain-db"], "keys");
  assert.ok(!existsSync(seen.env.HOME!), "the home directory of the run is deleted after the run");
  assert.equal(held("Library/Keychains/login.keychain-db"), "keys");
  for (const platform of ["linux", "win32"] as const) assert.deepEqual(Object.keys(run(undefined, { platform }).seen.files), [AGENT], platform);
  // What Antigravity CLI writes through a link reaches the user's folder. In a copy of the folder, it would be deleted with the home directory of the run.
  const linked = machine({ "Library/Keychains/login.keychain-db": "keys" }, 'writeFileSync(home + "/Library/Keychains/written.db", "new");');
  assert.equal(linked.run(undefined, { platform: "darwin" }).result.status, "ok");
  assert.equal(linked.held("Library/Keychains/written.db"), "new");
});

test("@spec s-9rbcbua7cex8uty copies antigravity-oauth-token over the user's file where Antigravity CLI changed its copy, whatever the outcome of the run, unless the user's file has changed in the meantime", () => {
  const refreshes = `writeFileSync(home + "/${TOKEN}", '{"token":"refreshed"}');`;
  const old = { [TOKEN]: '{"token":"old"}', [GOOGLE_CLOUD]: "old" };
  const passed = machine(old, `${refreshes}\nwriteFileSync(home + "/${GOOGLE_CLOUD}", "changed");`);
  assert.equal(passed.run().result.status, "ok");
  assert.equal(passed.held(TOKEN), '{"token":"refreshed"}');
  assert.equal(passed.held(GOOGLE_CLOUD), "old", "only the file antigravity-oauth-token is copied over the user's");
  const failed = machine(old, `${refreshes}\nprocess.exit(1);`);
  assert.equal(failed.run().result.status, "failed");
  assert.equal(failed.held(TOKEN), '{"token":"refreshed"}', "a failed run keeps the refreshed credentials too");
  const changed = machine(old, `${refreshes}\nwriteFileSync(user + "/${TOKEN}", '{"token":"signed in again"}');`);
  assert.equal(changed.run().result.status, "ok");
  assert.equal(changed.held(TOKEN), '{"token":"signed in again"}', "credentials that the user changed during the run stay as the user left them");
});

test("@spec s-9rbcbua7cex8uty gives the reviewer its system prompt and its whole input in the file that defines the reviewer as an agent, the input in one code block whose fence is longer than any run of backticks in the input, and passes on the command line a prompt that only tells the agent to do what its instructions say", () => {
  const input = "# The change\n\n````md\n```ts\nconst a = 1;\n```\n````\n\n# The tests\n`one`";
  const { seen } = machine().run(input);
  const [, front, body] = /^---\n([^]*?)\n---\n\n([^]*)$/.exec(seen.files[AGENT]!)!;
  assert.equal(body, `${SYSTEM_PROMPT}\n\n\`\`\`\`\`\n${input}\n\`\`\`\`\`\n`);
  assert.match(front!, /^name: specsheriff-reviewer$/m);
  assert.equal(seen.args[seen.args.indexOf("--agent") + 1], "specsheriff-reviewer");
  assert.deepEqual(seen.args.filter((a) => a.startsWith("--print")), ["--print=Do what your instructions say."]);
  assert.ok(!seen.args.some((a) => a.includes("The change") || a.includes(SYSTEM_PROMPT)), seen.args.join(" "));
  // Without backticks in the input, the fence is the shortest one that Markdown allows.
  assert.ok(machine().run("plain\n").seen.files[AGENT]!.endsWith("\n\n```\nplain\n```\n"));
});

test("@spec s-9rbcbua7cex8uty gives the agent only the tool finish, and turns the automatic updates of Antigravity CLI off", () => {
  const { seen } = machine().run();
  const front = seen.files[AGENT]!.split("\n---\n")[0]!;
  assert.match(front, /\ntools:\n {2}- finish\n(?! )/);
  assert.match(front, /^excludeDefaultComponents: true$/m);
  assert.equal(seen.env.AGY_CLI_DISABLE_AUTO_UPDATE, "true");
});

test("@spec s-9rbcbua7cex8uty requests the model and the reasoning effort that the runner's settings specify", () => {
  const args = agyArgs({ agyModel: "gemini-3.5-pro", agyEffort: "high" }, "/schema.json");
  assert.equal(args[args.indexOf("--model") + 1], "gemini-3.5-pro");
  assert.equal(args[args.indexOf("--effort") + 1], "high");
});

test("@spec s-tnz9zgqx8c629a7 passes Antigravity CLI no flag for an empty setting", () => {
  const args = agyArgs({ agyModel: "", agyEffort: "" }, "/schema.json");
  for (const flag of ["--model", "--effort"]) assert.ok(!args.includes(flag), flag);
});

test("@spec s-tnz9zgqx8c629a7 reads the settings of the runner agy from the user's git configuration, by default runs it with the model that Antigravity CLI chooses at the reasoning effort high, and says how the user confirms each default", () => {
  const root = codeProject();
  const saved = process.env.GIT_CONFIG_GLOBAL;
  process.env.GIT_CONFIG_GLOBAL = gitConfig();
  try {
    assert.deepEqual(runnerSettings(root, "agy"), { values: { agyModel: "", agyEffort: "high" }, defaulted: ["agyModel", "agyEffort"] });
    spawnSync("git", ["config", "--global", "specsheriff.review.agyModel", "gemini-3.5-pro"]);
    assert.deepEqual(runnerSettings(root, "agy"), { values: { agyModel: "gemini-3.5-pro", agyEffort: "high" }, defaulted: ["agyEffort"] });
  } finally {
    process.env.GIT_CONFIG_GLOBAL = saved;
  }
  const notice = defaultsNotice("agy", ["agyModel", "agyEffort"]);
  assert.match(notice, /git config --global specsheriff\.review\.agyModel "" {3}\(the model that Antigravity CLI chooses\)/);
  assert.match(notice, /git config --global specsheriff\.review\.agyEffort high/);
  assert.doesNotMatch(notice, /Codex|\/config/);
});

test("@spec s-68ds99w8wd67aae gives Antigravity CLI the schema of the verdict, and asks for the answer as JSON", () => {
  const { result, seen } = machine().run();
  assert.equal(seen.schema, VERDICT_SCHEMA);
  assert.equal(seen.args[seen.args.indexOf("--output-format") + 1], "json");
  assert.deepEqual(JSON.parse((result as { out: string }).out).structured_output, PASS);
});

test("@spec s-avvnasjhsfkgajh gives Antigravity CLI, of what it keeps for the user, only the credentials and the choice of the provider serving the model, with the reviewer's own system prompt and no tool but finish", () => {
  const { seen } = machine({
    [TOKEN]: '{"token":"t"}',
    [GOOGLE_CLOUD]: '{"client_id":"c"}',
    [SETTINGS]: '{ "modelProvider": "gemini", "model": "some-model", "mcpServers": {} }',
    ".gemini/GEMINI.md": "Be someone.\n",
    ".gemini/config/hooks.json": "{}",
    ".gemini/antigravity-cli/history.jsonl": "{}\n",
  }).run();
  const { [AGENT]: agent, ...kept } = seen.files;
  assert.deepEqual(kept, { [TOKEN]: '{"token":"t"}', [GOOGLE_CLOUD]: '{"client_id":"c"}', [SETTINGS]: '{"modelProvider":"gemini"}' });
  assert.ok(agent!.includes(SYSTEM_PROMPT));
  assert.match(agent!, /\ntools:\n {2}- finish\n(?! )/);
});

test("@spec s-avvnasjhsfkgajh gives Antigravity CLI the path to its own home directory in HOME and USERPROFILE, and the variable that turns its automatic updates off, and passes on one of the user's variables only where the list of variables allows it", () => {
  const { user, run } = machine();
  const saved = process.env.GEMINI_API_KEY;
  Object.assign(process.env, { GEMINI_API_KEY: "k", SHERIFF_TEST_SECRET: "x" });
  try {
    const { seen } = run();
    assert.notEqual(seen.env.HOME, user);
    assert.equal(seen.env.USERPROFILE, seen.env.HOME);
    assert.equal(seen.env.AGY_CLI_DISABLE_AUTO_UPDATE, "true");
    assert.equal(seen.env.GEMINI_API_KEY, "k");
    assert.equal(seen.env.SHERIFF_TEST_SECRET, undefined);
  } finally {
    delete process.env.SHERIFF_TEST_SECRET;
    if (saved === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = saved;
  }
});

test("@spec s-avvnasjhsfkgajh starts Antigravity CLI in an empty directory, with none of the variables of the session that made the change", () => {
  const saved = { ANTIGRAVITY_AGENT: process.env.ANTIGRAVITY_AGENT, ANTIGRAVITY_CONVERSATION_ID: process.env.ANTIGRAVITY_CONVERSATION_ID };
  Object.assign(process.env, { ANTIGRAVITY_AGENT: "1", ANTIGRAVITY_CONVERSATION_ID: "c" });
  try {
    const { seen } = machine().run();
    assert.deepEqual(seen.cwd, []);
    assert.deepEqual(Object.keys(seen.env).filter((k) => /^(ANTIGRAVITY|CLAUDECODE|GIT)/i.test(k)), []);
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("@spec s-94k7b6r5kf65udf gives the reason that Antigravity CLI reports in the error field of the JSON object that it prints", () => {
  const body = 'console.log(JSON.stringify({ conversation_id: "", status: "ERROR", response: "", error: "authentication failed or timed out", usage: { input_tokens: 0 } }));\nprocess.exit(1);';
  assert.deepEqual(machine({}, body).run().result, { status: "failed", detail: "authentication failed or timed out" });
});

/** What the stand-in for Antigravity CLI does where a run is to take longer than its time limit. */
const ENDLESS = "await new Promise((done) => setTimeout(done, 60000));";

test("@spec s-wgedv32rdaqca9k ends a run of Antigravity CLI that takes longer than the time limit", () => {
  assert.equal(machine({}, ENDLESS).run(undefined, { minutes: 0.05 }).result.status, "timeout");
});

test("@spec s-9rbcbua7cex8uty deletes the run's home directory even where the run has failed or taken too long", () => {
  for (const [body, status] of [["process.exit(1);", "failed"], [ENDLESS, "timeout"]] as const) {
    const { result, seen } = machine({}, body).run(undefined, { minutes: 0.05 });
    assert.equal(result.status, status);
    assert.ok(!existsSync(seen.env.HOME!), status);
  }
});
