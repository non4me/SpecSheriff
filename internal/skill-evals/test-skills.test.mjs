// Tests the step of the release that tests the skills of both plugins (test-skills.mjs). A fake stands in for
// SkillEvaluator: it writes the reports that the step reads, so no test runs SkillEvaluator or calls a model.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { testSkills } from "./test-skills.mjs";

const KEYS = {
  SKILLEVAL_NVIDIA_API_KEY: "nvapi-test",
  SKILLEVAL_ANTHROPIC_API_KEY: "sk-ant-test",
  SKILLEVAL_CLAUDE_OAUTH_TOKEN: "oauth-test",
};

/** A repository with two skills in each plugin, and a fake SkillEvaluator whose verdicts the test sets. */
function setup(t, { tier1 = {}, loads = {}, tier2 = {}, catalog = null, available = true, env = KEYS, version = "1.0.1" } = {}) {
  const base = mkdtempSync(join(tmpdir(), "test-skills-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const root = join(base, "repo");
  for (const plugin of ["skills/claude-code/skills", "skills/codex/skills"]) {
    for (const skill of ["spec", "spec-init"]) {
      mkdirSync(join(root, plugin, skill), { recursive: true });
      writeFileSync(join(root, plugin, skill, "SKILL.md"), `---\nname: ${skill}\n---\n`);
    }
  }
  const calls = [];
  const evaluator = (args, { env: childEnv }) => {
    calls.push({ tool: "skillevaluator", args, env: childEnv });
    if (args[0] === "--version") return { status: 0, stdout: `skillevaluator ${version}\n`, stderr: "" };
    if (args[0] === "similarity-check" && catalog) return catalog;
    const skill = args[1].split(/[\\/]/).slice(-3).join("/");
    const out = args[args.indexOf("-o") + 1];
    if (args[0] === "tier1") write(join(out, "skillevaluator-tier1.json"), { overall_status: tier1[skill] ?? "passed" });
    if (args[0] === "tier2") {
      const verdict = tier2[skill] ?? "passed";
      if (typeof verdict !== "string") return verdict;
      write(join(out, "skillevaluator-tier2.json"), { overall_status: verdict });
    }
    if (args[0] === "harness-check") {
      // SkillEvaluator 1.0.1 writes harness-check's report only into a folder that already exists.
      const json = args[args.indexOf("--json") + 1];
      if (!existsSync(dirname(json))) return { status: 1, stdout: "", stderr: `FileNotFoundError: ${json}` };
      const harnesses = ["codex", "claude-code"].map((harness) => ({ harness, status: loads[`${skill}:${harness}`] ?? "loads" }));
      write(json, { harness_compatibility: { [args[1]]: harnesses } });
    }
    return { status: 0, stdout: "", stderr: "" };
  };
  const probes = [];
  const probe = async (key) => {
    probes.push(key);
    return available;
  };
  const run = () => testSkills({ root, env, evaluator, probe, outDir: join(base, "out"), log: () => {} });
  return { run, calls, probes };
}

function write(path, data) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(data));
}

test("runs tier 1 and the check of loading on every skill of both plugins, without any key in SkillEvaluator's environment", async (t) => {
  const { run, calls } = setup(t);
  await run();
  const tier1 = calls.filter((c) => c.args[0] === "tier1");
  assert.equal(tier1.length, 4);
  assert.ok(tier1.every((c) => c.args.includes("--no-llm")));
  for (const c of [...tier1, ...calls.filter((c) => c.args[0] === "harness-check")]) {
    assert.equal(c.env.NVIDIA_API_KEY, undefined);
    assert.equal(c.env.ANTHROPIC_API_KEY, undefined);
    assert.equal(c.env.CLAUDE_CODE_OAUTH_TOKEN, undefined);
  }
  const harness = calls.filter((c) => c.args[0] === "harness-check");
  assert.equal(harness.length, 4);
  assert.ok(harness.every((c) => c.args.includes("codex,claude-code")));
});

test("stops the release where tier 1 does not pass for a skill, naming the skill and the status", async (t) => {
  const { run } = setup(t, { tier1: { "codex/skills/spec-init": "failed" } });
  await assert.rejects(run(), /skills\/codex\/skills\/spec-init.*failed/s);
});

test("stops the release where tier 1 does not complete, as where it fails", async (t) => {
  const { run } = setup(t, { tier1: { "claude-code/skills/spec": "incomplete" } });
  await assert.rejects(run(), /skills\/claude-code\/skills\/spec.*incomplete/s);
});

