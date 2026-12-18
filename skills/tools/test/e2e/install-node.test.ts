import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { REPO } from "../repo.ts";
import { CODEX_PLUGIN, PLUGIN, slashed } from "../plugin.ts";

const read = (path: string) => readFileSync(path, "utf8");
const INSTALLER = `${PLUGIN}/tools/install-node.sh`;
/** The install script of the nvm release that the installer specifies, unchanged from the copy that nvm publishes. */
const NVM_INSTALL = slashed(join(REPO, "skills", "tools", "test", "fixtures", "nvm-install-v0.42.0.sh"));
const NVM_URL = "https://raw.githubusercontent.com/nvm-sh/nvm/v0.42.0/install.sh";
const DOWNLOAD = "https://nodejs.org/en/download";

/** The directories on the PATH that contain neither Node.js nor winget, so that the installer finds neither of them there. */
const bare = (process.env.PATH ?? "")
  .split(delimiter)
  .filter((d) => d && !["node", "node.exe", "winget", "winget.exe"].some((name) => existsSync(join(d, name))));
/** The path to the real bash, looked up before any fake bash is put at the front of the PATH. A fake bash passes the command string given after its -c option to the real bash. */
const REAL_BASH = spawnSync("sh", ["-c", "command -v bash"], { encoding: "utf8" }).stdout.trim();

/** A fake Node.js that prints the value of `version`, or one that fails the way a real Node.js binary fails when a system library it needs is missing. */
const fakeNode = (version: string | null) =>
  version === null
    ? "#!/bin/sh\necho 'node: error while loading shared libraries: libatomic.so.1: cannot open shared object file: No such file or directory' >&2\nexit 127\n"
    : `#!/bin/sh\necho ${version}\n`;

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
 * the fake bash ran. It then
 * writes a fake nvm.sh into NVM_DIR and adds nvm to the startup file.
 */
const FAKE_BASH = `#!/bin/sh
if [ "$1" = -c ]; then exec "$REAL_BASH" -c "$2"; fi
existed=no
[ -f "$PROFILE" ] && existed=yes
echo "installer $(sha256sum "$1" | cut -c1-64) PROFILE=$PROFILE existed=$existed" >> "$LOG"
cat > "$NVM_DIR/nvm.sh" <<'EOF'
nvm() {
  echo "nvm $*" >> "$LOG"
  case $1 in
    install) mkdir -p "$NVM_DIR/versions/node/v26.15.1/bin" && cp "$FAKE_NODE" "$NVM_DIR/versions/node/v26.15.1/bin/node" ;;
    which) echo "$NVM_DIR/versions/node/v26.15.1/bin/node" ;;
  esac
}
EOF
printf '\\nexport NVM_DIR="%s"\\n' "$NVM_DIR" >> "$PROFILE"
`;

/** A fake winget that logs its arguments and puts the fake Node.js where the package OpenJS.NodeJS.LTS installs Node.js. */
const FAKE_WINGET = `#!/bin/sh
echo "winget $*" >> "$LOG"
mkdir -p "$PROGRAMFILES/nodejs" && cp "$FAKE_NODE" "$PROGRAMFILES/nodejs/node"
`;

/** A copy of the environment without the variables that `names` lists, with the names matched case-insensitively, as Windows matches them. */
function without(env: NodeJS.ProcessEnv, ...names: string[]): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([key]) => !names.includes(key.toUpperCase())));
}

/**
 * A simulated machine for the installer. It has its own home directory, a fake `uname` that prints the value of `system`, and
 * the user's login shell, set by `shell`. It also has the fake Node.js that the fake winget and the fake nvm install, and a log
 * of what the fake programs were asked to do. `fakes` names the other fake programs, which are put at the front of the PATH.
 */
