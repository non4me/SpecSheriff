/** The text of a SpecTag, by which two SpecTags are recognised as the same (s-2x58az67bm6cxq2). */
export const tagText = (t) => (t.sid ? `@spec ${t.sid}` : `@spec none ${t.none}`);
/**
 * The units of a file, each keyed so that a unit in the parent commit's version is matched with the same unit after the commit. A
 * file of tests holds only its tests as units: its own code and its helpers carry no SpecTag (s-2x58az67bm6cxq2).
 */
export function unitsOf(file, tests = false) {
    const units = [];
    const seen = new Map();
    // Two symbols or tests of the same name are told apart by their order.
    const keyed = (key) => {
        const n = seen.get(key) ?? 0;
        seen.set(key, n + 1);
        return n ? `${key}#${n}` : key;
    };
    const visit = (s, outer) => {
        const key = keyed(`${outer}${s.name}`);
        units.push({ kind: "symbol", key, tags: s.tags, shape: s.shape, text: s.text, symbol: s });
        for (const inner of s.inner)
            visit(inner, `${key}/`);
    };
    if (!tests)
        file.symbols.forEach((s) => visit(s, ""));
    for (const t of file.tests) {
        units.push({ kind: "test", key: keyed(`test:${t.name}`), tags: t.sid ? [{ line: t.at, sid: t.sid }] : [], shape: t.shape, text: t.text, test: t });
    }
    if (!tests && (file.whole || file.fileShape || file.fileTags.length))
        units.push({ kind: "file", key: "", tags: file.fileTags, shape: file.fileShape, text: file.fileText });
    return units;
}
/**
 * Compares a file in the commit's parent with the same file after the commit (s-2x58az67bm6cxq2). A unit counts as changed
 * where the syntax trees of its two versions differ (s-u6mj5yv8ngnz79v), or where its SpecTags differ. Where the grammar finds a syntax error in either
 * version, the texts are compared instead of the trees. A test that the commit renames, keeping its SpecTag and changing
 * nothing else in it, stays the same test.
 */
export function compareFiles(was, now, tests = false) {
    const textual = Boolean(was?.syntaxError || now?.syntaxError);
    const tags = (u) => u.tags.map(tagText).sort().join("\n");
    const same = (a, b) => (textual ? a.text === b.text : a.shape === b.shape) && tags(a) === tags(b);
    const old = was ? unitsOf(was, tests) : [];
    const byKey = new Map(old.map((u) => [`${u.kind}:${u.key}`, u]));
    const kept = new Set();
    const out = { added: [], changed: [], removed: [] };
    for (const u of now ? unitsOf(now, tests) : []) {
        const o = byKey.get(`${u.kind}:${u.key}`);
        if (!o)
            out.added.push(u);
        else {
            kept.add(o);
            if (!same(o, u))
                out.changed.push({ ...u, was: o });
        }
    }
    const removed = old.filter((o) => !kept.has(o));
    out.added = out.added.filter((u) => {
        const i = u.kind === "test" ? removed.findIndex((o) => o.kind === "test" && same(o, u)) : -1;
        if (i >= 0)
            removed.splice(i, 1);
        return i < 0;
    });
    out.removed = removed;
    return out;
}
