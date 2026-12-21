// The script that a git hook runs once it has written out what is staged to a directory of its own (s-477gtdrkw34dzxw).
// It places in that directory the files and directories outside specs/ that git ignores in the working tree (s-6xq3kzr8wfm2n7p).
// Its first argument is the repository's root, and its second is that directory.
import { placeIgnored } from "./ignored.js";
const [root, dir] = process.argv.slice(2);
if (root && dir)
    placeIgnored(root, dir);
