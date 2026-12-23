import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { git } from "./diff.js";
import { earlierDeclarations, hookFaults, missingDeclarations } from "./init.js";
import { blockFault } from "./instructions-block.js";
import { currentTexts, readSnapshot, writeSnapshot } from "./instruction-snapshot.js";
import { parentSpecification } from "./binding.js";
import { validate } from "./validate.js";
/** The names of the hooks that git runs. A file directly in `.githooks/` with one of these names is a git hook. */
const GIT_HOOKS = new Set([
    "applypatch-msg", "pre-applypatch", "post-applypatch", "pre-commit", "pre-merge-commit", "prepare-commit-msg", "commit-msg",
    "post-commit", "pre-rebase", "post-checkout", "post-merge", "pre-push", "pre-receive", "update", "proc-receive", "post-receive",
    "post-update", "reference-transaction", "push-to-checkout", "pre-auto-gc", "post-rewrite", "sendemail-validate",
    "fsmonitor-watchman", "p4-changelist", "p4-prepare-changelist", "p4-post-changelist", "p4-pre-submit", "post-index-change",
]);
/** Runs the checks of the repository's setup for the agent, in the order in which the rule on these checks (s-y8rg2exffxayph4) lists them. */
export function setupChecks(root, agent, options = {}) {
    return [
        { name: "git's core.hooksPath names .githooks", faults: hooksPathFaults(root) },
        { name: "the git hooks that sheriff init writes are in .githooks/, as this release writes them", faults: hookFaults(root, options.assets) },
        { name: "the git hooks in .githooks/ are executable", faults: executableFaults(root) },
        { name: `the declarations of the plugin for ${agent === "claude" ? "Claude Code" : "Codex CLI"} that sheriff init writes are present`, faults: missingDeclarations(root, agent) },
        { name: "no declaration or hook in the agents' settings contains what an earlier release of sheriff init wrote", faults: earlierDeclarations(root, options.assets) },
        { name: "the git hooks find SpecSheriff tools that can run", faults: toolsFaults(options.env ?? process.env, options.node ?? process.versions.node) },
        { name: "sheriff validate accepts the specification", faults: validateFaults(root) },
        { name: "SpecSheriff's block of instructions is in the file into which sheriff init writes it, as this release writes it", faults: [blockFault(root, agent, options.assets)].filter((f) => f !== null) },
        { name: "the instruction files for agents are unchanged since the snapshot of the instruction files was written", faults: snapshotFaults(root) },
    ];
}
function hooksPathFaults(root) {
    const path = git(root, "config", "core.hooksPath").out.trim();
    if (path === ".githooks")
        return [];
    if (!path)
        return ["git's core.hooksPath is unset, so git runs none of the git hooks in .githooks/. Running sheriff init again sets it to .githooks."];
    return [`git's core.hooksPath names ${path}, not .githooks, so git runs none of the git hooks that sheriff init writes. Running sheriff init again sets it to .githooks.`];
}
/**
 * Each git hook in `.githooks/` that is not executable. A hook is not executable where git's index contains it without the executable
 * mode, or where the file system keeps the executable bit and the hook's file lacks that bit.
 */
function executableFaults(root) {
    const keepsBit = git(root, "config", "--bool", "core.fileMode").out.trim() !== "false";
    const modes = new Map(git(root, "ls-files", "-s", "--", ".githooks").out.split("\n").filter(Boolean).map((line) => {
        const [info, file] = line.split("\t");
        return [file, info.split(" ")[0]];
    }));
    const dir = join(root, ".githooks");
    const files = new Set([...modes.keys(), ...(existsSync(dir) ? readdirSync(dir).map((name) => `.githooks/${name}`) : [])]);
    return [...files].filter((file) => {
        const name = file.slice(".githooks/".length);
        if (name.includes("/") || !GIT_HOOKS.has(name))
            return false;
        const mode = modes.get(file);
        if (mode !== undefined && mode !== "100755")
            return true;
        const full = join(root, file);
        return keepsBit && existsSync(full) && statSync(full).isFile() && (statSync(full).mode & 0o111) === 0;
    }).sort().map((file) => `the git hook ${file} is not executable, so git skips it. To make it executable on every system, run chmod +x ${file} and git update-index --chmod=+x ${file}, then commit the change.`);
}
/** The first version number in a text, as a list of its numeric parts. */
const versionOf = (text) => (/\d+(\.\d+)*/.exec(text)?.[0] ?? "0").split(".").map(Number);
/** Whether the version `a` is higher than the version `b`, the two compared as semantic versions. */
function higher(a, b) {
    for (let i = 0; i < Math.max(a.length, b.length); i++)
        if ((a[i] ?? 0) !== (b[i] ?? 0))
            return (a[i] ?? 0) > (b[i] ?? 0);
    return false;
}
/** The first release of the SpecSheriff tools whose packages are installed from npm rather than carried in their own code. */
const PACKAGES_INSTALLED_FROM = versionOf("1.11.0");
/**
 * Whether the git hooks would find SpecSheriff tools that can run. The directories searched are those in which the git hooks that
 * sheriff init writes look (s-4mej6ccn7xu3d3p). Whether a set of SpecSheriff tools can run is decided in the same
 * way as those git hooks decide it. Where no set can run, the fault that this check reports gives the reason why the set whose `release` file begins with the
 * highest version cannot run.
 */
