// A proxy that makes the stand-in for the model answer the requests sent to the real address of OpenAI's API. The
// commit reviewer runs Codex CLI with a Codex home of its own, which holds none of the settings of the test's profile.
// The reviewer's Codex therefore sends its requests to OpenAI's API. It reaches the API through a proxy, as it would on
// a company's network. The variable `HTTPS_PROXY` holds the proxy's address. The variable `CODEX_CA_CERTIFICATE` holds
// the path of a certificate authority's certificate, and makes Codex trust that certificate authority. For
// api.openai.com, the proxy presents a certificate that this certificate authority signed, and the proxy passes each
// request to the stand-in for the model. The proxy refuses to connect to any other host, so that no request leaves the
// machine.
import { createServer, request } from "node:http";
import { createServer as createTlsServer } from "node:https";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const HOST = "api.openai.com";

/**
 * Writes, in `dir`, the certificate of a certificate authority and a certificate for api.openai.com that this certificate
 * authority signed. Returns the path of the certificate authority's certificate. Also returns the contents of the
 * certificate for api.openai.com and of that certificate's private key.
 */
function certificates(dir) {
  mkdirSync(dir, { recursive: true });
  const file = (name) => join(dir, name);
  const openssl = (...args) => execFileSync("openssl", args, { cwd: dir, stdio: "pipe" });
  openssl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "ca.key", "-out", "ca.pem", "-days", "2", "-subj", "/CN=Plugin tests authority");
  openssl("req", "-newkey", "rsa:2048", "-nodes", "-keyout", "server.key", "-out", "server.csr", "-subj", `/CN=${HOST}`);
  writeFileSync(file("server.ext"), `subjectAltName=DNS:${HOST}\nbasicConstraints=CA:FALSE\nkeyUsage=digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n`);
  openssl("x509", "-req", "-in", "server.csr", "-CA", "ca.pem", "-CAkey", "ca.key", "-CAcreateserial", "-out", "server.pem", "-days", "2", "-extfile", "server.ext");
  return { authority: file("ca.pem"), key: readFileSync(file("server.key")), cert: readFileSync(file("server.pem")) };
}

/**
 * Starts the proxy in front of the stand-in for the model at `modelUrl`, and writes the certificates that the proxy uses
 * into `dir`. Returns:
 * - `env`, the environment variables that point Codex CLI at the proxy;
 * - `asked`, the hosts to which clients asked the proxy to connect;
 * - `close`, a function that stops the proxy.
 */
export function startOpenAi(modelUrl, dir) {
  const { authority, key, cert } = certificates(dir);
  const model = new URL(modelUrl);
  const asked = [];
  // Each request to api.openai.com goes to the stand-in for the model unchanged. Codex first tries to reach OpenAI's API
  // over a WebSocket. The proxy rejects the WebSocket connection, and Codex then sends its requests over HTTPS.
  const tls = createTlsServer({ key, cert }, (req, res) => {
    const forward = request({ host: model.hostname, port: model.port, method: req.method, path: req.url, headers: { ...req.headers, host: model.host } }, (answer) => {
      res.writeHead(answer.statusCode ?? 502, answer.headers);
      answer.pipe(res);
    });
    forward.on("error", () => res.destroy());
    req.pipe(forward);
  });
  tls.on("upgrade", (_req, socket) => socket.end("HTTP/1.1 404 Not Found\r\ncontent-length: 0\r\n\r\n"));
  const proxy = createServer((_req, res) => res.writeHead(405).end());
  proxy.on("connect", (req, socket) => {
    asked.push(req.url);
    if (req.url !== `${HOST}:443`) return socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
    socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
    tls.emit("connection", socket);
  });
  return new Promise((resolve) => {
    proxy.listen(0, "127.0.0.1", () => {
      const { port } = proxy.address();
      resolve({
        env: { HTTPS_PROXY: `http://127.0.0.1:${port}`, CODEX_CA_CERTIFICATE: authority, NO_PROXY: "127.0.0.1,localhost" },
        asked,
        close: () => new Promise((done) => { proxy.closeAllConnections(); tls.close(); proxy.close(() => done()); }),
      });
    });
  });
}
