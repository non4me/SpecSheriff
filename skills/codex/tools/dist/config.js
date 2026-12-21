import { readFileSync } from "node:fs";
import { join } from "node:path";
import { matchesGlob } from "./glob.js";
import { schemaDir } from "./spec-files.js";
/** The runners the reviewer's input can be handed to: the Claude Code CLI and the Codex CLI. */
export const RUNNERS = ["claude", "codex"];
/** The agent of the plugin whose tools these are, which the `agent` file the build writes beside `release` names; null where there is none. */
export const AGENT = (() => {
    try {
        return readFileSync(new URL("../agent", import.meta.url), "utf8").trim() || null;
    }
    catch {
        return null;
    }
})();
const FILE = "sheriff.config.json";
const KEYS = ["code", "tests"];
/** The lists of entries for the settings that only an owner changes, each with what an entry of the list holds besides `by`. */
const ENTRIES = {
    approvalStatus: { status: (v) => v === "approved" || v === "draft" },
    strict: { on: (v) => typeof v === "boolean" },
    extensions: { name: (v) => typeof v === "string" && v.length > 0, chosen: (v) => typeof v === "boolean" },
};
/** Reads the settings of the SpecSheriff tools; unless they name the reviewer's runner, it is that of the agent `agent` names, and claude where it names none. */
export function loadConfig(root, agent = AGENT) {
    let raw;
    try {
        raw = JSON.parse(readFileSync(join(root, FILE), "utf8"));
    }
    catch (error) {
        throw new Error(`${FILE}: ${error.message}`);
    }
    for (const key of Object.keys(raw)) {
        if (![...KEYS, "writesSpecSheriffGuidelines", "testCommand", "review", "checks", "generators", "viewerAutostart", "instructionFiles", ...Object.keys(ENTRIES)].includes(key))
            throw new Error(`${FILE}: ${key} is no setting of the SpecSheriff tools`);
    }
    for (const key of KEYS) {
        const value = raw[key];
        if (!Array.isArray(value) || !value.every((g) => typeof g === "string")) {
            throw new Error(`${FILE}: ${key} must be a list of glob patterns`);
        }
    }
    // `writesSpecSheriffGuidelines`, which an earlier release wrote, is ignored: `sheriff reindex` removes it (s-gb8s9657a65hqmv).
    if (raw.testCommand !== undefined && typeof raw.testCommand !== "string")
        throw new Error(`${FILE}: testCommand must be a command`);
    if (raw.viewerAutostart !== undefined && typeof raw.viewerAutostart !== "boolean")
        throw new Error(`${FILE}: viewerAutostart must be true or false`);
    if (raw.instructionFiles !== undefined && (!Array.isArray(raw.instructionFiles) || !raw.instructionFiles.every((g) => typeof g === "string"))) {
        throw new Error(`${FILE}: instructionFiles must be a list of glob patterns`);
    }
    const review = readReview(raw.review ?? {}, agent);
    return {
        code: raw.code,
        tests: raw.tests,
        testCommand: raw.testCommand ?? null,
        review,
        checks: readTools(raw.checks, "checks"),
        generators: readTools(raw.generators, "generators"),
        approvalStatus: readEntries(raw.approvalStatus, "approvalStatus"),
        strict: readEntries(raw.strict, "strict"),
        extensions: readEntries(raw.extensions, "extensions"),
        viewerAutostart: raw.viewerAutostart === true,
        instructionFiles: raw.instructionFiles ?? [],
    };
}
/** The entries of one list, for a setting that only an owner changes. An entry with a key or a value that its list does not allow is refused. */
function readEntries(value, key) {
    if (value === undefined)
        return [];
    if (!Array.isArray(value))
        throw new Error(`${FILE}: ${key} must be a list of entries`);
    const allowed = { ...ENTRIES[key], by: (v) => typeof v === "string" && v.length > 0 };
    return value.map((entry, i) => {
        if (!entry || typeof entry !== "object" || Array.isArray(entry))
            throw new Error(`${FILE}: ${key}[${i}] must be an entry`);
        for (const k of Object.keys(entry))
            if (!(k in allowed))
                throw new Error(`${FILE}: ${key}[${i}].${k} is no key of an entry of ${key}`);
        for (const [k, ok] of Object.entries(allowed))
            if (!ok(entry[k]))
                throw new Error(`${FILE}: ${key}[${i}].${k} is missing or holds a value that ${key} does not allow`);
        return entry;
    });
}
/**
 * The values of the settings that only an owner of the specification changes (s-d3nkw9b6mn98vuw): each takes the value
 * of the last entry that sets it. Where no entry sets the approval status, the specification is a draft. Where
 * no entry sets the `strict` flag, the flag has the default value that the schema of `sheriff.config.json` specifies.
 */