function machine(system: string, shell: string, fakes: { curl?: string; bash?: boolean; winget?: boolean; wingetApp?: boolean; node?: string; installed?: string | null } = {}) {
  const dir = slashed(mkdtempSync(join(tmpdir(), "sheriff-install-node-")));
  const bin = `${dir}/bin`;
  const home = `${dir}/home`;
  const log = `${dir}/log`;
  mkdirSync(bin);
  mkdirSync(home);
  writeFileSync(log, "");
  writeFileSync(`${bin}/uname`, `#!/bin/sh\necho ${system}\n`, { mode: 0o755 });
  writeFileSync(`${dir}/installed-node`, fakeNode(fakes.installed === undefined ? "26.15.1" : fakes.installed), { mode: 0o755 });
  if (fakes.curl) writeFileSync(`${bin}/curl`, FAKE_CURL, { mode: 0o755 });
  if (fakes.bash) writeFileSync(`${bin}/bash`, FAKE_BASH, { mode: 0o755 });
  if (fakes.winget) writeFileSync(`${bin}/winget`, FAKE_WINGET, { mode: 0o755 });
  // Windows installs winget as an app in %LOCALAPPDATA%/Microsoft/WindowsApps.
  if (fakes.wingetApp) {
    mkdirSync(`${dir}/localappdata/Microsoft/WindowsApps`, { recursive: true });
    writeFileSync(`${dir}/localappdata/Microsoft/WindowsApps/winget.exe`, FAKE_WINGET, { mode: 0o755 });
  }
  if (fakes.node) writeFileSync(`${bin}/node`, fakeNode(fakes.node), { mode: 0o755 });
  const env = {
    // On Windows, the shell sets PROGRAMFILES from ProgramW6432 where the environment has ProgramW6432.
    ...without(process.env, "PATH", "HOME", "SHELL", "NVM_DIR", "XDG_CONFIG_HOME", "LOCALAPPDATA", "PROGRAMFILES", "PROGRAMW6432"),
    PATH: [bin, ...bare].join(delimiter),
    HOME: home,
    SHELL: shell,
    LOG: log,
    REAL_BASH,
    FAKE_NODE: `${dir}/installed-node`,
    CURL_SERVES: fakes.curl ?? "",
    LOCALAPPDATA: `${dir}/localappdata`,
    PROGRAMFILES: `${dir}/programs`,
  };
  const run = () => spawnSync("sh", [INSTALLER], { cwd: dir, encoding: "utf8", env });
  // The home directory as the shell names it: on Windows, the shell turns C:/ at the start of HOME into /c/.
  const shellHome = spawnSync("sh", ["-c", 'printf %s "$HOME"'], { encoding: "utf8", env }).stdout;
  return { dir, home, shellHome, log: () => read(log), run };
}

test("@spec s-stpqhcxcs6svsvk each SpecSheriff plugin contains the Node.js installer in the folder of its SpecSheriff tools", () => {
  assert.ok(existsSync(INSTALLER));
  assert.equal(read(`${CODEX_PLUGIN}/tools/install-node.sh`), read(INSTALLER));
});

test("@spec s-stpqhcxcs6svsvk where Node.js is already on the PATH, the installer prints the version that it found and stops", () => {
  const m = machine("Linux", "/bin/bash", { curl: NVM_INSTALL, bash: true, node: "20.1.0" });
  const run = m.run();
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /20\.1\.0/);
  assert.equal(m.log(), "", "nothing is downloaded or installed");
});

test("@spec s-stpqhcxcs6svsvk on Windows, the installer installs the winget package OpenJS.NodeJS.LTS for every user of the machine, then runs the Node.js that it installed and prints its version", () => {
  const m = machine("MINGW64_NT-10.0-26100", "/usr/bin/bash", { winget: true });
  const run = m.run();
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(m.log(), /^winget install .*--id OpenJS\.NodeJS\.LTS\b/m);
  assert.match(m.log(), /--scope machine/);
  assert.match(run.stdout, /26\.15\.1/);
});

test("@spec s-stpqhcxcs6svsvk on Windows, where winget is not on the PATH, the installer runs winget.exe from %LOCALAPPDATA%/Microsoft/WindowsApps", () => {
  const m = machine("MINGW64_NT-10.0-26100", "/usr/bin/bash", { wingetApp: true });
  const run = m.run();
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(m.log(), /^winget install .*--id OpenJS\.NodeJS\.LTS\b/m);
  assert.match(run.stdout, /26\.15\.1/);
});

test("@spec s-stpqhcxcs6svsvk on a Windows machine without winget, the installer says why it cannot install Node.js and gives the address of the Node.js download page", () => {
  const m = machine("MINGW64_NT-10.0-26100", "/usr/bin/bash");
  const run = m.run();
  assert.notEqual(run.status, 0);
  assert.match(run.stdout, /winget/);
  assert.ok(run.stdout.includes(DOWNLOAD), run.stdout);
});

