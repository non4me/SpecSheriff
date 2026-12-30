import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { kindsOfWork } from "../../src/guide.ts";
import { answer, answerSkill, pageOf, projectRoot } from "../../src/mcp.ts";
import { skillsIn } from "../../src/mcp-skills.ts";
import { INSTRUCTIONS, instructionsWith, skillTool, TOOLS, type ToolName } from "../../src/mcp-tools.ts";
import { REPO } from "../repo.ts";
import { recordingSystemCalls } from "../system-calls.ts";

const slashed = (path: string) => realpathSync.native(path).replaceAll("\\", "/");

/** The path of a new folder, written as git writes a path. With `uses`, the folder is the root of a git repository that uses SpecSheriff. With `repository` alone, it is the root of one that does not. */
function folder({ repository = false, uses = false } = {}): string {
  const root = mkdtempSync(join(tmpdir(), "sheriff-mcp-"));
  if (repository || uses) spawnSync("git", ["init", "-q"], { cwd: root });
  if (uses) writeFileSync(join(root, "sheriff.config.json"), "{}\n");
  return slashed(root);
}
const inside = (root: string, name: string) => {
  mkdirSync(join(root, name), { recursive: true });
  return `${root}/${name}`;
};

/** The path of a new linked worktree of the repository at `root`. The worktree contains a `sheriff.config.json`. */
function worktreeOf(root: string): string {
  const linked = join(folder(), "linked");
  const git = (...args: string[]) => assert.equal(spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: root }).status, 0, args.join(" "));
  git("commit", "-q", "--allow-empty", "-m", "first");
  git("worktree", "add", "-q", "--detach", linked);
  writeFileSync(join(linked, "sheriff.config.json"), "{}\n");
  return slashed(linked);
}

/** Runs a tool in a project, where each command prints and exits as `runs` says. Returns the answer and the commands that ran. */
async function call(tool: ToolName, args: Record<string, unknown>, runs: Record<string, { code?: number | null; stdout?: string; stderr?: string }> = {}) {
  const root = folder({ uses: true });
  const ran: string[] = [];
  const said = await answer(tool, args, {
    env: {},
    cwd: root,
    run: async (at, command) => {
      assert.equal(at, root, "at the root of the project's repository");
      ran.push(command.join(" "));
      return { code: 0, stdout: "", stderr: "", ...runs[command[0]!] };
    },
  });
  return { ...said, ran };
}

test("@spec s-5ck7pr66axygaue show, show_linked and guide each run their command and answer with what it prints to its standard output and its standard error", async () => {
  const printed = { show: { stdout: "# a node\n", stderr: "a notice\n" }, guide: { stdout: "# the guidelines\n" } };
  assert.deepEqual(await call("show", { node: "contracts/x" }, printed), { text: "# a node\na notice\n", isError: false, ran: ["show contracts/x"] });
  assert.deepEqual((await call("show_linked", { node: "contracts/x", direction: "outgoing" }, printed)).ran, ["show contracts/x --outgoing"]);
  const incoming = await call("show_linked", { node: "contracts/x", direction: "incoming" }, printed);
  assert.deepEqual(incoming, { text: "# a node\na notice\n", isError: false, ran: ["show contracts/x --incoming"] });
  assert.deepEqual(await call("guide", {}, printed), { text: "# the guidelines\n", isError: false, ran: ["guide"] });
  assert.deepEqual(await call("guide", { for: ["tests", "code"] }, printed), { text: "# the guidelines\n", isError: false, ran: ["guide --for tests,code"] });
  assert.deepEqual((await call("guide", { for: ["commit"] }, printed)).ran, ["guide --for commit"]);
  assert.deepEqual((await call("guide", { sids: ["s-a", "s-b"] }, printed)).ran, ["guide s-a s-b"]);
  // An answer that says that nothing was found would hide that the command printed nothing.
  for (const [tool, args] of [["show", { node: "contracts/x" }], ["show_linked", { node: "contracts/x", direction: "outgoing" }], ["guide", {}]] as const) {
    assert.equal((await call(tool, args)).text, "", tool);
  }
});

