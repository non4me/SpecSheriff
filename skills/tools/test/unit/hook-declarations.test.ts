// The declarations of the agent's hooks in the project's settings files for Gemini CLI and Qwen Code, and the project's hook files, as `sheriff init` and `sheriff remove` treat them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { init, remove } from "../../src/init.ts";
import { git, put } from "../code-project.ts";
import { REPO } from "../repo.ts";

const { version: TOOLS } = JSON.parse(readFileSync(join(REPO, "skills", "tools", "package.json"), "utf8")) as { version: string };
const HARNESSES = ["gemini", "qwen"] as const;
type Harness = (typeof HARNESSES)[number];
const SETTINGS = { gemini: ".gemini/settings.json", qwen: ".qwen/settings.json" };
const HOOK_FILE = { gemini: ".gemini/specsheriff.mjs", qwen: ".qwen/specsheriff.mjs" };
/** How sheriff init names each of the hooks that it declares, in the order in which it declares them. */
const NAMES = {
  gemini: ["the SessionStart hook", "the BeforeTool hook for ^(write_file|replace)$", "the BeforeTool hook for ^(run_shell_command)$", "the AfterTool hook for ^(write_file|replace|run_shell_command)$"],
  qwen: ["the SessionStart hook", "the PreToolUse hook for ^(write_file|edit)$", "the PreToolUse hook for ^(run_shell_command|monitor)$", "the PostToolUse hook for ^(write_file|edit|run_shell_command|monitor)$"],
};
const named = (agent: Harness) => NAMES[agent].map((name) => `${name} in ${SETTINGS[agent]}`);

type Entry = { matcher?: string; hooks: Array<Record<string, unknown>> };
type Settings = Record<string, unknown> & { hooks: Record<string, Entry[]> };
const read = (root: string, path: string) => readFileSync(join(root, path), "utf8");
const settingsOf = (root: string, agent: Harness) => JSON.parse(read(root, SETTINGS[agent])) as Settings;

function repository(): string {
  const root = mkdtempSync(join(tmpdir(), "sheriff-declarations-"));
  git(root, "init", "-q");
  git(root, "config", "user.email", "owner@example.org");
  return root;
}

/** An entry that an earlier release might have written for the event. The number tells the entries of one event apart. */
const old = (event: string, number: number): Entry => ({ hooks: [{ type: "command", command: `node an-earlier-hook.mjs ${event} ${number}` }] });
/** The settings that an earlier release might have written for the agent: an entry of its own in place of each entry that this release writes. */
function earlierSettings(agent: Harness): Settings {
  const root = repository();
  init(root, agent);
  return { hooks: Object.fromEntries(Object.entries(settingsOf(root, agent).hooks).map(([event, entries]) => [event, entries.map((_, i) => old(event, i))])) };
}
/** The text of a hook file that names the given version, as an earlier release might have written it. */
const oldFile = (version: string, more = "") => `// An earlier hook file.\nconst TOOLS = "${version}";\nconst NODE = "18.0";\n${more}`;
/** An assets folder that holds, for each of the two agents, the declarations and the text of the hook file that an earlier release wrote. */
const ASSETS = (() => {
  const dir = mkdtempSync(join(tmpdir(), "sheriff-assets-"));
  for (const agent of HARNESSES) {
    put(dir, `earlier/plugin-file-${agent}-0.5.0`, oldFile("0.5.0", `// ${agent}\n`));
    for (const [event, entries] of Object.entries(earlierSettings(agent).hooks)) entries.forEach((entry, i) => put(dir, `earlier/${agent}-${event}-0.${i + 5}.0`, JSON.stringify(entry)));
  }
  return pathToFileURL(dir + "/");
})();

test("@spec s-7unxytshhc4md54 sheriff init replaces each declaration in the project's settings file for Gemini CLI or Qwen Code that an earlier release of sheriff init wrote, and names each declaration that it replaces", () => {
  for (const agent of HARNESSES) {
    const root = repository();
    put(root, SETTINGS[agent], JSON.stringify({ theme: "Dark", ...earlierSettings(agent) }));
    assert.deepEqual(init(root, agent, ASSETS).replaced, named(agent));
    const fresh = repository();
    init(fresh, agent);
    assert.deepEqual(settingsOf(root, agent), { theme: "Dark", ...settingsOf(fresh, agent) });
    const again = init(root, agent, ASSETS);
    assert.deepEqual([again.written, again.replaced, again.left], [[], [], []]);
  }
});

