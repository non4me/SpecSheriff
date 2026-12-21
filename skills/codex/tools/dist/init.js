import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { isUnionLine } from "./approvals.js";
import { loadConfig } from "./config.js";
import { git } from "./diff.js";
import { removeBlock, writeBlock } from "./instructions-block.js";
import { specificationOwners, testsRunRule } from "./model.js";
import { newSid } from "./reindex.js";
import { append } from "./settings.js";
import { canonical, loadSpecification } from "./spec-files.js";
import { writtenVersion } from "./schema.js";
/** The agents a repository is set up for: Claude Code and Codex CLI. */
export const AGENTS = ["claude", "codex"];
const ASSETS = new URL("../assets/", import.meta.url);
const HOOKS = ["pre-commit", "commit-msg", "pre-push"];
/** Every git hook init writes: the lookup of the tools a plugin keeps on the machine and a call to the script for that hook. */
const HOOK = readFileSync(new URL("githook", ASSETS), "utf8");
/**
 * The texts of one kind that earlier releases of sheriff init wrote, each kept in the assets folder as
 * `earlier/<kind>-<the release that first wrote it>`. The assets folder defaults to the SpecSheriff tools' own assets folder.
 */
function earlier(kind, assets = ASSETS) {
    const dir = new URL("earlier/", assets);
    if (!existsSync(dir))
        return [];
    return readdirSync(dir).filter((f) => f.startsWith(`${kind}-`)).map((f) => readFileSync(new URL(f, dir), "utf8"));
}
const lf = (text) => text.replaceAll("\r\n", "\n");
/** Whether a text is one an earlier release wrote, line endings aside. */
const writtenBefore = (kind, text, assets = ASSETS) => earlier(kind, assets).some((e) => lf(e) === lf(text));
/** What a project declares to Claude Code: the marketplace, read from the branch release, and the plugin. */
const DECLARED = {
    extraKnownMarketplaces: {
        "specsheriff-marketplace": { source: { source: "github", repo: "non4me/SpecSheriff", ref: "release" }, autoUpdate: true },
    },
    enabledPlugins: { "specsheriff@specsheriff-marketplace": true },
};
/**
 * The command of each of the agent's hooks for Codex. It looks for the plugin for Codex CLI in Codex's cache and calls
 * the plugin's script for the hook. Where there is no plugin, it does nothing. Codex passes the whole command to a
 * shell, so the command is a single invocation of sh, whatever shell Codex runs it with. The lookup reads the manifest of each copy of
 * the plugin under every marketplace in that cache. awk then takes the copy whose manifest gives the highest version,
 * comparing the three numbers of each version.
 */
const codexCommand = (script) => "sh -c 'h=${CODEX_HOME:-$HOME/.codex}; case $h in *\\\\*) h=$(printf %s \"$h\" | tr \"\\\\\\\\\" /) ;; esac; " +
    String.raw `p=$(awk -F\" "{ for (i = 2; i + 2 <= NF; i++) if (!(FILENAME in s) && \$i == \"version\" && \$(i + 1) ~ /^[ \t]*:[ \t]*\$/) ` +
    String.raw `{ s[FILENAME]; split(\$(i + 2), v, \".\"); k = sprintf(\"%09d%09d%09d\", v[1], v[2], v[3]); if (k > m) { m = k; f = FILENAME } } } ` +
    String.raw `END { sub(\"[.]codex-plugin/plugin[.]json\$\", \"\", f); print f }" "$h"/plugins/cache/*/specsheriff/*/.codex-plugin/plugin.json 2>/dev/null); ` +
    `if [ -n "$p" ] && [ -f "\${p}hooks/${script}" ]; then exec sh "\${p}hooks/${script}"; fi'`;