test("@spec s-stpqhcxcs6svsvk on Linux without nvm, the installer verifies the checksum of nvm's install script, creates bash's startup file where it is missing, has nvm added to it, installs the latest LTS release with nvm and prints the version of Node.js that it installed", () => {
  const m = machine("Linux", "/bin/bash", { curl: NVM_INSTALL, bash: true });
  const run = m.run();
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const log = m.log();
  assert.match(log, new RegExp(`^curl ${NVM_URL.replaceAll(".", "\\.")}$`, "m"));
  assert.match(log, new RegExp(`^installer 0c41bdc6d7fb9aa87d07a6e2dbac8584bc0ef76d59a2bfab625a83fe36917b80 PROFILE=${m.shellHome}/\\.bashrc existed=yes$`, "m"));
  assert.match(log, /^nvm install --lts$/m);
  assert.match(read(`${m.home}/.bashrc`), /NVM_DIR/);
  assert.ok(existsSync(`${m.home}/.nvm/nvm.sh`), "nvm is installed in the user's home directory");
  assert.match(run.stdout, /26\.15\.1/);
});

test("@spec s-stpqhcxcs6svsvk for zsh, the installer has nvm added to ~/.zshrc, and for bash on macOS, to ~/.bash_profile", () => {
  for (const [system, shell, file] of [["Darwin", "/bin/zsh", ".zshrc"], ["Linux", "/usr/bin/zsh", ".zshrc"], ["Darwin", "/bin/bash", ".bash_profile"]] as const) {
    const m = machine(system, shell, { curl: NVM_INSTALL, bash: true });
    const run = m.run();
    assert.equal(run.status, 0, `${system} ${shell}: ${run.stdout}${run.stderr}`);
    assert.match(m.log(), new RegExp(`PROFILE=${m.shellHome}/\\${file} existed=yes`), `${system} ${shell}`);
  }
});

test("@spec s-stpqhcxcs6svsvk where nvm is already installed, the installer does not install nvm again and installs the latest LTS release with the existing nvm", () => {
  const m = machine("Linux", "/bin/bash", { curl: NVM_INSTALL, bash: true });
  mkdirSync(`${m.home}/.nvm`);
  writeFileSync(`${m.home}/.nvm/nvm.sh`, read(fakeNvmSh()));
  const run = m.run();
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.doesNotMatch(m.log(), /^(curl|installer) /m);
  assert.match(m.log(), /^nvm install --lts$/m);
  assert.match(run.stdout, /26\.15\.1/);
});

test("@spec s-stpqhcxcs6svsvk the installer runs no install script of nvm whose SHA-256 checksum differs from the checksum stored in the installer, and says why", () => {
  const dir = slashed(mkdtempSync(join(tmpdir(), "sheriff-tampered-")));
  writeFileSync(`${dir}/install.sh`, read(NVM_INSTALL) + "\necho tampered\n");
  const m = machine("Linux", "/bin/bash", { curl: `${dir}/install.sh`, bash: true });
  const run = m.run();
  assert.notEqual(run.status, 0);
  assert.doesNotMatch(m.log(), /^installer /m, "the install script is not run");
  assert.match(run.stdout, /SHA-256/);
  assert.ok(run.stdout.includes(DOWNLOAD), run.stdout);
});

test("@spec s-stpqhcxcs6svsvk where the user's shell is neither zsh nor bash, the installer says why it cannot install Node.js and gives the address of the Node.js download page", () => {
  const m = machine("Linux", "/usr/bin/fish", { curl: NVM_INSTALL, bash: true });
  const run = m.run();
  assert.notEqual(run.status, 0);
  assert.equal(m.log(), "", "nothing is downloaded or installed");
  assert.match(run.stdout, /fish/);
  assert.ok(run.stdout.includes(DOWNLOAD), run.stdout);
});

test("@spec s-stpqhcxcs6svsvk where the Node.js that it installed does not run, the installer says why, for example that a system library is missing", () => {
  const m = machine("Linux", "/bin/bash", { curl: NVM_INSTALL, bash: true, installed: null });
  const run = m.run();
  assert.notEqual(run.status, 0);
  assert.match(run.stdout, /does not run/);
  assert.match(run.stdout, /libatomic\.so\.1/);
  assert.match(run.stdout, /system library/);
});

/** A file holding the fake nvm.sh that the fake install script of nvm writes. */
function fakeNvmSh(): string {
  const dir = slashed(mkdtempSync(join(tmpdir(), "sheriff-nvm-sh-")));
  const body = /cat > "\$NVM_DIR\/nvm\.sh" <<'EOF'\n([\s\S]*?)EOF\n/.exec(FAKE_BASH)![1]!;
  writeFileSync(`${dir}/nvm.sh`, body);
  return `${dir}/nvm.sh`;
}
