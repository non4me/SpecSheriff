/** Git's options before its subcommand that take the next argument as their value (s-jgn5784wyv78tg7). */
const VALUED = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--config-env", "--attr-source"]);
/** The letters after which, in a group of short options of `git commit`, the rest of the word is a value rather than further options. */
const VALUE_LETTERS = ["m", "F", "C", "c", "t", "u", "S"];
const HOOKS_PATH = "core.hookspath";
/**
 * Whether one of the simple commands, each given as a list of its words, runs git with arguments that tell it to bypass the git hooks
 * (s-jgn5784wyv78tg7). A command runs git where one of its words names git, and the words after that word are git's arguments.
 */
export function bypassesHooks(commands) {
    return commands.some((words) => words.some((w, i) => namesGit(w) && bypassingArguments(words.slice(i + 1))));
}
/** Whether a word names git: its last path component, after any `/` or `\`, is `git` or `git.exe`, regardless of letter case. */
function namesGit(word) {
    const last = word.split(/[/\\]/).pop().toLowerCase();
    return last === "git" || last === "git.exe";
}
/** Whether git's arguments tell it to bypass the git hooks. */
function bypassingArguments(args) {
    if (args.some((a) => a.length >= "--no-v".length && "--no-verify".startsWith(a)))
        return true;
    // Git's options before its subcommand, each with the value that it takes from the next argument, if any.
    let i = 0;
    const options = [];
    while (i < args.length && args[i].startsWith("-")) {
        const option = args[i];
        options.push([option, VALUED.has(option) ? args[++i] : undefined]);
        i++;
    }
    const subcommand = args[i];
    const rest = args.slice(i + 1);
    const hooksPath = (w) => w !== undefined && w.toLowerCase().startsWith(HOOKS_PATH);
    for (const [option, value] of options) {
        if (option === "-c" && hooksPath(value) && value.slice(HOOKS_PATH.length) !== "=.githooks")
            return true;
        if (option === "--config-env" && hooksPath(value))
            return true;
        if (option.startsWith("--config-env=") && hooksPath(option.slice("--config-env=".length)))
            return true;
    }
    if (subcommand === "commit")
        return rest.some(skipsHooks);
    if (subcommand === "config") {
        const key = rest.findIndex((w) => w.toLowerCase() === HOOKS_PATH);
        if (key >= 0 && ((key + 1 < rest.length && rest[key + 1] !== ".githooks") || rest.some((w) => ["--unset", "--unset-all", "unset"].includes(w))))
            return true;
        const section = rest.findIndex((w) => ["--remove-section", "remove-section", "--rename-section", "rename-section"].includes(w));
        if (section >= 0 && rest[section + 1]?.toLowerCase() === "core")
            return true;
    }
    return false;
}
/** Whether a word after `git commit` is a group of short options in which `-n` comes before every option that takes the rest of the group as its value. */
function skipsHooks(word) {
    if (!/^-[A-Za-z]/.test(word))
        return false;
    const n = word.indexOf("n");
    return n > 0 && VALUE_LETTERS.every((l) => !word.includes(l) || n < word.indexOf(l));
}
