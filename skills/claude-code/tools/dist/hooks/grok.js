import { absolute } from "../patch.js";
import { claude } from "./claude.js";
import { deletionPatch, gitRoot, systemShell } from "./protocol.js";
export const grok = {
    root: gitRoot,
    read(input) {
        const given = input;
        const { file_path, old_string, new_string, replace_all, content, command } = (given.tool_input ?? {});
        // Grok Build never truncates a shell command.
        if (given.tool_name === "run_terminal_command" && typeof command === "string")
            return { ...given, tool_name: "Bash", tool_input: { command } };
        if (given.toolInputTruncated === true) {
            throw new Error("the input of the edit is longer than 128 KiB. Grok Build passed only a part of it, so it cannot be judged. Make the edit in smaller parts");
        }
        if (typeof file_path === "string" && file_path) {
            // The input's cwd names the folder in which the session was started. The hook itself runs at the repository's root.
            const path = absolute(given.cwd ?? "", file_path);
            if (given.tool_name === "search_replace" && typeof old_string === "string" && typeof new_string === "string") {
                return { ...given, tool_name: "Edit", tool_input: { file_path: path, old_string, new_string, replace_all: replace_all === true } };
            }
            if (given.tool_name === "write" && typeof content === "string")
                return { ...given, tool_name: "Write", tool_input: { file_path: path, content } };
            if (given.tool_name === "Delete")
                return { ...given, tool_name: "apply_patch", tool_input: { command: deletionPatch(path) } };
        }
        throw new Error(`Grok Build passed the input of the tool ${String(given.tool_name)} in a form that sheriff hook does not know`);
    },
    shell: systemShell,
    // On `ask`, Grok Build asks the user in every session, and refuses the command where it cannot.
    unconfirmed: () => null,
    write: claude.write,
};
