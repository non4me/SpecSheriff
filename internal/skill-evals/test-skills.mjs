// The step of the release that tests the skills of both plugins with SkillEvaluator 1.0.1, as internal/release.md
// describes. It runs two tiers:
// - tier 1 on every skill: the static checks, with no model, and the check that Claude Code and Codex CLI load the
//   skill;
// - tier 2 on every skill: the search for skills that overlap so much that an agent may confuse them, with
//   embeddings from NVIDIA Build.
// A failure in tier 1 or tier 2, or a check of either tier that does not complete, stops the release. Tier 2 is skipped
// instead when NVIDIA Build's embedding service is unavailable, since it may stay down for an unknown length of time
// (the owner, 2026-12-19). Tier 3, the live run, takes hours and runs separately from the release (live-run.mjs).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export const VERSION = "1.0.1";
const PLUGINS = ["skills/claude-code/skills", "skills/codex/skills"];
const HARNESSES = "codex,claude-code";
// SkillEvaluator 1.0.1 computes embeddings with nvidia/nemotron-3-embed-1b by default. NVIDIA Build withdrew
// that model between 2026-11-22 and 2026-11-27, so tier 2 specifies the model that replaced it.
const EMBEDDING_MODEL = "nvidia/nemotron-3.5-embed-1b";
// The keys of the providers SkillEvaluator can use, which no tier is handed unless it needs one.
const PROVIDER_KEYS = ["NVIDIA_API_KEY", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "SKILL_EVAL_LLM_PROVIDER", "CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_FORCE_OAUTH"];
// What SkillEvaluator 1.0.1 prints when the embedding service is unavailable.
const PROVIDER_DOWN = /Embedding provider error|embedding-provider did not complete/i;

/**
 * A copy of the environment passed in, without the variables that store a provider's key or select a provider, and
 * without any variable whose name starts with SKILLEVAL_.
 */
export function clean(env) {
  const out = { ...env };
  for (const key of PROVIDER_KEYS) delete out[key];
  for (const key of Object.keys(out)) if (key.startsWith("SKILLEVAL_")) delete out[key];
  return out;
}

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));

/** Each folder of a skill in both plugins, as a path relative to the repository's root. */
function skillFolders(root) {
  return PLUGINS.flatMap((plugin) =>
    existsSync(join(root, plugin))
      ? readdirSync(join(root, plugin), { withFileTypes: true })
          .filter((e) => e.isDirectory() && existsSync(join(root, plugin, e.name, "SKILL.md")))
          .map((e) => `${plugin}/${e.name}`)
      : [],
  );
}

/**
 * Tests the skills and returns the line, for the release commit's message, that reports which tiers passed and whether
 * tier 2 was skipped.
 * The parameter `evaluator` is a function that runs SkillEvaluator with the arguments and the environment that it is
 * given. The parameter `probe` is a function that says whether NVIDIA Build's embedding service responds to a request
 * made with the key that it is given.
 */
