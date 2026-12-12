// The tests of the harness itself. The stand-in for the model answers both Claude Code and Codex CLI with the replies that
// the scenario lists. The stand-in for GitHub serves clones and accepts pushes. No test touches the real user's configuration.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startModel } from "./harness/model.mjs";
import { startForge } from "./harness/forge.mjs";
import { makeProfile } from "./harness/profile.mjs";
import { claude, codex, git } from "./harness/agent.mjs";

const realConfig = () => {
  try {
    return execFileSync("git", ["config", "--global", "--list"], { encoding: "utf8" });
  } catch {
    return "";
  }
};
const before = realConfig();
after(() => assert.equal(realConfig(), before, "the real global git configuration is unchanged"));

const project = async (profile) => {
  const dir = join(profile.dir, "project");
  mkdirSync(dir);
  await git(profile, dir, "init", "-q");
  return dir;
};

test("Claude Code carries out the scenario's Bash call", async () => {
  const model = await startModel({ agent: [{ tool: "Bash", input: { command: "echo ok > done.txt", description: "Write a file" } }] });
  try {
    const profile = makeProfile(model.url);
    const dir = await project(profile);
    const r = await claude(profile, dir, ["-p", "write the file", "--dangerously-skip-permissions", "--output-format", "json"]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(readFileSync(join(dir, "done.txt"), "utf8").trim(), "ok");
    assert.equal(r.json?.result, "Done.");
  } finally {
    await model.close();
  }
});

test("Codex CLI carries out the scenario's exec_command call", async () => {
  const model = await startModel({ agent: [{ tool: "exec_command", input: { cmd: "echo ok > done.txt" } }] });
  try {
    const profile = makeProfile(model.url);
    const dir = await project(profile);
    const r = await codex(profile, dir, ["exec", "--skip-git-repo-check", "--dangerously-bypass-approvals-and-sandbox", "write the file"]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(readFileSync(join(dir, "done.txt"), "utf8").trim(), "ok");
  } finally {
    await model.close();
  }
});

test("the stand-in for the model refuses a request that the documentation of neither API describes, naming the request", async () => {
  const model = await startModel({ agent: [] });
  try {
    const r = await fetch(`${model.url}/v1/something`, { method: "POST", body: "{}" });
    assert.equal(r.status, 400);
    assert.match((await r.json()).error.message, /POST \/v1\/something/);
  } finally {
    await model.close();
  }
});

test("the stand-in for GitHub accepts a push and serves a shallow clone", async () => {
  const profile = makeProfile("http://127.0.0.1:9");
  const repos = join(profile.dir, "forge");
  mkdirSync(repos);
  await git(profile, repos, "init", "-q", "--bare", "plugin.git");
  const work = await project(profile);
  writeFileSync(join(work, "a.txt"), "a\n");
  await git(profile, work, "add", "a.txt");
  await git(profile, work, "commit", "-q", "-m", "first");
  const forge = await startForge(repos);
  try {
    const pushed = await git(profile, work, "push", "-q", `${forge.url}/plugin.git`, "main");
    assert.equal(pushed.status, 0, pushed.stderr);
    const copy = join(profile.dir, "copy");
    const cloned = await git(profile, profile.dir, "clone", "-q", "--depth", "1", `${forge.url}/plugin.git`, copy);
    assert.equal(cloned.status, 0, cloned.stderr);
    assert.ok(existsSync(join(copy, "a.txt")));
  } finally {
    await forge.close();
  }
});
