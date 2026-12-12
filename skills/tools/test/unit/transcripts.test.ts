import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { claudeConfigDir, findQuoted, projectFolderName } from "../../src/transcripts.ts";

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
