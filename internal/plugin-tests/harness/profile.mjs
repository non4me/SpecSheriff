// A user profile of its own for each test: its home folder, the configurations of Claude Code and Codex CLI, and git's
// global configuration. The plugins' hooks write into git's global configuration. A test that used the real one would
// change the configuration of the person who runs the test.
import { execFileSync, execSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after } from "node:test";
import assert from "node:assert/strict";

/** The real user's global git configuration, as git lists it. */
function realConfig() {
  try {
    // If the user has no global git configuration, git says so on standard error, which is kept out of the test's output.
    return execFileSync("git", ["config", "--global", "--list"], { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return "";
  }
}

/** Fails the test file if its tests have changed the real user's global git configuration. */
export function keepRealConfig() {
  const before = realConfig();
  after(() => assert.equal(realConfig(), before, "the real global git configuration is unchanged"));
}

/**
 * The variables that would let a test reach the real user's configuration or credentials. Among them is the variable that
 * makes the SpecSheriff tools treat a test's clone as the repository where the SpecSheriff guidelines are written.
 */
const DROPPED = /^(ANTHROPIC_|CLAUDE_|CODEX_|COPILOT_|CURSOR_|GROK_|XAI_|GEMINI_|GOOGLE_|QWEN_|DASHSCOPE_|ANTIGRAVITY_|OPENAI_|OPENCODE_|PI_|GITHUB_TOKEN$|GH_TOKEN$|GIT_|SPECSHERIFF_|SKILLEVAL_)/i;

/**
 * The npm cache of the user who runs the tests. A profile's own home folder would give npm an empty cache. The plugin under
 * test installs the npm package `specsheriff` from this cache, into which `publishRelease` puts the tarball of the release
 * under test. The Linux container has no network. There, the build of the image puts into this cache what the plugin of the
 * previous release installs.
 */
const NPM_CACHE = execSync("npm config get cache", { encoding: "utf8", windowsHide: true }).trim();

/** A profile in which the agents talk to the stand-in for the model at `modelUrl`. The name of the profile's folder contains a space, as the names of many users' folders do. */
export function makeProfile(modelUrl) {
  const dir = mkdtempSync(join(tmpdir(), "plugin tests "));
  const home = join(dir, "home");
  const claude = join(dir, "claude");
  const codex = join(dir, "codex");
  for (const folder of [home, claude, codex]) mkdirSync(folder, { recursive: true });
  const gitConfig = join(dir, "gitconfig");
  writeFileSync(gitConfig, "[user]\n\tname = Plugin Tests\n\temail = plugin-tests@example.com\n[init]\n\tdefaultBranch = main\n");
  // The name of the model is one that Codex CLI recognizes. For such a model, Codex offers the agent the tools that it
  // offers in a user's session, `apply_patch` among them.
  writeFileSync(join(codex, "config.toml"), [
    'model = "gpt-5.5"',
    'model_provider = "stand-in"',
    "",
    "[model_providers.stand-in]",
    'name = "stand-in"',
    `base_url = "${modelUrl}/v1"`,
    'env_key = "STAND_IN_KEY"',
    'wire_api = "responses"',
    "",
  ].join("\n"));
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !DROPPED.test(name)));
  Object.assign(env, {
    HOME: home,
    USERPROFILE: home,
    CLAUDE_CONFIG_DIR: claude,
    CODEX_HOME: codex,
    GIT_CONFIG_GLOBAL: gitConfig,
    ANTHROPIC_BASE_URL: modelUrl,
    ANTHROPIC_API_KEY: "sk-ant-stand-in",
    STAND_IN_KEY: "stand-in",
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
    npm_config_cache: NPM_CACHE,
  });
  return { dir, home, claude, codex, gitConfig, env };
}
