/** Runs a command in the user's home folder, for at most `seconds`, and returns what it prints. */
function run(command, seconds) {
  return new Promise((done, fail) => {
    const windows = process.platform === "win32";
    const child = spawn(command, { cwd: homedir(), shell: true, detached: !windows, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let [out, err] = ["", ""];
    child.stdout.setEncoding("utf8").on("data", (text) => (out += text));
    child.stderr.setEncoding("utf8").on("data", (text) => (err += text));
    const timer = setTimeout(() => {
      fail(new Error(`"${command}" did not finish within ${seconds} seconds`));
      // The shell is stopped together with every process that it has started.
      if (windows) spawn(join(process.env.SystemRoot ?? "C:/Windows", "System32", "taskkill.exe"), ["/T", "/F", "/PID", String(child.pid)], { stdio: "ignore", windowsHide: true }).on("error", () => {});
      else {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          // The processes have ended in the meantime.
        }
      }
    }, seconds * 1000);
    child.on("error", (error) => {
      clearTimeout(timer);
      fail(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) done(out.trim());
      else fail(new Error(`"${command}" failed: ${err.trim() || out.trim() || `its exit code is ${code}`}`));
    });
  });
}

/** Returns the plugin that `file` in the copy exports. Before that, installs the SpecSheriff tools if the copy of them is missing or its version is too low. */
async function load(file) {
  const node = /^v(\d[\d.]*)/.exec(await run("node --version", 30).catch(() => ""))?.[1];
  if (!node || lower(node, NODE)) {
    const found = node ? `the version of the Node.js on the PATH is ${node}` : "there is no Node.js on the PATH";
    throw new Error(`the SpecSheriff tools need Node.js ${NODE} or later, and ${found}. Node.js can be downloaded from https://nodejs.org/en/download`);
  }
  if (!upToDate()) await run(`npx -y --fetch-retries=0 specsheriff@${TOOLS} install`, 120);
  return (await import(pathToFileURL(join(copy, "plugin", file)).href)).default;
}

/** Why an edit or a shell command is refused when the plugin could not be loaded. */
const refusal = (harness, error) =>
  `SpecSheriff refuses every edit and every shell command, because its plugin could not be loaded: ${error.message}\n` +
  `Tell the user why, and ask the user to start ${harness} again once the problem is fixed.`;