/** The agent's hooks for Codex: the event each is run on, the matcher of the tools it is run for, and the script it calls. */
const CODEX_HOOKS = [
    { event: "SessionStart", script: "session-start.sh" },
    { event: "PreToolUse", matcher: "Edit|Write", script: "guard.sh" },
    { event: "PreToolUse", matcher: "Bash", script: "before-command.sh" },
    { event: "PostToolUse", matcher: "Edit|Write|Bash", script: "after-edit.sh" },
];
const CODEX_EVENTS = [...new Set(CODEX_HOOKS.map((h) => h.event))];
const codexEntry = ({ matcher, script }) => ({
    ...(matcher ? { matcher } : {}),
    hooks: [{ type: "command", command: codexCommand(script) }],
});
/** The entries in `.codex/hooks.json` that sheriff init writes for the event. */
const codexEntries = (event) => CODEX_HOOKS.filter((h) => h.event === event).map(codexEntry);
const sameEntry = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** Whether an entry in `.codex/hooks.json` is one an earlier release of sheriff init wrote for the event. */
const codexEntryBefore = (event, entry, assets = ASSETS) => writtenBefore(`codex-${event}`, JSON.stringify(entry), assets);
/**
 * Whether an entry in `.codex/hooks.json` calls the plugin for Codex CLI, as every entry that sheriff init writes does. Such an entry
 * names the plugin's directory in Codex's cache, under one marketplace or under any of them.
 */
const callsPlugin = (entry) => /plugins\/cache\/[^/"]+\/specsheriff\//.test(JSON.stringify(entry));
/** How sheriff init and sheriff remove name a declaration in `.claude/settings.json`: by its name and the key that holds it. */
const claudeDeclaration = (key, name) => `the declaration "${name}" under ${key} in .claude/settings.json`;
/** How sheriff init and sheriff remove name an entry in `.codex/hooks.json`: by its event and its matcher. The matcher names the agent's tools for which Codex runs the entry. */
const codexHook = (event, entry) => {
    const matcher = entry?.matcher;
    return `the ${event} hook${typeof matcher === "string" ? ` for ${matcher}` : ""} in .codex/hooks.json`;
};
/** Reads a JSON file of settings: its object, none where it is missing, or null where it is not JSON, noted. */
function readSettings(root, path, notes, left) {
    const full = join(root, path);
    if (!existsSync(full))
        return {};
    try {
        return JSON.parse(readFileSync(full, "utf8"));
    }
    catch {
        left.push(path);
        notes.push(`${path} is not JSON: left as it is`);
        return null;
    }
}
const writeSettings = (root, path, settings) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), JSON.stringify(settings, null, 2) + "\n");
};
const ATTRIBUTES = ".gitattributes";
/**
 * Sets a repository up for the SpecSheriff tools and for the agent passed as `agent`. It replaces a hook or a
 * declaration that an earlier release of sheriff init wrote. It replaces no other file that differs from what it would
 * write. The texts that earlier releases wrote are read from the subfolder `earlier/` of the folder passed as `assets`.
 * By default, that folder is the SpecSheriff tools' own assets folder.
 */
