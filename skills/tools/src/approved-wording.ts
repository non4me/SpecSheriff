import { adds, journal, moveApprovals, type Approval } from "./approvals.ts";
import { git } from "./diff.ts";
import { HASH, cachedGit, cachedPicks } from "./history-cache.ts";
import { fingerprint } from "./model.ts";
import { renameEarlier } from "./reindex.ts";
import { specificationOf, type CellPlace, type SpecFile, type SpecNode, type Specification } from "./spec-files.ts";

export interface ApprovedWordings {
  /** The node in its last approved wording, or nothing where no wording of it was ever approved or no approved wording is found anywhere. */
  wording(sid: string): SpecNode | undefined;
  /** The node's links as the latest commit that added its last approval holds them, or as the files hold them until that commit is made. */
  links(sid: string): SpecNode["refs"];
  /** The nodes whose last approved wording is found neither in the files nor on the current branch; for each, the wording of an earlier approval is used. */
  readonly named: string[];
}

/**
 * The last approved wording of each node (s-a8fn72xa782wvbk), which is the wording whose fingerprint the node's last approval
 * records. It is taken from the files of the specification where they hold it. Otherwise it is taken from the latest commit on the
 * current branch whose files hold it, read as `sheriff reindex` would rewrite it. Where neither holds it, the node is reported under
 * its sid. The wording used is then the latest of those that the node's approval held in the commits of the branch, among those
 * that the files or the branch hold.
 */
export function approvedWordings(root: string, spec: Specification): ApprovedWordings {
  const named: string[] = [];
  // For each node, the wordings read so far from the commits that change `specs/`, the latest first, and how many of those commits have been read.
  const history = new Map<string, { found: Array<{ node: SpecNode; cell?: CellPlace }>; commits: number }>();
  const cache = new Map<string, SpecNode | undefined>();
  // The commit that HEAD names when the wording or the links of any node are first requested. Its full hash lets each search
  // of git's history reuse what earlier runs of the SpecSheriff tools read from that history.
  let head: string | undefined;
  const headRef = () => (head ??= git(root, "rev-parse", "-q", "--verify", "HEAD^{commit}").out.trim()) || "HEAD";

  /**
   * Yields every wording of the node on the current branch, starting with the latest commit. A commit is read from git only
   * when the caller has taken every wording found so far and asks for the next one. A caller that stops at the first wording
   * it needs therefore reads no older commit.
   */
  function* versions(sid: string): Generator<{ node: SpecNode; cell?: CellPlace }> {
    let read = history.get(sid);
    if (!read) history.set(sid, (read = { found: [], commits: 0 }));
    const commits = commitsOf(root, headRef());
    for (let i = 0; ; i++) {
      while (i >= read.found.length && read.commits < commits.length) {
        const at = nodeAt(root, commits[read.commits++]!, sid);
        if (at) read.found.push(at);
      }
      if (i >= read.found.length) return;
      yield read.found[i]!;
    }
  }
  /** The wording of the node that has the given fingerprint: from the files or, failing that, from the latest commit on the branch that holds it. */
  const held = (sid: string, print: string): SpecNode | undefined => {
    const now = spec.nodes.get(sid);
    if (now && fingerprint(now.node, now.cell) === print) return now.node;
    for (const v of versions(sid)) if (fingerprint(v.node, v.cell) === print) return v.node;
    return undefined;
  };

  const wording = (sid: string): SpecNode | undefined => {
    if (cache.has(sid)) return cache.get(sid);
    const last = spec.nodes.get(sid)?.node.approval;
    let found = last ? held(sid, last.fingerprint) : undefined;
    if (last && !found) {
      // The wordings whose fingerprints the node's approval recorded in the commits of the branch, starting with the latest commit.
      const earlier = [...new Set([...versions(sid)].flatMap((v) => (v.node.approval ? [v.node.approval.fingerprint] : [])))].filter((p) => p !== last.fingerprint);
      for (const print of earlier) if ((found = held(sid, print))) break;
      named.push(sid);
    }
    cache.set(sid, found);
    return found;
  };

  const links = (sid: string): SpecNode["refs"] => {
    const at = spec.nodes.get(sid);
    const now = at?.node.refs ?? [];
    const commit = at?.node.approval ? approvingCommit(root, sid, at.node.approval, headRef()) : undefined;
    return commit ? (nodeAt(root, commit, sid)?.node.refs ?? now) : now;
  };

  return { wording, links, named };
}

