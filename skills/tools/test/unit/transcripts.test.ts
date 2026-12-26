import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { antigravityDataDir, aroundQuoted, claudeConfigDir, findQuoted, projectFolderName, type SessionMessage } from "../../src/transcripts.ts";
import { agentWrote, typedIntoAntigravity } from "../antigravity-sessions.ts";

/** A line of a transcript in the form in which Claude Code records a message that the user typed into a session started in the folder given as `cwd`. */
const typed = (cwd: string, text: unknown, fields: Record<string, unknown> = {}) => ({
  type: "user",
  message: { role: "user", content: text },
  timestamp: "2026-12-01T10:00:00.000Z",
  origin: { kind: "human" },
  promptSource: "typed",
  cwd,
  ...fields,
});

/** A line of a transcript in the form in which Claude Code records a message that reaches a session started in the folder given as `cwd` while the agent is working. */
const queued = (cwd: string, prompt: unknown, fields: Record<string, unknown> = {}, line: Record<string, unknown> = {}) => ({
  type: "attachment",
  attachment: { type: "queued_command", prompt, commandMode: "prompt", origin: { kind: "human" }, timestamp: "2026-12-01T10:00:00.000Z", humanTurn: true, ...fields },
  timestamp: "2026-12-01T10:00:00.000Z",
  cwd,
  ...line,
});

/** A project's folder and the path of a configuration directory of Claude Code, both in a new temporary folder; `transcript` creates that directory. */
function setUp() {
  const base = mkdtempSync(join(tmpdir(), "sheriff-transcripts-"));
  const root = join(base, "my project");
  mkdirSync(root);
  return { base, root, config: join(base, "claude") };
}