export function init(root, agent = "claude", assets = ASSETS) {
    if (!AGENTS.includes(agent))
        throw new Error(`sheriff init sets a repository up for the agent ${AGENTS.join(" or ")}, not ${agent}`);
    const report = { written: [], replaced: [], left: [], notes: [] };
    const write = (path, text, executable = false, kind) => {
        const full = join(root, path);
        if (existsSync(full)) {
            const held = readFileSync(full, "utf8");
            if (lf(held) === lf(text))
                return;
            if (!kind || !writtenBefore(kind, held, assets))
                return void report.left.push(path);
            report.replaced.push(path);
        }
        else
            report.written.push(path);
        mkdirSync(dirname(full), { recursive: true });
        writeFileSync(full, text);
        if (executable)
            chmodSync(full, 0o755);
    };
    for (const hook of HOOKS)
        write(`.githooks/${hook}`, HOOK, true, "githook");
    // A hook's mode reaches the clones only through git's index, which on Windows takes no mode from the
    // file: each hook holding what init writes is staged executable where the index does not hold it so.
    for (const hook of HOOKS) {
        const path = `.githooks/${hook}`;
        if (lf(readFileSync(join(root, path), "utf8")) !== lf(HOOK))
            continue;
        if (git(root, "ls-files", "-s", "--", path).out.startsWith("100755 "))
            continue;
        if (git(root, "add", "--chmod=+x", "--", path).ok)
            report.notes.push(`staged executable: ${path}`);
        else
            report.notes.push(`${path} is not staged executable: git add --chmod=+x ${path} once git can stage it`);
    }
    if (agent === "claude")
        declareToClaude(root, report, assets);
    else
        writeCodexHooks(root, report, assets);
    writeBlock(root, agent, report);
    // Taking up the method moves where git looks for hooks, so a hook the repository ran before stops running: each is
    // named, with where to move it to keep it running (s-n4m5zvh96yb299p).
    const hooksPath = git(root, "config", "core.hooksPath").out.trim();
    if (hooksPath !== ".githooks") {
        // Where git looked: core.hooksPath, absolute or from the root, else the hooks of the repository's git directory,
        // which a linked worktree shares with the clone it was added to.
        const dir = (hooksPath || git(root, "rev-parse", "--git-path", "hooks").out.trim() || ".git/hooks").replaceAll("\\", "/");
        const full = isAbsolute(dir) ? dir : join(root, dir);
        if (existsSync(full)) {
            for (const name of readdirSync(full).filter((n) => !n.endsWith(".sample")).sort()) {
                report.notes.push(`${dir}/${name} no longer runs, since the git hooks now run from .githooks; move it into .githooks/${name}.d/ to keep it running`);
            }
        }
    }
    if (git(root, "config", "core.hooksPath").out.trim() !== ".githooks") {
        if (git(root, "config", "core.hooksPath", ".githooks").ok)
            report.notes.push("the git hooks are turned on: core.hooksPath is .githooks");
        else
            report.notes.push("not a git repository: turn the hooks on with git config core.hooksPath .githooks");
    }
    if (!existsSync(join(root, "sheriff.config.json"))) {
        write("sheriff.config.json", JSON.stringify({ code: [], tests: [] }, null, 2) + "\n");
        report.notes.push("name in sheriff.config.json where the system's code and its tests live, and the testCommand");
    }
    else {
        // An existing settings file is reported where it lacks the globs for the code or for the tests, or the testCommand.
        let settings = {};
        try {
            settings = JSON.parse(readFileSync(join(root, "sheriff.config.json"), "utf8"));
        }
        catch {
            // the checks report a settings file that cannot be read, so nothing is added here
        }
        const globs = [!settings.code?.length && "the system's code", !settings.tests?.length && "the tests"].filter((g) => !!g);
        let lacks = globs.length ? `names no glob pattern for ${globs.join(" or ")}` : "";
        if (!settings.testCommand)
            lacks = lacks ? `${lacks}, and no testCommand` : "names no testCommand";
        if (lacks)
            report.notes.push(`sheriff.config.json ${lacks}: name them there`);
    }
    if (!existsSync(join(root, "specs", "_guidelines", "project.json"))) {
        const owner = git(root, "config", "user.email").out.trim();
        if (!owner)
            report.notes.push("git names no email: specs/_guidelines/project.json was not written; set git config user.email and run sheriff init again");
        else {
            const project = { schemaVersion: writtenVersion(), scope: "_guidelines", section: "project", nodes: [{
                        location: ["_guidelines", "project"].join("/"), sid: newSid(new Set()), kind: "section", title: "The project's own guidelines", status: "draft",
                        text: "What only this project's specification needs beyond the SpecSheriff guidelines.", owners: [owner], refs: [],
                        // Every project holds the rule on when the tests run, a draft until its owners approve it (s-7unxytshhc4md54).
                        children: [{ location: ["_guidelines", "project", "1"].join("/"), sid: newSid(new Set()), ...testsRunRule() }],
                    }] };
            write("specs/_guidelines/project.json", canonical(project));
        }
    }
    chooseViews(root, report);
    return report;
}
/**
 * Records the choice of the Views extension, the only extension chosen by default, on behalf of the person whose email
 * address is set in git's configuration (s-7unxytshhc4md54). It does so only where all of the following are true:
 * - the SpecSheriff tools accept `sheriff.config.json`, which sheriff init has written by this point if it was missing;
 * - `sheriff.config.json` contains no entry for that extension yet;
 * - `project.json` lists that email address among the owners of the specification.
 */
