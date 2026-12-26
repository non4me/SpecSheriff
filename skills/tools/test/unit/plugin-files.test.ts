import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { init, remove, type InitReport } from "../../src/init.ts";
import { git, put } from "../code-project.ts";
import { REPO } from "../repo.ts";

const { version: TOOLS, engines } = JSON.parse(readFileSync(join(REPO, "skills", "tools", "package.json"), "utf8"));
/** The plugin files, each with the agent for which sheriff init writes it and the name under which the texts of earlier releases are kept. */
const FILES = [["opencode", ".opencode/plugins/specsheriff.js", "opencode"], ["opencode", ".opencode/plugins/specsheriff/tui.js", "tui"], ["pi", ".pi/extensions/specsheriff.js", "pi"]] as const;
/** The text of a plugin file that names the given version, as an earlier release might have written it. */
const old = (version: string, more = "") => `// An earlier plugin file.\nconst TOOLS = "${version}";\nconst NODE = "18.0";\n${more}`;

const repository = (): string => {
  const root = mkdtempSync(join(tmpdir(), "sheriff-plugin-files-"));
  git(root, "init", "-q");
  git(root, "config", "user.email", "owner@example.org");
  return root;
};
const read = (root: string, path: string) => readFileSync(join(root, path), "utf8");
const change = (root: string, path: string, edit: (text: string) => string) => writeFileSync(join(root, path), edit(read(root, path)));
/** An assets folder that holds, for each plugin file, the text that an earlier release wrote. */
const ASSETS = (() => {
  const dir = mkdtempSync(join(tmpdir(), "sheriff-assets-"));
  for (const [, , name] of FILES) put(dir, `earlier/plugin-file-${name}-0.5.0`, old("0.5.0", `// ${name}\n`));
  return pathToFileURL(dir + "/");
})();
/** What a report of sheriff init says about the plugin files. */
const about = ({ written, replaced, left }: InitReport) => {
  const files = (paths: string[]) => paths.filter((path) => FILES.some(([, file]) => file === path));
  return { written: files(written), replaced: files(replaced), left: files(left) };
};
const NOTHING = { written: [], replaced: [], left: [] };

test("@spec s-nabhskstujukpw5 sheriff init --agent opencode writes .opencode/plugins/specsheriff.js and .opencode/plugins/specsheriff/tui.js, and sheriff init --agent pi writes .pi/extensions/specsheriff.js. Each file names the version of the SpecSheriff tools that wrote it and the lowest version of Node.js on which they run", () => {
  for (const agent of ["opencode", "pi"] as const) {
    const root = repository();
    const own = FILES.filter(([of]) => of === agent).map(([, path]) => path);
    assert.deepEqual(about(init(root, agent)), { ...NOTHING, written: own });
    for (const [, path] of FILES) assert.equal(existsSync(join(root, path)), own.some((mine) => mine === path), path);
    for (const path of own) {
      assert.match(read(root, path), new RegExp(`^const TOOLS = "${TOOLS.replaceAll(".", "\\.")}";$`, "m"), path);
      assert.match(read(root, path), new RegExp(`^const NODE = "${engines.node.replace(">=", "").replaceAll(".", "\\.")}";$`, "m"), path);
      assert.doesNotMatch(read(root, path), /include/, path);
    }
    assert.deepEqual(about(init(root, agent)), NOTHING, "run again, sheriff init changes nothing");
  }
});

test("@spec s-nabhskstujukpw5 sheriff init replaces, and names, a plugin file that names a lower version than that of the SpecSheriff tools that run sheriff init, where the file is identical, apart from the versions and the line endings, to a text that this release writes or an earlier one wrote", () => {
  for (const [agent, path, name] of FILES) {
    const root = repository();
    init(root, agent, ASSETS);
    const now = read(root, path);
    const lower = (text: string) => text.replace(`TOOLS = "${TOOLS}"`, 'TOOLS = "0.9.0"').replace(/NODE = ".*"/, 'NODE = "18.19"');
    for (const held of [lower(now), lower(now).replaceAll("\n", "\r\n"), old("0.5.0", `// ${name}\n`), old("0.6.1", `// ${name}\n`).replaceAll("\n", "\r\n")]) {
      writeFileSync(join(root, path), held);
      assert.deepEqual(about(init(root, agent, ASSETS)), { ...NOTHING, replaced: [path] });
      assert.equal(read(root, path), now);
    }
  }
});