test("@spec s-5ck7pr66axygaue check runs sheriff validate, sheriff binding and sheriff citations in this order, whatever each finds, and its findings are not an error", async () => {
  const all = await call("check", {}, { validate: { code: 3, stdout: "a: refused\n" }, binding: { code: 1, stdout: "b: refused\n" }, citations: { code: 1, stdout: "c: refused\n" } });
  assert.deepEqual(all, { text: "a: refused\nb: refused\nc: refused\n", isError: false, ran: ["validate", "binding", "citations"] });
  const reported = await call("check", {}, { validate: { stdout: "a: reported: b\n" } });
  assert.deepEqual([reported.text, reported.isError], ["a: reported: b\n", false]);
});

test("@spec s-5ck7pr66axygaue check says that its commands found nothing to report where they print nothing", async () => {
  const { text, isError } = await call("check", {});
  assert.match(text, /sheriff validate.*sheriff binding.*sheriff citations.*found nothing to report/);
  assert.equal(isError, false);
});

test("@spec s-5ck7pr66axygaue an answer is an error where sheriff show or sheriff guide refuses to run, and where a command that check runs refuses to run or stops with an error", async () => {
  const refuses = { code: 1, stderr: "sheriff: refused\n" };
  for (const [tool, args, command] of [["show", { node: "x" }, "show"], ["show_linked", { node: "x", direction: "incoming" }, "show"], ["guide", {}, "guide"]] as const) {
    const said = await call(tool, args, { [command]: refuses });
    assert.deepEqual([said.text, said.isError], ["sheriff: refused\n", true], tool);
  }
  for (const command of ["validate", "binding", "citations"]) {
    const refused = await call("check", {}, { [command]: refuses });
    assert.deepEqual([refused.isError, refused.ran.length], [true, 3], command);
    const stopped = await call("check", {}, { [command]: { code: null, stderr: `sheriff ${command} was stopped\n` } });
    assert.deepEqual([stopped.isError, stopped.ran.length], [true, 3], command);
  }
  const both = await call("check", {}, { validate: { code: 1, stdout: "a: refused\n" }, binding: refuses });
  assert.deepEqual([both.text, both.isError], ["a: refused\nsheriff: refused\n", true]);
});

test("@spec s-5ck7pr66axygaue an answer is an error where the tool has no project that it may read and where the requested page does not exist", async () => {
  const run = async () => ({ code: 0, stdout: "", stderr: "" });
  assert.equal((await answer("guide", {}, { env: {}, cwd: folder(), run })).isError, true);
  assert.equal((await answer("check", { project: folder({ uses: true }) }, { env: {}, cwd: folder({ uses: true }), run })).isError, true);
  assert.equal((await call("guide", { page: 2 }, { guide: { stdout: "short\n" } })).isError, true);
});

test("@spec s-kfppcmny6fppx6d a tool reads the repository that contains the folder passed in the argument project or, without it, the folder that CLAUDE_PROJECT_DIR names or, with neither, the folder in which the MCP server runs", () => {
  const [passed, named, running] = [folder({ uses: true }), folder({ uses: true }), folder({ uses: true })];
  const env = { CLAUDE_PROJECT_DIR: inside(named, "src") };
  const cwd = inside(running, "src/deep");
  assert.equal(projectRoot("show", inside(passed, "src"), { env, cwd }), passed);
  assert.equal(projectRoot("show", passed, { env, cwd }), passed);
  assert.equal(projectRoot("show", undefined, { env, cwd }), named);
  assert.equal(projectRoot("show", undefined, { env: {}, cwd }), running);
});

test("@spec s-kfppcmny6fppx6d each tool reads the project whose folder the agent passes in the optional argument project", async () => {
  // The harness works in no repository where the agent passes a project, since `check` would otherwise read only the harness's repository.
  const [passed, running, nowhere] = [folder({ uses: true }), folder({ uses: true }), folder()];
  const calls = [["show", { node: "x" }], ["show_linked", { node: "x", direction: "outgoing" }], ["check", {}], ["guide", {}]] as const;
  assert.deepEqual(calls.map(([tool]) => tool).sort(), Object.keys(TOOLS).sort());
  for (const [tool, args] of calls) {
    assert.ok("project" in TOOLS[tool].properties && !(TOOLS[tool].required as string[]).includes("project"), tool);
    for (const [project, cwd, read] of [[passed, nowhere, passed], [undefined, running, running]] as const) {
      const roots = new Set<string>();
      const run = async (root: string) => (roots.add(root), { code: 0, stdout: "", stderr: "" });
      await answer(tool, { ...args, project }, { env: {}, cwd, run });
      assert.deepEqual([...roots], [read], tool);
    }
  }
});

