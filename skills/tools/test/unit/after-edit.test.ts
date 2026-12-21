import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEdit, type Sheriff } from "../../src/hooks/after-edit.ts";

const git = (cwd: string, ...args: string[]) => spawnSync("git", args, { cwd, encoding: "utf8" });

function put(root: string, path: string, content: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}

/**
 * A git repository with one commit. The commit contains a sheriff.config.json, a file of the specification, a file of the code, the
 * code of a project's own generator, a note and a .gitignore that ignores `ignored.txt`. The hook after an edit reads only git and
 * sheriff.config.json. The SpecSheriff tools that it runs are replaced by `tools`.
 */
function repository(): string {
  const root = mkdtempSync(join(tmpdir(), "sheriff-after-edit-"));
  git(root, "init", "-q");
  git(root, "config", "user.email", "a@example.com");
  git(root, "config", "user.name", "A");
  put(root, "sheriff.config.json", JSON.stringify({ code: ["src/**"], tests: ["test/**"], generators: [{ name: "titles", code: ["gen/**"] }] }) + "\n");
  put(root, "specs/base/records.json", "{}\n");
  put(root, "src/a.ts", "export const a = 1;\n");
  put(root, "gen/titles.mjs", "process.stdout.write('[]');\n");
  put(root, "notes.txt", "one\n");
  put(root, ".gitignore", "ignored.txt\n");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "first");
  return root;
}

type Said = { code?: number; stdout?: string; stderr?: string; then?: () => void };

/** A stand-in for the SpecSheriff tools. It records each command that it is asked to run, and answers with what `said` gives for that command. */
function tools(said: Record<string, Said> = {}): Sheriff & { ran: string[] } {
  const ran: string[] = [];
  const run = (args: string[]) => {
    ran.push(args[0]!);
    const answer = said[args[0]!] ?? {};
    answer.then?.();
    return { code: answer.code ?? 0, stdout: answer.stdout ?? "", stderr: answer.stderr ?? "" };
  };
  return Object.assign(run, { ran });
}

const VIEWS = { settings: { stdout: "approval status: draft\nextension views: chosen\nextension domains: not chosen\n" } };
const EVERYTHING = ["reindex", "settings", "markdown", "map", "types", "validate", "binding", "citations"];
const CHECKS = ["validate", "binding", "citations"];

test("@spec s-hcmpjmwtgfwzncu where nothing is recorded, or the record cannot be read, the agent's hook after an edit treats every file as one that differs, and runs sheriff reindex, then sheriff markdown and sheriff map where the Views extension is chosen, then sheriff types, and then sheriff validate, sheriff binding and sheriff citations", () => {
  const root = repository();
  const first = tools(VIEWS);
  assert.equal(afterEdit(root, first), null);
  assert.deepEqual(first.ran, EVERYTHING);
  writeFileSync(join(git(root, "rev-parse", "--absolute-git-dir").stdout.trim(), "sheriff-noted.json"), "{ not json");
  const unreadable = tools(VIEWS);
  assert.equal(afterEdit(root, unreadable), null);
  assert.deepEqual(unreadable.ran, EVERYTHING);
});

test("@spec s-hcmpjmwtgfwzncu the agent's hook after an edit runs none of the SpecSheriff tools where neither the last commit nor the working tree, other than the files that git ignores, differs from what it last recorded, and runs them again once the last commit differs from the one it recorded, even where no file differs", () => {
  const root = repository();
  afterEdit(root, tools(VIEWS));
  put(root, "ignored.txt", "anything\n");
  const again = tools(VIEWS);
  assert.equal(afterEdit(root, again), null);
  assert.deepEqual(again.ran, []);
  const ran = () => {
    const run = tools(VIEWS);
    afterEdit(root, run);
    return run.ran;
  };
  git(root, "commit", "-q", "--allow-empty", "-m", "second");
  assert.deepEqual(ran(), CHECKS, "an empty commit");
  git(root, "commit", "-q", "--amend", "--allow-empty", "-m", "second, reworded");
  assert.deepEqual(ran(), CHECKS, "a commit whose message is amended");
  assert.deepEqual(ran(), [], "nothing since the last run");
  put(root, "notes.txt", "two\n");
  git(root, "commit", "-q", "-am", "third");
  assert.deepEqual(ran(), CHECKS, "a commit that changes a file of no kind that the hook tells apart");
  // Git would list only the new path of a moved file; the file it leaves under specs/ differs all the same.
  mkdirSync(join(root, "moved"));
  git(root, "mv", "specs/base/records.json", "moved/records.json");
  git(root, "commit", "-q", "-m", "fourth");
  assert.deepEqual(ran(), EVERYTHING, "a commit that moves a file out of specs/");
});

