// The skills that the MCP server gives an agent (s-sy7wbwzt98jp2zt) and its harness (s-w5y62j9zkt6u9a9).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export interface Skill {
  name: string;
  /** When to use the skill, in the skill's own words. */
  description: string;
  /** The text that tells an agent how to do the work. */
  text: string;
  /** The whole SKILL.md: the name and the description, followed by the text. */
  file: string;
}

/**
 * The skills in the folder `skills/` of the SpecSheriff tools at `tools`, or none where they have no such folder. The build of the npm package `specsheriff` writes
 * that folder (s-p83tx24zu8tydw6), with `<tools>` wherever a skill names the path to the SpecSheriff tools. This function fills that path in.
 */
export function skillsIn(tools: string): Skill[] {
  const folder = join(tools, "skills");
  if (!existsSync(folder)) return [];
  return readdirSync(folder).sort().map((name) => {
    const file = readFileSync(join(folder, name, "SKILL.md"), "utf8").replaceAll("<tools>", () => tools.replaceAll("\\", "/"));
    const [, description, text] = /^---\nname: .+\ndescription: (.+)\n---\n\n([\s\S]+)$/.exec(file) ?? [];
    if (!description || !text) throw new Error(`${join(folder, name, "SKILL.md")} does not begin with the skill's name and description`);
    return { name, description, text, file };
  });
}