test("@spec s-kfppcmny6fppx6d check reads only the repository that contains the folder that CLAUDE_PROJECT_DIR names or, without it, the folder in which the MCP server runs, and every other tool reads any repository that the agent passes", () => {
  const [named, running, other] = [folder({ uses: true }), folder({ uses: true }), folder({ uses: true })];
  const env = { CLAUDE_PROJECT_DIR: inside(named, "src") };
  const refused = (project: string, surroundings: { env: NodeJS.ProcessEnv; cwd: string }) =>
    assert.throws(() => projectRoot("check", project, surroundings), /check does not read the repository/, project);
  assert.equal(projectRoot("check", undefined, { env, cwd: running }), named);
  assert.equal(projectRoot("check", inside(named, "docs"), { env, cwd: running }), named);
  for (const project of [running, other]) refused(project, { env, cwd: running });
  assert.equal(projectRoot("check", undefined, { env: {}, cwd: running }), running);
  assert.equal(projectRoot("check", running, { env: {}, cwd: inside(running, "src") }), running);
  for (const project of [named, other]) refused(project, { env: {}, cwd: running });
  // git worktree list does not name the working tree of a repository whose git directory is elsewhere.
  const apart = folder();
  spawnSync("git", ["init", "-q", `--separate-git-dir=${folder()}/git`], { cwd: apart });
  writeFileSync(join(apart, "sheriff.config.json"), "{}\n");
  assert.equal(projectRoot("check", apart, { env: {}, cwd: apart }), apart);
  for (const tool of ["show", "show_linked", "guide"] as const) assert.equal(projectRoot(tool, other, { env, cwd: running }), other, tool);
});

test("@spec s-kfppcmny6fppx6d where git fails in the repository in which the harness works, check reads neither that repository nor another one", () => {
  const running = folder({ uses: true });
  writeFileSync(join(running, ".git", "config"), "[broken\n");
  assert.notEqual(spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd: running }).status, 0);
  assert.throws(() => projectRoot("check", running, { env: {}, cwd: running }), /No git repository contains the folder/);
  assert.throws(() => projectRoot("check", folder({ uses: true }), { env: {}, cwd: running }), /check does not read the repository/);
});

test("@spec s-kfppcmny6fppx6d check runs none of its commands in a repository that git refuses to work in because it belongs to another user", async (t) => {
  const root = folder({ uses: true });
  const ran: string[] = [];
  const check = (project?: string) => answer("check", { project }, { env: {}, cwd: root, run: async (_, args) => (ran.push(args[0]!), { code: 0, stdout: "", stderr: "" }) });
  assert.equal((await check()).isError, false);
  assert.deepEqual(ran.splice(0), ["validate", "binding", "citations"]);
  // git then treats every repository as one that belongs to another user, unless the user's configuration names it as safe.
  const set = { GIT_TEST_ASSUME_DIFFERENT_OWNER: "1", GIT_CONFIG_GLOBAL: join(root, "no-such-file") };
  const before = Object.keys(set).map((name) => [name, process.env[name]] as const);
  t.after(() => before.forEach(([name, value]) => (value === undefined ? delete process.env[name] : (process.env[name] = value))));
  Object.assign(process.env, set);
  assert.match(spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd: root, encoding: "utf8" }).stderr, /dubious ownership/);
  for (const project of [undefined, root]) {
    const { text, isError } = await check(project);
    assert.ok(isError && text.includes(`No git repository contains the folder ${root}`), text);
  }
  assert.deepEqual(ran, []);
});

test("@spec s-kfppcmny6fppx6d the MCP server finds the repository that contains the project's folder without running git, whether .git is a folder or a file", async () => {
  const main = folder({ uses: true });
  for (const root of [main, worktreeOf(main)]) {
    // On Windows, git accesses another machine where .git, or a file in it, names one.
    const { result, calls } = await recordingSystemCalls(() => projectRoot("show", inside(root, "src/deep"), { env: {}, cwd: folder() }));
    assert.equal(result, root);
    assert.deepEqual(calls.filter(({ name }) => /^(spawn|exec|fork)/.test(name)), [], root);
  }
});

