import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { REPO } from "../repo.ts";
import { CODEX_PLUGIN, PLUGIN, slashed } from "../plugin.ts";

const read = (path: string) => readFileSync(path, "utf8");
const CHECK = `${PLUGIN}/tools/check-node.sh`;
/** The install script of the nvm release that check-node.sh specifies, identical to the copy that nvm publishes. */
const NVM_INSTALL = slashed(join(REPO, "skills", "tools", "test", "fixtures", "nvm-install-v0.42.0.sh"));
const NVM_URL = "https://raw.githubusercontent.com/nvm-sh/nvm/v0.42.0/install.sh";
const NVM_SHA256 = "0c41bdc6d7fb9aa87d07a6e2dbac8584bc0ef76d59a2bfab625a83fe36917b80";
const DOWNLOAD = "https://nodejs.org/en/download";
const WINGET = "winget install --id OpenJS.NodeJS.LTS --exact --source winget --scope machine --accept-package-agreements --accept-source-agreements";

/** The directories on the PATH that contain neither Node.js nor winget, so that check-node.sh finds neither of them there. */
const bare = (process.env.PATH ?? "")
  .split(delimiter)
  .filter((d) => d && !["node", "node.exe", "winget", "winget.exe"].some((name) => existsSync(join(d, name))));
/** The path to the real bash, looked up before any fake bash is put at the front of the PATH. A fake bash passes the command string given after its -c option to the real bash. */
const REAL_BASH = spawnSync("sh", ["-c", "command -v bash"], { encoding: "utf8" }).stdout.trim();

/** A fake curl. It copies the file whose path is stored in CURL_SERVES to the path given after -o, and logs the URL that it was asked to fetch. */
const FAKE_CURL = `#!/bin/sh
out= url=
while [ $# -gt 0 ]; do case $1 in -o) out=$2; shift ;; http*) url=$1 ;; esac; shift; done
echo "curl $url" >> "$LOG"
cp "$CURL_SERVES" "$out"
`;

/**
 * A fake bash. Given the option -c, it runs the command with the real bash. Given a file argument, it acts as nvm's install
 * script. It logs the file's checksum, the startup file whose path is in PROFILE, and whether that startup file existed before
 * the fake bash ran. It then writes a fake nvm.sh into NVM_DIR and adds nvm to the startup file.
 */
const FAKE_BASH = `#!/bin/sh
if [ "$1" = -c ]; then exec "$REAL_BASH" -c "$2"; fi
existed=no
[ -f "$PROFILE" ] && existed=yes
echo "installer $(sha256sum "$1" | cut -c1-64) PROFILE=$PROFILE existed=$existed" >> "$LOG"
cat > "$NVM_DIR/nvm.sh" <<'EOF'
nvm() { echo "nvm $*" >> "$LOG"; }
EOF
printf '\\nexport NVM_DIR="%s"\\n' "$NVM_DIR" >> "$PROFILE"
`;

/** A copy of the environment without the variables that `names` lists, with the names matched case-insensitively, as Windows matches them. */
function without(env: NodeJS.ProcessEnv, ...names: string[]): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([key]) => !names.includes(key.toUpperCase())));
}

/**
 * A simulated machine with its own home directory and temporary directory. Its user's login shell is `shell`. A fake `uname`,
 * which prints the value of `system`, and a fake bash are always first on its PATH. `fakes` names what else the machine has:
 * a fake curl, a fake winget or a fake Node.js, each put first on the PATH, or the winget app, put in LOCALAPPDATA. The
 * machine has Node.js only where `fakes.node` names the version of a fake Node.js. A log records how the fakes were called.
 * `check` runs the script; `run` runs, on the same machine, the command that the script printed.
 */