function toolsFaults(env, node) {
    const slashed = (path) => path.replaceAll("\\", "/");
    const home = env.HOME || env.USERPROFILE || homedir();
    // Each line that git prints holds a key in lower case, a space and the data directory that the plugin has in one harness.
    const recorded = (spawnSync("git", ["config", "--global", "--get-regexp", "^specsheriff[.][a-z0-9-]+plugindata$"], { env, encoding: "utf8", windowsHide: true }).stdout ?? "")
        .split(/\r?\n/).filter(Boolean).map((line) => slashed(line.slice(line.indexOf(" ") + 1)));
    const plugins = env.CLAUDE_CODE_PLUGIN_CACHE_DIR || `${env.CLAUDE_CONFIG_DIR || `${home}/.claude`}/plugins`;
    const cache = `${slashed(env.CODEX_HOME || `${home}/.codex`)}/plugins/cache`;
    // Each set of SpecSheriff tools with the directory in which its packages are installed: node_modules/ beside dist/ in a data
    // directory of the plugin for Claude Code, and node_modules/ at the root of each release of the plugin for Codex CLI under every
    // marketplace in Codex's cache.
    const claude = [...recorded, `${plugins}/data/specsheriff-specsheriff-marketplace`].map((dir) => ({ dir, packages: `${dir}/node_modules` }));
    const codex = (existsSync(cache) ? readdirSync(cache) : []).flatMap((marketplace) => {
        const plugin = `${cache}/${marketplace}/specsheriff`;
        return existsSync(plugin) ? readdirSync(plugin).map((version) => ({ dir: `${plugin}/${version}/tools`, packages: `${plugin}/${version}/node_modules` })) : [];
    });
    let runs = null;
    let blocked = null;
    for (const { dir, packages } of [...claude, ...codex]) {
        if (!existsSync(join(dir, "release")))
            continue;
        const version = versionOf(readFileSync(join(dir, "release"), "utf8").split(/\s/)[0] ?? "");
        let need = "0";
        try {
            need = String(JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).engines?.node ?? "0");
        }
        catch {
            // A set of SpecSheriff tools without a readable package.json names no version of Node.js that it needs.
        }
        let why = null;
        if (higher(versionOf(need), versionOf(node))) {
            why = `the SpecSheriff tools that the git hooks find, in ${dir}, need Node.js ${versionOf(need).join(".")} or later, and this machine runs Node.js ${node}, so the git hooks run no check of SpecSheriff.`;
        }
        else if (!higher(PACKAGES_INSTALLED_FROM, version) && !existsSync(packages)) {
            why = `the packages that the SpecSheriff tools in ${dir} need are not installed, so the git hooks run no check of SpecSheriff. The agent's next session installs them.`;
        }
        if (!why)
            runs = !runs || higher(version, runs) ? version : runs;
        else if (!blocked || higher(version, blocked.version))
            blocked = { version, why };
    }
    if (runs)
        return [];
    return [blocked?.why ?? "the git hooks find no SpecSheriff tools in the directories where they look for them, so they run no check of SpecSheriff."];
}
function validateFaults(root) {
    try {
        const refused = validate(root, { before: parentSpecification(root) ?? undefined }).filter((f) => !f.reported);
        return refused.length ? [`sheriff validate refuses the specification, with ${refused.length} finding${refused.length > 1 ? "s" : ""}. Run sheriff validate to see them.`] : [];
    }
    catch (error) {
        return [`sheriff validate refuses the specification: ${error.message}`];
    }
}
/** Whether the instruction files have changed since the snapshot was written. Where the snapshot is missing, the function writes it and reports no change. */
function snapshotFaults(root) {
    const snapshot = readSnapshot(root);
    if (!snapshot) {
        writeSnapshot(root, false);
        return [];
    }
    const now = currentTexts(root);
    const changed = [...new Set([...Object.keys(now), ...Object.keys(snapshot.files)])].filter((path) => now[path] !== snapshot.files[path]).sort();
    if (!changed.length)
        return [];
    return [`the instruction files for agents have changed since the snapshot of the instruction files was written: ${changed.join(", ")}. ` +
            "sheriff doctor --read has the reader of instruction files for agents read the change, and sheriff doctor --snapshot then writes the snapshot anew."];
}
