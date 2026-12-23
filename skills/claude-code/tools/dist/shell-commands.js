import { parse } from "./code.js";
const GRAMMARS = { bash: "tree-sitter-bash.wasm", powershell: "tree-sitter-powershell.wasm" };
/**
 * The words of each simple command in a shell command's text (s-wmzzwuqkjwdjx7m), in the order in which they begin in the text.
 * The words are a command's name and its arguments. In each word, quotation marks and escape characters are resolved as the shell
 * resolves them. A simple command inside a list, a pipeline, a subshell or a command substitution is included. So is a simple command in a part of the
 * text that the grammar can parse when the text as a whole cannot be parsed. An expansion keeps its text as written. The target of
 * a redirection and the body of a here-document are not words.
 */
export async function simpleCommands(text, shell) {
    const tree = await parse(GRAMMARS[shell], text);
    const found = [];
    const visit = (n) => {
        if (n.type === "command")
            found.push(shell === "bash" ? bashWords(n) : powershellWords(n));
        for (const c of n.children)
            if (c)
                visit(c);
    };
    visit(tree.rootNode);
    return found;
}
/** The name and the arguments of a simple command in Bash: the grammar sets a redirection and a variable assignment apart from them. */
function bashWords(command) {
    const name = command.childForFieldName("name");
    return [...(name ? [bashWord(name)] : []), ...command.childrenForFieldName("argument").filter((a) => a !== null).map(bashWord)];
}
/** A word of Bash as the shell passes it to the command. */
function bashWord(n) {
    const t = n.text;
    switch (n.type) {
        case "command_name":
            return n.namedChildren.map((c) => bashWord(c)).join("");
        case "concatenation":
            return n.children.map((c) => bashWord(c)).join("");
        case "word":
            return t.replace(/\\\r?\n/g, "").replace(/\\(.)/gs, "$1");
        case "raw_string":
            return t.slice(1, -1);
        case "string":
            return t.slice(1, -1).replace(/\\\r?\n/g, "").replace(/\\([$`"\\])/g, "$1");
        case "translated_string":
            return t.slice(2, -1).replace(/\\\r?\n/g, "").replace(/\\([$`"\\])/g, "$1");
        case "ansi_c_string":
            return t.slice(2, -1).replace(/\\(.)/gs, (_, c) => ANSI_C[c] ?? c);
        default:
            // An expansion, a command substitution, a number and the like keep their text as written.
            return t;
    }
}
/** The escape sequences of `$'…'` in Bash that stand for a character other than the one after the backslash. */
const ANSI_C = { n: "\n", t: "\t", r: "\r", a: "\x07", b: "\b", e: "\x1b", E: "\x1b", f: "\f", v: "\v" };
/** The name and the arguments of a command in PowerShell; after `--%`, PowerShell passes the rest of the text as it is written. */
function powershellWords(command) {
    const words = [];
    for (const c of command.namedChildren) {
        if (!c)
            continue;
        if (c.type === "command_name")
            words.push(backticks(c.text));
        else if (c.type === "command_name_expr")
            words.push(powershellWord(c));
        else if (c.type === "command_elements") {
            for (const e of c.namedChildren) {
                if (!e || e.type === "command_argument_sep" || e.type === "redirection")
                    continue;
                if (e.type === "stop_parsing")
                    words.push(...e.text.slice(3).trim().split(/\s+/).filter(Boolean));
                else
                    words.push(powershellWord(e));
            }
        }
    }
    return words;
}
/** An argument of a command in PowerShell as PowerShell passes it to the command. */
function powershellWord(n) {
    const t = n.text;
    switch (n.type) {
        case "generic_token":
        case "command_parameter":
            return backticks(t);
        case "expandable_string_literal":
            return backticks(t.slice(1, -1).replace(/""/g, '"'), true);
        case "verbatim_string_characters":
            return t.slice(1, -1).replace(/''/g, "'");
        case "expandable_here_string_literal":
            return backticks(t.replace(/^@"\r?\n/, "").replace(/\r?\n"@$/, ""), true);
        case "verbatim_here_string_characters":
            return t.replace(/^@'\r?\n/, "").replace(/\r?\n'@$/, "");
        default:
            // A wrapper of a single value, such as a string, stands for that value; anything else, such as a variable, keeps its text.
            return n.namedChildCount === 1 && n.text === n.namedChildren[0].text ? powershellWord(n.namedChildren[0]) : t;
    }
}
/** The text with PowerShell's escape character, the backtick, resolved. In a double-quoted string, `n and similar sequences are replaced by control characters. */
function backticks(text, inString = false) {
    return text.replace(/`(.)/gs, (_, c) => (inString ? (BACKTICK[c] ?? c) : c));
}
/** The escape sequences of PowerShell that stand for a character other than the one after the backtick. */
const BACKTICK = { n: "\n", t: "\t", r: "\r", "0": "\0", a: "\x07", b: "\b", e: "\x1b", f: "\f", v: "\v" };