test("@spec s-7unxytshhc4md54 sheriff init leaves as it is, and names, each declaration of the project's hook file for Gemini CLI or Qwen Code that differs from what sheriff init writes, and declares no second hook beside it", () => {
  for (const agent of HARNESSES) {
    const root = repository();
    init(root, agent);
    const changed = settingsOf(root, agent);
    for (const entries of Object.values(changed.hooks)) for (const entry of entries) entry.hooks[0]!.timeout = 1;
    const text = JSON.stringify(changed);
    writeFileSync(join(root, SETTINGS[agent]), text);
    const { written, replaced, left } = init(root, agent);
    assert.deepEqual([written, replaced, left], [[], [], named(agent)]);
    assert.equal(read(root, SETTINGS[agent]), text);
  }
});

test("@spec s-7unxytshhc4md54 where the project has changed one of the two hooks that run before an edit and before a shell command, and has removed the other, sheriff init leaves the changed one as it is, names it and declares the missing one", () => {
  for (const [agent, path, event] of [["codex", ".codex/hooks.json", "PreToolUse"], ["gemini", SETTINGS.gemini, "BeforeTool"], ["qwen", SETTINGS.qwen, "PreToolUse"]] as const) {
    for (const kept of [0, 1]) {
      const root = repository();
      init(root, agent);
      const settings = JSON.parse(read(root, path)) as Settings;
      const both = settings.hooks[event]!;
      assert.equal(both.length, 2);
      const changed = { ...both[kept]!, hooks: [{ ...both[kept]!.hooks[0], timeout: 1 }] };
      writeFileSync(join(root, path), JSON.stringify({ hooks: { ...settings.hooks, [event]: [changed] } }));
      const { written, replaced, left } = init(root, agent);
      assert.deepEqual([written, replaced, left], [[path], [], [`the ${event} hook for ${changed.matcher} in ${path}`]]);
      assert.deepEqual((JSON.parse(read(root, path)) as Settings).hooks[event], [changed, both[1 - kept]]);
    }
  }
});

test("@spec s-7unxytshhc4md54 sheriff init and sheriff remove leave as it is, and name, a settings file for Gemini CLI or Qwen Code that is not JSON", () => {
  for (const agent of HARNESSES) {
    const root = repository();
    put(root, SETTINGS[agent], "{ not JSON\n");
    for (const report of [init(root, agent), remove(root)]) {
      assert.ok([...report.left, ...report.notes].some((what) => what.startsWith(`${SETTINGS[agent]} is not JSON`)), JSON.stringify(report));
      assert.equal(read(root, SETTINGS[agent]), "{ not JSON\n");
    }
  }
});

test("@spec s-7unxytshhc4md54 sheriff remove takes out of the project's settings file for Gemini CLI or Qwen Code each declaration that sheriff init writes now or wrote in an earlier release, and each key that is then empty. It deletes the file where no key is left, and keeps every other hook and key", () => {
  for (const agent of HARNESSES) {
    for (const earlier of [false, true]) {
      const alone = repository();
      if (earlier) put(alone, SETTINGS[agent], JSON.stringify(earlierSettings(agent)));
      else init(alone, agent);
      const report = remove(alone, ASSETS);
      assert.ok(report.removed.includes(SETTINGS[agent]), JSON.stringify(report));
      assert.ok(!existsSync(join(alone, `.${agent}`)));
      assert.deepEqual(report.left.filter((what) => /settings/.test(what)), []);

      const root = repository();
      const theirs = { matcher: "write_file", hooks: [{ type: "command", command: "echo theirs" }] };
      const [first] = Object.keys(earlierSettings(agent).hooks).filter((event) => event !== "SessionStart");
      const own = { theme: "Dark", hooks: { [first!]: [theirs], SessionEnd: [theirs] } };
      if (earlier) {
        const { hooks } = earlierSettings(agent);
        put(root, SETTINGS[agent], JSON.stringify({ ...own, hooks: { ...hooks, SessionEnd: [theirs], [first!]: [theirs, ...hooks[first!]!] } }));
      } else {
        put(root, SETTINGS[agent], JSON.stringify(own));
        init(root, agent);
      }
      remove(root, ASSETS);
      assert.deepEqual(settingsOf(root, agent), own);
      assert.deepEqual(remove(root, ASSETS).removed, []);
    }
  }
});

test("@spec s-7unxytshhc4md54 sheriff remove leaves in place, and names, each declaration of the project's hook file for Gemini CLI or Qwen Code that differs from every declaration that sheriff init writes now or wrote in an earlier release", () => {
  for (const agent of HARNESSES) {
    const root = repository();
    init(root, agent);
    const changed = settingsOf(root, agent);
    const start = changed.hooks.SessionStart![0]!;
    start.hooks[0]!.timeout = 1;
    writeFileSync(join(root, SETTINGS[agent]), JSON.stringify(changed));
    const { left } = remove(root, ASSETS);
    assert.deepEqual(left.filter((what) => /settings/.test(what)), [`the SessionStart hook in ${SETTINGS[agent]}, which differs from what sheriff init writes`]);
    assert.deepEqual(settingsOf(root, agent), { hooks: { SessionStart: [start] } });
  }
});