test("@spec s-nabhskstujukpw5 sheriff init leaves as it is, and names, a plugin file that the project has changed or that a later release wrote", () => {
  for (const [agent, path, name] of FILES) {
    const root = repository();
    init(root, agent, ASSETS);
    const now = read(root, path);
    const [major, ...rest] = TOOLS.split(".");
    const higher = `${Number(major) + 1}.${rest.join(".")}`;
    for (const held of [`${now}// ours\n`, now.replace(`TOOLS = "${TOOLS}"`, 'TOOLS = "0.9.0"') + "// ours\n", now.replace(`TOOLS = "${TOOLS}"`, `TOOLS = "${higher}"`), old(higher, `// ${name}\n`), old("0.5.0", "// ours\n")]) {
      writeFileSync(join(root, path), held);
      assert.deepEqual(about(init(root, agent, ASSETS)), { ...NOTHING, left: [path] });
      assert.equal(read(root, path), held);
    }
    // A checkout can change the line endings, which makes no difference.
    writeFileSync(join(root, path), now.replaceAll("\n", "\r\n"));
    assert.deepEqual(about(init(root, agent, ASSETS)), NOTHING);
  }
});

test("@spec s-7unxytshhc4md54 sheriff init replaces, and names, a project's plugin file for OpenCode or Pi that an earlier release wrote, and leaves as it is, and names, any other plugin file that differs from what it would write", () => {
  for (const [agent, path, name] of FILES) {
    const root = repository();
    put(root, path, old("0.5.0", `// ${name}\n`));
    assert.deepEqual(about(init(root, agent, ASSETS)).replaced, [path]);
    change(root, path, (text) => `${text}// ours\n`);
    assert.deepEqual(about(init(root, agent, ASSETS)).left, [path]);
    assert.ok(read(root, path).endsWith("// ours\n"));
  }
});

test("@spec s-7unxytshhc4md54 sheriff remove takes out the project's plugin files for OpenCode and Pi, where each holds, apart from the versions that it names, what sheriff init writes now or wrote in an earlier release. It also takes out the folders that are left empty", () => {
  const now = (name: string) => {
    const root = repository();
    const [agent, path] = FILES.find((file) => file[2] === name)!;
    init(root, agent);
    return read(root, path);
  };
  const texts: Array<(name: string) => string> = [now, (name) => now(name).replace(`TOOLS = "${TOOLS}"`, 'TOOLS = "99.0.0"').replaceAll("\n", "\r\n"), (name) => old("0.7.0", `// ${name}\n`)];
  for (const text of texts) {
    const root = repository();
    for (const [, path, name] of FILES) put(root, path, text(name));
    const report = remove(root, ASSETS);
    assert.deepEqual(report.left, []);
    assert.deepEqual(report.removed, FILES.map(([, path]) => path));
    for (const dir of [".opencode", ".pi"]) assert.ok(!existsSync(join(root, dir)), dir);
    assert.deepEqual(remove(root, ASSETS), { removed: [], left: [], notes: [] });
  }
});

test("@spec s-7unxytshhc4md54 sheriff remove leaves in place, and names, each plugin file for OpenCode or Pi that differs from every text that sheriff init writes now or wrote in an earlier release. It also leaves in place each folder that still contains a file", () => {
  const root = repository();
  init(root, "opencode");
  init(root, "pi");
  change(root, ".opencode/plugins/specsheriff.js", (text) => `${text}// ours\n`);
  put(root, ".pi/settings.json", "{}\n");
  const report = remove(root);
  assert.deepEqual(report.left.filter((what) => what.includes("specsheriff.js")), [".opencode/plugins/specsheriff.js, which differs from what sheriff init writes"]);
  assert.ok(existsSync(join(root, ".opencode/plugins/specsheriff.js")));
  assert.ok(!existsSync(join(root, ".opencode/plugins/specsheriff")));
  assert.ok(existsSync(join(root, ".pi/settings.json")));
  assert.ok(!existsSync(join(root, ".pi/extensions")));
});
