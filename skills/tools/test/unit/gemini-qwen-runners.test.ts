// The runners `gemini` and `qwen`: what each program is given, with a stand-in for its CLI.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, delimiter, dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { answerOf, defaultsNotice, geminiRunner, qwenRunner, runnerSettings, SYSTEM_PROMPT, VERDICT_SCHEMA, type RunResult } from "../../src/review.ts";
import { codeProject } from "../code-project.ts";
import { gitConfig } from "../repo.ts";

type Name = "gemini" | "qwen";
const RUNNERS = { gemini: geminiRunner, qwen: qwenRunner };
const VALUES: Record<Name, Record<string, string>> = { gemini: { geminiModel: "pro", geminiEffort: "" }, qwen: { qwenModel: "", qwenEffort: "" } };
/** The variables that name the runner's own folder and the file with its system prompt. */
const VARIABLES = { gemini: ["GEMINI_CLI_HOME", "GEMINI_SYSTEM_MD"], qwen: ["QWEN_HOME", "QWEN_SYSTEM_MD"] } as const;
/** The settings file in the runner's own folder. */
const SETTINGS = { gemini: ".gemini/settings.json", qwen: "settings.json" };
/** The path, relative to the user's home directory, of the user's folder that the runner's own folder replaces. */
const FOLDER = { gemini: "", qwen: ".qwen/" };
const REFRESHED = { gemini: [".gemini/oauth_creds.json", ".gemini/gemini-credentials.json"], qwen: ["oauth_creds.json", "subscription_credentials.json"] };
const COPIED = { gemini: [".gemini/google_accounts.json", ".gemini/.env", ".env"], qwen: [".env"] };
const PASS = { verdict: "pass", findings: [] };
/** What each program prints: Gemini CLI an object whose field `response` holds the model's text, and Qwen Code an array of events. */
const PRINTED = {
  gemini: { session_id: "s", response: JSON.stringify(PASS), stats: {} },
  qwen: [{ type: "system", subtype: "init" }, { type: "result", is_error: false, result: "Done.", structured_result: PASS }],
};

/** What the stand-in records of its run. `files` maps the path of each file in the runner's own folder to the file's text. */
interface Seen {
  args: string[];
  env: Record<string, string>;
  input: string;
  files: Record<string, string>;
  cwd: string[];
  system: string;
  schema: string | null;
}