function machine(system: string, shell: string, fakes: { curl?: string; winget?: boolean; wingetApp?: boolean; node?: string } = {}) {
  const dir = slashed(mkdtempSync(join(tmpdir(), "sheriff-check-node-")));
  const bin = `${dir}/bin`;
  const home = `${dir}/home`;
  const log = `${dir}/log`;
  mkdirSync(bin);
  mkdirSync(home);
  mkdirSync(`${dir}/tmp`);
  writeFileSync(log, "");
  writeFileSync(`${bin}/uname`, `#!/bin/sh\necho ${system}\n`, { mode: 0o755 });
  writeFileSync(`${bin}/bash`, FAKE_BASH, { mode: 0o755 });
  if (fakes.curl) writeFileSync(`${bin}/curl`, FAKE_CURL, { mode: 0o755 });
  if (fakes.node) writeFileSync(`${bin}/node`, `#!/bin/sh\necho ${fakes.node}\n`, { mode: 0o755 });
  if (fakes.winget) writeFileSync(`${bin}/winget`, "#!/bin/sh\necho \"winget $*\" >> \"$LOG\"\n", { mode: 0o755 });
  // Windows installs winget as an app in %LOCALAPPDATA%/Microsoft/WindowsApps.
  if (fakes.wingetApp) {
    mkdirSync(`${dir}/localappdata/Microsoft/WindowsApps`, { recursive: true });
    writeFileSync(`${dir}/localappdata/Microsoft/WindowsApps/winget.exe`, "");
  }
  const env = {
    ...without(process.env, "PATH", "HOME", "SHELL", "NVM_DIR", "TMPDIR", "XDG_CONFIG_HOME", "LOCALAPPDATA"),
    PATH: [bin, ...bare].join(delimiter),
    HOME: home,
    SHELL: shell,
    TMPDIR: `${dir}/tmp`,
    LOG: log,
    REAL_BASH,
    CURL_SERVES: fakes.curl ?? "",
    LOCALAPPDATA: `${dir}/localappdata`,
  };
  const check = () => spawnSync("sh", [CHECK], { cwd: dir, encoding: "utf8", env });
  /** The command that the script printed: the line after the one that asks the agent to give the user a command. */
  const command = (stdout: string) => {
    const lines = stdout.split(/\r?\n/);
    const at = lines.findIndex((line) => line.includes("give the user this command"));
    assert.ok(at >= 0, stdout);
    return lines[at + 1]!;
  };
  const run = (stdout: string) => spawnSync("sh", ["-c", command(stdout)], { cwd: dir, encoding: "utf8", env });
  // The home directory as the shell names it: on Windows, the shell turns C:/ at the start of HOME into /c/.
  const shellHome = spawnSync("sh", ["-c", 'printf %s "$HOME"'], { encoding: "utf8", env }).stdout;
  return { dir, home, shellHome, log: () => read(log), check, command, run };
}

test("@spec s-stpqhcxcs6svsvk each SpecSheriff plugin contains, in the folder of its SpecSheriff tools, the script that prints the command that installs Node.js", () => {
  assert.ok(existsSync(CHECK));
  assert.equal(read(`${CODEX_PLUGIN}/tools/check-node.sh`), read(CHECK));
});

test("@spec s-stpqhcxcs6svsvk where Node.js is on the PATH, the script prints no command that installs Node.js, whether that Node.js is of the version that the SpecSheriff tools need or older", () => {
  for (const [system, fakes] of [["Linux", { curl: NVM_INSTALL }], ["MINGW64_NT-10.0-26100", { winget: true }]] as const) {
    for (const node of ["100.0.0", "18.0.0"]) {
      const m = machine(system, "/usr/bin/bash", { ...fakes, node });
      const check = m.check();
      assert.doesNotMatch(check.stdout, /give the user this command|nvm install|winget install/, `${system} ${node}`);
      assert.equal(m.log(), "", "the script runs nothing that installs Node.js");
      if (node === "100.0.0") assert.deepEqual([check.status, check.stdout], [0, ""], `${system}: ${check.stdout}`);
    }
  }
});

test("@spec s-stpqhcxcs6svsvk on Windows, the script prints the command that installs the winget package OpenJS.NodeJS.LTS for every user of the machine, and what that command changes, and installs nothing itself", () => {
  for (const fakes of [{ winget: true }, { wingetApp: true }]) {
    const m = machine("MINGW64_NT-10.0-26100", "/usr/bin/bash", fakes);
    const check = m.check();
    assert.notEqual(check.status, 0);
    assert.equal(m.command(check.stdout), WINGET);
    assert.match(check.stdout, /What the command changes on this machine: winget installs its package OpenJS\.NodeJS\.LTS for every user of this machine, once the user has granted administrator privileges/);
    assert.equal(m.log(), "", "the script runs no winget");
  }
});

test("@spec s-stpqhcxcs6svsvk on a Windows machine without winget, the script prints no command, says why and gives the URL of the Node.js download page", () => {
  const m = machine("MINGW64_NT-10.0-26100", "/usr/bin/bash");
  const check = m.check();
  assert.notEqual(check.status, 0);
  assert.doesNotMatch(check.stdout, /give the user this command/);
  assert.match(check.stdout, /winget is neither on the PATH nor in /);
  assert.ok(check.stdout.includes(DOWNLOAD), check.stdout);
});

