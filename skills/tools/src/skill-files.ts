import { existsSync, mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { initAgain } from "./agents.ts";
import type { InitReport, RemoveReport } from "./init.ts";
import type { HookFileAgent } from "./plugin-files.ts";

// The project's skill files for Gemini CLI and Qwen Code (s-cd2c5abbsyvcq6h). Each contains the name and the description of a skill, and tells the agent
// where to read the skill's text.

const ASSETS = new URL("../assets/", import.meta.url);
const AGENTS: HookFileAgent[] = ["gemini", "qwen"];

const lf = (text: string) => text.replaceAll("\r\n", "\n");
const DESCRIPTION = /^description: (.*)$/m;

/** The folder of the skills of the plugin for OpenCode and Pi. The npm package has it beside dist/, and in this repository the build writes it into npm/package/. */
const SKILLS = [new URL("../plugin/skills/", import.meta.url), new URL("../npm/package/plugin/skills/", import.meta.url)].find((folder) => existsSync(folder));

/** The path of the project's skill file for the skill `name`. */
const pathOf = (agent: HookFileAgent, name: string) => `.${agent}/skills/${name}/SKILL.md`;

/** The skills of the plugin for OpenCode and Pi, each with its description. */
function skills(): Array<{ name: string; description: string }> {
  if (!SKILLS) throw new Error("these SpecSheriff tools have no folder plugin/skills/, which holds the names and the descriptions of the skills");
  return readdirSync(SKILLS).sort().map((name) => ({ name, description: DESCRIPTION.exec(lf(readFileSync(new URL(`${name}/SKILL.md`, SKILLS), "utf8")))![1]! }));
}

/** The text of the skill file for the skill `name`, made from `form`. */
const textFrom = (form: string, name: string, description: string) => form.replaceAll("<skill>", () => name).replace("<description>", () => description);

/** The form of the skill files that this release writes, followed by the forms that earlier releases wrote, each kept as `earlier/skill-file-<the release that first wrote it>`. */
function forms(assets: URL): string[] {
  const dir = new URL("earlier/", assets);
  const earlier = existsSync(dir) ? readdirSync(dir).filter((file) => file.startsWith("skill-file-")) : [];
  return [new URL("skill-file.md", ASSETS), ...earlier.map((file) => new URL(file, dir))].map((file) => lf(readFileSync(file, "utf8")));
}

/** The text that this release writes into the skill file for the skill `name`. */
const textOf = (name: string, description: string) => textFrom(forms(ASSETS)[0]!, name, description);

/** Whether the sheriff init of this release or of an earlier one wrote `text` into the skill file for the skill `name`, whatever description of the skill the text contains. */
function writtenByInit(text: string, name: string, assets: URL): boolean {
  const description = DESCRIPTION.exec(lf(text))?.[1];
  return description !== undefined && forms(assets).some((form) => textFrom(form, name, description) === lf(text));
}

/** The files `.<agent>/skills/<name>/SKILL.md` of the project, each with its text. */
function held(root: string, agent: HookFileAgent): Array<{ name: string; path: string; text: string }> {
  const folder = join(root, `.${agent}`, "skills");
  if (!existsSync(folder)) return [];
  return readdirSync(folder).sort().map((name) => ({ name, path: pathOf(agent, name) })).filter(({ path }) => existsSync(join(root, path)))
    .map((file) => ({ ...file, text: readFileSync(join(root, file.path), "utf8") }));
}

/** Writes the skill files for the agent, as `sheriff init` does, and names each. It replaces a file that sheriff init wrote, and leaves as it is any other file that differs from what it would write. */
export function writeSkillFiles(root: string, agent: HookFileAgent, report: InitReport, assets: URL = ASSETS): void {
  const there = new Map(held(root, agent).map(({ name, text }) => [name, text]));
  for (const { name, description } of skills()) {
    const path = pathOf(agent, name);
    const text = textOf(name, description);
    const old = there.get(name);
    if (old === undefined) report.written.push(path);
    else if (lf(old) === text) continue;
    else if (writtenByInit(old, name, assets)) report.replaced.push(path);
    else {
      report.left.push(path);
      continue;
    }
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
}

/** Deletes each skill file that sheriff init wrote, and each folder of skills that is then empty, as `sheriff remove` does. Names each SpecSheriff skill file that differs, and leaves it in place. */
export function removeSkillFiles(root: string, report: RemoveReport, assets: URL = ASSETS): void {
  const removeEmpty = (folder: string) => {
    if (existsSync(folder) && readdirSync(folder).length === 0) rmdirSync(folder);
  };
  for (const agent of AGENTS) {
    for (const { name, path, text } of held(root, agent)) {
      if (writtenByInit(text, name, assets)) {
        rmSync(join(root, path));
        report.removed.push(path);
        removeEmpty(dirname(join(root, path)));
      } else if (skills().some((skill) => skill.name === name)) report.left.push(`${path}, which differs from what sheriff init writes`);
    }
    removeEmpty(join(root, `.${agent}`, "skills"));
  }
}

/** The faults that the checks of a repository's setup (s-y8rg2exffxayph4) find in the skill files for the agent: one for each file that is missing. */
export function missingSkillFiles(root: string, agent: HookFileAgent): string[] {
  return skills().map(({ name }) => pathOf(agent, name)).filter((path) => !existsSync(join(root, path)))
    .map((path) => `${path}, which offers one of SpecSheriff's skills to the agent, is missing. ${initAgain(agent)} writes it.`);
}

/** The faults that the checks of a repository's setup find in the skill files, whichever agent the checks are run for: one for each file that sheriff init would replace. */
export function replaceableSkillFiles(root: string, assets: URL = ASSETS): string[] {
  return AGENTS.flatMap((agent) => held(root, agent).flatMap(({ name, path, text }) => {
    const skill = skills().find((s) => s.name === name);
    if (!skill || lf(text) === textOf(name, skill.description) || !writtenByInit(text, name, assets)) return [];
    return [`${path} differs from what this release of sheriff init writes. ${initAgain(agent)} replaces it.`];
  }));
}