/** Writes a transcript of the session `session`, with the given lines, into the folder that Claude Code keeps for the working folder `cwd`. */
function transcript(config: string, cwd: string, session: string, lines: object[]): void {
  const dir = join(config, "projects", projectFolderName(cwd));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${session}.jsonl`), lines.map((l) => JSON.stringify({ sessionId: session, ...l })).join("\n") + "\n");
}

test("@spec s-kjb577kk334zqaa derives the name of the folder of a project's transcripts from the project's absolute path with each character other than an ASCII letter or digit replaced by -", () => {
  assert.equal(projectFolderName("D:\\SpecSheriff"), "D--SpecSheriff");
  assert.equal(projectFolderName("/home/me/my_project.v2"), "-home-me-my-project-v2");
  assert.equal(projectFolderName("/home/josé/проект/٣"), "-home-jos" + "-".repeat("é/проект/٣".length));
});

test("@spec s-4mej6ccn7xu3d3p takes Claude Code's configuration directory from CLAUDE_CONFIG_DIR, and uses ~/.claude where that variable is not set", () => {
  assert.equal(claudeConfigDir({ CLAUDE_CONFIG_DIR: "/somewhere/claude" }), "/somewhere/claude");
  assert.equal(claudeConfigDir({}), join(homedir(), ".claude"));
});

test("@spec s-kjb577kk334zqaa finds the quoted message among the messages typed into the project's sessions, in every folder whose name begins with the name that Claude Code gives the project's folder", () => {
  const { base, root, config } = setUp();
  transcript(config, root, "a", [typed(root, "Yes, remove the section.")]);
  const found = findQuoted(root, "Yes, remove the section.", { configDir: config, env: {} });
  assert.deepEqual([found?.text, found?.timestamp, found?.session], ["Yes, remove the section.", "2026-12-01T10:00:00.000Z", "a"]);
  // The transcript of a session started in a folder inside the project is kept in a folder named after that inner folder.
  const inner = join(root, "docs");
  transcript(config, inner, "b", [typed(inner, "Agreed.")]);
  assert.equal(findQuoted(root, "Agreed.", { configDir: config, env: {} })?.session, "b");
  const other = join(base, "other");
  transcript(config, other, "c", [typed(other, "Elsewhere.")]);
  assert.equal(findQuoted(root, "Elsewhere.", { configDir: config, env: {} }), null, "a session of another project");
  transcript(config, other, "d", [typed(root, "Typed after the session moved here.")]);
  assert.equal(findQuoted(root, "Typed after the session moved here.", { configDir: config, env: {} }), null, "a transcript in another project's folder");
  writeFileSync(join(config, "projects", projectFolderName(root), "e.json"), JSON.stringify(typed(root, "In another file.")) + "\n");
  assert.equal(findQuoted(root, "In another file.", { configDir: config, env: {} }), null, "a file that is not a transcript");
});

test("@spec s-kjb577kk334zqaa counts a queued_command attachment as a typed message only where its commandMode is prompt, its origin is human and its line's cwd is the project's folder or a folder inside it, and reads its text from the attachment's prompt", () => {
  const { root, config } = setUp();
  transcript(config, root, "a", [
    queued(root, "согласовано", {}, { timestamp: "2026-12-12T13:18:51.156Z" }),
    queued(root, [{ type: "text", text: "[Image #1] First line." }, { type: "image", source: {} }, { type: "text", text: "Second line." }]),
    queued(root, "from a channel", { origin: { kind: "channel", server: "plugin:telegram:telegram" }, humanTurn: undefined }),
    queued(root, "from another session", { origin: { kind: "peer", name: "TM" }, humanTurn: undefined }),
    queued(root, "a task's notice", { commandMode: "task-notification", origin: { kind: "task-notification" }, humanTurn: undefined }),
    queued(root, "a shell command", { commandMode: "bash" }),
    queued(root, "not a queued command", { type: "queued_reminder" }),
    queued(root, "typed elsewhere", {}, { cwd: join(root, "..", "elsewhere") }),
    queued(join(root, "docs"), "typed mid-turn in a folder inside"),
  ]);
  const found = findQuoted(root, "согласовано", { configDir: config, env: {} });
  assert.deepEqual([found?.text, found?.timestamp, found?.session], ["согласовано", "2026-12-12T13:18:51.156Z", "a"]);
  assert.equal(findQuoted(root, "[Image #1] First line.\nSecond line.", { configDir: config, env: {} })?.text, "[Image #1] First line.\nSecond line.");
  for (const text of ["from a channel", "from another session", "a task's notice", "a shell command", "not a queued command", "typed elsewhere"]) {
    assert.equal(findQuoted(root, text, { configDir: config, env: {} }), null, text);
  }
  assert.equal(findQuoted(root, "typed mid-turn in a folder inside", { configDir: config, env: {} })?.text, "typed mid-turn in a folder inside");
});

test("@spec s-kjb577kk334zqaa counts a line of type user as a typed message only where its origin is human, its promptSource is typed or queued, and its cwd is the project's folder or a folder inside it", () => {
  const { root, config } = setUp();
  transcript(config, root, "a", [
    typed(root, "from a channel", { origin: { kind: "channel", server: "plugin:telegram:telegram" } }),
    typed(root, "a task's notice", { origin: { kind: "task-notification" } }),
    typed(root, "no origin", { origin: undefined }),
    typed(root, "given by a program", { promptSource: "sdk" }),
    typed(root, "said by the agent", { type: "assistant" }),
    typed(root, "typed elsewhere", { cwd: join(root, "..", "elsewhere") }),
    typed(root, "typed in a folder whose name only begins with the project's", { cwd: root + " 2" }),
    typed(root, "queued", { promptSource: "queued" }),
    typed(join(root, "docs"), "typed in a folder inside"),
    typed(join(root, "..notes"), "typed in a folder inside whose name begins with two dots"),
  ]);
  for (const text of ["from a channel", "a task's notice", "no origin", "given by a program", "said by the agent", "typed elsewhere", "typed in a folder whose name only begins with the project's"]) {
    assert.equal(findQuoted(root, text, { configDir: config, env: {} }), null, text);
  }
  assert.equal(findQuoted(root, "queued", { configDir: config, env: {} })?.text, "queued");
  assert.equal(findQuoted(root, "typed in a folder inside", { configDir: config, env: {} })?.text, "typed in a folder inside");
  assert.equal(findQuoted(root, "typed in a folder inside whose name begins with two dots", { configDir: config, env: {} })?.text, "typed in a folder inside whose name begins with two dots");
});

test("@spec s-kjb577kk334zqaa reads the text of a message from its content or from the text parts of its content joined with a line break, and matches it after line breaks are converted to LF and the whitespace at both ends of each text is trimmed", () => {
  const { root, config } = setUp();
  transcript(config, root, "a", [typed(root, [{ type: "text", text: "First line." }, { type: "image", source: {} }, { type: "text", text: "Second line." }])]);
  assert.equal(findQuoted(root, "  First line.\r\nSecond line.\n", { configDir: config, env: {} })?.text, "First line.\nSecond line.");
  assert.equal(findQuoted(root, "First line. Second line.", { configDir: config, env: {} }), null);
  // The recorded text is converted and trimmed too, whichever harness recorded it.
  transcript(config, root, "b", [typed(root, "\n Third line.\r\nFourth line. \r\n")]);
  assert.equal(findQuoted(root, "Third line.\nFourth line.", { configDir: config, env: {} })?.session, "b");
  const data = join(root, "..", "antigravity");
  typedIntoAntigravity(data, [{ display: " Fifth line.\r\nSixth line.\n", workspace: root, conversationId: "c" }]);
  assert.equal(findQuoted(root, "Fifth line.\nSixth line.", { configDir: config, env: { ANTIGRAVITY_APP_DATA_DIR: data } })?.session, "c");
});

test("@spec s-kjb577kk334zqaa takes the latest matching message of the session whose ID is in CLAUDE_CODE_SESSION_ID, if there is one, and otherwise the latest of all the matching messages", () => {
  const { root, config } = setUp();
  transcript(config, root, "earlier", [typed(root, "ok", { timestamp: "2026-12-01T09:00:00.000Z" }), typed(root, "ok", { timestamp: "2026-12-01T09:30:00.000Z" })]);
  transcript(config, root, "later", [typed(root, "ok", { timestamp: "2026-12-02T09:00:00.000Z" })]);
  const here = findQuoted(root, "ok", { configDir: config, env: { CLAUDE_CODE_SESSION_ID: "earlier" } });
  assert.deepEqual([here?.session, here?.timestamp], ["earlier", "2026-12-01T09:30:00.000Z"]);
  const any = findQuoted(root, "ok", { configDir: config, env: {} });
  assert.deepEqual([any?.session, any?.timestamp], ["later", "2026-12-02T09:00:00.000Z"]);
  const none = findQuoted(root, "ok", { configDir: config, env: { CLAUDE_CODE_SESSION_ID: "a session with no such message" } });
  assert.equal(none?.session, "later");
});

test("@spec s-hhdfb9wskj7vzk3 takes the data directory of Antigravity CLI from ANTIGRAVITY_APP_DATA_DIR, and uses ~/.gemini/antigravity-cli where that variable is not set", () => {
  assert.equal(antigravityDataDir({ ANTIGRAVITY_APP_DATA_DIR: "/somewhere/antigravity" }), "/somewhere/antigravity");
  assert.equal(antigravityDataDir({}), join(homedir(), ".gemini", "antigravity-cli"));
});

test("@spec s-hhdfb9wskj7vzk3 finds the quoted message in Antigravity CLI's history.jsonl, where a line with a conversationId and no type, whose workspace is the project's folder or a folder inside it, is a message that a person typed", () => {
  const { base, root, config } = setUp();
  const data = join(base, "antigravity");
  const env = { ANTIGRAVITY_APP_DATA_DIR: data };
  const find = (text: string) => findQuoted(root, text, { configDir: config, env });
  assert.equal(find("Agreed."), null, "Antigravity CLI has written no file yet");
  typedIntoAntigravity(data, [
    { display: "Agreed.", timestamp: Date.parse("2026-12-26T12:00:05.600Z"), workspace: root, conversationId: "c1" },
    { display: "typed in a folder inside", workspace: join(root, "docs"), conversationId: "c2" },
    { display: "pasted\u0000 text\u0000", workspace: root, conversationId: "c1" },
    { display: "before the conversation has an id", workspace: root },
    { display: "/model", workspace: root, conversationId: "c1", type: "slash_command" },
    { display: "typed elsewhere", workspace: join(base, "elsewhere"), conversationId: "c3" },
    { display: "typed in a folder whose name only begins with the project's", workspace: root + " 2", conversationId: "c4" },
    { display: "no folder", conversationId: "c5" },
  ]);
  const found = find("Agreed.");
  assert.deepEqual([found?.text, found?.timestamp, found?.session], ["Agreed.", "2026-12-26T12:00:05.600Z", "c1"]);
  assert.equal(find("typed in a folder inside")?.session, "c2");
  assert.equal(find("pasted text")?.text, "pasted text");
  for (const text of ["before the conversation has an id", "/model", "typed elsewhere", "typed in a folder whose name only begins with the project's", "no folder"]) assert.equal(find(text), null, text);
});

test("@spec s-hhdfb9wskj7vzk3 skips a line of history.jsonl that is not a JSON object, and does not find a prompt that only a transcript of Antigravity CLI records", () => {
  const { base, root, config } = setUp();
  const data = join(base, "antigravity");
  typedIntoAntigravity(data, ["{ cut off", "null", { display: "Agreed.", workspace: root, conversationId: "c1" }]);
  agentWrote(data, "c1", [{ source: "USER_EXPLICIT", type: "USER_INPUT", content: "I choose wording B", created_at: "2026-12-26T12:00:00Z" }]);
  const find = (text: string) => findQuoted(root, text, { configDir: config, env: { ANTIGRAVITY_APP_DATA_DIR: data } });
  assert.equal(find("Agreed.")?.session, "c1");
  assert.equal(find("I choose wording B"), null);
});

test("@spec s-kjb577kk334zqaa takes the latest matching message of the sessions whose IDs are in ANTIGRAVITY_CONVERSATION_ID and CLAUDE_CODE_SESSION_ID, whether one of these variables is set or both are. Where those sessions have no matching message, it takes the latest one that Claude Code or Antigravity CLI recorded", () => {
  const { base, root, config } = setUp();
  const data = join(base, "antigravity");
  const at = (time: string) => Date.parse(`2026-12-${time}.000Z`);
  typedIntoAntigravity(data, [
    { display: "ok", timestamp: at("01T09:00:00"), workspace: root, conversationId: "here" },
    { display: "ok", timestamp: at("01T09:30:00"), workspace: root, conversationId: "here" },
    { display: "ok", timestamp: at("03T09:00:00"), workspace: root, conversationId: "later" },
  ]);
  transcript(config, root, "claude", [typed(root, "ok", { timestamp: "2026-12-01T10:00:00.000Z" })]);
  const find = (env: Record<string, string>) => {
    const found = findQuoted(root, "ok", { configDir: config, env: { ANTIGRAVITY_APP_DATA_DIR: data, ...env } });
    return [found?.session, found?.timestamp];
  };
  assert.deepEqual(find({ ANTIGRAVITY_CONVERSATION_ID: "here" }), ["here", "2026-12-01T09:30:00.000Z"]);
  assert.deepEqual(find({ CLAUDE_CODE_SESSION_ID: "claude" }), ["claude", "2026-12-01T10:00:00.000Z"]);
  assert.deepEqual(find({ ANTIGRAVITY_CONVERSATION_ID: "here", CLAUDE_CODE_SESSION_ID: "claude" }), ["claude", "2026-12-01T10:00:00.000Z"]);
  assert.deepEqual(find({ ANTIGRAVITY_CONVERSATION_ID: "later", CLAUDE_CODE_SESSION_ID: "claude" }), ["later", "2026-12-03T09:00:00.000Z"]);
  assert.deepEqual(find({ ANTIGRAVITY_CONVERSATION_ID: "here", CLAUDE_CODE_SESSION_ID: "a session with no such message" }), ["here", "2026-12-01T09:30:00.000Z"]);
  assert.deepEqual(find({ ANTIGRAVITY_CONVERSATION_ID: "a session with no such message" }), ["later", "2026-12-03T09:00:00.000Z"]);
  assert.deepEqual(find({}), ["later", "2026-12-03T09:00:00.000Z"]);
  // A variable names a session of its own harness only.
  assert.deepEqual(find({ CLAUDE_CODE_SESSION_ID: "here" }), ["later", "2026-12-03T09:00:00.000Z"]);
});

/** The messages around the message with the text `quote` that a person typed into Antigravity CLI. Each is given as the initial of its author followed by its text. */
function aroundInAntigravity(root: string, data: string, quote: string) {
  const env = { ANTIGRAVITY_APP_DATA_DIR: data };
  const around = aroundQuoted(root, findQuoted(root, quote, { configDir: join(data, "none"), env })!);
  const texts = (messages: SessionMessage[]) => messages.map((m) => `${m.from.kind[0]}: ${m.text}`);
  return { before: texts(around.before), after: texts(around.after), channel: texts(around.channel), agentUnavailable: around.agentUnavailable, times: [...around.before, ...around.after].map((m) => m.timestamp) };
}

test("@spec s-ww3xw6dqee2uequ takes the agent's messages from the lines of the session's transcript whose source is MODEL, whose type is PLANNER_RESPONSE and whose content is not empty, and the person's messages from the lines of history.jsonl with the same conversationId", () => {
  const { base, root } = setUp();
  const data = join(base, "antigravity");
  const at = (time: string) => Date.parse(`2026-12-26T${time}Z`);
  typedIntoAntigravity(data, [
    { display: "Change the limit.", timestamp: at("12:00:00.000"), workspace: root, conversationId: "c1" },
    { display: "typed into another session", timestamp: at("12:00:15.000"), workspace: root, conversationId: "c2" },
    { display: "Agreed.", timestamp: at("12:00:20.000"), workspace: root, conversationId: "c1" },
    { display: "Thanks.", timestamp: at("12:00:40.000"), workspace: root, conversationId: "c1" },
  ]);
  const model = (created_at: string, content: unknown, more: object = {}) => ({ source: "MODEL", type: "PLANNER_RESPONSE", created_at, content, ...more });
  agentWrote(data, "c1", [
    { source: "USER_EXPLICIT", type: "USER_INPUT", created_at: "2026-12-26T12:00:00Z", content: "<USER_REQUEST>\nChange the limit.\n</USER_REQUEST>" },
    model("2026-12-26T12:00:02Z", "Ten minutes?"),
    model("2026-12-26T12:00:03Z", ""),
    model("2026-12-26T12:00:04Z", undefined, { tool_calls: [{ name: "run_command" }] }),
    { source: "MODEL", type: "RUN_COMMAND", created_at: "2026-12-26T12:00:05Z", content: "the output of a command" },
    { source: "SYSTEM", type: "PLANNER_RESPONSE", created_at: "2026-12-26T12:00:06Z", content: "written by the system" },
    "{ cut off",
    model("2026-12-26T12:00:30Z", "The limit is set."),
  ]);
  agentWrote(data, "c2", [model("2026-12-26T12:00:16Z", "written in another session")]);
  assert.deepEqual(aroundInAntigravity(root, data, "Agreed."), {
    before: ["a: Ten minutes?"],
    after: ["a: The limit is set.", "u: Thanks."],
    channel: [],
    agentUnavailable: false,
    times: ["2026-12-26T12:00:02Z", "2026-12-26T12:00:30Z", "2026-12-26T12:00:40.000Z"],
  });
});

test("@spec s-ww3xw6dqee2uequ orders the messages by whole seconds, puts typed messages before the agent's where the times are equal, and keeps messages by the same author with equal times in the order of their lines", () => {
  const { base, root } = setUp();
  const data = join(base, "antigravity");
  const at = (time: string) => Date.parse(`2026-12-26T${time}Z`);
  typedIntoAntigravity(data, [
    { display: "First.", timestamp: at("12:00:01.000"), workspace: root, conversationId: "c1" },
    { display: "agreed", timestamp: at("12:00:05.600"), workspace: root, conversationId: "c1" },
    { display: "one more thing", timestamp: at("12:00:05.900"), workspace: root, conversationId: "c1" },
  ]);
  const model = (created_at: string, content: string) => ({ source: "MODEL", type: "PLANNER_RESPONSE", created_at, content });
  // The transcript keeps the lines in the order in which the messages were finished, so a message that the agent began earlier can come later in it.
  agentWrote(data, "c1", [
    model("2026-12-26T12:00:05Z", "Starting the release"),
    model("2026-12-26T12:00:05Z", "The release is out"),
    model("2026-12-26T12:00:04Z", "Shall I start the release?"),
  ]);
  const { before, after } = aroundInAntigravity(root, data, "agreed");
  assert.deepEqual(before, ["a: Shall I start the release?"]);
  assert.deepEqual(after, ["u: one more thing", "a: Starting the release", "a: The release is out"]);
});

test("@spec s-ww3xw6dqee2uequ says that the agent's messages are not available where the session has no transcript, and still gives the messages that the person typed", () => {
  const { base, root } = setUp();
  const data = join(base, "antigravity");
  typedIntoAntigravity(data, [
    { display: "Agreed.", timestamp: 1_000, workspace: root, conversationId: "c1" },
    { display: "No, wait.", timestamp: 2_000, workspace: root, conversationId: "c1" },
  ]);
  const { before, after, agentUnavailable } = aroundInAntigravity(root, data, "Agreed.");
  assert.deepEqual([before, after, agentUnavailable], [[], ["u: No, wait."], true]);
});

/** Writes, in the home folder `home`, the record that the plugin for OpenCode and Pi keeps of the session `session`. A line without a time gets one. */
function record(home: string, harness: "opencode" | "pi", session: string, lines: Array<Record<string, unknown> | string>): void {
  const dir = join(home, ".specsheriff", "sessions", harness);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${session}.jsonl`), lines.map((l) => (typeof l === "string" ? l : JSON.stringify({ time: "2026-12-26T12:00:00.000Z", ...l })) + "\n").join(""));
}