test("@spec s-kfppcmny6fppx6d check reads each worktree that git worktree list lists in the repository in which the harness works, and not a folder that only claims to be one", () => {
  const main = folder({ uses: true });
  const linked = worktreeOf(main);
  const second = worktreeOf(main);
  for (const cwd of [main, linked]) {
    for (const project of [main, linked, inside(second, "src")]) assert.equal(projectRoot("check", project, { env: {}, cwd }), project.replace(/\/src$/, ""), `${project} from ${cwd}`);
  }
  // git takes this folder for a worktree of the repository, because of the file .git in it.
  const claims = folder();
  writeFileSync(join(claims, ".git"), readFileSync(join(linked, ".git"), "utf8"));
  writeFileSync(join(claims, "sheriff.config.json"), "{}\n");
  assert.equal(projectRoot("show", claims, { env: {}, cwd: main }), claims);
  assert.throws(() => projectRoot("check", claims, { env: {}, cwd: main }), /check does not read the repository/);
});

test("@spec s-kfppcmny6fppx6d where the harness is not working in any repository, check reads any repository that the agent passes", () => {
  const [passed, running, nowhere] = [folder({ uses: true }), folder({ uses: true }), folder()];
  for (const surroundings of [
    { env: {}, cwd: nowhere },
    { env: { CLAUDE_PROJECT_DIR: nowhere }, cwd: running },
  ]) assert.equal(projectRoot("check", passed, surroundings), passed, JSON.stringify(surroundings));
});

test("@spec s-kfppcmny6fppx6d a path in the argument project that is not absolute or, on Windows, does not begin with a drive letter is answered with an error that names the path, and the MCP server does not access the folder", async () => {
  const cwd = folder({ uses: true });
  const share = cwd.replace(/^([a-z]):/i, "//localhost/$1$");
  const machines = [share, share.replaceAll("/", "\\"), "/\\localhost\\share", "\\\\?\\UNC\\localhost\\share", `\\\\?\\${cwd.replaceAll("/", "\\")}`, cwd.replace(/^[a-z]:/i, "")];
  const [relative, letter] = [/is not absolute/, /does not begin with a drive letter/];
  const refused = new Map([["some/project", relative], ...(process.platform === "win32" ? [["C:project", relative] as const, ...machines.map((path) => [path, letter] as const)] : [])]);
  for (const [project, says] of refused) {
    const ran: string[] = [];
    const run = async (_: string, args: string[]) => (ran.push(args[0]!), { code: 0, stdout: "", stderr: "" });
    const { result, calls } = await recordingSystemCalls(() => answer("show", { node: "x", project }, { env: {}, cwd, run }));
    assert.ok(result.isError && says.test(result.text) && result.text.includes(project), `${project}: ${result.text}`);
    assert.deepEqual([calls, ran], [[], []], `${project}: neither a file nor a process is touched`);
  }
  for (const project of [cwd, join(cwd)]) assert.equal(projectRoot("show", project, { env: {}, cwd: folder() }), cwd, project);
});

test("@spec s-kfppcmny6fppx6d in each case in which the MCP server answers with an error, it runs none of the tool's commands", async () => {
  const uses = folder({ uses: true });
  const cases = {
    "the path is not absolute": [{ project: "some/project" }, { env: {}, cwd: uses }],
    "no repository contains the folder": [{ project: folder() }, { env: {}, cwd: uses }],
    "the project does not use SpecSheriff": [{ project: folder({ repository: true }) }, { env: {}, cwd: uses }],
    "check does not read the repository": [{ project: folder({ uses: true }) }, { env: {}, cwd: uses }],
  } as const;
  for (const [name, [args, surroundings]] of Object.entries(cases)) {
    const ran: string[] = [];
    const run = async (_: string, command: string[]) => (ran.push(command[0]!), { code: 0, stdout: "", stderr: "" });
    assert.equal((await answer("check", args, { ...surroundings, run })).isError, true, name);
    assert.deepEqual(ran, [], name);
  }
});