function chooseViews(root, report) {
    const me = git(root, "config", "user.email").out.trim();
    if (!me)
        return;
    try {
        if (loadConfig(root).extensions.some((e) => e.name === "views"))
            return;
        if (!specificationOwners(loadSpecification(root)).includes(me))
            return;
    }
    catch {
        return;
    }
    append(root, "extensions", { name: "views", chosen: true, by: me });
    report.notes.push(`the Views extension has been chosen on behalf of ${me}: run sheriff view to see the specification in the viewer, or sheriff settings extension views off to withdraw the choice`);
}
/**
 * The marketplace and the plugin are added to `.claude/settings.json` alongside every other key, and a declaration that an
 * earlier release wrote is replaced. Each declaration that is replaced, and each that is left as it is because it differs from
 * what init would write, is named.
 */
function declareToClaude(root, report, assets) {
    const path = ".claude/settings.json";
    const settings = readSettings(root, path, report.notes, report.left);
    if (!settings)
        return;
    let changed = false;
    const replaced = [];
    for (const [key, entries] of Object.entries(DECLARED)) {
        const held = (settings[key] ??= {});
        for (const [name, value] of Object.entries(entries)) {
            if (!(name in held))
                (held[name] = value), (changed = true);
            else if (JSON.stringify(held[name]) === JSON.stringify(value))
                continue;
            else if (writtenBefore(`claude-${key}`, JSON.stringify(held[name]), assets))
                (held[name] = value), replaced.push(claudeDeclaration(key, name));
            else
                report.left.push(claudeDeclaration(key, name));
        }
    }
    report.replaced.push(...replaced);
    if (!replaced.length && changed)
        report.written.push(path);
    if (changed || replaced.length)
        writeSettings(root, path, settings);
}
/**
 * The agent's hooks for Codex are added to `.codex/hooks.json` alongside every other hook, and an entry that an earlier release
 * wrote is replaced. Each entry that is replaced, and each that is left as it is because it differs from what init would write,
 * is named.
 */
function writeCodexHooks(root, report, assets) {
    const path = ".codex/hooks.json";
    const settings = readSettings(root, path, report.notes, report.left);
    if (!settings)
        return;
    const hooks = (settings.hooks ??= {});
    let changed = false;
    const replaced = [];
    const differing = new Set();
    for (const event of CODEX_EVENTS) {
        const entries = (hooks[event] ??= []);
        const all = codexEntries(event);
        for (const ours of all) {
            if (entries.some((e) => sameEntry(e, ours)))
                continue;
            const before = entries.findIndex((e) => codexEntryBefore(event, e, assets));
            if (before >= 0) {
                entries[before] = ours;
                replaced.push(codexHook(event, ours));
                continue;
            }
            // An entry that calls the plugin and is not one of those written now is one that the project changed.
            const theirs = entries.filter((e) => callsPlugin(e) && !all.some((o) => sameEntry(e, o)));
            for (const e of theirs)
                differing.add(codexHook(event, e));
            if (!theirs.length)
                entries.push(ours), (changed = true);
        }
    }
    report.left.push(...differing);
    report.replaced.push(...replaced);
    if (!replaced.length && changed)
        report.written.push(path);
    if (changed || replaced.length)
        writeSettings(root, path, settings);
}
/**
 * The faults that the checks of a repository's setup (s-y8rg2exffxayph4) find in the git hooks that sheriff init writes: each such
 * git hook that is missing from `.githooks/` or contains what an earlier release of sheriff init wrote.
 */