test("@spec s-kjb577kk334zqaa finds the quoted message in the records that the plugin for OpenCode and Pi keeps, where a line whose author is person and whose cwd is the project's folder or a folder inside it is a message that a person typed", () => {
  for (const harness of ["opencode", "pi"] as const) {
    const { base, root, config } = setUp();
    const find = (text: string) => findQuoted(root, text, { configDir: config, env: { ANTIGRAVITY_APP_DATA_DIR: join(base, "antigravity") }, home: base });
    assert.equal(find("Agreed."), null, "the plugin has kept no record yet");
    record(base, harness, "s1", [
      { author: "agent", cwd: root, text: "Shall I raise the limit?" },
      { author: "person", time: "2026-12-26T12:00:05.600Z", cwd: root, text: "Agreed.\r\n" },
      { author: "person", cwd: join(root, "docs"), text: "typed in a folder inside" },
      { author: "person", cwd: join(base, "elsewhere"), text: "typed elsewhere" },
      { author: "person", cwd: root + " 2", text: "typed in a folder whose name only begins with the project's" },
      { author: "person", cwd: "", text: "no folder" },
      { author: "program", cwd: root, text: "another author" },
      { cwd: root, text: "no author" },
      "{ cut off",
    ]);
    const found = find("Agreed.");
    assert.deepEqual([found?.harness, found?.session, found?.timestamp, found?.text], [harness, "s1", "2026-12-26T12:00:05.600Z", "Agreed.\r\n"]);
    assert.equal(find("typed in a folder inside")?.session, "s1");
    for (const text of ["Shall I raise the limit?", "typed elsewhere", "typed in a folder whose name only begins with the project's", "no folder", "another author", "no author"]) assert.equal(find(text), null, `${harness}: ${text}`);
  }
});

