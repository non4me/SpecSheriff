// The MCP server of the SpecSheriff tools, `sheriff mcp` (s-5ck7pr66axygaue). An agent's harness starts it and exchanges the messages
// of the Model Context Protocol with it over standard input and standard output.
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fromJsonSchema, McpServer } from "#mcp";
import { memorySkillFiles, SkillsExtension } from "#mcp/skills";
import { serveStdio } from "#mcp/stdio";
import { git } from "./diff.ts";
import { type Skill, skillsIn } from "./mcp-skills.ts";
import { instructionsWith, type SkillArguments, skillTool, type ToolArguments, type ToolDeclaration, type ToolName, TOOLS } from "./mcp-tools.ts";
import { PLUGIN_ROOT } from "./plugin.ts";
import { real, repositoryRoot, within } from "./repository.ts";

/** What a command of the SpecSheriff tools printed, and its exit code, which is null where the command did not run to completion. */
interface Run {
  code: number | null;
  stdout: string;
  stderr: string;
}

/** Where the MCP server runs, and how it runs a command, `sheriff <args>`, at the root of a project's repository. */
export interface Surroundings {
  env: NodeJS.ProcessEnv;
  cwd: string;
  run(root: string, args: string[]): Promise<Run>;
}

/**
 * Runs a command of the SpecSheriff tools in a process of its own, from the same copy of the tools as the MCP server. Each command
 * therefore reads the specification, its schema and the settings anew, however long the MCP server has been running.
 */
