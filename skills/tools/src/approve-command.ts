/** A name under which a command runs the SpecSheriff tools, followed by the word `approve` and by the word after `approve`, if any. */
const TOOLS = /(?:sheriff(?:\.cmd|\.ps1)?|specsheriff-tools|cli\.js)["'\s]+approve(?:["'\s]+([^\s"']+))?/g;

/**
 * Whether a shell command approves a node with `sheriff approve` (s-bv6sfnm7q65pwk2). It does so where one of its parts names the
 * SpecSheriff tools, followed by the word `approve` and then by a word other than `--withdraw`. Its parts are the pieces of its
 * text between `;`, `&`, `|` and line breaks.
 */
export function approvesNode(command: string): boolean {
  return command.split(/[;&|\r\n]/).some((part) => [...part.matchAll(TOOLS)].some(([, word]) => word !== undefined && word !== "--withdraw"));
}
