// The agent's hook that runs when a session starts runs this script with the root of the repository as its argument. The script names
// each chosen extension of the guidelines that the installed SpecSheriff plugin does not deliver (s-eajb9dhnynmz77u).
import { missingExtensions } from "./schema.js";
try {
    for (const m of missingExtensions(process.argv[2] ?? process.cwd()))
        process.stdout.write(`SpecSheriff: ${m.message}\n`);
}
catch {
    // Settings that cannot be read choose no extension; the commands that read them report why.
}