test("@spec s-kfppcmny6fppx6d the error says which case applies and names the folder, and tells the agent to pass the argument project only where the agent has not passed it", () => {
  const uses = folder({ uses: true });
  const [none, without] = [folder(), inside(folder({ repository: true }), "src")];
  const message = (project: string | undefined, cwd = uses, tool: ToolName = "show") => {
    try {
      return assert.fail(projectRoot(tool, project, { env: {}, cwd }));
    } catch (error) {
      return (error as Error).message;
    }
  };
  const pass = /pass the absolute path of the project's folder in the argument project/;
  for (const [folder, says] of [[none, /No git repository contains the folder/], [without, /does not use SpecSheriff.*contains no sheriff\.config\.json/]] as const) {
    for (const said of [message(folder), message(undefined, folder)]) assert.ok(says.test(said) && said.includes(folder), said);
    assert.doesNotMatch(message(folder), pass);
    assert.match(message(undefined, folder), pass);
  }
  assert.match(message(`${none}/no-such-folder`), /No git repository contains the folder .*no-such-folder/);
  assert.match(message("some/project"), /not absolute: some\/project/);
  assert.doesNotMatch(message("some/project"), pass);
  const other = folder({ uses: true });
  const refused = message(inside(other, "src"), uses, "check");
  assert.match(refused, /check does not read the repository/);
  assert.ok(refused.includes(`${other}/src`), refused);
  assert.doesNotMatch(refused, pass);
});

test("@spec s-kfppcmny6fppx6d where check does not read the repository, the error tells the agent to ask the user whether to run the commands of check there with a shell command", () => {
  const other = folder({ uses: true });
  assert.throws(() => projectRoot("check", other, { env: {}, cwd: folder({ uses: true }) }), ({ message }: Error) => {
    assert.match(message, /Ask the user whether to run sheriff validate, sheriff binding and sheriff citations in .* with a shell command\./);
    return message.includes(`in ${other} with a shell command`);
  });
});

/** The text of a page, and the lines that follow that text. */
const parted = (page: string) => page.split(/\n(?=Page \d+ of \d+\.)/) as [string, string];
const bytes = (text: string) => Buffer.byteLength(text);

test("@spec s-j8gy5s39ch8xu2v an answer of up to 19,000 bytes is given whole, and a longer one in pages of as many whole lines as fit into 19,000 bytes", () => {
  const whole = "é".repeat(9_499) + "x\n";
  assert.equal(bytes(whole), 19_000);
  assert.equal(pageOf(whole), whole);
  assert.match(pageOf(`${whole}y`), /^Page 1 of 2\./m, "19,001 bytes");
  const lines = Array.from({ length: 400 }, (_, i) => `line ${i} ${"é".repeat(i % 90)}\n`);
  const text = lines.join("");
  const count = Number(/^Page 1 of (\d+)\./.exec(parted(pageOf(text))[1])![1]);
  const pages = Array.from({ length: count }, (_, i) => parted(pageOf(text, i + 1))[0]);
  assert.ok(count > 1);
  assert.equal(pages.join(""), text);
  pages.forEach((page, i) => {
    assert.ok(page.endsWith("\n") && bytes(page) <= 19_000, `page ${i + 1}`);
    if (i + 1 < count) assert.ok(bytes(page) + bytes(pages[i + 1]!.split("\n")[0]! + "\n") > 19_000, `another line fits into page ${i + 1}`);
  });
});

test("@spec s-j8gy5s39ch8xu2v a line longer than 19,000 bytes is divided between pages, and no character is divided", () => {
  const line = `x${"😀".repeat(12_000)}`;
  const text = `before\n${line}\nafter\n`;
  const pages = [1, 2, 3, 4].map((n) => parted(pageOf(text, n))[0]);
  assert.match(pageOf(text), /^Page 1 of 4\./m);
  assert.equal(pages.map((page, i) => (i === 1 || i === 2 ? page.replace(/\n$/, "") : page)).join(""), text);
  for (const page of pages) assert.ok(bytes(page) <= 19_001 && !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(page), "no character is divided");
});