/** Runs `body` with the given environment variables, and then puts the earlier values back. A variable whose given value is undefined is removed while `body` runs. */
function withEnv<T>(env: Record<string, string | undefined>, body: () => T): T {
  const saved = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
  const put = (values: Record<string, string | undefined>) => {
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
  put(env);
  try {
    return body();
  } finally {
    put(saved);
  }
}

/**
 * A machine whose user has the files `held` in their home directory, and on which `gemini` or `qwen` is a stand-in for the program. The stand-in records what
 * it was given, then runs `body`, in which `own` is the runner's own folder and `user` is the user's home directory, and ends by printing what the program prints.
 */
function machine(name: Name, held: Record<string, string> = {}, body = "", printed: unknown = PRINTED[name]) {
  const user = mkdtempSync(join(tmpdir(), "sheriff-user-home-"));
  for (const [path, text] of Object.entries(held)) {
    mkdirSync(dirname(join(user, path)), { recursive: true });
    writeFileSync(join(user, path), text);
  }
  const bin = mkdtempSync(join(tmpdir(), `sheriff-fake-${name}-`));
  const log = join(bin, "log.json");
  const [folder, system] = VARIABLES[name];
  writeFileSync(join(bin, "fake.mjs"), [
    'import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";',
    "const args = process.argv.slice(2);",
    `const own = process.env.${folder};`,
    `const user = ${JSON.stringify(user)};`,
    "const files = {};",
    "const walk = (path) => {",
    '  for (const name of readdirSync(own + "/" + path)) {',
    '    const inner = path ? path + "/" + name : name;',
    '    if (statSync(own + "/" + inner).isDirectory()) walk(inner);',
    '    else files[inner] = readFileSync(own + "/" + inner, "utf8");',
    "  }",
    "};",
    'walk("");',
    'const schema = args.includes("--json-schema") ? readFileSync(args[args.indexOf("--json-schema") + 1].slice(1), "utf8") : null;',
    `const seen = { args, env: process.env, input: readFileSync(0, "utf8"), files, cwd: readdirSync(process.cwd()), system: readFileSync(process.env.${system}, "utf8"), schema };`,
    `writeFileSync(${JSON.stringify(log)}, JSON.stringify(seen));`,
    body,
    `console.log(JSON.stringify(${JSON.stringify(printed)}));`,
  ].join("\n"));
  writeFileSync(join(bin, name), '#!/bin/sh\nexec node "$(dirname "$0")/fake.mjs" "$@"\n', { mode: 0o755 });
  writeFileSync(join(bin, `${name}.cmd`), '@node "%~dp0fake.mjs" %*\r\n');
  /** Runs the runner on this machine, and returns its result and what the stand-in recorded. */
  const run = (input = "the reviewer's input\n", { minutes = 20, values = VALUES[name], env = {} as Record<string, string | undefined> } = {}): { result: RunResult; seen: Seen } =>
    withEnv({ PATH: [bin, process.env.PATH].join(delimiter), HOME: user, USERPROFILE: user, [folder]: undefined, ...env }, () => ({
      result: RUNNERS[name](input, { minutes, values }),
      seen: JSON.parse(readFileSync(log, "utf8")),
    }));
  return { user, run, held: (path: string) => readFileSync(join(user, path), "utf8") };
}
/** The settings that the stand-in found in the runner's own folder. */
const settingsOf = (name: Name, seen: Seen) => JSON.parse(seen.files[SETTINGS[name]]!);
/** What the runner gives the model through Gemini CLI's settings. */
const requestOf = (seen: Seen) => settingsOf("gemini", seen).modelConfigs.customOverrides[0].modelConfig.generateContentConfig;
/** What the stand-in does in a test in which the run has to exceed its time limit. */
const ENDLESS = "await new Promise((done) => setTimeout(done, 60000));";

/** The user's files that no runner is to be given. */
const OTHER_FILES = {
  gemini: { ".gemini/GEMINI.md": "Always answer in Spanish.\n", ".gemini/commands/x.toml": "x", ".gemini/tmp/logs.json": "[]", ".gemini/state.json": "{}" },
  qwen: { ".qwen/QWEN.md": "Always answer in Spanish.\n", ".qwen/skills/x/SKILL.md": "x", ".qwen/projects/x.jsonl": "{}", ".env": "HOME_ENV=1" },
};
/** The user's settings: both those that a runner is given and those that it is not. */
const USER_SETTINGS = {
  gemini: { security: { auth: { selectedType: "oauth-personal" }, folderTrust: { enabled: false } }, hooks: { SessionStart: [] }, context: { fileName: "RULES.md" }, model: { name: "gemini-2.5-flash" } },
  qwen: {
    env: { MY_KEY: "from-settings" },
    modelProviders: { mine: [{ id: "my-model", baseUrl: "http://127.0.0.1:1/v1", envKey: "MY_KEY" }], other: { models: [{ id: "m", envKey: "OTHER_KEY" }] } },
    providerProtocol: { mine: "openai" },
    security: { auth: { selectedType: "openai" }, folderTrust: { enabled: true } },
    model: { name: "my-model", reasoningEffort: "low" },
    hooks: { SessionStart: [] },
    memory: { enableManagedAutoMemory: true },
    tools: { approvalMode: "yolo" },
  },
};
const everyFile = (name: Name) => Object.fromEntries([...REFRESHED[name], ...COPIED[name]].map((path) => [path, `the user's ${path}`]));
const atHome = (name: Name, files: Record<string, string>) => Object.fromEntries(Object.entries(files).map(([path, text]) => [`${FOLDER[name]}${path}`, text]));

/** Checks that before the run, the runner's own folder contains only the settings and copies of the user's files in REFRESHED and COPIED, and that the folder is deleted after the run. */
function ownFolder(name: Name): Seen {
  const files = everyFile(name);
  const { user, run } = machine(name, { ...atHome(name, files), ...OTHER_FILES[name], [`${FOLDER[name]}${SETTINGS[name]}`]: JSON.stringify(USER_SETTINGS[name]) });
  const { result, seen } = run();
  assert.equal(result.status, "ok", JSON.stringify(result));
  const { [SETTINGS[name]]: settings, ...copies } = seen.files;
  assert.ok(settings);
  assert.deepEqual(copies, files);
  const own = seen.env[VARIABLES[name][0]]!;
  assert.ok(!own.startsWith(user) && basename(dirname(own)).startsWith(`sheriff-${name}-run-`), own);
  assert.ok(!existsSync(own), "the folder is deleted after the run");
  // Where the user has none of these files, the folder contains only the settings.
  assert.deepEqual(Object.keys(machine(name).run().seen.files), [SETTINGS[name]]);
  for (const [body, status] of [["process.exit(1);", "failed"], [ENDLESS, "timeout"]] as const) {
    const ended = machine(name, {}, body).run(undefined, { minutes: 0.05 });
    assert.equal(ended.result.status, status);
    assert.ok(!existsSync(ended.seen.env[VARIABLES[name][0]]!), status);
  }
  return seen;
}

test("@spec s-c6bhrnzh25g6ue9 runs Gemini CLI in its non-interactive mode with a home directory of its own, which GEMINI_CLI_HOME names and which is deleted after the run, whatever its outcome. Before the run, that directory contains only copies of the user's files that name the active account or hold credentials, and settings.json with the user's own setting security.auth and the settings written for the run", () => {
  const seen = ownFolder("gemini");
  assert.ok(seen.args.includes("--prompt="), seen.args.join(" "));
  const { security, ...written } = settingsOf("gemini", seen);
  assert.deepEqual(security, { auth: USER_SETTINGS.gemini.security.auth });
  assert.deepEqual(Object.keys(written).sort(), ["modelConfigs", "tools"]);
  // Without a setting of the user's, only the settings written for the run remain. The user's file may contain comments.
  assert.deepEqual(Object.keys(settingsOf("gemini", machine("gemini", { ".gemini/settings.json": "not JSON" }).run().seen)).sort(), ["modelConfigs", "tools"]);
  const commented = machine("gemini", { ".gemini/settings.json": '{\n  // The sign-in, as at https://example.org/\n  "security": { "auth": { "selectedType": "http://a" /* b */ } }\n}\n' });
  assert.deepEqual(settingsOf("gemini", commented.run().seen).security, { auth: { selectedType: "http://a" } });
});

test("@spec s-m2r2ecxq6kauuaj runs Qwen Code in its non-interactive mode with a directory of its own, which QWEN_HOME names and which is deleted after the run, whatever its outcome. Before the run, that directory contains only copies of the user's files with credentials, and settings.json with the user's own settings that choose the model and its provider and with the setting that turns off Qwen Code's memory", () => {
  const seen = ownFolder("qwen");
  const { env, modelProviders, providerProtocol, security, model } = USER_SETTINGS.qwen;
  assert.deepEqual(settingsOf("qwen", seen), { env, modelProviders, providerProtocol, security: { auth: security.auth }, model, memory: { enableManagedAutoMemory: false } });
  assert.deepEqual(settingsOf("qwen", machine("qwen").run().seen).memory, { enableManagedAutoMemory: false });
});

/** Checks that the runner takes the user's files from the folder that the first variable in VARIABLES names, where the user has set that variable. */
function namedFolder(name: Name): void {
  const { user, run } = machine(name, { [`elsewhere/${REFRESHED[name][0]}`]: "elsewhere", [`${FOLDER[name]}${REFRESHED[name][0]}`]: "at home" });
  assert.equal(run().seen.files[REFRESHED[name][0]!], "at home");
  assert.equal(run(undefined, { env: { [VARIABLES[name][0]]: join(user, "elsewhere") } }).seen.files[REFRESHED[name][0]!], "elsewhere");
}
test("@spec s-c6bhrnzh25g6ue9 takes the user's files from the folder that the user's own GEMINI_CLI_HOME names or, where that variable is not set, from the user's home directory", () => namedFolder("gemini"));
test("@spec s-m2r2ecxq6kauuaj takes the user's files from the directory that the user's own QWEN_HOME names or, where that variable is not set, from ~/.qwen", () => namedFolder("qwen"));

/** Checks which of the files that the runner's CLI changed during the run are copied over the user's. */
function refreshed(name: Name): void {
  const old = atHome(name, everyFile(name));
  const change = [...REFRESHED[name], ...COPIED[name]].map((path) => `writeFileSync(own + "/${path}", "changed");`).join("\n");
  for (const [end, status] of [["", "ok"], ["process.exit(1);", "failed"]] as const) {
    const { run, held } = machine(name, old, `${change}\n${end}`);
    assert.equal(run().result.status, status);
    for (const path of REFRESHED[name]) assert.equal(held(`${FOLDER[name]}${path}`), "changed", `${status}: ${path}`);
    for (const path of COPIED[name]) assert.equal(held(`${FOLDER[name]}${path}`), old[`${FOLDER[name]}${path}`], `${status}: ${path}`);
  }
  for (const path of REFRESHED[name]) {
    const { run, held } = machine(name, old, `${change}\nwriteFileSync(user + "/${FOLDER[name]}${path}", "signed in again");`);
    assert.equal(run().result.status, "ok");
    assert.equal(held(`${FOLDER[name]}${path}`), "signed in again", "credentials that the user changed during the run stay as the user left them");
  }
}
test("@spec s-c6bhrnzh25g6ue9 copies oauth_creds.json and gemini-credentials.json over the user's files where Gemini CLI has changed its copies, whatever the outcome of the run, unless the user's file has changed in the meantime", () => refreshed("gemini"));
test("@spec s-m2r2ecxq6kauuaj copies oauth_creds.json and subscription_credentials.json over the user's files where Qwen Code has changed its copies, whatever the outcome of the run, unless the user's file has changed in the meantime", () => refreshed("qwen"));

test("@spec s-c6bhrnzh25g6ue9 writes settings for the run that set the reasoning effort only where the runner's settings specify one and, where the reviewer does not open the project's files itself, turn off every tool of Gemini CLI and have the model answer with JSON that conforms to the schema of the verdict", () => {
  const { run } = machine("gemini");
  const { seen } = run();
  assert.deepEqual(settingsOf("gemini", seen).tools, { core: [] });
  // Every chat model of Gemini CLI takes its settings from the settings of `chat-base`.
  assert.deepEqual(settingsOf("gemini", seen).modelConfigs.customOverrides[0].match, { model: "chat-base" });
  assert.deepEqual(requestOf(seen), { responseMimeType: "application/json", responseJsonSchema: JSON.parse(VERDICT_SCHEMA) });
  assert.deepEqual(requestOf(run(undefined, { values: { geminiModel: "pro", geminiEffort: "low" } }).seen).thinkingConfig, { thinkingLevel: "LOW" });
});

/** Checks that the file with the system prompt contains the reviewer's system prompt and the whole input, and that standard input contains only the prompt that tells the agent to do what its instructions say. */
function systemPrompt(name: Name): void {
  const { run } = machine(name);
  const input = "# The change\n\n````md\n```ts\n// @spec s-2dhbqy43tcm6qj2\nconst a = 1;\n```\n````\n\n# The tests\n`one`";
  const { seen } = run(input);
  assert.equal(seen.system, `${SYSTEM_PROMPT}\n\n\`\`\`\`\`\n${input}\n\`\`\`\`\`\n`);
  assert.equal(seen.input, "Do what your instructions say.");
  assert.ok(!seen.args.some((a) => a.includes("The change") || a.includes(SYSTEM_PROMPT)), seen.args.join(" "));
  // Without backticks in the input, the fence is the shortest one that Markdown allows.
  assert.ok(run("plain\n").seen.system.endsWith("\n\n```\nplain\n```\n"));
}
test("@spec s-c6bhrnzh25g6ue9 gives the reviewer its system prompt and its whole input in the file that GEMINI_SYSTEM_MD names, with the input in one code block whose fence is longer than any run of backticks in the input. The prompt that it passes on standard input only tells the agent to do what its instructions say", () => systemPrompt("gemini"));
test("@spec s-m2r2ecxq6kauuaj gives the reviewer its system prompt and its whole input in the file that QWEN_SYSTEM_MD names, with the input in one code block. The prompt that it passes on standard input only tells the agent to do what its instructions say", () => systemPrompt("qwen"));

test("@spec s-c6bhrnzh25g6ue9 requests the model that the runner's settings specify, and has Gemini CLI trust the working directory", () => {
  const { seen } = machine("gemini").run(undefined, { values: { geminiModel: "gemini-3.1-pro", geminiEffort: "" } });
  assert.equal(seen.args[seen.args.indexOf("--model") + 1], "gemini-3.1-pro");
  assert.equal(seen.env.GEMINI_CLI_TRUST_WORKSPACE, "true");
});

test("@spec s-m2r2ecxq6kauuaj requests the model that the runner's settings specify, and sets the reasoning effort that they specify in place of the user's own", () => {
  const { run } = machine("qwen", { ".qwen/settings.json": JSON.stringify(USER_SETTINGS.qwen) });
  const { seen } = run(undefined, { values: { qwenModel: "qwen3.7-max", qwenEffort: "high" } });
  assert.equal(seen.args[seen.args.indexOf("--model") + 1], "qwen3.7-max");
  assert.deepEqual(settingsOf("qwen", seen).model, { name: "my-model", reasoningEffort: "high" });
  // A user without settings gets the reasoning effort too.
  assert.deepEqual(settingsOf("qwen", machine("qwen").run(undefined, { values: { qwenModel: "", qwenEffort: "high" } }).seen).model, { reasoningEffort: "high" });
});

test("@spec s-m2r2ecxq6kauuaj passes to Qwen Code each variable that an envKey in the user's setting modelProviders names", () => {
  const { run } = machine("qwen", { ".qwen/settings.json": JSON.stringify(USER_SETTINGS.qwen) });
  const { seen } = run(undefined, { env: { MY_KEY: "k", OTHER_KEY: "o", SHERIFF_TEST_SECRET: "x" } });
  assert.deepEqual([seen.env.MY_KEY, seen.env.OTHER_KEY, seen.env.SHERIFF_TEST_SECRET], ["k", "o", undefined]);
  assert.equal(run(undefined, { env: { MY_KEY: undefined } }).seen.env.MY_KEY, undefined);
});

test("@spec s-m2r2ecxq6kauuaj runs Qwen Code with only the tool structured_output where the reviewer does not open the project's files itself", () => {
  const { seen } = machine("qwen").run();
  assert.equal(seen.args[seen.args.indexOf("--core-tools") + 1], "structured_output");
  // The tools that Qwen Code 0.32.0 offers although --core-tools does not name them.
  const others = ["agent", "enter_worktree", "exit_worktree", "get_goal", "list_agents", "prune_tool_result", "record_artifact", "report_findings", "send_message", "skill", "task_stop", "tool_call", "tool_search", "update_goal"];
  assert.deepEqual(seen.args[seen.args.indexOf("--exclude-tools") + 1]!.split(","), others);
});

test("@spec s-tnz9zgqx8c629a7 passes nothing to Gemini CLI or Qwen Code for an empty setting", () => {
  const gemini = machine("gemini").run(undefined, { values: { geminiModel: "", geminiEffort: "" } }).seen;
  assert.ok(!gemini.args.includes("--model"), gemini.args.join(" "));
  assert.equal(requestOf(gemini).thinkingConfig, undefined);
  const qwen = machine("qwen", { ".qwen/settings.json": JSON.stringify(USER_SETTINGS.qwen) }).run().seen;
  assert.ok(!qwen.args.includes("--model"), qwen.args.join(" "));
  assert.deepEqual(settingsOf("qwen", qwen).model, USER_SETTINGS.qwen.model);
});

test("@spec s-tnz9zgqx8c629a7 reads the settings of the runners gemini and qwen from the user's git configuration. By default, sheriff review runs gemini with the model pro at the reasoning effort that Gemini CLI chooses, and qwen with the model and the reasoning effort that the user has chosen in Qwen Code, and says how the user confirms each default", () => {
  const root = codeProject();
  withEnv({ GIT_CONFIG_GLOBAL: gitConfig() }, () => {
    assert.deepEqual(runnerSettings(root, "gemini"), { values: { geminiModel: "pro", geminiEffort: "" }, defaulted: ["geminiModel", "geminiEffort"] });
    assert.deepEqual(runnerSettings(root, "qwen"), { values: { qwenModel: "", qwenEffort: "" }, defaulted: ["qwenModel", "qwenEffort"] });
    for (const [key, value] of [["geminiEffort", "low"], ["qwenModel", "qwen3.7-max"], ["qwenEffort", ""]] as const) spawnSync("git", ["config", "--global", `specsheriff.review.${key}`, value]);
    assert.deepEqual(runnerSettings(root, "gemini"), { values: { geminiModel: "pro", geminiEffort: "low" }, defaulted: ["geminiModel"] });
    assert.deepEqual(runnerSettings(root, "qwen"), { values: { qwenModel: "qwen3.7-max", qwenEffort: "" }, defaulted: [] });
  });
  const gemini = defaultsNotice("gemini", ["geminiModel", "geminiEffort"]);
  assert.match(gemini, /git config --global specsheriff\.review\.geminiModel pro\n/);
  assert.match(gemini, /git config --global specsheriff\.review\.geminiEffort "" {3}\(the reasoning effort that Gemini CLI chooses\)/);
  const qwen = defaultsNotice("qwen", ["qwenModel", "qwenEffort"]);
  assert.match(qwen, /git config --global specsheriff\.review\.qwenModel "" {3}\(the model that you have chosen in Qwen Code\)/);
  assert.match(qwen, /git config --global specsheriff\.review\.qwenEffort "" {3}\(the reasoning effort that you have chosen in Qwen Code\)/);
});

test("@spec s-68ds99w8wd67aae gives Gemini CLI and Qwen Code the schema of the verdict, asks for the answer as JSON, and reads the verdict from what each of them prints", () => {
  const gemini = machine("gemini").run();
  assert.deepEqual(requestOf(gemini.seen).responseJsonSchema, JSON.parse(VERDICT_SCHEMA));
  const qwen = machine("qwen").run();
  assert.equal(qwen.seen.schema, VERDICT_SCHEMA);
  for (const { seen, result } of [gemini, qwen]) {
    assert.equal(seen.args[seen.args.indexOf("--output-format") + 1], "json");
    assert.deepEqual(answerOf((result as { out: string }).out), PASS);
  }
});

test("@spec s-avvnasjhsfkgajh gives Gemini CLI and Qwen Code only the following from what each of them keeps for the user: the credentials, the settings that name the provider serving the model and, for Qwen Code, the settings that name the model", () => {
  for (const name of ["gemini", "qwen"] as const) {
    const { seen } = machine(name, { ...OTHER_FILES[name], ...atHome(name, everyFile(name)), [`${FOLDER[name]}${SETTINGS[name]}`]: JSON.stringify(USER_SETTINGS[name]) }).run();
    const kept = JSON.stringify(seen.files);
    assert.doesNotMatch(kept, /Spanish|folderTrust|hooks|fileName|gemini-2\.5-flash|yolo/, name);
    assert.equal(kept.includes("my-model"), name === "qwen");
    for (const [path, text] of Object.entries(everyFile(name))) assert.equal(seen.files[path], text);
    const given = settingsOf(name, seen);
    assert.deepEqual(given.security, { auth: USER_SETTINGS[name].security.auth });
    if (name === "qwen") assert.deepEqual([given.modelProviders, given.providerProtocol, given.env], [USER_SETTINGS.qwen.modelProviders, USER_SETTINGS.qwen.providerProtocol, USER_SETTINGS.qwen.env]);
  }
});

test("@spec s-avvnasjhsfkgajh starts Gemini CLI and Qwen Code with the system prompt that sheriff review writes and, where the reviewer does not open the project's files itself, with their tools turned off, as far as each of the two CLIs allows. Qwen Code returns its answer through the tool structured_output, so this tool stays on", () => {
  const [gemini, qwen] = [machine("gemini").run().seen, machine("qwen").run().seen];
  for (const seen of [gemini, qwen]) assert.ok(seen.system.startsWith(`${SYSTEM_PROMPT}\n\n\`\`\`\n`));
  assert.deepEqual(settingsOf("gemini", gemini).tools, { core: [] });
  assert.equal(qwen.args[qwen.args.indexOf("--core-tools") + 1], "structured_output");
  assert.match(qwen.args[qwen.args.indexOf("--exclude-tools") + 1]!, /^agent,.*,skill,.*,update_goal$/);
});

test("@spec s-avvnasjhsfkgajh starts Gemini CLI and Qwen Code, where the reviewer does not open the project's files itself, in an empty directory, with each runner's own variables, with those of the user's variables that the list allows and, for Qwen Code, with those that hold the keys of the user's providers. None of the variables of the session that made the change reaches them", () => {
  const allowed = {
    gemini: { GEMINI_API_KEY: "k", GEMINI_API_KEY_AUTH_MECHANISM: "bearer", GEMINI_CLI_CUSTOM_HEADERS: "h", GEMINI_CLI_USE_COMPUTE_ADC: "true", GEMINI_FORCE_FILE_STORAGE: "true", GEMINI_FORCE_ENCRYPTED_FILE_STORAGE: "false", GEMINI_MODEL: "m", GOOGLE_API_KEY: "g", GOOGLE_GENAI_USE_VERTEXAI: "true", CLOUD_SHELL: "true", WSL_DISTRO_NAME: "Ubuntu" },
    qwen: { DASHSCOPE_API_KEY: "d", QWEN_MODEL: "m", QWEN_OAUTH: "o", OPENAI_API_KEY: "a" },
  };
  const session = { GEMINI_CLI: "1", GEMINI_SESSION_ID: "s", GEMINI_CLI_SYSTEM_SETTINGS_PATH: "/s", QWEN_CODE: "1", QWEN_PROJECT_DIR: "/p", CLAUDECODE: "1", GIT_DIR: "/r/.git", SHERIFF_TEST_SECRET: "x" };
  for (const name of ["gemini", "qwen"] as const) {
    const { user, run } = machine(name, { [`${FOLDER[name]}${SETTINGS[name]}`]: JSON.stringify(USER_SETTINGS[name]) });
    const { seen } = run(undefined, { env: { ...allowed[name], ...session, MY_KEY: "a provider's key" } });
    assert.deepEqual(seen.cwd, []);
    // Of the two, only the settings of Qwen Code name the variable of a provider's key.
    assert.equal(seen.env.MY_KEY, name === "qwen" ? "a provider's key" : undefined);
    for (const [key, value] of Object.entries(allowed[name])) assert.equal(seen.env[key], value, key);
    for (const key of Object.keys(session)) assert.equal(seen.env[key], undefined, key);
    // The operating system's keyring is found through the user's home directory.
    assert.equal(seen.env.HOME, user);
    assert.equal(seen.env.GEMINI_CLI_TRUST_WORKSPACE, name === "gemini" ? "true" : undefined);
    for (const key of [...VARIABLES.gemini, ...VARIABLES.qwen]) assert.equal(key in seen.env, (VARIABLES[name] as readonly string[]).includes(key), `${name}: ${key}`);
  }
});

test("@spec s-avvnasjhsfkgajh has Gemini CLI and Qwen Code stop looking for .env and for instruction files at the directory made for the run, so that neither CLI reads a file that another user of the machine has put into the directory for temporary files. The .env in the directory made for the run contains only what the user's own .env contains", () => {
  // As the two CLIs do, the stand-in looks in the working directory and in each directory above it: for the first .env, and for the first .git, which marks the project's root.
  const search = [
    'const { existsSync, realpathSync } = await import("node:fs");',
    'const { dirname, join } = await import("node:path");',
    "const first = (names) => {",
    "  for (let dir = process.cwd(); ; dir = dirname(dir)) {",
    "    for (const name of names) if (existsSync(join(dir, name))) return join(dir, name);",
    "    if (dir === dirname(dir)) return null;",
    "  }",
    "};",
    'const [env, root] = [first([".gemini/.env", ".qwen/.env", ".env"]), first([".git"])];',
    'writeFileSync(user + "/found.json", JSON.stringify({ env: readFileSync(env, "utf8"), real: realpathSync(env), home: realpathSync(own), root: realpathSync(dirname(root)), run: realpathSync(dirname(process.cwd())) }));',
  ].join("\n");
  const cases = [
    ["gemini", {}, ""],
    ["gemini", { ".env": "A=home" }, "A=home"],
    ["gemini", { ".env": "A=home", ".gemini/.env": "A=gemini" }, "A=gemini"],
    ["qwen", {}, ""],
    ["qwen", { ".qwen/.env": "A=qwen" }, "A=qwen"],
  ] as const;
  for (const [name, held, expected] of cases) {
    const shared = mkdtempSync(join(tmpdir(), "sheriff-shared-tmp-"));
    for (const path of [".git/HEAD", ".env", ".gemini/.env", ".qwen/.env"]) {
      mkdirSync(dirname(join(shared, path)), { recursive: true });
      writeFileSync(join(shared, path), "A=planted");
    }
    const { run, held: read } = machine(name, held, search);
    assert.equal(run(undefined, { env: { TMPDIR: shared, TEMP: shared, TMP: shared } }).result.status, "ok");
    const found = JSON.parse(read("found.json"));
    assert.equal(found.env, expected, `${name}: ${JSON.stringify(held)}`);
    assert.equal(found.root, found.run, name);
    // Gemini CLI takes a proxy only from a file of its home directory.
    if (".gemini/.env" in held) assert.equal(found.real, join(found.home, ".gemini", ".env"));
  }
});

test("@spec s-94k7b6r5kf65udf gives the reason that Gemini CLI reports in the JSON object at the end of its standard error, and the one that Qwen Code reports in the last event that it prints", () => {
  const gemini = 'console.error("Error when talking to Gemini API\\n    at x {\\n  status: 400\\n}\\n" + JSON.stringify({ session_id: "s", error: { type: "Error", message: "API key not valid.", code: 400 } }, null, 2));\nprocess.exit(1);';
  assert.deepEqual(machine("gemini", {}, gemini).run().result, { status: "failed", detail: "API key not valid." });
  const qwen = 'console.log(JSON.stringify([{ type: "system" }, { type: "result", is_error: true, error: { message: "[API Error: 400 API key not valid.]" } }]));\nprocess.exit(1);';
  assert.deepEqual(machine("qwen", {}, qwen).run().result, { status: "failed", detail: "[API Error: 400 API key not valid.]" });
});

test("@spec s-wgedv32rdaqca9k ends a run of Gemini CLI or Qwen Code that takes longer than the time limit", () => {
  for (const name of ["gemini", "qwen"] as const) assert.equal(machine(name, {}, ENDLESS).run(undefined, { minutes: 0.05 }).result.status, "timeout");
});
