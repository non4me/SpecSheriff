// What the MCP server (s-5ck7pr66axygaue) tells a harness and an agent about itself and its tools. Not every harness passes both
// the instructions and the descriptions to the agent, so each of the two names every case in which the agent is to call a tool
// (s-kwen5ekfv9hwzev). Each is at most 4,096 characters long, the length at which Claude Code cuts such a text.
import type { Skill } from "./mcp-skills.ts";

/** The arguments that an agent can pass to a tool. `node` and `direction` are given wherever the tool's schema requires them. */
export interface ToolArguments {
  node?: string;
  direction?: "outgoing" | "incoming";
  project?: string;
  page?: number;
}

/** The arguments that an agent can pass to the tool `skill`. */
export interface SkillArguments {
  name: string;
  page?: number;
}

/** What the MCP server declares about one of its tools: its title, its hints (s-93esspm958ur235), its description and the JSON Schema of each argument. */
export interface ToolDeclaration {
  title: string;
  hints: { readOnlyHint: boolean; destructiveHint?: boolean };
  description: string;
  properties: Record<string, object>;
  required: string[];
}

export const INSTRUCTIONS = `SpecSheriff keeps this project's specification as nodes: rules, terms and sections. Each node has a permanent identifier, its sid, such as s-2dhbqy43tcm6qj2, and links to other nodes. To read a node, use these tools rather than the files in specs/. If you know neither its sid nor its location, search those files only to find the sid, and then call the tool that answers your question. The files name the nodes linked to a node only by their sids, whereas show_linked returns the text of each of them.

Call the tool that answers your question:
- What does this node say? Call show.
- What does this node rely on? Call show_linked with direction "outgoing". It returns the node itself too, so there is no need to call show first. Do so before you write code or a test for a node, and to check a new wording against the terms and rules that the node refers to.
- What relies on this node? Call show_linked with direction "incoming". It, too, returns the node itself. Do so before you change or remove a node, and to see how other nodes implement or refine it.
- Is the specification in order? Call check after you change a node, or code or a test that is bound to a node.
- How is a node written, changed, approved or implemented in this project? Call guide to answer such a question, and once in a session, before you first write or change a node, or code or a test that is bound to a node. Skip it if you have already read the guidelines in this session, for example through the skill spec. You do not need it to read nodes or to find out which nodes a change would concern.`;

const project = {
  type: "string",
  description: "The absolute path of the project's folder, or of any folder inside it. On Windows, the path begins with a drive letter. Pass it when an error asks for it, or when you work in a folder other than the one in which the session started, such as a git worktree. Otherwise, leave it out.",
};
/** `check` runs commands named by the repository that it reads, so it does not read every repository (s-kfppcmny6fppx6d). */
const checked = {
  ...project,
  description: `${project.description} If the MCP server knows in which repository the session started, the folder must be in that repository or in one of its worktrees.`,
};
const page = { type: "integer", description: "The number of the page to return, where the answer is divided into pages. Leave it out in the first call. Each page says whether another one follows." };
/** An example of a location. It is assembled from its parts because the SpecSheriff tools refuse a location that is written out in the code. */
const LOCATION = ["_guidelines", "spec", "8.5"].join("/");
const node = {
  type: "string",
  description: `The node's sid, such as s-2dhbqy43tcm6qj2, or its location, such as ${LOCATION}. The specification cites a node as §<sid>: pass the sid without the §. If you know neither, search the files in specs/ only to find the sid.`,
};

