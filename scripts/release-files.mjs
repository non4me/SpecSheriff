// Writes a release's versions and its changelog entry into the files of the repository at `root`, as
// internal/release.md describes.
import { execSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { withEntry } from "./versions.mjs";

/**
 * Each part's version is written into the file where the part keeps it. The project's version is written into the root
 * package.json and package-lock.json, and the guidelines' version into the root package.json. The tools' version is also
 * written into the recipe for CI in the guide to the plugin for Claude Code, skills/claude-code/README.md. That recipe
 * installs that version of the npm package `specsheriff`. Finally, the changelog entry is written.
 */
export function writeVersions(root, versions, changelogEntry) {
  const path = (p) => join(root, p);
  // On Windows, npm is a `.cmd` script, so it has to be run through the shell. The version passed to npm is computed,
  // never typed in by a person. A release that does not raise the tools' version passes npm the tools' current version,
  // and npm refuses that version unless --allow-same-version is given.
  execSync(`npm version ${versions.tools} -w specsheriff-tools --no-git-tag-version --allow-same-version`, { cwd: root, stdio: ["ignore", "ignore", "inherit"] });
  for (const [file, pattern, written] of [
    ["skills/claude-code/.claude-plugin/plugin.json", /"version": "[^"]*"/, `"version": "${versions.plugin}"`],
    ["skills/claude-code/.cursor-plugin/plugin.json", /"version": "[^"]*"/, `"version": "${versions.plugin}"`],
    ["skills/claude-code/.grok-plugin/plugin.json", /"version": "[^"]*"/, `"version": "${versions.plugin}"`],
    ["skills/claude-code/.antigravity-plugin/plugin.json", /"version": "[^"]*"/, `"version": "${versions.plugin}"`],
    ["skills/codex/.codex-plugin/plugin.json", /"version": "[^"]*"/, `"version": "${versions.plugin}"`],
    ["skills/pytest-specsheriff/pyproject.toml", /^version = "[^"]*"/m, `version = "${versions.tools}"`],
    ["skills/claude-code/README.md", /specsheriff@\d+\.\d+\.\d+/, `specsheriff@${versions.tools}`],
  ]) {
    const text = readFileSync(path(file), "utf8");
    if (!pattern.test(text)) throw new Error(`${file} names no version where the release writes it`);
    writeFileSync(path(file), text.replace(pattern, () => written));
  }
  const writeJson = (file, change) => {
    const data = JSON.parse(readFileSync(path(file), "utf8"));
    change(data);
    writeFileSync(path(file), `${JSON.stringify(data, null, 2)}\n`);
  };
  writeJson("package.json", (p) => Object.assign(p, { version: versions.project, guidelinesVersion: versions.guidelines }));
  writeJson("package-lock.json", (l) => {
    l.version = versions.project;
    l.packages[""].version = versions.project;
  });
  const changelog = path("CHANGELOG.md");
  writeFileSync(changelog, withEntry(existsSync(changelog) ? readFileSync(changelog, "utf8") : null, changelogEntry));
}