test("@spec s-j8gy5s39ch8xu2v each page states its number and the number of pages, and each but the last tells the agent how to get the next", () => {
  const text = `${"x".repeat(99)}\n`.repeat(500);
  assert.equal(parted(pageOf(text))[1], "Page 1 of 3. To read on, call this tool again with the same arguments and with page set to 2.");
  assert.equal(pageOf(text), pageOf(text, 1), "without the argument page, the first page");
  assert.equal(parted(pageOf(text, 2))[1], "Page 2 of 3. To read on, call this tool again with the same arguments and with page set to 3.");
  assert.equal(parted(pageOf(text, 3))[1], "Page 3 of 3.");
});

test("@spec s-j8gy5s39ch8xu2v each tool accepts an argument named page, and answers a request for a page that does not exist with an error that states the number of pages", async () => {
  const long = { stdout: `${"x".repeat(99)}\n`.repeat(500) };
  const calls = [["show", { node: "x" }], ["show_linked", { node: "x", direction: "outgoing" }], ["check", {}], ["guide", {}]] as const;
  for (const [tool, args] of calls) {
    assert.ok("page" in TOOLS[tool].properties && !(TOOLS[tool].required as string[]).includes("page"), tool);
    const runs = { show: long, validate: long, guide: long };
    assert.match((await call(tool, { ...args, page: 3 }, runs)).text, /\nPage 3 of 3\.$/, tool);
    for (const page of [0, 4]) {
      const none = await call(tool, { ...args, page }, runs);
      assert.ok(none.isError && /number of pages in the answer is 3/.test(none.text), `${tool}: ${none.text}`);
    }
  }
});

/** The part of a text from `from` up to the next blank line, the next line that starts with a hyphen or the end of the text, whichever comes first. */
const point = (text: string, from: string) => {
  const at = text.indexOf(from);
  assert.ok(at >= 0, `${from}\n${text}`);
  return text.slice(at).split(/\n(?=-|\n)/)[0]!;
};

test("@spec s-kwen5ekfv9hwzev names each case in which an agent calls a tool, both in the instructions and in the tool's description", () => {
  const OUTGOING = ['Call show_linked with direction "outgoing"', '- "outgoing"'] as const;
  const INCOMING = ['Call show_linked with direction "incoming"', '- "incoming"'] as const;
  const cases: Array<[ToolName, instructions: [string, RegExp], description: [string, RegExp]]> = [
    ["show", ["What does this node say?", /Call show\./], ["", /Use it to read a node/]],
    ["show_linked", [OUTGOING[0], /before you write code or a test for a node/], [OUTGOING[1], /before you write code or a test for the node/]],
    ["show_linked", [OUTGOING[0], /to check a new wording against the terms and rules that the node refers to/], [OUTGOING[1], /to check a new wording of the node against what it relies on/]],
    ["show_linked", [INCOMING[0], /before you change or remove a node/], [INCOMING[1], /before you change or remove the node/]],
    ["show_linked", [INCOMING[0], /to see how other nodes implement or refine it/], [INCOMING[1], /first those that implement or refine it.*to see how the node is implemented by other nodes/]],
    ["check", ["Is the specification in order?", /Call check after you change a node, or code or a test that is bound to a node/], ["", /after you change a node, or code or a test that is bound to a node/]],
    ["guide", ["Which guidelines does this work need?", /Before you first do a kind of work in a session, call guide with that kind in "for"/], ["- Before you first do a kind of work in a session", /to learn the guidelines that this work needs\. Pass that kind of work in "for"\./]],
    ["guide", ["What do several nodes say?", /Call guide with their sids in "sids"\./], ["- To read several nodes", /whose sids you know.*Pass their sids in "sids"\./]],
    ["guide", ["How is a node written, changed, approved or implemented in this project?", /Call guide to answer such a question, with the kinds of work that it concerns, if any, in "for"\./], ["- To answer a question", /about how the project keeps and implements its specification\. Pass the kinds of work that the question concerns, if any, in "for"\./]],
  ];
  for (const [tool, [from, told], [part, described]] of cases) {
    assert.match(point(INSTRUCTIONS, from), told);
    const { description } = TOOLS[tool];
    assert.match(part ? point(description, part) : description, described, tool);
  }
});