test("stops the release where Claude Code or Codex does not load a skill", async (t) => {
  const { run } = setup(t, { loads: { "claude-code/skills/spec:codex": "drops" } });
  await assert.rejects(run(), /codex.*drops/s);
});

test("stops the release where SkillEvaluator is not version 1.0.1", async (t) => {
  const { run } = setup(t, { version: "1.1.0" });
  await assert.rejects(run(), /1\.0\.1/);
});

test("stops the release where the key of NVIDIA Build for tier 2 is missing", async (t) => {
  const { run } = setup(t, { env: { ...KEYS, SKILLEVAL_NVIDIA_API_KEY: "" } });
  await assert.rejects(run(), /SKILLEVAL_NVIDIA_API_KEY/);
});

test("runs tier 2 with the key of NVIDIA Build alone, and stops the release where it finds an overlap", async (t) => {
  const { run, calls } = setup(t, { tier2: { "claude-code/skills/spec-init": "failed" } });
  await assert.rejects(run(), /spec-init.*failed/s);
  const tier2 = calls.filter((c) => c.args[0] === "tier2" || c.args[0] === "similarity-check");
  assert.ok(tier2.length > 0);
  for (const c of tier2) {
    assert.equal(c.env.NVIDIA_API_KEY, "nvapi-test");
    assert.equal(c.env.SKILL_EVAL_LLM_PROVIDER, "nv_build");
    // NVIDIA Build withdrew the default embedding model of SkillEvaluator 1.0.1 (HTTP 410), so the step specifies its successor.
    assert.equal(c.env.SKILL_EVAL_EMBEDDING_MODEL, "nvidia/nemotron-3.5-embed-1b");
    assert.equal(c.env.ANTHROPIC_API_KEY, undefined);
    assert.equal(c.env.CLAUDE_CODE_OAUTH_TOKEN, undefined);
  }
});

test("runs tiers 1 and 2 only, and its summary says that both passed", async (t) => {
  const { run, calls } = setup(t);
  const { summary } = await run();
  assert.deepEqual([...new Set(calls.map((c) => c.args[0]))].sort(), ["--version", "harness-check", "similarity-check", "tier1", "tier2"]);
  assert.equal(summary, "Skill tests (SkillEvaluator 1.0.1): tiers 1 and 2 passed for the 4 skills of the two plugins.");
});

// What SkillEvaluator 1.0.1 printed on 2026-12-19, when NVIDIA Build answered "DEGRADED function cannot be invoked".
const PROVIDER_DOWN = {
  status: 1,
  stdout: "[INCOMPLETE] embedding-provider did not complete\nExecution errors:\n  • Embedding provider error: Embedding request failed (HTTP 400).\n",
  stderr: "",
};

test("skips tier 2 where NVIDIA Build's embedding service is unavailable, and its summary says that tier 2 was skipped", async (t) => {
  const { run, calls } = setup(t, { catalog: PROVIDER_DOWN });
  const { summary } = await run();
  assert.equal(calls.filter((c) => c.args[0] === "tier2").length, 0);
  assert.equal(
    summary,
    "Skill tests (SkillEvaluator 1.0.1): tier 1 passed for the 4 skills of the two plugins; tier 2 was skipped, because NVIDIA Build's embedding service was unavailable.",
  );
});

test("skips tier 2 at once, without running SkillEvaluator's tier 2, where one request to NVIDIA Build's embedding service fails", async (t) => {
  const { run, calls, probes } = setup(t, { available: false });
  const { summary } = await run();
  assert.deepEqual(probes, ["nvapi-test"]);
  assert.equal(calls.filter((c) => c.args[0] === "similarity-check" || c.args[0] === "tier2").length, 0);
  assert.match(summary, /tier 1 passed for the 4 skills of the two plugins; tier 2 was skipped, because NVIDIA Build's embedding service was unavailable\.$/);
});

test("skips tier 2 where NVIDIA Build's embedding service becomes unavailable while tier 2 checks a skill", async (t) => {
  const { run, calls } = setup(t, { tier2: { "claude-code/skills/spec-init": PROVIDER_DOWN } });
  const { summary } = await run();
  assert.match(summary, /tier 2 was skipped, because NVIDIA Build's embedding service was unavailable\.$/);
  assert.equal(calls.filter((c) => c.args[0] === "similarity-check").length, 1);
});

test("stops the release where the search for overlapping skills fails for any other reason", async (t) => {
  const { run } = setup(t, { catalog: { status: 1, stdout: "Traceback: KeyError 'catalog'\n", stderr: "" } });
  await assert.rejects(run(), /the catalog of skills\/claude-code\/skills failed.*KeyError/s);
});