export async function testSkills({ root, env, evaluator, probe, outDir, log }) {
  const ran = (what, r) => {
    if (r.status !== 0) throw new Error(`${what} failed:\n${r.stdout ?? ""}${r.stderr ?? ""}`);
    return r;
  };
  const version = ran("skillevaluator --version", evaluator(["--version"], { env: clean(env) })).stdout.trim().split(/\s+/).pop();
  if (version !== VERSION) throw new Error(`the release tests the skills with SkillEvaluator ${VERSION}, and ${version} is installed`);
  const skills = skillFolders(root);
  if (!skills.length) throw new Error("no skill was found in either plugin");

  // Tier 1: no model, so no key reaches SkillEvaluator.
  for (const skill of skills) {
    log(`tier 1: ${skill}`);
    const out = join(outDir, "tier1", skill);
    ran(`tier 1 of ${skill}`, evaluator(["tier1", join(root, skill), "--no-llm", "-r", "json", "-o", out], { env: clean(env) }));
    const status = readJson(join(out, "skillevaluator-tier1.json")).overall_status;
    if (status !== "passed") throw new Error(`tier 1 of ${skill}: ${status}; the reports are in ${out}`);
    const json = join(outDir, "harness", `${skill}.json`);
    mkdirSync(dirname(json), { recursive: true }); // harness-check writes its report only into a folder that exists.
    ran(`the check of loading of ${skill}`, evaluator(["harness-check", join(root, skill), "--harness", HARNESSES, "--json", json], { env: clean(env) }));
    for (const entry of Object.values(readJson(json).harness_compatibility).flat()) {
      if (entry.status !== "loads") throw new Error(`${entry.harness} ${entry.status} ${skill}; Claude Code and Codex CLI must each load every skill`);
    }
  }

  // Tier 2: embeddings from NVIDIA Build, with the NVIDIA Build key alone.
  const nvidia = env.SKILLEVAL_NVIDIA_API_KEY;
  if (!nvidia) throw new Error("tier 2 needs the key of NVIDIA Build in the environment variable SKILLEVAL_NVIDIA_API_KEY");
  const tier2Env = { ...clean(env), SKILL_EVAL_LLM_PROVIDER: "nv_build", SKILL_EVAL_EMBEDDING_MODEL: EMBEDDING_MODEL, NVIDIA_API_KEY: nvidia };
  const down = (text) => PROVIDER_DOWN.test(text);
  const skipped = () => {
    log("tier 2 skipped: NVIDIA Build's embedding service was unavailable");
    return {
      summary: `Skill tests (SkillEvaluator ${VERSION}): tier 1 passed for the ${skills.length} skills of the two plugins; tier 2 was skipped, because NVIDIA Build's embedding service was unavailable.`,
    };
  };
  // SkillEvaluator retries a failed request for minutes, so one short request first decides whether tier 2 runs at all.
  if (!(await probe(nvidia))) return skipped();
  for (const plugin of PLUGINS.filter((p) => skills.some((s) => s.startsWith(`${p}/`)))) {
    const catalog = join(outDir, "tier2", plugin, "catalog.json");
    log(`tier 2: the catalog of ${plugin}`);
    const searched = evaluator(["similarity-check", join(root, plugin), "--save-catalog", catalog], { env: tier2Env });
    if (searched.status !== 0 && down(`${searched.stdout ?? ""}${searched.stderr ?? ""}`)) return skipped();
    ran(`the catalog of ${plugin}`, searched);
    for (const skill of skills.filter((s) => s.startsWith(`${plugin}/`))) {
      log(`tier 2: ${skill}`);
      const out = join(outDir, "tier2", skill);
      const graded = evaluator(["tier2", join(root, skill), "--catalog", catalog, "-r", "json", "-o", out], { env: tier2Env });
      if (graded.status !== 0 && down(`${graded.stdout ?? ""}${graded.stderr ?? ""}`)) return skipped();
      ran(`tier 2 of ${skill}`, graded);
      const status = readJson(join(out, "skillevaluator-tier2.json")).overall_status;
      if (status !== "passed") throw new Error(`tier 2 of ${skill}: ${status}; the reports are in ${out}`);
    }
  }
  return { summary: `Skill tests (SkillEvaluator ${VERSION}): tiers 1 and 2 passed for the ${skills.length} skills of the two plugins.` };
}

/** Returns whether NVIDIA Build's embedding service responds within 20 seconds to one short request made with the given key. */
export async function embeddingsAvailable(key) {
  try {
    const res = await fetch("https://integrate.api.nvidia.com/v1/embeddings", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: EMBEDDING_MODEL, input: ["a short test sentence"], input_type: "passage" }),
      signal: AbortSignal.timeout(20_000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** Runs the step in the repository at `root` with the real SkillEvaluator. */
export function testSkillsHere(root, log = (line) => console.log(`skill tests: ${line}`)) {
  const spawn = (command) => (args, { env }) => {
    const r = spawnSync(command, args, { cwd: root, env, encoding: "utf8" });
    return { status: r.status ?? 1, stdout: r.stdout ?? "", stderr: r.error ? String(r.error) : (r.stderr ?? "") };
  };
  return testSkills({
    root,
    env: process.env,
    evaluator: spawn("skillevaluator"),
    probe: embeddingsAvailable,
    outDir: mkdtempSync(join(tmpdir(), "skill-evals-")),
    log,
  });
}

