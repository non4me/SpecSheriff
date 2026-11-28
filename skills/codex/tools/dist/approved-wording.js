import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { APPROVALS, lastApproval, readApprovals } from "./approvals.js";
import { git } from "./diff.js";
import { fingerprint } from "./model.js";
import { renameEarlier } from "./reindex.js";
import { specificationOf } from "./spec-files.js";
/**
 * The last approved wording of each node (s-a8fn72xa782wvbk), which is the wording whose fingerprint the node's last
 * approval records. It is taken from the files of the specification where they contain it. Otherwise it is taken from
 * the latest commit on the current branch whose files contain it, read as `sheriff reindex` would rewrite it. Where
 * neither the files nor any commit on the branch contains it, the node is reported under its sid. Its wording is then the latest one that an approval records and
 * that the files or the branch contain.
 */
export function approvedWordings(root, spec, lines = readApprovals(root)) {
    const named = [];
    const history = new Map();
    const cache = new Map();
    /** Every wording of the node on the current branch, the latest commit first. */
    const versions = (sid) => {
        if (!history.has(sid)) {
            const found = [];
            const commits = git(root, "log", "--format=%H", "HEAD", "--", "specs/").out.split("\n").filter(Boolean);
            for (const commit of commits) {
                const at = nodeAt(root, commit, sid);
                if (at)
                    found.push(at);
            }
            history.set(sid, found);
        }
        return history.get(sid);
    };
    const wording = (sid) => {
        if (cache.has(sid))
            return cache.get(sid);
        const now = spec.nodes.get(sid);
        // The node's last approval first (s-v4qus7raqnwzneb), then its earlier approvals, latest first.
        const last = lastApproval(lines, sid, now ? fingerprint(now.node, now.cell) : "");
        const earlier = lines.filter((l) => l.sid === sid && !l.withdrawn && l !== last).reverse();
        let found;
        for (const [i, approval] of (last ? [last, ...earlier] : []).entries()) {
            if (now && fingerprint(now.node, now.cell) === approval.fingerprint)
                found = now.node;
            else
                found = versions(sid).find((v) => fingerprint(v.node, v.cell) === approval.fingerprint)?.node;
            if (found) {
                if (i > 0)
                    named.push(sid);
                break;
            }
        }
        cache.set(sid, found);
        return found;
    };
    const links = (sid) => {
        const now = spec.nodes.get(sid)?.node.refs ?? [];
        const at = spec.nodes.get(sid);
        const commit = approvingCommit(root, sid, lastApproval(lines, sid, at ? fingerprint(at.node, at.cell) : "")?.fingerprint);
        return commit ? (nodeAt(root, commit, sid)?.node.refs ?? now) : now;
    };
    return { wording, links, named };
}
/** The node with the given sid as the files of a commit hold it, with the earlier names of its keys and kinds replaced by the current ones. */
function nodeAt(root, commit, sid) {
    const paths = git(root, "grep", "-l", "-F", sid, commit, "--", "specs/").out.split("\n").filter(Boolean).map((p) => p.slice(commit.length + 1));
    const files = [];
    for (const path of paths.filter((p) => p.endsWith(".json") && !p.startsWith("specs/_archive/"))) {
        const shown = git(root, "show", `${commit}:${path}`);
        if (!shown.ok)
            continue;
        try {
            files.push({ path, data: JSON.parse(shown.out) });
        }
        catch {
            continue;
        }
    }
    renameEarlier(files);
    const at = specificationOf(files).nodes.get(sid);
    return at ? { node: at.node, ...(at.cell ? { cell: at.cell } : {}) } : undefined;
}
/** The latest commit on the current branch that added the node's last approval, or none while that approval is not committed. */
function approvingCommit(root, sid, print) {
    const path = join(root, APPROVALS);
    if (!existsSync(path))
        return undefined;
    const last = readFileSync(path, "utf8").split("\n").filter((l) => {
        try {
            const a = JSON.parse(l);
            return a.sid === sid && !a.withdrawn && (print === undefined || a.fingerprint === print);
        }
        catch {
            return false;
        }
    }).at(-1);
    if (!last)
        return undefined;
    const committed = git(root, "show", `HEAD:${APPROVALS}`);
    if (!committed.ok || !committed.out.split("\n").includes(last))
        return undefined;
    return git(root, "log", "--format=%H", "-S", last, "HEAD", "--", APPROVALS).out.split("\n").find(Boolean);
}