/**
 * Returns the node with the given sid as the files of a commit hold it, read as `sheriff reindex` would rewrite it. The earlier
 * names of the node's keys and kind are replaced by the current ones. The approval that the commit's approvals file records for
 * the node is moved into the node.
 * The node is cached only where the commit is given as a full hash, and each caller gets a copy of the node.
 */
export function nodeAt(root: string, commit: string, sid: string): { node: SpecNode; cell?: CellPlace } | undefined {
  if (!HASH.test(commit)) return readNodeAt(root, commit, sid);
  const key = [root, commit, sid].join("\0");
  if (!nodes.has(key)) nodes.set(key, readNodeAt(root, commit, sid));
  const kept = nodes.get(key);
  return kept && structuredClone(kept);
}

/** The nodes that `nodeAt` has read, keyed by the repository, the hash of the commit, and the node's sid. */
const nodes = new Map<string, { node: SpecNode; cell?: CellPlace } | undefined>();

function readNodeAt(root: string, commit: string, sid: string): { node: SpecNode; cell?: CellPlace } | undefined {
  const paths = cachedGit(root, commit, "grep", "-l", "-F", sid, commit, "--", "specs/").out.split("\n").filter(Boolean).map((p) => p.slice(commit.length + 1));
  const files: SpecFile[] = [];
  for (const path of paths.filter((p) => p.endsWith(".json") && !p.startsWith("specs/_archive/"))) {
    const shown = cachedGit(root, commit, "show", `${commit}:${path}`);
    if (!shown.ok) continue;
    try {
      files.push({ path, data: JSON.parse(shown.out) });
    } catch {
      continue;
    }
  }
  renameEarlier(files);
  const spec = specificationOf(files);
  moveApprovals(spec, journal(root, commit).filter((l) => l.sid === sid));
  const at = spec.nodes.get(sid);
  return at ? { node: at.node, ...(at.cell ? { cell: at.cell } : {}) } : undefined;
}

/**
 * The latest commit, among `ref` and its ancestors, that added the given approval of the node (s-75ue25v6r23jkk8), or none while
 * the approval is not yet committed. A commit can add the approval only where the commit changes how often the approval's fingerprint or the key
 * `withdrawnBy` occurs under `specs/`. The key is counted as well, because approving the same wording again removes the withdrawal.
 */
export function approvingCommit(root: string, sid: string, approval: Approval, ref = "HEAD"): string | undefined {
  // The commit found depends only on the approval, on the commit that `ref` names and on that commit's ancestors. The result is
  // cached under the hash of the commit that `ref` names.
  const start = HASH.test(ref) ? ref : git(root, "rev-parse", "-q", "--verify", `${ref}^{commit}`).out.trim();
  const key = [root, sid, start, JSON.stringify(approval)].join("\0");
  if (start && approvingCommits.has(key)) return approvingCommits.get(key);
  const from = start || ref;
  const parentOf = (commit: string) => cachedGit(root, commit, "rev-parse", "-q", "--verify", `${commit}^1`).out.trim();
  const at = (commit: string) => (commit ? nodeAt(root, commit, sid)?.node.approval : undefined);
  const same = (a?: Approval) => a?.fingerprint === approval.fingerprint && a.by === approval.by;
  const search = (): string | undefined => {
    // An approval that the working tree adds to what `ref` holds is not yet committed.
    if (adds(approval, at(from))) return undefined;
    const candidates = new Set([...commitsOf(root, from, `-S${approval.fingerprint}`), ...commitsOf(root, from, "-SwithdrawnBy")]);
    for (const commit of commitsOf(root, from).filter((c) => candidates.has(c))) {
      const now = at(commit);
      if (same(now) && adds(now, at(parentOf(commit)))) return commit;
    }
    return undefined;
  };
  const found = search();
  if (start) approvingCommits.set(key, found);
  return found;
}

/** For each search, the commit that `approvingCommit` found, or none, keyed by the repository, the node, the hash of the commit that the search started from, and the approval. */
const approvingCommits = new Map<string, string | undefined>();
/**
 * Returns the commits that change files under `specs/` and that the given option of `git log` selects, among the given commit
 * and its ancestors, newest first. An empty option selects every such commit. The list of these commits is cached for later
 * runs only where the commit is given as a full hash. A full hash always names the same commit, whose ancestors never change.
 */
function commitsOf(root: string, commit: string, option = ""): string[] {
  if (HASH.test(commit)) return cachedPicks(root, commit, option);
  return git(root, "log", "--format=%H", ...(option ? [option] : []), commit, "--", "specs/").out.split("\n").filter(Boolean);
}
