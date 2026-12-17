/**
 * A name under which a command runs the SpecSheriff tools, followed by the word `approve` and by the word after `approve`, if
 * any. Quotation marks, whitespace, backslashes and backticks may stand between these words. `approve` is a whole word: a letter, a digit, `_` or
 * `-` right after it makes it part of another word, such as `approved`. The word after it ends at whitespace, a quotation mark or
 * a character that the shell treats as special, such as `)` or `>`.
 */
const TOOLS = /(?:sheriff(?:\.cmd|\.ps1)?|specsheriff-tools|cli\.js)["'\s\\`]+approve(?![\w-])(?:["'\s\\`]+([^\s"'()<>`;&|\\]+))?/g;

/**
 * Whether a shell command approves a node with `sheriff approve` (s-bv6sfnm7q65pwk2). It does so where one of its parts names the
 * SpecSheriff tools, followed by the word `approve`, unless the word after `approve` is `--withdraw`. A command such as
 * `… | xargs sheriff approve` approves nodes too, since `xargs` adds the sids only when the command runs. Its parts are the pieces
 * of its text separated by `;`, `&`, `|` or line breaks. A line break right after a backslash or a backtick separates no parts:
 * a backslash continues the line in Bash, and a backtick continues it in PowerShell.
 */
export function approvesNode(command: string): boolean {
  return command
    .replace(/[\\`]\r?\n/g, " ")
    .split(/[;&|\r\n]/)
    .some((part) => [...part.matchAll(TOOLS)].some(([, word]) => word !== "--withdraw"));
}
