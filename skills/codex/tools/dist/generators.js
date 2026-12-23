import { spawnSync } from "node:child_process";
import { isAbsolute, posix } from "node:path";
import { approvedWordings } from "./approved-wording.js";
import { modelFlags, readsAs } from "./config.js";
import { modelOf } from "./model.js";
/**
 * Runs each of the project's own generators (s-km4x4s26kv7pjze) as `sheriff types` runs it (s-y5yk7eu6h4zrjpr): by the command
 * that the settings name, in the root of the repository, with the model of the specification in the last approved wording of
 * each node on its standard input. A generator whose rule is a draft runs only where `drafts` asks for it, to learn its paths.
 * `waiting` names the draft rules. A generator is refused where its rule does not list it, where it exits with a non-zero status,
 * where it prints anything other than a JSON array of objects holding `path`, `content` and `sids`, where a path lies outside
 * the system's code, and where the `sids` of a file name a node outside the model that it is handed. `said` holds each line
 * that a generator writes to its standard error, preceded by the generator's name. `named` lists each node whose last approved
 * wording is found neither in the files nor on the current branch (s-a8fn72xa782wvbk).
 */
export function runGenerators(root, spec, config, drafts = false) {
    const files = [];
    const said = [];
    const refusals = [];
    const waiting = new Set();
    if (!config.generators.length)
        return { files, refusals, waiting: [], said, named: [] };
    const wordings = approvedWordings(root, spec);
    const model = modelOf(spec, modelFlags(root, config, spec), wordings);
    const handed = new Set(model.nodes.map((n) => n.sid));
    const input = JSON.stringify(model);
    for (const g of config.generators) {
        const where = `generator "${g.name}"`;
        const rule = spec.nodes.get(g.rule)?.node;
        const list = rule?.list;
        const listed = list?.members?.some((m) => Boolean(m) && typeof m === "object" && m[list.property ?? "name"] === g.name);
        if (!listed) {
            refusals.push({ where, message: `the settings name a generator that the rule ${g.rule} does not list` });
            continue;
        }
        const draft = rule?.status !== "approved";
        if (draft)
            waiting.add(g.rule);
        if (draft && !drafts)
            continue;
        const run = spawnSync(g.command, { cwd: root, input, shell: true, encoding: "utf8", maxBuffer: 1 << 26 });
        const lines = (run.stderr ?? "").split(/\r?\n/);
        if (lines.at(-1) === "")
            lines.pop();
        said.push(...lines.map((line) => `${g.name}: ${line}`));
        if (run.status !== 0) {
            refusals.push({ where, message: (run.stdout ?? "").trim() || `ended with exit status ${run.status}` });
            continue;
        }
        let printed;
        try {
            printed = JSON.parse(run.stdout);
        }
        catch {
            printed = null;
        }
        const isFile = (f) => Boolean(f) && typeof f === "object" && typeof f.path === "string" && typeof f.content === "string" && Array.isArray(f.sids);
        if (!Array.isArray(printed) || !printed.every(isFile)) {
            refusals.push({ where, message: "printed something other than a JSON array of objects holding path, content and sids" });
            continue;
        }
        for (const f of printed) {
            const raw = f.path.replaceAll("\\", "/");
            const path = posix.normalize(raw);
            // A path outside the repository's root, absolute, or matched by no glob pattern of the system's code or its tests (s-hheus6f395ynqvc).
            if (!raw || isAbsolute(raw) || /^[A-Za-z]:/.test(raw) || path === ".." || path.startsWith("../") || readsAs(config, path) === null) {
                refusals.push({ where, message: `prints ${raw}, a path outside the system's code` });
                continue;
            }
            const sids = f.sids.map(String);
            const foreign = sids.filter((s) => !handed.has(s));
            if (foreign.length) {
                refusals.push({ where, message: `prints ${path} from ${foreign.join(", ")}, outside the model that it is handed` });
                continue;
            }
            files.push({ path, text: f.content, sids, generator: g.name, rule: g.rule, draft });
        }
    }
    return { files, refusals, waiting: [...waiting], said, named: [...new Set(wordings.named)] };
}
/**
 * The paths for which `sheriff types` would write different texts (s-dbk2vyeg8z5jxna), such as a path that two generators print
 * with different content. Each path is named together with each generator that prints it.
 */
export function clashes(files) {
    const byPath = new Map();
    for (const f of files)
        byPath.set(f.path, [...(byPath.get(f.path) ?? []), f]);
    const found = [];
    for (const [path, all] of byPath) {
        if (new Set(all.map((f) => f.text)).size < 2)
            continue;
        const writers = [...new Set(all.map((f) => f.by))];
        found.push({ where: path, message: `sheriff types would write different texts at this path: those of ${writers.join(" and ")}` });
    }
    return found;
}
