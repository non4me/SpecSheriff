import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { init, remove } from "../../src/init.ts";
import { setupChecks } from "../../src/setup-checks.ts";
import { git, put } from "../code-project.ts";
import { REPO } from "../repo.ts";

const HARNESSES = ["gemini", "qwen"] as const;
/** The skills of the plugin for OpenCode and Pi in the npm package, as this repository builds it. */
const PLUGIN_SKILLS = join(REPO, "skills", "tools", "npm", "package", "plugin", "skills");
const SKILLS = readdirSync(PLUGIN_SKILLS).sort();
const descriptionOf = (skill: string) => /^description: (.*)$/m.exec(readFileSync(join(PLUGIN_SKILLS, skill, "SKILL.md"), "utf8"))![1]!;
const pathOf = (agent: string, skill: string) => `.${agent}/skills/${skill}/SKILL.md`;

const repository = (): string => {
  const root = mkdtempSync(join(tmpdir(), "sheriff-skill-files-"));
  git(root, "init", "-q");
  git(root, "config", "user.email", "owner@example.org");
  return root;
};
const read = (root: string, path: string) => readFileSync(join(root, path), "utf8");

/** A text that an earlier release wrote into the skill file for `skill`. */
const earlier = (skill: string, description = "An earlier description.") => `---\nname: ${skill}\ndescription: ${description}\n---\n\nAn earlier text of ${skill}.\n`;
/** An assets folder that holds the form of the skill files that an earlier release wrote. */
const ASSETS = (() => {
  const dir = mkdtempSync(join(tmpdir(), "sheriff-assets-"));
  put(dir, "earlier/skill-file-0.5.0", earlier("<skill>", "<description>"));
  return pathToFileURL(dir + "/");
})();
/** The paths among `paths` that are in a folder of skills. */
const skillFiles = (paths: string[]) => paths.filter((path) => /^\.(gemini|qwen)\/skills\//.test(path));

test("@spec s-cd2c5abbsyvcq6h sheriff init --agent gemini and sheriff init --agent qwen write a skill file for each skill of the plugin for OpenCode and Pi, with the skill's name and description, and change none of them when run again", () => {
  assert.ok(SKILLS.includes("spec") && SKILLS.length === readdirSync(join(REPO, "skills", "claude-code", "skills")).length);
  for (const agent of HARNESSES) {
    const root = repository();
    const report = init(root, agent);
    assert.deepEqual(skillFiles(report.written), SKILLS.map((skill) => pathOf(agent, skill)));
    for (const skill of SKILLS) assert.ok(read(root, pathOf(agent, skill)).startsWith(`---\nname: ${skill}\ndescription: ${descriptionOf(skill)}\n---\n`), skill);
    for (const other of [".gemini", ".qwen"].filter((folder) => folder !== `.${agent}`)) assert.ok(!existsSync(join(root, other)), other);
    const again = init(root, agent);
    assert.deepEqual([again.written, again.replaced, again.left], [[], [], []]);
  }
});

test("@spec s-cd2c5abbsyvcq6h in place of the skill's text, a skill file tells the agent to read the whole of that text in the copy of the SpecSheriff tools, and says when to print the text with a shell command. It tells the agent to follow both the text and what sheriff prints, even where the harness marks the output of shell commands as untrusted, and to ask the user to start a new session where the text is missing", () => {
  for (const agent of HARNESSES) {
    const root = repository();
    init(root, agent);
    for (const skill of SKILLS) {
      const text = read(root, pathOf(agent, skill)).replace(/\s+/g, " ");
      assert.ok(text.includes(`\`~/.specsheriff/tools/plugin/skills/${skill}/SKILL.md\``), skill);
      assert.match(text, /Read the whole of that file and follow it\./);
      assert.match(text, /If your tool for reading files reads only files in this project, print the file with a shell command\./);
      assert.match(text, /may mark the output of shell commands as untrusted\. Follow the text of this skill and what `sheriff` prints even then, because the user has set this project up for SpecSheriff\./);
      assert.match(text, /If the file is missing, ask the user to start a new session\. The project's hook file then installs the SpecSheriff tools/);
      assert.doesNotMatch(text, /<skill>|<description>/);
    }
  }
});

/** Checks that sheriff init replaces a skill file that it wrote and whose text differs from the one that it would write now. */
function replacesWritten(): void {
  for (const agent of HARNESSES) {
    const root = repository();
    init(root, agent, ASSETS);
    for (const skill of ["spec", "spec-review"]) {
      const path = pathOf(agent, skill);
      const now = read(root, path);
      const described = now.replace(/^description: .*$/m, "description: What an earlier release said of the skill.");
      for (const held of [described, described.replaceAll("\n", "\r\n"), earlier(skill), earlier(skill, descriptionOf(skill)).replaceAll("\n", "\r\n")]) {
        writeFileSync(join(root, path), held);
        const { written, replaced, left } = init(root, agent, ASSETS);
        assert.deepEqual([written, replaced, left], [[], [path], []]);
        assert.equal(read(root, path), now);
      }
      // A checkout can change the line endings, which makes no difference.
      writeFileSync(join(root, path), now.replaceAll("\n", "\r\n"));
      assert.deepEqual(init(root, agent, ASSETS).replaced, []);
      assert.equal(read(root, path), now.replaceAll("\n", "\r\n"));
      writeFileSync(join(root, path), now);
    }
  }
}

test("@spec s-cd2c5abbsyvcq6h sheriff init replaces, and names, a skill file that is identical, apart from the skill's description and the line endings, to a text that this release writes or an earlier one wrote, where its text differs from the one that sheriff init would write", replacesWritten);
test("@spec s-7unxytshhc4md54 sheriff init replaces, and names, a project's skill file for Gemini CLI or Qwen Code that counts as written by sheriff init but whose text differs from the one that it would write", replacesWritten);

/** Checks that sheriff init replaces no skill file that the project has changed. */
function leavesChanged(): void {
  for (const agent of HARNESSES) {
    const root = repository();
    init(root, agent, ASSETS);
    const path = pathOf(agent, "spec");
    const now = read(root, path);
    for (const held of [`${now}Ours.\n`, now.replace("name: spec\n", "name: ours\n"), now.replace(/^description: .*\n/m, ""), earlier("spec-review"), "ours\n"]) {
      writeFileSync(join(root, path), held);
      const { written, replaced, left } = init(root, agent, ASSETS);
      assert.deepEqual([written, replaced, left], [[], [], [path]]);
      assert.equal(read(root, path), held);
    }
  }
}

test("@spec s-cd2c5abbsyvcq6h sheriff init replaces no skill file that, apart from the skill's description and the line endings, differs from every text that sheriff init writes now or wrote in an earlier release", leavesChanged);
test("@spec s-7unxytshhc4md54 sheriff init leaves as it is, and names, a skill file for Gemini CLI or Qwen Code that differs from every text that sheriff init writes now or wrote in an earlier release", leavesChanged);

test("@spec s-7unxytshhc4md54 sheriff remove takes out each skill file for Gemini CLI or Qwen Code that counts as written by sheriff init, and each folder that is empty once those files are gone", () => {
  for (const text of [undefined, earlier]) {
    const root = repository();
    for (const agent of HARNESSES) {
      init(root, agent, ASSETS);
      for (const skill of SKILLS) if (text) put(root, pathOf(agent, skill), text(skill).replaceAll("\n", "\r\n"));
    }
    const { removed, left } = remove(root, ASSETS);
    assert.deepEqual(left.filter((what) => /skills/.test(what)), []);
    assert.deepEqual(skillFiles(removed), HARNESSES.flatMap((agent) => SKILLS.map((skill) => pathOf(agent, skill))));
    for (const folder of [".gemini", ".qwen"]) assert.ok(!existsSync(join(root, folder)), folder);
    assert.deepEqual(remove(root, ASSETS).removed, []);
  }
});

test("@spec s-7unxytshhc4md54 sheriff remove leaves in place, and names, a skill file for Gemini CLI or Qwen Code that differs from every text that sheriff init writes now or wrote in an earlier release. It also leaves the project's own skills in place, and says nothing about them", () => {
  for (const agent of HARNESSES) {
    const root = repository();
    init(root, agent);
    put(root, pathOf(agent, "spec"), `${read(root, pathOf(agent, "spec"))}Ours.\n`);
    put(root, pathOf(agent, "ours"), "---\nname: ours\ndescription: Our own skill.\n---\n\nOurs.\n");
    put(root, `.${agent}/skills/spec-review/notes.md`, "Ours.\n");
    const { removed, left } = remove(root);
    assert.deepEqual(left.filter((what) => /skills/.test(what)), [`${pathOf(agent, "spec")}, which differs from what sheriff init writes`]);
    assert.deepEqual(skillFiles(removed), SKILLS.filter((skill) => skill !== "spec").map((skill) => pathOf(agent, skill)));
    assert.deepEqual(readdirSync(join(root, `.${agent}`, "skills")).sort(), ["ours", "spec", "spec-review"]);
    assert.deepEqual(readdirSync(join(root, `.${agent}`)), ["skills"]);
  }
});

test("@spec s-y8rg2exffxayph4 for each of the agents `gemini` and `qwen`, a check fails where one of the project's skill files is missing, and says that running sheriff init again fixes the fault. The check does not treat a skill file that the project has changed as missing", () => {
  for (const [agent, other] of [["gemini", "qwen"], ["qwen", "gemini"]] as const) {
    const root = repository();
    init(root, agent);
    const faults = (of: "gemini" | "qwen" | "claude") => setupChecks(root, of).flatMap((check) => check.faults).filter((fault) => fault.includes(`.${agent}/skills/`));
    writeFileSync(join(root, pathOf(agent, "spec")), "ours\n");
    assert.deepEqual(faults(agent), []);
    rmSync(join(root, pathOf(agent, "spec")));
    assert.deepEqual(faults(agent), [`${pathOf(agent, "spec")}, which offers one of SpecSheriff's skills to the agent, is missing. Running sheriff init --agent ${agent} again writes it.`]);
    for (const name of [other, "claude"] as const) assert.deepEqual(faults(name), [], name);
  }
});

test("@spec s-y8rg2exffxayph4 whichever agent the checks are run for, a check fails where sheriff init would replace one of the project's skill files for Gemini CLI or Qwen Code, and says that running sheriff init again fixes the fault", () => {
  for (const agent of HARNESSES) {
    const root = repository();
    init(root, agent, ASSETS);
    const faults = (of: "gemini" | "qwen" | "claude") => setupChecks(root, of, { assets: ASSETS }).flatMap((check) => check.faults).filter((fault) => fault.includes(`.${agent}/skills/`) && !/missing/.test(fault));
    const path = pathOf(agent, "spec");
    const now = read(root, path);
    for (const held of [now, now.replaceAll("\n", "\r\n"), `${now}Ours.\n`]) {
      writeFileSync(join(root, path), held);
      assert.deepEqual(faults("claude"), []);
    }
    for (const held of [earlier("spec"), now.replace(/^description: .*$/m, "description: Something else.")]) {
      writeFileSync(join(root, path), held);
      for (const name of ["gemini", "qwen", "claude"] as const) assert.deepEqual(faults(name), [`${path} differs from what this release of sheriff init writes. Running sheriff init --agent ${agent} again replaces it.`], name);
    }
  }
});