test("@spec s-kjb577kk334zqaa takes the latest matching message from the sessions whose IDs are in OPENCODE_SESSION_ID, PI_SESSION_ID and the variables of the other harnesses, whichever of these variables are set. Where those sessions have no matching message, it takes the latest of all the matching messages", () => {
  const { base, root, config } = setUp();
  const at = (time: string) => `2026-12-${time}.000Z`;
  const ok = (time: string) => ({ author: "person", cwd: root, text: "ok", time: at(time) });
  record(base, "opencode", "here", [ok("01T09:00:00"), ok("01T09:30:00")]);
  record(base, "pi", "p", [ok("01T10:00:00")]);
  record(base, "opencode", "later", [ok("03T09:00:00")]);
  transcript(config, root, "c", [typed(root, "ok", { timestamp: at("01T09:45:00") })]);
  const find = (env: Record<string, string>) => {
    const found = findQuoted(root, "ok", { configDir: config, env: { ANTIGRAVITY_APP_DATA_DIR: join(base, "antigravity"), ...env }, home: base });
    return [found?.harness, found?.session, found?.timestamp];
  };
  assert.deepEqual(find({ OPENCODE_SESSION_ID: "here" }), ["opencode", "here", at("01T09:30:00")]);
  assert.deepEqual(find({ PI_SESSION_ID: "p" }), ["pi", "p", at("01T10:00:00")]);
  assert.deepEqual(find({ OPENCODE_SESSION_ID: "here", CLAUDE_CODE_SESSION_ID: "c" }), ["claude", "c", at("01T09:45:00")]);
  assert.deepEqual(find({ OPENCODE_SESSION_ID: "here", CLAUDE_CODE_SESSION_ID: "c", PI_SESSION_ID: "p" }), ["pi", "p", at("01T10:00:00")]);
  assert.deepEqual(find({ OPENCODE_SESSION_ID: "a session with no such message" }), ["opencode", "later", at("03T09:00:00")]);
  assert.deepEqual(find({}), ["opencode", "later", at("03T09:00:00")]);
  // A variable names a session of its own harness only.
  assert.deepEqual(find({ PI_SESSION_ID: "here" }), ["opencode", "later", at("03T09:00:00")]);
});

