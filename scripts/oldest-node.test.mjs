import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { archive, enginesPolicyError, lowestSupportedLts, lowestVersion } from "./oldest-node.mjs";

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

// Parts of the schedule that the Node.js project publishes and of the list of releases on nodejs.org.
const schedule = {
  v20: { start: "2023-04-18", lts: "2023-10-24", maintenance: "2024-10-22", end: "2026-04-30", codename: "Iron" },
  v21: { start: "2023-10-17", maintenance: "2024-04-01", end: "2024-06-01" },
  v22: { start: "2024-04-24", lts: "2024-10-29", maintenance: "2025-10-21", end: "2027-04-30", codename: "Jod" },
  v24: { start: "2025-05-06", lts: "2025-10-28", maintenance: "2026-10-20", end: "2028-04-30", codename: "Krypton" },
  v26: { start: "2026-05-05", lts: "2026-10-28", maintenance: "2027-10-20", end: "2029-04-30", codename: "Lithium" },
};
const releases = [
  { version: "v26.11.0", lts: "Lithium" },
  { version: "v26.1.0", lts: false },
  { version: "v24.11.0", lts: "Krypton" },
  { version: "v24.10.0", lts: false },
  { version: "v22.12.0", lts: "Jod" },
  { version: "v22.11.0", lts: "Jod" },
  { version: "v22.10.0", lts: false },
  { version: "v20.9.0", lts: "Iron" },
];

test("the engines field must name the first LTS release of the oldest LTS line that the Node.js project still supports", () => {
  assert.deepEqual(lowestSupportedLts(schedule, releases, "2026-12-21"), { major: 22, first: "22.11.0", end: "2027-04-30" });
  assert.deepEqual(lowestSupportedLts(schedule, releases, "2026-04-29"), { major: 20, first: "20.9.0", end: "2026-04-30" });
});

test("a line is supported until the day its support ends, and an LTS line counts only from the day it becomes LTS", () => {
  assert.equal(lowestSupportedLts(schedule, releases, "2027-04-29").major, 22);
  assert.equal(lowestSupportedLts(schedule, releases, "2027-04-30").major, 24);
  assert.equal(lowestSupportedLts({ v26: schedule.v26 }, releases, "2026-10-28").major, 26);
  assert.throws(() => lowestSupportedLts({ v26: schedule.v26 }, releases, "2026-10-27"), /no LTS line/);
});

test("a supported line with no LTS release in the list of releases stops the release, with the line named", () => {
  assert.throws(() => lowestSupportedLts(schedule, [{ version: "v22.10.0", lts: false }], "2026-12-21"), /Node\.js 22/);
});

test("the engines field may name the first LTS release of the line or a later release of the same line", () => {
  const lts = { major: 22, first: "22.11.0", end: "2027-04-30" };
  assert.equal(enginesPolicyError(">=22.11", lts), null);
  assert.equal(enginesPolicyError(">=22.12.1", lts), null);
  for (const range of [">=18.19", ">=20", ">=22.10", ">=24"]) {
    assert.match(enginesPolicyError(range, lts) ?? "", /Node\.js 22\.11\.0, whose line is supported until 2027-04-30/, range);
  }
});
