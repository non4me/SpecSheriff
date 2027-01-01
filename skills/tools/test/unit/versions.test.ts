import { test } from "node:test";
import assert from "node:assert/strict";
import { readCode } from "../../src/code.ts";
import { compareFiles } from "../../src/versions.ts";
import { sid } from "../fixture.ts";

const A = sid("a");
const B = sid("b");

/** The keys of what a commit adds, changes and removes in a file, from its version in the parent to its version after the commit. */
async function compare(path: string, was: string | null, now: string | null) {
  const c = compareFiles(was === null ? null : await readCode(path, was), now === null ? null : await readCode(path, now), /^tests?\//.test(path));
  return { added: c.added.map((u) => u.key), changed: c.changed.map((u) => u.key), removed: c.removed.map((u) => u.key) };
}
const NOTHING = { added: [], changed: [], removed: [] };

test("@spec s-u6mj5yv8ngnz79v counts as unchanged a call re-wrapped onto several lines with a comment added above it, and as changed a renamed identifier", async () => {
  const was = `/** @spec ${A} */\nexport function mail() {\n  send(to, subject, body);\n}\n`;
  assert.deepEqual(await compare("src/mail.ts", was, `/** @spec ${A} */\nexport function mail() {\n  // Sends the mail.\n  send(\n    to,\n    subject,\n    body\n  );\n}\n`), NOTHING);
  assert.deepEqual(await compare("src/mail.ts", was, was.replace("subject", "title")), { ...NOTHING, changed: ["mail"] });
});

test("@spec s-u6mj5yv8ngnz79v treats a test that is renamed and keeps its SpecTag as unchanged, and a test whose body or SpecTag changes as changed", async () => {
  const was = `test("@spec ${A} refuses an empty name", () => {\n  check("");\n});\n`;
  assert.deepEqual(await compare("test/a.test.ts", was, was.replace("an empty", "a blank")), NOTHING);
  assert.deepEqual(await compare("test/a.test.ts", was, was.replace(`check("")`, `check(" ")`)), { ...NOTHING, changed: [`test:@spec ${A} refuses an empty name`] });
  assert.deepEqual(await compare("test/a.test.ts", was, was.replace(`@spec ${A}`, `@spec ${B}`)), { added: [`test:@spec ${B} refuses an empty name`], changed: [], removed: [`test:@spec ${A} refuses an empty name`] });
  assert.deepEqual(await compare("tests/test_a.py", `import pytest\n\n@pytest.mark.spec("@spec ${A}")\ndef test_empty():\n    check("")\n`, `import pytest\n\n@pytest.mark.spec("@spec ${A}")\ndef test_blank():\n    check("")\n`), NOTHING);
});

test("@spec s-u6mj5yv8ngnz79v compares two versions of a file bound as a whole and written in YAML, CSS, Bash or JSON by their syntax trees, with comments and spacing left out", async () => {
  assert.deepEqual(await compare("conf/app.yml", "# @spec none the settings\na:\n  b: 1\nretries: 2\n", "# @spec none the settings\n# Retries.\na:\n  b: 1\nretries:   2\n"), NOTHING);
  assert.deepEqual(await compare("conf/app.yml", "a:\n  b: 1\nretries: 2\n", "a:\n  b: 1\n  retries: 2\n"), { ...NOTHING, changed: [""] });
  assert.deepEqual(await compare("conf/app.yaml", "# @spec none the settings\nretries: 2\n", "# @spec none the settings\n# Retries.\nretries:   2\n"), NOTHING);
  assert.deepEqual(await compare("conf/app.yaml", "retries: 2\n", "retries: 3\n"), { ...NOTHING, changed: [""] });
  assert.deepEqual(await compare("src/page.css", "/* The page. */\na:hover { color: red; }\n", "/* The whole page. */\na:hover {\n  color: red;\n}\n"), NOTHING);
  assert.deepEqual(await compare("src/page.css", "a:hover { color: red; }\n", "a :hover { color: red; }\n"), { ...NOTHING, changed: [""] });
  assert.deepEqual(await compare("bin/run.sh", "#!/bin/sh\n# Runs it.\nx=1\n", "#!/bin/sh\n# Runs the server.\nx=1\n"), NOTHING);
  assert.deepEqual(await compare("bin/run.sh", "#!/bin/sh\nx=1\n", "#!/bin/sh\nx = 1\n"), { ...NOTHING, changed: [""] });
  assert.deepEqual(await compare("bin/run.sh", "#!/bin/sh\nx=1\n", "#!/bin/bash\nx=1\n"), { ...NOTHING, changed: [""] });
  assert.deepEqual(await compare("conf/settings.json", '{"retries": 2, "mode": "fast"}\n', '{\n  "retries": 2,\n  "mode": "fast"\n}\n'), NOTHING);
  assert.deepEqual(await compare("conf/settings.json", '{"retries": 2}\n', '{"retries": 3}\n'), { ...NOTHING, changed: [""] });
  // Only in a JSON Schema file is a $comment a comment.
  assert.deepEqual(await compare("conf/settings.json", '{"$comment": "one"}\n', '{"$comment": "two"}\n'), { ...NOTHING, changed: [""] });
});

test("@spec s-u6mj5yv8ngnz79v counts as changed a token whose text is edited, even if the grammar finds other tokens inside that token", async () => {
  const python = (body: string) => `# @spec ${A}\ndef f(x):\n    return ${body}\n`;
  for (const [path, was, now] of [
    // A number with a unit and a color in a stylesheet.
    ["src/page.css", "a { margin: 2px; }\n", "a { margin: 3px; }\n"],
    ["src/page.css", "a { margin: 1.5em; }\n", "a { margin: 2.5em; }\n"],
    ["src/page.css", "a { color: #ffffff; }\n", "a { color: #000000; }\n"],
    // A string in quotes and a block of text in YAML.
    ["conf/app.yml", 'name: "one"\n', 'name: "two"\n'],
    ["conf/app.yml", "version: '9.0'\n", "version: '9.1'\n"],
    ["conf/app.yml", 'name: "\\n  \\n"\n', 'name: "\\n \\n"\n'],
    ["conf/app.yml", "separator: ' '\n", "separator: '  '\n"],
    ["conf/app.yml", "script: |\n  npm ci\n  npm test\n", "script: |\n  npm ci\n  npm run test\n"],
    // A string in Python with an escape sequence, and the format specifier of a value in an f-string.
    ["src/a.py", python('"one\\ntwo"'), python('"six\\ntwo"')],
    ["src/a.py", python('"\\n  ".join(x)'), python('"\\n    ".join(x)')],
    ["src/a.py", python('f"{x:<13}"'), python('f"{x:<14}"')],
    ["src/a.py", python('f"{x: }"'), python('f"{x:}"')],
    ["src/a.py", python('f"{x = }"'), python('f"{x=}"')],
    ["src/a.py", python('f"{x+1=}"'), python('f"{x + 1=}"')],
    // The indentation of the text of a here-document in Bash.
    ["bin/run.sh", "cat <<'END'\n one\nEND\n", "cat <<'END'\n  one\nEND\n"],
    // A piece of text in Bash into which a variable's value is substituted.
    ["bin/run.sh", "cat <<END\none $y\nEND\n", "cat <<END\ntwo $y\nEND\n"],
    ["bin/run.sh", "cat <<END\n$x\n\n$y\nEND\n", "cat <<END\n$x\n$y\nEND\n"],
    ["bin/run.sh", 'echo "$a\n\n$b"\n', 'echo "$a\n$b"\n'],
  ] as const) {
    const { added, changed, removed } = await compare(path, was, now);
    assert.deepEqual([added.length, changed.length, removed.length], [0, 1, 0], `${was}\n${now}`);
  }
  // The spaces and the line breaks between tokens still change nothing, and neither does a comment that starts with #! below the first line.
  assert.deepEqual(await compare("bin/run.sh", "cat << END  >out\none\nEND\n", "cat <<END >out\none\nEND\n"), NOTHING);
  assert.deepEqual(await compare("bin/run.sh", "x=1\n#! one\n", "x=1\n#! two\n"), NOTHING);
  assert.deepEqual(await compare("src/page.css", "a { margin: 2px 3px; }\n", "a {\n  margin:  2px\n    3px;\n}\n"), NOTHING);
  assert.deepEqual(await compare("bin/run.sh", 'run "one $y" --fast\n', 'run "one $y" \\\n  --fast\n'), NOTHING);
});

test("@spec s-u6mj5yv8ngnz79v compares by their text two versions of a file in a language with no grammar, or where the grammar finds a syntax error in either", async () => {
  assert.deepEqual(await compare("docs/page.txt", "one\n", "one \n"), { ...NOTHING, changed: [""] });
  assert.deepEqual(await compare("db/schema.sql", "-- The accounts.\ncreate table account (id int);\n", "-- Every account.\ncreate table account (id int);\n"), { ...NOTHING, changed: [""] });
  assert.deepEqual(await compare("src/page.css", "a { color: red; }\n/* x */\n", "a { color: red;\n/* y */\n"), { ...NOTHING, changed: [""] });
  // Both versions hold the same syntax error and differ only in a comment, which a comparison of their trees would leave out.
  assert.deepEqual(await compare("src/page.css", "a { color: red;\n/* x */\n", "a { color: red;\n/* y */\n"), { ...NOTHING, changed: [""] });
  assert.deepEqual(await compare("bin/run.sh", "#!/bin/sh\nif true; then\n# x\n", "#!/bin/sh\nif true; then\n# y\n"), { ...NOTHING, changed: [""] });
  // Only the earlier version holds the syntax error.
  assert.deepEqual(await compare("src/page.css", "a { color: red;\n/* x */\n", "a { color: red; }\n/* x */\n"), { ...NOTHING, changed: [""] });
});

test("@spec s-u6mj5yv8ngnz79v leaves each $comment of a JSON Schema file out of its tree, other than the SpecTags in it", async () => {
  const schema = (comment: string, type = "object") => JSON.stringify({ $schema: "https://json-schema.org/draft/2020-12/schema", $defs: { Account: { $comment: comment, type } } }, null, 2) + "\n";
  assert.deepEqual(await compare("schemas/s.json", schema(`@spec ${A}\nAn account.`), schema(`@spec ${A}\nAn account of the ledger.`)), NOTHING);
  assert.deepEqual(await compare("schemas/s.json", schema(`@spec ${A}\nAn account.`), schema(`@spec ${B}\nAn account.`)), { ...NOTHING, changed: ["Account"] });
  assert.deepEqual(await compare("schemas/s.json", schema(`@spec ${A}`), schema(`@spec ${A}`, "string")), { ...NOTHING, changed: ["Account"] });
});

test("@spec s-2x58az67bm6cxq2 counts a symbol whose lines the commit deletes as changed, one it deletes whole as removed, and one it writes as added", async () => {
  const was = `export function close() {\n  log(id);\n  shut(id);\n}\n\nexport function gone() {}\n`;
  assert.deepEqual(await compare("src/a.ts", was, `export function close() {\n  shut(id);\n}\n\nexport function come() {}\n`), { added: ["come"], changed: ["close"], removed: ["gone"] });
  assert.deepEqual(await compare("src/a.ts", null, was), { added: ["close", "gone"], changed: [], removed: [] });
  assert.deepEqual(await compare("src/a.ts", was, null), { added: [], changed: [], removed: ["close", "gone"] });
});

test("@spec s-2x58az67bm6cxq2 counts as unchanged a SpecTag whose comment is reformatted around it, and as changed a symbol whose SpecTag's text changes", async () => {
  const was = `/** @spec ${A} */\nexport const a = 1;\n\n/** @spec none glue */\nexport const b = 2;\n`;
  assert.deepEqual(await compare("src/a.ts", was, `/**\n * Says why.\n * @spec ${A}\n */\nexport const a = 1;\n\n/** @spec none glue */\nexport const b = 2;\n`), NOTHING);
  assert.deepEqual(await compare("src/a.ts", was, was.replace("@spec none glue", "@spec none glue the framework needs")), { ...NOTHING, changed: ["b"] });
});

test("@spec s-2x58az67bm6cxq2 treats the code outside every symbol, imports aside, as one more symbol, named by its file alone", async () => {
  const was = `import { x } from "./x.ts";\n\nexport const a = 1;\nx();\n`;
  assert.deepEqual(await compare("src/main.ts", was, was.replace(`"./x.ts"`, `"./y.ts"`)), NOTHING);
  assert.deepEqual(await compare("src/main.ts", was, was.replace("x();", "x(2);")), { ...NOTHING, changed: [""] });
  assert.deepEqual(await compare("src/main.ts", `export const a = 1;\n`, `export const a = 1;\nx();\n`), { ...NOTHING, added: [""] });
});