export function ownerSettings(config, strictByDefault) {
    const chosen = new Map();
    for (const e of config.extensions)
        chosen.set(e.name, e.chosen);
    return {
        approved: config.approvalStatus.at(-1)?.status === "approved",
        strict: config.strict.at(-1)?.on ?? strictByDefault,
        extensions: new Set([...chosen].filter(([, on]) => on).map(([name]) => name)),
    };
}
/** The specification's approval status and its `strict` flag, as the model of the specification holds them (s-w6gybeqn2ttydqx). */
export function modelFlags(root, config, _spec) {
    const { approved, strict } = ownerSettings(config, strictDefault(root));
    return { approved, strict };
}
/** The default of the `strict` flag: the `default` of an entry's `on` in the schema of `sheriff.config.json` (s-zefk589ykh37b8u). */
export function strictDefault(root) {
    const schema = JSON.parse(readFileSync(join(schemaDir(root), "config.schema.json"), "utf8"));
    return schema.properties.strict.items.properties.on.default === true;
}
/** The entries of `checks` or `generators`, each refused where it lacks a rule, a name, a command or its globs. */
function readTools(value, key) {
    if (value === undefined)
        return [];
    if (!Array.isArray(value))
        throw new Error(`${FILE}: ${key} must be a list`);
    return value.map((t, i) => {
        const text = (k) => {
            if (typeof t?.[k] !== "string" || !t[k].length)
                throw new Error(`${FILE}: ${key}[${i}] must name its ${k}`);
            return t[k];
        };
        const globs = (k) => {
            const g = t?.[k] ?? [];
            if (!Array.isArray(g) || !g.every((x) => typeof x === "string"))
                throw new Error(`${FILE}: ${key}[${i}].${k} must be a list of glob patterns`);
            return g;
        };
        for (const k of Object.keys(t ?? {}))
            if (!["rule", "name", "command", "code", "tests"].includes(k))
                throw new Error(`${FILE}: ${key}[${i}].${k} is no setting of the SpecSheriff tools`);
        return { rule: text("rule"), name: text("name"), command: text("command"), code: globs("code"), tests: globs("tests") };
    });
}
/** Where a model or an effort a project's settings once held is kept now: the user's git configuration. */
const MOVED = {
    model: "specsheriff.review.claudeModel",
    fallbackModel: "specsheriff.review.claudeFallbackModel",
    claude: "specsheriff.review.claudeModel, claudeFallbackModel and claudeEffort",
    codex: "specsheriff.review.codexModel and codexEffort",
};
/** The reviewer's settings a project shares, each refused where it is not one the tools describe, its default where it is not set. */
function readReview(raw, agent) {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw))
        throw new Error(`${FILE}: review must be an object`);
    const review = raw;
    for (const key of Object.keys(review)) {
        if (key in MOVED)
            throw new Error(`${FILE}: review.${key} is each user's to confirm, in their git configuration: ${MOVED[key]}`);
        if (key !== "runner" && key !== "minutes")
            throw new Error(`${FILE}: review.${key} is no setting of the reviewer`);
    }
    const runner = review.runner ?? (RUNNERS.includes(agent) ? agent : "claude");
    if (!RUNNERS.includes(runner))
        throw new Error(`${FILE}: review.runner names no runner the SpecSheriff tools describe: ${runner}`);
    const minutes = review.minutes ?? 20;
    if (typeof minutes !== "number" || minutes <= 0)
        throw new Error(`${FILE}: review.minutes must be a number of minutes`);
    return { runner: runner, minutes };
}
/** How a file, by its path from the root with forward slashes, is read: a test wins over code where both name it. */
export function readsAs(config, path) {
    const matches = (globs) => globs.some((glob) => matchesGlob(path, glob));
    if (matches(config.tests))
        return "tests";
    if (matches(config.code))
        return "code";
    return null;
}