export function runSheriff(root: string, args: string[]): Promise<Run> {
  return new Promise((done) => {
    const run: Run = { code: null, stdout: "", stderr: "" };
    const child = spawn(process.execPath, [...process.execArgv, process.argv[1]!, ...args], { cwd: root, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    child.stdout.setEncoding("utf8").on("data", (text: string) => (run.stdout += text));
    child.stderr.setEncoding("utf8").on("data", (text: string) => (run.stderr += text));
    child.on("error", (error) => done({ ...run, stderr: `${run.stderr}sheriff ${args[0]} could not start: ${error.message}\n` }));
    child.on("close", (code, signal) => done(signal ? { ...run, stderr: `${run.stderr}sheriff ${args[0]} was stopped by ${signal}\n` } : { ...run, code }));
  });
}

/** The commands that a tool runs, in the order in which it runs them. */
function commandsOf(tool: ToolName, { node, direction }: ToolArguments): string[][] {
  if (tool === "show") return [["show", node!]];
  if (tool === "show_linked") return [["show", node!, `--${direction}`]];
  return tool === "check" ? [["validate"], ["binding"], ["citations"]] : [["guide"]];
}

/**
 * Whether a command refused to run or stopped with an error. It then exits with a code other than 0 and says why on its standard error.
 * A check that has found something exits with such a code too, but prints what it has found to its standard output.
 */
const failed = ({ code, stderr }: Run) => code === null || (code !== 0 && stderr !== "");

/**
 * Whether `root` is the root of the working tree at `own` or of another worktree of the same repository. git runs in `own`, because the
 * `.git` file of any folder can claim that the folder is a worktree of that repository.
 */
function sameRepository(root: string, own: string): boolean {
  const listed = git(own, "worktree", "list", "--porcelain").out.split(/\r?\n/).filter((line) => line.startsWith("worktree "));
  return [own, ...listed.map((line) => line.slice("worktree ".length))].some((path) => real(path) === real(root));
}

/**
 * The root of the repository that a tool reads (s-kfppcmny6fppx6d). `project` is the folder that the agent passed, if it passed one.
 * The script that starts the MCP server of a plugin sets SPECSHERIFF_PLUGIN_ROOT to the path of the plugin's folder.
 */
export function projectRoot(tool: ToolName, project: string | undefined, { env, cwd }: Pick<Surroundings, "env" | "cwd">): string {
  const pass = project === undefined ? " Call the tool again and pass the absolute path of the project's folder in the argument project." : "";
  if (project !== undefined && !isAbsolute(project)) throw new Error(`The path in the argument project is not absolute: ${project}`);
  // On Windows, a path without a drive letter can name another machine, and merely accessing it can send the user's credentials there.
  if (project !== undefined && process.platform === "win32" && !/^[a-z]:/i.test(project)) throw new Error(`The path in the argument project does not begin with a drive letter, as C:\\ does: ${project}`);
  const inPlugin = env.SPECSHERIFF_PLUGIN_ROOT && within(cwd, env.SPECSHERIFF_PLUGIN_ROOT);
  const given = env.CLAUDE_PROJECT_DIR || (inPlugin ? null : cwd);
  const folder = project ?? given;
  if (folder === null) throw new Error(`The MCP server does not know which project you are working on.${pass}`);
  const root = repositoryRoot(folder);
  if (!root) throw new Error(`No git repository contains the folder ${folder}.${pass}`);
  if (!existsSync(join(root, "sheriff.config.json"))) throw new Error(`The folder ${folder} is in a project that does not use SpecSheriff: the root of its repository, ${root}, contains no sheriff.config.json.${pass}`);
  // check runs commands that the repository names, so an agent misled by a text that it has read must not choose the repository.
  const own = tool === "check" && project !== undefined && given !== null ? repositoryRoot(given) : null;
  if (own && !sameRepository(root, own)) {
    throw new Error(`check does not read the repository ${root}, which contains the folder ${folder}. It runs commands that a repository names, so it reads only the repository in which this session is running, ${own}, and the worktrees of that repository. Ask the user whether to run sheriff validate, sheriff binding and sheriff citations in ${root} with a shell command.`);
  }
  // git refuses to work in a repository that belongs to another user of the computer, because that user chooses the commands that it names.
  if (tool === "check") {
    const { ok, out } = git(root, "rev-parse", "--show-toplevel");
    if (!ok || real(out.trim()) !== real(root)) throw new Error(`No git repository contains the folder ${folder}, because git refuses to work in ${root} or names another folder as the root.${pass}`);
  }
  return root;
}

/** The maximum length of a page, in bytes of UTF-8 (s-j8gy5s39ch8xu2v). Copilot CLI passes an answer to the agent whole only if the answer is no longer than 20 KiB. */
const PAGE = 19_000;

/** A line or, where the line is longer than a page, the parts into which it is divided. No character is divided. */
function divided(line: string): string[] {
  if (Buffer.byteLength(line) <= PAGE) return [line];
  const parts = [""];
  let size = 0;
  for (const character of line) {
    const more = Buffer.byteLength(character);
    if (size + more > PAGE) {
      parts.push("");
      size = 0;
    }
    parts[parts.length - 1] += character;
    size += more;
  }
  return parts;
}

/** Page `number` of `text`, followed by what the agent is told about the other pages. Where the whole text fits on one page, the text alone. */
export function pageOf(text: string, number = 1): string {
  const pages = [""];
  let size = 0;
  for (const line of text.split(/(?<=\n)/).flatMap(divided)) {
    const more = Buffer.byteLength(line);
    if (size + more > PAGE) {
      pages.push("");
      size = 0;
    }
    pages[pages.length - 1] += line;
    size += more;
  }
  const page = pages[number - 1];
  if (page === undefined) throw new Error(`There is no page ${number}. The number of pages in the answer is ${pages.length}.`);
  if (pages.length === 1) return page;
  const next = number < pages.length ? ` To read on, call this tool again with the same arguments and with page set to ${number + 1}.` : "";
  return `${page}${page.endsWith("\n") ? "" : "\n"}\nPage ${number} of ${pages.length}.${next}`;
}

/** What a tool answers, and whether the answer is an error. */
interface Answer {
  text: string;
  isError: boolean;
}

/** What the tool `skill` answers (s-sy7wbwzt98jp2zt). It reads no project. */
export function answerSkill(skills: Skill[], { name, page }: SkillArguments): Answer {
  try {
    const skill = skills.find((s) => s.name === name);
    if (!skill) throw new Error(`There is no skill named "${name}". The skills are: ${skills.map((s) => s.name).join(", ")}.`);
    return { text: pageOf(skill.text, page), isError: false };
  } catch (error) {
    return { text: (error as Error).message, isError: true };
  }
}

/** What every tool other than `skill` answers. */
export async function answer(tool: ToolName, args: ToolArguments, surroundings: Surroundings): Promise<Answer> {
  try {
    const root = projectRoot(tool, args.project, surroundings);
    const runs: Run[] = [];
    for (const command of commandsOf(tool, args)) runs.push(await surroundings.run(root, command));
    const printed = runs.map((run) => run.stdout + run.stderr).join("");
    return { text: pageOf(printed || (tool === "check" ? "sheriff validate, sheriff binding and sheriff citations found nothing to report." : ""), args.page), isError: runs.some(failed) };
  } catch (error) {
    return { text: (error as Error).message, isError: true };
  }
}

/** The folder of the SpecSheriff tools that run this server. */
const tools = dirname(dirname(fileURLToPath(import.meta.url)));

/**
 * Starts the MCP server on the standard input and the standard output of this process. It runs until its standard input is closed.
 *
 * A harness that runs a SpecSheriff plugin has the plugin's own skills. So the server gives skills only where the SpecSheriff tools that run it come
 * directly from the npm package. It gives them to the agent through the tool `skill`, and to the harness through the Skills extension of MCP (s-w5y62j9zkt6u9a9).
 */
export async function serveMcp(): Promise<void> {
  const { version } = JSON.parse(readFileSync(join(tools, "package.json"), "utf8")) as { version: string };
  const skills = PLUGIN_ROOT === null ? skillsIn(tools) : [];
  const files = Object.fromEntries(skills.map(({ name, file }) => [`${name}/SKILL.md`, file]));
  const extensions = skills.length > 0 ? [await SkillsExtension.load(memorySkillFiles(files), { strict: true })] : [];
  serveStdio(() => {
    const server = new McpServer({ name: "specsheriff", version }, { instructions: instructionsWith(skills), extensions });
    const register = <Args>(name: string, { title, hints, description, properties, required }: ToolDeclaration, reply: (args: Args) => Answer | Promise<Answer>) => {
      const inputSchema = fromJsonSchema<Args>({ type: "object", properties, required, additionalProperties: false });
      server.registerTool(name, { title, description, inputSchema, annotations: { title, ...hints } }, async (args) => {
        const { text, isError } = await reply(args as Args);
        return { content: [{ type: "text", text }], ...(isError ? { isError } : {}) };
      });
    };
    for (const [name, tool] of Object.entries(TOOLS)) {
      register<ToolArguments>(name, tool, (args) => answer(name as ToolName, args, { env: process.env, cwd: process.cwd(), run: runSheriff }));
    }
    if (skills.length > 0) register<SkillArguments>("skill", skillTool(skills), (args) => answerSkill(skills, args));
    return server;
  });
}