export function hookFaults(root, assets = ASSETS) {
    return HOOKS.flatMap((hook) => {
        const path = join(root, ".githooks", hook);
        if (!existsSync(path))
            return [`the git hook .githooks/${hook}, which sheriff init writes, is missing. Running sheriff init again writes it.`];
        const held = readFileSync(path, "utf8");
        if (lf(held) === lf(HOOK) || !writtenBefore("githook", held, assets))
            return [];
        return [`the git hook .githooks/${hook} contains what an earlier release of sheriff init wrote. Running sheriff init again replaces it.`];
    });
}
/**
 * The faults that the checks of a repository's setup find in the declarations of the agent's plugin: each declaration that sheriff
 * init writes for the agent and that is missing. A declaration that the project has changed is not missing.
 */
export function missingDeclarations(root, agent) {
    const path = agent === "claude" ? ".claude/settings.json" : ".codex/hooks.json";
    const settings = readSettings(root, path, [], []);
    if (!settings)
        return [`${path} is not JSON, so it holds none of the declarations that sheriff init writes.`];
    const missing = (what) => `${what} is missing. Running sheriff init again writes it.`;
    if (agent === "claude") {
        return Object.entries(DECLARED).flatMap(([key, entries]) => Object.keys(entries).filter((name) => !(name in (settings[key] ?? {}))).map((name) => missing(claudeDeclaration(key, name))));
    }
    return CODEX_EVENTS.flatMap((event) => {
        const entries = settings.hooks?.[event] ?? [];
        const all = codexEntries(event);
        // As sheriff init does, an entry that an earlier release wrote, or one that calls the plugin and that the project changed, stands for the event's entries.
        if (entries.some((e) => codexEntryBefore(event, e) || (callsPlugin(e) && !all.some((o) => sameEntry(e, o)))))
            return [];
        return all.filter((ours) => !entries.some((e) => sameEntry(e, ours))).map((ours) => missing(codexHook(event, ours)));
    });
}
/**
 * The faults that the checks of a repository's setup find in the agents' settings, whichever agent the checks are run for: each
 * declaration in `.claude/settings.json` and each hook in `.codex/hooks.json` that contains what an earlier release of sheriff init
 * wrote. The earlier releases' texts are read from the assets folder passed as an argument, which defaults to the SpecSheriff tools' own assets folder.
 */
export function earlierDeclarations(root, assets = ASSETS) {
    const replaced = (what) => `${what} contains what an earlier release of sheriff init wrote. Running sheriff init again replaces it.`;
    const claude = readSettings(root, ".claude/settings.json", [], []) ?? {};
    const codex = readSettings(root, ".codex/hooks.json", [], []) ?? {};
    return [
        ...Object.entries(DECLARED).flatMap(([key, entries]) => Object.entries(entries).flatMap(([name, value]) => {
            const held = claude[key]?.[name];
            if (held === undefined || JSON.stringify(held) === JSON.stringify(value))
                return [];
            return writtenBefore(`claude-${key}`, JSON.stringify(held), assets) ? [replaced(claudeDeclaration(key, name))] : [];
        })),
        ...CODEX_EVENTS.flatMap((event) => (codex.hooks?.[event] ?? [])
            .filter((e) => codexEntryBefore(event, e, assets)).map((e) => replaced(codexHook(event, e)))),
    ];
}
/**
 * Removes from a repository what sheriff init writes outside `specs/` for each of the two agents, Claude Code and Codex
 * CLI, as s-7unxytshhc4md54 lists it. It leaves in place the specification and each hook or declaration that differs
 * from what sheriff init writes now or wrote in an earlier release, and names each of them. It stages nothing. Like
 * sheriff init, it reads the texts written by earlier releases from the folder passed as `assets`.
 */
