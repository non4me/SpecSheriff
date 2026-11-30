import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";
/** The nodes in the cells of a TableRule, each with its place, row by row through its groups and, within a row, column by column. */
export function cellNodes(table) {
    const columns = table.columns ?? [];
    const out = [];
    for (const group of table.groups ?? []) {
        for (const { cells } of group.rows) {
            const row = Object.fromEntries(Object.entries(cells).filter(([, c]) => !c.node).map(([key, c]) => [key, c.text ?? ""]));
            for (const column of columns) {
                const node = cells[column.key]?.node;
                if (node)
                    out.push({ node, cell: { column: column.heading, group: group.heading, row } });
            }
        }
    }
    return out;
}
/** Directories under specs/ that hold no part of the specification: the schema, the map, and the folder into which earlier releases wrote the map, until the reindex removes it. */
const NOT_PARTS = new Set(["_schema", "_map", "_viewer"]);
function jsonFiles(root, dir) {
    return readdirSync(join(root, dir), { withFileTypes: true })
        .flatMap((entry) => {
        const path = posix.join(dir, entry.name);
        if (entry.isDirectory())
            return dir === "specs" && NOT_PARTS.has(entry.name) ? [] : jsonFiles(root, path);
        return entry.name.endsWith(".json") ? [path] : [];
    });
}
function readSpecFile(root, path) {
    try {
        return { path, data: JSON.parse(readFileSync(join(root, path), "utf8")) };
    }
    catch (error) {
        throw new Error(`${path}: ${error.message}`);
    }
}
/** The paths of the files of the specification and of its archive, in the order they are read: the code-point order of the paths (s-ygg5kpcxgzq3m7w). */
export function specPaths(root) {
    return jsonFiles(root, "specs").sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}
/**
 * Every node of a file, each listed before its children and the nodes in its cells. The list includes a node without a sid and
 * a node whose sid another node also has.
 */
export function nodesOf(file) {
    const out = [];
    const walk = (node, parent, cell) => {
        out.push(cell ? { node, file, parent, cell } : { node, file, parent });
        for (const child of node.children ?? [])
            walk(child, node);
        for (const at of cellNodes(node))
            walk(at.node, node, at.cell);
    };
    for (const node of file.data.nodes ?? [])
        walk(node, null);
    return out;
}
/** The specification the files make, the archive's set apart. */
export function specificationOf(files) {
    const spec = { files: [], archive: [], nodes: new Map() };
    for (const file of files) {
        if (file.path.startsWith("specs/_archive/")) {
            spec.archive.push(file);
            continue;
        }
        spec.files.push(file);
        for (const at of nodesOf(file))
            spec.nodes.set(at.node.sid, at);
    }
    return spec;
}
/** The specification that the repository's files make up. It does not read the files that `skipped` names, as if the repository did not hold them. */
export function loadSpecification(root, skipped = new Set()) {
    return withTaken(root, specPaths(root).filter((path) => !skipped.has(path)).map((path) => readSpecFile(root, path)));
}
/** Whether a file of the specification is valid JSON. */
export function readableSpecFile(root, path) {
    try {
        readSpecFile(root, path);
        return true;
    }
    catch {
        return false;
    }
}
/** The SpecSheriff guidelines and their schema as the SpecSheriff tools carry them. */
export const CARRIED = fileURLToPath(new URL("../guidelines/", import.meta.url));
/** For the repository at the given root, the folder from which the SpecSheriff tools read the schema of the SpecSheriff guidelines (s-zefk589ykh37b8u). */
export function schemaDir(root) {
    return takesGuidelines(root) ? join(CARRIED, "_schema") : join(root, "specs", "_schema");
}
/**
 * Whether the SpecSheriff guidelines are written in the repository at the given root. The SpecSheriff tools recognize the
 * repository only by the environment variable SPECSHERIFF_GUIDELINES_REPO, which holds the path to its root (s-zefk589ykh37b8u).
 */
export function writesGuidelines(root) {
    const named = process.env.SPECSHERIFF_GUIDELINES_REPO;
    if (!named)
        return false;
    const canonicalPath = (p) => {
        const full = resolve(p);
        return process.platform === "win32" ? full.toLowerCase() : full;
    };
    return canonicalPath(named) === canonicalPath(root);
}
/**
 * Whether the installed plugin delivers the extension of the guidelines with the given name (s-mhsb6fjsq5xn6c9). The
 * extension's file is in the folder of the tools, or under `specs/_guidelines/extensions/` in the repository where the
 * guidelines are written (s-zefk589ykh37b8u).
 */
export function extensionDelivered(root, name) {
    const dir = writesGuidelines(root) ? join(root, "specs", "_guidelines", "extensions") : join(CARRIED, "extensions");
    return existsSync(join(dir, `${name}.json`));
}
/** The version of the SpecSheriff tools, which `sheriff --version` prints. */
export function toolsVersion() {
    return JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
}
/** Whether the repository is set up for the SpecSheriff tools and takes the SpecSheriff guidelines from them, rather than writing them. */
export function takesGuidelines(root) {
    return existsSync(join(root, "sheriff.config.json")) && !writesGuidelines(root);
}
/**
 * The specification the repository's own files make, with the SpecSheriff guidelines it takes from
 * the tools where it takes them, standing where they are written; a copy the project holds is left out.
 */
export function withTaken(root, own) {
    if (!takesGuidelines(root))
        return specificationOf(own);
    // The base of the guidelines, the appendix of the tools and every extension of the guidelines, as the plugin delivers them.
    const extensions = readdirSync(join(CARRIED, "extensions")).filter((n) => n.endsWith(".json")).sort().map((n) => `extensions/${n}`);
    const taken = ["spec.json", "tools.json", ...extensions].map((name) => ({ path: `specs/_guidelines/${name}`, data: JSON.parse(readFileSync(join(CARRIED, name), "utf8")), taken: true }));
    return specificationOf([...own.filter((f) => !taken.some((t) => t.path === f.path)), ...taken]);
}
/** The one formatting of a file of the specification: two spaces, keys in their order, text as it is, LF. */
export function canonical(data) {
    return JSON.stringify(data, null, 2) + "\n";
}
export function writeSpecFile(root, file) {
    writeFileSync(join(root, file.path), canonical(file.data));
}
