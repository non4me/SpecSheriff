/** The commands that `sheriff` accepts (s-f5rz6b7dhxejjts), other than `approve`. */
const OTHER_COMMANDS = new Set([
  "validate", "binding", "citations", "hook", "commit-message", "review", "refusals", "init", "install", "remove", "doctor", "request-approval", "reindex",
  "types", "json", "todos", "guide", "step", "settings", "untagged", "show", "markdown", "map", "view", "mcp",
]);

/** Matches a mention of the SpecSheriff tools in a command. */
const TOOLS = /sheriff|cli\.js/i;

/** Matches a word of a command, together with the `$` or `${`, if any, that precedes the word and makes it the name of a variable. */
const WORD = /(\$\{?(?=[\p{L}_]))?([\p{L}\p{N}_./-]+)/gu;

/**
 * Whether a shell command approves a node with `sheriff approve` (s-bv6sfnm7q65pwk2). It does so where one of its parts mentions
 * the SpecSheriff tools and contains the word `approve` anywhere after that mention, except in two cases:
 * - the word after `approve` is `--withdraw`;
 * - another `sheriff` command comes between `approve` and the nearest mention before it.
 *
 * A variable is also considered a mention where an earlier part mentions the SpecSheriff tools, as in `CLI=…/cli.js; node "$CLI" approve`.
 *
 * The parts of a command are the pieces of its text separated by `;`, `&`, `|` or line breaks. A line break right after a backslash
 * or a backtick does not separate parts, because a backslash continues the line in Bash, and a backtick continues it in PowerShell.
 */
export function approvesNode(command: string): boolean {
  let namedEarlier = false;
  return command
    .replace(/[\\`]\r?\n/g, " ")
    .split(/[;&|\r\n]/)
    .some((part) => {
      const words = [...part.matchAll(WORD)];
      // Whether the tools are mentioned before the current word, with no other command of `sheriff` after that mention.
      let mentioned = false;
      const approves = words.some(([, variable, word], i) => {
        if (mentioned && word === "approve" && words[i + 1]?.[2] !== "--withdraw") return true;
        if (TOOLS.test(word!) || (variable && namedEarlier)) mentioned = true;
        else if (OTHER_COMMANDS.has(word!)) mentioned = false;
        return false;
      });
      namedEarlier ||= TOOLS.test(part);
      return approves;
    });
}
