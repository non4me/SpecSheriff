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