test("@spec s-stpqhcxcs6svsvk on Linux without nvm, the command that the script prints verifies the checksum of nvm's install script, creates bash's startup file where it is missing, has nvm's install script add nvm to it and installs the latest LTS release with nvm, while the script itself downloads and installs nothing", () => {
  const m = machine("Linux", "/bin/bash", { curl: NVM_INSTALL });
  const check = m.check();
  assert.notEqual(check.status, 0);
  assert.equal(m.log(), "", "the script downloads and installs nothing");
  assert.ok(!existsSync(`${m.home}/.bashrc`), "the script creates no startup file");
  assert.ok(check.stdout.includes(`What the command changes on this machine: nvm v0.42.0 is installed into ${m.shellHome}/.nvm,`), check.stdout);
  // The command downloads nvm's install script into a directory that it creates with mktemp, which only the user can write to.
  // In a shared temporary directory, another user could replace the script after its checksum is verified and before it runs.
  assert.ok(m.command(check.stdout).includes('nvm_tmp=$(mktemp -d) && curl -fsSL -o "$nvm_tmp/nvm-install-v0.42.0.sh"'), m.command(check.stdout));
  const run = m.run(check.stdout);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.ok(!existsSync(`${m.dir}/tmp/nvm-install-v0.42.0.sh`), "the command downloads nothing straight into the temporary directory");
  const log = m.log();
  assert.match(log, new RegExp(`^curl ${NVM_URL.replaceAll(".", "\\.")}$`, "m"));
  assert.match(log, new RegExp(`^installer ${NVM_SHA256} PROFILE=${m.shellHome}/\\.bashrc existed=yes$`, "m"));
  assert.match(log, /^nvm install --lts$/m);
  // nvm is installed in the user's home directory, and bash's startup file loads it from there.
  assert.ok(existsSync(`${m.home}/.nvm/nvm.sh`), "nvm is installed into ~/.nvm");
  assert.ok(read(`${m.home}/.bashrc`).includes(`export NVM_DIR="${m.shellHome}/.nvm"`), read(`${m.home}/.bashrc`));
});

test("@spec s-stpqhcxcs6svsvk for zsh, the command that the script prints has nvm's install script add nvm to ~/.zshrc, and for bash on macOS, has it add nvm to ~/.bash_profile. On macOS, the command verifies the checksum with shasum", () => {
  for (const [system, shell, file, sum] of [["Darwin", "/bin/zsh", ".zshrc", "shasum -a 256 -c"], ["Linux", "/usr/bin/zsh", ".zshrc", "sha256sum -c"], ["Darwin", "/bin/bash", ".bash_profile", "shasum -a 256 -c"]] as const) {
    const m = machine(system, shell, { curl: NVM_INSTALL });
    const command = m.command(m.check().stdout);
    assert.ok(command.includes(`touch "${m.shellHome}/${file}" && PROFILE="${m.shellHome}/${file}"`), `${system} ${shell}: ${command}`);
    assert.ok(command.includes(`| ${sum} && `), `${system} ${shell}: ${command}`);
  }
});

test("@spec s-stpqhcxcs6svsvk where nvm is already installed, the command that the script prints installs the latest LTS release with the existing nvm and does not install nvm again", () => {
  const m = machine("Linux", "/bin/bash", { curl: NVM_INSTALL });
  mkdirSync(`${m.home}/.nvm`);
  writeFileSync(`${m.home}/.nvm/nvm.sh`, 'nvm() { echo "nvm $*" >> "$LOG"; }\n');
  const check = m.check();
  assert.ok(check.stdout.includes(`What the command changes on this machine: the nvm in ${m.shellHome}/.nvm installs the latest LTS release of Node.js into ${m.shellHome}/.nvm/versions/node, for this user only.`), check.stdout);
  const run = m.run(check.stdout);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.doesNotMatch(m.log(), /^(curl|installer) /m);
  assert.match(m.log(), /^nvm install --lts$/m);
});

test("@spec s-stpqhcxcs6svsvk the command that the script prints runs no nvm install script whose SHA-256 checksum differs from the checksum stored in check-node.sh", () => {
  const dir = slashed(mkdtempSync(join(tmpdir(), "sheriff-tampered-")));
  writeFileSync(`${dir}/install.sh`, read(NVM_INSTALL) + "\necho tampered\n");
  const m = machine("Linux", "/bin/bash", { curl: `${dir}/install.sh` });
  const run = m.run(m.check().stdout);
  assert.notEqual(run.status, 0);
  assert.match(m.log(), /^curl /m);
  assert.doesNotMatch(m.log(), /^(installer|nvm) /m, "neither the install script nor nvm runs");
});

test("@spec s-stpqhcxcs6svsvk where the user's shell is neither zsh nor bash, the script prints no command, says why and gives the URL of the Node.js download page", () => {
  const m = machine("Linux", "/usr/bin/fish", { curl: NVM_INSTALL });
  const check = m.check();
  assert.notEqual(check.status, 0);
  assert.doesNotMatch(check.stdout, /give the user this command/);
  assert.match(check.stdout, /fish/);
  assert.ok(check.stdout.includes(DOWNLOAD), check.stdout);
});
