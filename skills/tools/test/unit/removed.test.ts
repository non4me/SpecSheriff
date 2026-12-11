import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { REMOVED, removalManifest, removedGenerator } from "../../src/removed.ts";
import { file } from "../fixture.ts";

const TOOLS = fileURLToPath(new URL("../../", import.meta.url));

test("@spec s-se34aku98z34rcw the SpecSheriff tools read the removal manifest of an extension from removed/<name>.json in the folder that contains dist/, and its generator from removed/<name>.mjs", () => {
  assert.equal(resolve(REMOVED), join(TOOLS, "removed"));
  const removed = mkdtempSync(join(tmpdir(), "sheriff-removed-"));
  const manifest = { name: "audit", file: file("_guidelines/extensions", "audit"), schema: {}, things: [{ thing: "kind:finding", states: "ask" }], generated: ["specs/_audit/"] };
  writeFileSync(join(removed, "audit.json"), JSON.stringify(manifest) + "\n");
  assert.deepEqual(removalManifest("audit", removed), manifest);
  assert.equal(removalManifest("lost", removed), null, "an extension without a removal manifest");
  assert.equal(removedGenerator("audit", removed), join(removed, "audit.mjs"));
});