test("@spec s-kwen5ekfv9hwzev says how to find a sid, both in the instructions and in the descriptions of the tools and their arguments", () => {
  assert.match(INSTRUCTIONS, /neither its sid nor its location, search those files only to find the sid, and then call the tool that answers your question/);
  assert.match(TOOLS.show_linked.description, /does not name its node, search the files in specs\/ for the sid of that node, and then call this tool with the sid/);
  for (const tool of ["show", "show_linked"] as const) assert.match(TOOLS[tool].properties.node.description, /know neither, search the files in specs\/ only to find the sid/, tool);
  assert.match(TOOLS.guide.properties.sids.description, /do not know the sid of a node, search the files in specs\/ only to find it/);
});

test("@spec s-kwen5ekfv9hwzev the description of a tool states what the tool returns and names the tool that the agent may need instead", () => {
  for (const [name, { description }] of Object.entries(TOOLS)) assert.match(description, /\breturns\b/i, name);
  assert.match(TOOLS.show.description, /To read the linked nodes as well, call show_linked/);
  assert.match(TOOLS.show_linked.description, /To read a node alone, call show\./);
  assert.match(TOOLS.guide.description, /To see a node's links too, call show\./);
  assert.match(TOOLS.guide.description, /To find out which nodes a change would concern, call show_linked instead\./);
});

test("@spec s-kwen5ekfv9hwzev the description of an argument states what the agent passes in it and, where the agent may leave it out, when to pass it", () => {
  for (const [name, { properties, required }] of Object.entries(TOOLS)) {
    for (const [argument, { description }] of Object.entries(properties as Record<string, { description: string }>)) {
      assert.match(description, /^(The |"outgoing" for )/, `${name}: ${argument}`);
      if (!(required as string[]).includes(argument)) assert.match(description, /Pass it when|where the answer is divided into pages\. Leave it out in the first call/, `${name}: ${argument}`);
    }
  }
  for (const [name, { properties }] of Object.entries(TOOLS)) {
    assert.match(properties.project.description, /On Windows, the path begins with a drive letter/, name);
    assert.equal(/knows in which repository the session started, the folder must be in that repository or in one of its worktrees/.test(properties.project.description), name === "check", name);
  }
});

test("@spec s-5ck7pr66axygaue the `for` argument of guide accepts one or more of the kinds of work that the schema of a node lists, and its `sids` argument accepts one or more sids", () => {
  const { for: kinds, sids } = TOOLS.guide.properties;
  assert.deepEqual([kinds.type, kinds.items.enum, kinds.minItems], ["array", kindsOfWork(REPO), 1]);
  assert.deepEqual([sids.type, sids.items, sids.minItems], ["array", { type: "string" }, 1]);
  assert.deepEqual(TOOLS.guide.required, [], "the agent may leave out both");
});

test("@spec s-kwen5ekfv9hwzev names each kind of work that an agent can pass to guide, both in the instructions and in the description of the `for` argument", () => {
  for (const kind of kindsOfWork(REPO)) {
    assert.match(point(INSTRUCTIONS, "Which guidelines does this work need?"), new RegExp(`\\b${kind}\\b`), kind);
    assert.ok(TOOLS.guide.properties.for.description.includes(`"${kind}" for `), kind);
  }
});

test("@spec s-kwen5ekfv9hwzev the instructions and the description of each tool are at most 4,096 characters long", () => {
  for (const [name, text] of [["the instructions", INSTRUCTIONS], ...Object.entries(TOOLS).map(([name, t]) => [name, t.description])] as Array<[string, string]>) {
    assert.ok(text.length > 0 && text.length <= 4_096, `${name}: ${text.length}`);
  }
});

/** The path of a new folder for the SpecSheriff tools. The folder contains the skills `draw` and `fold`. */
function toolsWithSkills(): string {
  const tools = folder();
  for (const [name, says] of [["fold", "Fold."], ["draw", 'Run `node "<tools>/dist/npm.js"`, then `node "<tools>/dist/npm.js" show`.']] as const) {
    writeFileSync(join(inside(tools, `skills/${name}`), "SKILL.md"), `---\nname: ${name}\ndescription: How to ${name}. Use it to ${name}.\n---\n\n# ${name}\n\n${says}\n`);
  }
  return tools;
}

test("@spec s-sy7wbwzt98jp2zt skill answers with the text of the skill that the agent names, in which the path to the SpecSheriff tools is written", () => {
  const tools = toolsWithSkills();
  const skills = skillsIn(tools);
  assert.deepEqual(answerSkill(skills, { name: "fold" }), { text: "# fold\n\nFold.\n", isError: false });
  assert.deepEqual(answerSkill(skills, { name: "draw" }), { text: `# draw\n\nRun \`node "${tools}/dist/npm.js"\`, then \`node "${tools}/dist/npm.js" show\`.\n`, isError: false });
});

test("@spec s-sy7wbwzt98jp2zt the path to the SpecSheriff tools is written into a skill with forward slashes and otherwise unchanged, whatever characters it contains", () => {
  const tools = inside(toolsWithSkills(), "a $& folder");
  writeFileSync(join(inside(tools, "skills/draw"), "SKILL.md"), "---\nname: draw\ndescription: How to draw.\n---\n\n<tools>\n");
  for (const path of [tools, tools.replaceAll("/", "\\")]) if (path === tools || process.platform === "win32") assert.equal(skillsIn(path)[0]!.text, `${tools}\n`);
});

test("@spec s-5ck7pr66axygaue skill answers with an error where the npm package contains no skill with the name that the agent passes", () => {
  const skills = skillsIn(toolsWithSkills());
  for (const name of ["paint", "", "../fold", "constructor"]) {
    const { text, isError } = answerSkill(skills, { name });
    assert.ok(isError && text.includes(`no skill named "${name}"`) , text);
  }
});

test("@spec s-j8gy5s39ch8xu2v skill accepts a page argument, and answers a request for a page that does not exist with an error that states the number of pages", () => {
  const tools = toolsWithSkills();
  writeFileSync(join(tools, "skills", "fold", "SKILL.md"), `---\nname: fold\ndescription: How to fold.\n---\n\n${`${"x".repeat(99)}\n`.repeat(500)}`);
  const skills = skillsIn(tools);
  const { properties, required } = skillTool(skills);
  assert.ok("page" in properties && !required.includes("page"));
  assert.match(answerSkill(skills, { name: "fold" }).text, /\nPage 1 of 3\. .*page set to 2\.$/);
  assert.match(answerSkill(skills, { name: "fold", page: 3 }).text, /\nPage 3 of 3\.$/);
  const none = answerSkill(skills, { name: "fold", page: 4 });
  assert.ok(none.isError && /number of pages in the answer is 3/.test(none.text), none.text);
});

test("@spec s-sy7wbwzt98jp2zt the server's instructions and the description of the tool skill name each skill that the npm package contains, with the skill's own description", () => {
  const skills = skillsIn(toolsWithSkills());
  for (const text of [instructionsWith(skills), skillTool(skills).description]) {
    for (const name of ["draw", "fold"]) assert.ok(text.includes(`\n- ${name}: How to ${name}. Use it to ${name}.`), text);
  }
});

test("@spec s-kwen5ekfv9hwzev where the MCP server offers skill, it tells the agent, both in the instructions and in the tool's description, to call skill before doing work for which there is a skill", () => {
  const skills = skillsIn(toolsWithSkills());
  const { description, properties, required } = skillTool(skills);
  const told = instructionsWith(skills);
  assert.ok(told.startsWith(INSTRUCTIONS), "the other cases stay as they are");
  assert.match(told, /Before you do work for which there is a skill, call skill with the skill's name/);
  assert.match(description, /^Returns the text of one of SpecSheriff's skills\./);
  assert.match(description, /Before you do work for which there is a skill, call this tool with the skill's name/);
  assert.match(description, /To read the guidelines, call guide\./, "the tool that the agent may need instead");
  assert.deepEqual([Object.keys(properties), required], [["name", "page"], ["name"]]);
  const { name, page } = properties as Record<string, { description: string }>;
  assert.match(name!.description, /^The name of the skill/);
  assert.match(page!.description, /^The number of the page to return, where the answer is divided into pages\. Leave it out in the first call\./);
});

test("@spec s-kwen5ekfv9hwzev where the MCP server does not offer skill, it names neither that tool nor the case in which an agent calls it", () => {
  assert.deepEqual(skillsIn(folder()), []);
  assert.equal(instructionsWith([]), INSTRUCTIONS);
  for (const text of [INSTRUCTIONS, ...Object.values(TOOLS).map(({ description }) => description)]) assert.doesNotMatch(text, /call skill|there is a skill/i);
});
