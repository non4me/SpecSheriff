// A stand-in for GitHub that serves bare repositories from one folder over git's smart HTTP protocol, using
// `git http-backend`. Claude Code does not accept a marketplace whose address is a `file://` URL. It also makes shallow clones, which
// only the smart protocol serves.
import { createServer } from "node:http";
import { spawn } from "node:child_process";

/** Serves each bare repository `<name>.git` in `folder` at `<url>/<name>.git`, `<url>` being the address of this server. */
export function startForge(folder) {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const env = {
      ...process.env,
      GIT_PROJECT_ROOT: folder,
      GIT_HTTP_EXPORT_ALL: "1",
      PATH_INFO: decodeURIComponent(url.pathname),
      QUERY_STRING: url.search.slice(1),
      REQUEST_METHOD: req.method ?? "GET",
      CONTENT_TYPE: req.headers["content-type"] ?? "",
      REMOTE_ADDR: "127.0.0.1",
      // git http-backend accepts a push only from an authenticated user, whose name the web server passes in REMOTE_USER.
      REMOTE_USER: "plugin-tests",
    };
    // Every header reaches the backend as CGI requires, among them Content-Encoding, which says that git sent the body compressed.
    for (const [name, value] of Object.entries(req.headers)) env[`HTTP_${name.toUpperCase().replaceAll("-", "_")}`] = String(value);
    if (req.headers["content-length"]) env.CONTENT_LENGTH = req.headers["content-length"];
    const cgi = spawn("git", ["http-backend"], { env, windowsHide: true });
    req.pipe(cgi.stdin);
    let head = Buffer.alloc(0);
    let started = false;
    cgi.stdout.on("data", (chunk) => {
      if (started) return void res.write(chunk);
      head = Buffer.concat([head, chunk]);
      const crlf = head.indexOf("\r\n\r\n");
      const lf = head.indexOf("\n\n");
      const end = crlf >= 0 && (lf < 0 || crlf < lf) ? crlf : lf;
      if (end < 0) return;
      const headers = {};
      let status = 200;
      for (const line of head.subarray(0, end).toString("latin1").split(/\r?\n/)) {
        const at = line.indexOf(":");
        if (at < 0) continue;
        const name = line.slice(0, at).trim();
        const value = line.slice(at + 1).trim();
        if (name.toLowerCase() === "status") status = Number.parseInt(value, 10);
        else headers[name] = value;
      }
      res.writeHead(status, headers);
      res.write(head.subarray(end + (end === crlf ? 4 : 2)));
      started = true;
    });
    cgi.stdout.on("end", () => res.end());
    cgi.on("error", (failure) => {
      if (!res.headersSent) res.writeHead(500, { "content-type": "text/plain" });
      res.end(String(failure));
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({
        url: `http://127.0.0.1:${port}`,
        close: () => new Promise((done) => { server.closeAllConnections(); server.close(() => done()); }),
      });
    });
  });
}