export function remove(root, assets = ASSETS) {
    const report = { removed: [], left: [], notes: [] };
    const drop = (path) => {
        rmSync(join(root, path));
        report.removed.push(path);
    };
    for (const hook of HOOKS) {
        const path = `.githooks/${hook}`;
        if (!existsSync(join(root, path)))
            continue;
        const text = readFileSync(join(root, path), "utf8");
        if (lf(text) === lf(HOOK) || writtenBefore("githook", text, assets))
            drop(path);
        else
            report.left.push(`${path}, which differs from what sheriff init writes`);
    }
    const claudePath = ".claude/settings.json";
    const claude = existsSync(join(root, claudePath)) ? readSettings(root, claudePath, report.notes, report.left) : null;
    if (claude) {
        let took = false;
        for (const [key, entries] of Object.entries(DECLARED)) {
            const held = claude[key];
            if (!held || typeof held !== "object")
                continue;
            for (const [name, value] of Object.entries(entries)) {
                if (!(name in held))
                    continue;
                const text = JSON.stringify(held[name]);
                if (text === JSON.stringify(value) || writtenBefore(`claude-${key}`, text, assets))
                    delete held[name], (took = true);
                else
                    report.left.push(`${claudeDeclaration(key, name)}, which differs from what sheriff init writes`);
            }
            if (!Object.keys(held).length)
                delete claude[key];
        }
        if (took)
            settle(root, claudePath, claude, report);
    }
    const codexPath = ".codex/hooks.json";
    const codex = existsSync(join(root, codexPath)) ? readSettings(root, codexPath, report.notes, report.left) : null;
    if (codex?.hooks && typeof codex.hooks === "object") {
        let took = false;
        for (const event of CODEX_EVENTS) {
            const entries = codex.hooks[event];
            if (!Array.isArray(entries))
                continue;
            const kept = entries.filter((e) => !codexEntries(event).some((o) => sameEntry(e, o)) && !codexEntryBefore(event, e, assets));
            for (const e of kept.filter(callsPlugin))
                report.left.push(`${codexHook(event, e)}, which differs from what sheriff init writes`);
            if (kept.length === entries.length)
                continue;
            took = true;
            if (kept.length)
                codex.hooks[event] = kept;
            else
                delete codex.hooks[event];
        }
        if (!Object.keys(codex.hooks).length)
            delete codex.hooks;
        if (took)
            settle(root, codexPath, codex, report);
    }
    // Removes the line that releases before 0.8.0 appended to tell git to merge the approvals file with the union merge driver, whoever
    // wrote it. `.gitattributes` itself is also removed where removing that line leaves only blank lines in it.
    if (existsSync(join(root, ATTRIBUTES))) {
        const lines = readFileSync(join(root, ATTRIBUTES), "utf8").split(/(?<=\n)/);
        const kept = lines.filter((l) => !isUnionLine(l));
        if (kept.length !== lines.length) {
            if (kept.join("").trim()) {
                writeFileSync(join(root, ATTRIBUTES), kept.join(""));
                report.removed.push(`from ${ATTRIBUTES}, what sheriff init writes there`);
            }
            else
                drop(ATTRIBUTES);
        }
    }
    if (git(root, "config", "--local", "core.hooksPath").out.trim() === ".githooks" && git(root, "config", "--local", "--unset", "core.hooksPath").ok) {
        report.notes.push("unset: core.hooksPath, which named .githooks");
    }
    // The project's own tools are left with their folders, and stop running with the hooks.
    if (existsSync(join(root, ".githooks"))) {
        for (const name of readdirSync(join(root, ".githooks")).filter((n) => n.endsWith(".d")).sort()) {
            report.notes.push(`.githooks/${name} is left, and the project's own tools in it no longer run`);
        }
    }
    removeBlock(root, report);
    if (existsSync(join(root, "sheriff.config.json")))
        drop("sheriff.config.json");
    for (const dir of [".githooks", ".claude", ".codex"]) {
        if (existsSync(join(root, dir)) && !readdirSync(join(root, dir)).length)
            rmdirSync(join(root, dir));
    }
    if (existsSync(join(root, "specs")))
        report.left.push("specs/, the project's specification, which remains its own");
    if (existsSync(join(root, "sheriff.bindings.json")))
        report.left.push("sheriff.bindings.json, which binds files of the system's code to the rules that they implement");
    return report;
}
/** Writes settings that remove took something out of, or removes their file where they are left holding no key. */
function settle(root, path, settings, report) {
    if (Object.keys(settings).length) {
        writeSettings(root, path, settings);
        report.removed.push(`from ${path}, what sheriff init writes there`);
    }
    else {
        rmSync(join(root, path));
        report.removed.push(path);
    }
}