test("@spec s-hcmpjmwtgfwzncu the agent's hook after an edit runs sheriff reindex where sheriff.config.json, a file under specs/ or a file that the SpecSheriff tools read to find SpecTags differs; sheriff markdown and sheriff map only where the Views extension is chosen and either sheriff.config.json or a file under specs/ differs, or sheriff reindex has written a file; sheriff types where sheriff.config.json, a file under specs/ or the code of a project's own generator differs, or sheriff reindex has written a file; and the checks after any change", () => {
  const root = repository();
  afterEdit(root, tools(VIEWS));
  const step = (path: string, said: Record<string, Said>) => {
    put(root, path, `${Math.random()}\n`);
    const run = tools(said);
    afterEdit(root, run);
    return run.ran;
  };
  assert.deepEqual(step("notes.txt", VIEWS), CHECKS, "a file of no kind that the hook tells apart");
  assert.deepEqual(step("src/a.ts", VIEWS), ["reindex", ...CHECKS], "a file read for SpecTags, after which sheriff reindex writes nothing");
  assert.deepEqual(step("src/a.ts", { ...VIEWS, reindex: { stdout: "written: specs/base/records.json\n" } }), ["reindex", "settings", "markdown", "map", "types", ...CHECKS], "a file read for SpecTags, after which sheriff reindex writes a file");
  assert.deepEqual(step("src/a.ts", { ...VIEWS, reindex: { stdout: "rewritten: test/a.test.ts\n" } }), ["reindex", "settings", "markdown", "map", "types", ...CHECKS], "a test whose SpecTag sheriff reindex rewrites");
  assert.deepEqual(step("test/a.test.ts", VIEWS), ["reindex", ...CHECKS], "a test file, which the SpecSheriff tools read to find SpecTags");
  assert.deepEqual(step("sheriff.bindings.json", VIEWS), ["reindex", ...CHECKS], "sheriff.bindings.json, which the SpecSheriff tools read to find SpecTags");
  assert.deepEqual(step("gen/titles.mjs", VIEWS), ["reindex", "types", ...CHECKS], "the code of a project's own generator");
  assert.deepEqual(step("specs/base/records.json", VIEWS), EVERYTHING, "a file under specs/");
  assert.deepEqual(step("sheriff.config.json", VIEWS), EVERYTHING, "sheriff.config.json");
  assert.deepEqual(step("specs/base/records.json", { settings: { stdout: "extension views: not chosen\n" } }), ["reindex", "settings", "types", ...CHECKS], "the Views extension not chosen");
  assert.deepEqual(step("specs/base/records.json", { settings: { code: 1, stderr: "a file states another version of the structure\n" } }), ["reindex", "settings", "types", ...CHECKS], "sheriff settings refusing to run");
});

test("@spec s-hcmpjmwtgfwzncu where sheriff reindex refuses anything, the agent's hook after an edit stops after sheriff reindex, hands the agent what sheriff reindex reported, and records the last commit and the working tree as they are at that moment", () => {
  const root = repository();
  // sheriff reindex writes a file before it refuses: the state recorded is the one it leaves.
  const refused = tools({
    ...VIEWS,
    reindex: {
      code: 1,
      stdout: "specs/base/records.json: \"title\" is written twice at /nodes/0\n",
      stderr: "sheriff reindex: a key is written twice\n",
      then: () => put(root, "specs/base/titles.json", "{}\n"),
    },
  });
  assert.equal(afterEdit(root, refused), "specs/base/records.json: \"title\" is written twice at /nodes/0\nsheriff reindex: a key is written twice");
  assert.deepEqual(refused.ran, ["reindex"]);
  const again = tools(VIEWS);
  assert.equal(afterEdit(root, again), null);
  assert.deepEqual(again.ran, []);
});

