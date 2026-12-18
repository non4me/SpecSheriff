import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { archive, lowestVersion } from "./oldest-node.mjs";

test("the lowest version that the engines field allows is completed with zeros", () => {
  assert.equal(lowestVersion(">=18.19"), "18.19.0");
  assert.equal(lowestVersion(">= 24"), "24.0.0");
  assert.equal(lowestVersion(">=20.11.1"), "20.11.1");
});

test("an engines field that is not of the form >=<version> stops the tests, with the range named", () => {
  assert.throws(() => lowestVersion("^18.19.0"), /\^18\.19\.0/);
  assert.throws(() => lowestVersion(">=18 <26"), />=18 <26/);
});

test("the archive of Node.js is the one that nodejs.org publishes for the system and the processor", () => {
  assert.deepEqual(archive("18.19.0", "win32", "x64"), { file: "node-v18.19.0-win-x64.zip", folder: "node-v18.19.0-win-x64", node: join("node-v18.19.0-win-x64", "node.exe") });
  assert.deepEqual(archive("18.19.0", "linux", "x64"), { file: "node-v18.19.0-linux-x64.tar.xz", folder: "node-v18.19.0-linux-x64", node: join("node-v18.19.0-linux-x64", "bin", "node") });
  assert.deepEqual(archive("18.19.0", "darwin", "arm64"), { file: "node-v18.19.0-darwin-arm64.tar.gz", folder: "node-v18.19.0-darwin-arm64", node: join("node-v18.19.0-darwin-arm64", "bin", "node") });
  assert.throws(() => archive("18.19.0", "aix", "ppc64"), /aix/);
});