export const TOOLS = {
  show: {
    title: "Show a node",
    hints: { readOnlyHint: true },
    description: `Returns one node of the project's specification: its text, its reason, its other values, and a list of its links. Use it to read a node whose sid or location you know, for example from a comment in the code, a commit message or another node. The list of links names each linked node by its sid, location and title, without its text. To read the linked nodes as well, call show_linked instead of calling show for each of them.`,
    properties: { node, project, page },
    required: ["node"],
  },
  show_linked: {
    title: "Show a node with its linked nodes",
    hints: { readOnlyHint: true },
    description: `Returns one node of the project's specification, as show does, followed by the full text of the nodes linked to it in one direction. There is no need to call show for the node first.

Choose the direction by your question:
- "outgoing": what does this node rely on? Returns the nodes that it refers to: the terms and rules that it uses and the rule that it implements. Use it before you write code or a test for the node, and to check a new wording of the node against what it relies on.
- "incoming": what relies on this node, and what would a change to it affect? Returns the nodes that refer to it, first those that implement or refine it. Use it before you change or remove the node, because these nodes may then be wrong, and to see how the node is implemented by other nodes.

If the task describes a rule but does not name its node, search the files in specs/ for the sid of that node, and then call this tool with the sid instead of reading on in the files. The files name the linked nodes only by their sids, so it is easy to miss one there.

To answer both questions, call it once for each direction. It returns only the nodes linked directly. To read a node alone, call show.`,
    properties: {
      node,
      direction: { type: "string", enum: ["outgoing", "incoming"], description: '"outgoing" for the nodes that this node refers to (what it relies on), "incoming" for the nodes that refer to this node (what relies on it).' },
      project,
      page,
    },
    required: ["node", "direction"],
  },
  check: {
    title: "Check the specification",
    // It runs in a shell the commands that sheriff.config.json names as the project's own checks, and they may change anything.
    hints: { readOnlyHint: false, destructiveHint: true },
    description: `Checks the project's specification, and the code and the tests bound to it, and returns every problem found, each with the node or the file that it concerns. Use it after you change a node, or code or a test that is bound to a node, and before you commit. A problem in the answer is not a failure of the tool. Correct what you can and call check again, and tell the user what only an owner of the specification can settle. Besides its own checks, it runs the commands that the project's sheriff.config.json names as the project's own checks. It takes no node, because it always checks the whole specification.`,
    properties: { project: checked, page },
    required: [],
  },
  guide: {
    title: "Print the guidelines",
    hints: { readOnlyHint: true },
    description: `Returns the guidelines that the project follows: how a node is written, changed and approved, and how tests and code are bound to it. Use it once in a session, before you first write or change a node, or code or a test that is bound to a node, and to answer a question about how the project keeps and implements its specification. The answer is long and comes in pages: read every page before you start that work. Skip it if you have already read the guidelines in this session, for example through the skill spec. You do not need it to read nodes or to find out which nodes a change would concern. It does not return the project's rules about its own system. To read one of those, call show.`,
    properties: { project, page },
    required: [],
  },
} satisfies Record<string, ToolDeclaration>;

export type ToolName = keyof typeof TOOLS;

/** The list of `skills` in the server's instructions and in the description of the tool `skill`. */
const listed = (skills: Skill[]) => skills.map(({ name, description }) => `- ${name}: ${description}`).join("\n");

/** The instructions of an MCP server that offers `skills` through the tool `skill`. Where there are none, they mention neither the tool nor when to call it. */
export const instructionsWith = (skills: Skill[]) =>
  skills.length === 0 ? INSTRUCTIONS : `${INSTRUCTIONS}

This server also has skills. A skill tells you how to do one kind of work with SpecSheriff. Before you do work for which there is a skill, call skill with the skill's name, and follow the text that it returns. The skills:
${listed(skills)}`;

/** The tool `skill` (s-sy7wbwzt98jp2zt), which the MCP server offers only where it has `skills`. */
export const skillTool = (skills: Skill[]): ToolDeclaration => ({
  title: "Load a skill",
  hints: { readOnlyHint: true },
  description: `Returns the text of one of SpecSheriff's skills. A skill tells you how to do one kind of work with SpecSheriff. Before you do work for which there is a skill, call this tool with the skill's name, and follow the text that it returns. Where that text tells you to load or use another skill, call this tool again with the name of that skill. You can also call it where the project does not use SpecSheriff yet, because it reads no project. To read the guidelines, call guide.

The skills:
${listed(skills)}`,
  properties: { name: { type: "string", description: "The name of the skill, as the list of skills in the description of this tool gives it, such as spec." }, page },
  required: ["name"],
});