test("@spec s-hcmpjmwtgfwzncu the agent's hook after an edit hands the agent the refusals of sheriff types and of the checks, whatever a project's own generator writes to the generator's standard error even where sheriff types refuses nothing, and each node that sheriff reindex makes a draft, and goes on after sheriff markdown or sheriff map fails to write its files, reporting that failure", () => {
  const root = repository();
  const run = tools({
    ...VIEWS,
    reindex: { stdout: "made a draft: s-1\nwritten: specs/base/records.json\nmade a draft: s-2\n" },
    markdown: { code: 1, stdout: "", stderr: "sheriff markdown: md-version/ is not writable\n" },
    types: { stdout: "written: gen/titles.txt\n", stderr: "titles: the first line\n" },
    validate: { code: 1, stdout: "specs/base/records.json: s-3 has no title\n" },
    binding: { code: 1, stdout: "src/a.ts:1: a carries no SpecTag\n" },
    citations: { code: 1, stdout: "docs/a.md:3: s-9 names no node\n" },
  });
  assert.equal(
    afterEdit(root, run),
    [
      "sheriff markdown could not write its files: sheriff markdown: md-version/ is not writable",
      "titles: the first line",
      "specs/base/records.json: s-3 has no title",
      "src/a.ts:1: a carries no SpecTag",
      "docs/a.md:3: s-9 names no node",
      "made a draft: s-1\nmade a draft: s-2",
    ].join("\n"),
  );
  assert.deepEqual(run.ran, EVERYTHING);
  // A failure of sheriff map alone stops nothing either.
  const mapFails = tools({ ...VIEWS, map: { code: 1, stderr: "sheriff map: map/ is not writable\n" } });
  put(root, "specs/base/records.json", '{ "changed": true }\n');
  assert.equal(afterEdit(root, mapFails), "sheriff map could not write its files: sheriff map: map/ is not writable");
  assert.deepEqual(mapFails.ran, EVERYTHING);
  const refusedTypes = tools({ types: { code: 1, stdout: "gen: titles: the generator exited with status 1\n", stderr: "titles: a broken line\n" } });
  put(root, "gen/titles.mjs", "process.exit(1);\n");
  assert.equal(afterEdit(root, refusedTypes), "gen: titles: the generator exited with status 1\ntitles: a broken line");
});

test("@spec s-hcmpjmwtgfwzncu once the checks have finished, whether or not they refuse anything, the agent's hook after an edit records the last commit and the working tree as they were when sheriff validate began, so that a file changed while the checks run is checked at the next run, and a file written before the checks began is not checked again", () => {
  const root = repository();
  // The files that sheriff reindex, sheriff markdown, sheriff map and sheriff types write before the checks begin are part of
  // the state recorded, so the next run, with nothing changed since, runs nothing.
  const writing = tools({
    ...VIEWS,
    reindex: { stdout: "written: specs/base/records.json\n", then: () => put(root, "specs/base/records.json", '{ "reindexed": true }\n') },
    markdown: { then: () => put(root, "md-version/records.md", "# Records\n") },
    map: { then: () => put(root, "map/index.html", "<p>map</p>\n") },
    types: { then: () => put(root, "gen/titles.txt", "titles\n") },
  });
  assert.equal(afterEdit(root, writing), null);
  assert.deepEqual(writing.ran, EVERYTHING);
  const settled = tools(VIEWS);
  afterEdit(root, settled);
  assert.deepEqual(settled.ran, []);
  const changing = tools({ ...VIEWS, validate: { then: () => put(root, "notes.txt", "changed while the checks ran\n") } });
  put(root, "notes.txt", "two\n");
  assert.equal(afterEdit(root, changing), null);
  assert.deepEqual(changing.ran, CHECKS);
  const next = tools(VIEWS);
  afterEdit(root, next);
  assert.deepEqual(next.ran, CHECKS);
  const refusing = tools({ ...VIEWS, validate: { code: 1, stdout: "a refusal\n", then: () => put(root, "notes.txt", "changed again\n") } });
  put(root, "notes.txt", "three\n");
  assert.equal(afterEdit(root, refusing), "a refusal");
  const after = tools(VIEWS);
  afterEdit(root, after);
  assert.deepEqual(after.ran, CHECKS);
  const quiet = tools(VIEWS);
  afterEdit(root, quiet);
  assert.deepEqual(quiet.ran, []);
});