test("@spec s-29zm96b52k276p3 takes the messages around a message typed into OpenCode or Pi from the record of the session in which it was typed, orders them by their time, and keeps messages with the same time in the order of their lines", () => {
  for (const harness of ["opencode", "pi"] as const) {
    const { base, root, config } = setUp();
    const said = (author: "person" | "agent", second: string, text: string, cwd = root) => ({ author, cwd, text, time: `2026-12-26T12:00:${second}Z` });
    record(base, harness, "s1", [
      said("agent", "00.000", "before the previous message"),
      said("person", "01.000", "Change the limit."),
      said("agent", "03.000", "Ten minutes?"),
      said("person", "05.000", "Agreed."),
      said("agent", "02.000", "Let me see."),
      said("agent", "05.000", "written at the same time, on a later line"),
      "{ cut off",
      said("person", "07.000", "Stop.", join(base, "elsewhere")),
      said("agent", "06.000", "The limit is set."),
    ]);
    record(base, harness, "s2", [said("agent", "04.000", "written in another session")]);
    const around = aroundQuoted(root, findQuoted(root, "Agreed.", { configDir: config, env: { ANTIGRAVITY_APP_DATA_DIR: join(base, "antigravity") }, home: base })!);
    const texts = (messages: SessionMessage[]) => messages.map((m) => `${m.from.kind[0]}: ${m.text}`);
    assert.deepEqual(texts(around.before), ["a: Let me see.", "a: Ten minutes?"], harness);
    assert.deepEqual(texts(around.after), ["a: written at the same time, on a later line", "a: The limit is set.", "u: Stop."], harness);
    assert.deepEqual([around.channel, around.agentUnavailable, around.after[1]!.timestamp], [[], false, "2026-12-26T12:00:06.000Z"]);
  }
});