/** What sheriff init does with the project's hook file for the agent in the repository at `root`. */
const about = (root: string, agent: Harness) => {
  const { written, replaced, left } = init(root, agent, ASSETS);
  const at = (paths: string[]) => paths.includes(HOOK_FILE[agent]);
  return { written: at(written), replaced: at(replaced), left: at(left) };
};
const NOTHING = { written: false, replaced: false, left: false };
/** The version that a later release might have. */
const HIGHER = `${Number(TOOLS.split(".")[0]) + 1}.0.0`;

/** Checks that sheriff init replaces a hook file that an earlier release of the SpecSheriff tools wrote. */
function replacesEarlier(): void {
  for (const agent of HARNESSES) {
    const root = repository();
    assert.deepEqual(about(root, agent), { ...NOTHING, written: true });
    const now = read(root, HOOK_FILE[agent]);
    const lower = now.replace(`TOOLS = "${TOOLS}"`, 'TOOLS = "0.9.0"').replace(/NODE = ".*"/, 'NODE = "18.19"');
    for (const held of [lower, lower.replaceAll("\n", "\r\n"), oldFile("0.5.0", `// ${agent}\n`), oldFile("0.6.1", `// ${agent}\n`).replaceAll("\n", "\r\n")]) {
      writeFileSync(join(root, HOOK_FILE[agent]), held);
      assert.deepEqual(about(root, agent), { ...NOTHING, replaced: true });
      assert.equal(read(root, HOOK_FILE[agent]), now);
    }
    // A checkout can change the line endings, which makes no difference.
    writeFileSync(join(root, HOOK_FILE[agent]), now.replaceAll("\n", "\r\n"));
    assert.deepEqual(about(root, agent), NOTHING);
  }
}

test("@spec s-587nhdwch2m86re sheriff init replaces, and names, a hook file that names a lower version than that of the SpecSheriff tools whose sheriff init runs, where the file is identical, apart from the versions and the line endings, to a text that this release writes or an earlier one wrote", replacesEarlier);
test("@spec s-7unxytshhc4md54 sheriff init replaces, and names, a project's hook file for Gemini CLI or Qwen Code that an earlier release wrote", replacesEarlier);

/** Checks that sheriff init replaces no hook file that the project has changed or that a later release wrote. */
function leavesOthers(): void {
  for (const agent of HARNESSES) {
    const root = repository();
    init(root, agent, ASSETS);
    const now = read(root, HOOK_FILE[agent]);
    for (const held of [`${now}// ours\n`, now.replace(`TOOLS = "${TOOLS}"`, 'TOOLS = "0.9.0"') + "// ours\n", now.replace(`TOOLS = "${TOOLS}"`, `TOOLS = "${HIGHER}"`), oldFile(HIGHER, `// ${agent}\n`), oldFile("0.5.0", "// ours\n")]) {
      writeFileSync(join(root, HOOK_FILE[agent]), held);
      assert.deepEqual(about(root, agent), { ...NOTHING, left: true });
      assert.equal(read(root, HOOK_FILE[agent]), held);
    }
  }
}

test("@spec s-587nhdwch2m86re sheriff init replaces no hook file that the project has changed or that names the version of a later release, because neither counts as written by an earlier release", leavesOthers);
test("@spec s-7unxytshhc4md54 sheriff init leaves as it is, and names, a project's hook file for Gemini CLI or Qwen Code that the project has changed or that a later release wrote", leavesOthers);

test("@spec s-7unxytshhc4md54 sheriff remove takes out a project's hook file for Gemini CLI or Qwen Code that holds, apart from the versions that it names, what sheriff init writes now or wrote in an earlier release. It leaves in place, and names, a hook file that differs", () => {
  for (const agent of HARNESSES) {
    const fresh = repository();
    init(fresh, agent);
    const now = read(fresh, HOOK_FILE[agent]);
    for (const held of [now, now.replace(`TOOLS = "${TOOLS}"`, `TOOLS = "${HIGHER}"`).replaceAll("\n", "\r\n"), oldFile("0.7.0", `// ${agent}\n`)]) {
      const root = repository();
      put(root, HOOK_FILE[agent], held);
      assert.deepEqual(remove(root, ASSETS), { removed: [HOOK_FILE[agent]], left: [], notes: [] });
      assert.ok(!existsSync(join(root, `.${agent}`)));
    }
    const root = repository();
    put(root, HOOK_FILE[agent], `${now}// ours\n`);
    assert.deepEqual(remove(root, ASSETS), { removed: [], left: [`${HOOK_FILE[agent]}, which differs from what sheriff init writes`], notes: [] });
    assert.equal(read(root, HOOK_FILE[agent]), `${now}// ours\n`);
  }
});
