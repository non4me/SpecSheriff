import http from "node:http";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, rmSync, watch, writeFileSync, type FSWatcher } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CARRIED } from "./spec-files.ts";
import { viewModel } from "./view.ts";
import { compareReleases, DEFAULT_PORT, LAST_PORT, processTable, readServer, records, release, running, serverPath, spawnServing, type ServerFile } from "./viewer-life.ts";


const HERE = dirname(fileURLToPath(import.meta.url));
export const PAGE = join(HERE, "..", "assets", "viewer", "index.html");

/**
 * The identifier of the build of the SpecSheriff tools that this code belongs to: a hash of every module in this module's folder, this
 * one included, and of the web page. A plugin update, or a new build in this repository, produces a different value.
 */
export function buildId(): string {
  const hash = createHash("sha256");
  const modules = readdirSync(HERE).filter((name) => /\.(js|ts)$/.test(name)).sort();
  for (const name of modules) hash.update(name).update(readFileSync(join(HERE, name)));
  if (existsSync(PAGE)) hash.update(readFileSync(PAGE));
  return hash.digest("hex").slice(0, 16);
}

export interface Viewer {
  url: string;
  port: number;
  close(): Promise<void>;
  /** Settles once the server has stopped, whether `close` or a request to `/stop` stopped it. */
  closed: Promise<void>;
}

/** Listens on the port, and returns false where another program is using it. */
function listen(server: http.Server, port: number): Promise<boolean> {
  return new Promise((done, fail) => {
    const onError = (error: NodeJS.ErrnoException) => {
      server.off("listening", onListening);
      if (error.code === "EADDRINUSE" || error.code === "EACCES") done(false);
      else fail(error);
    };
    const onListening = () => {
      server.off("error", onError);
      done(true);
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port, "127.0.0.1");
  });
}

/**
 * Serves the web page of the viewer at 127.0.0.1 (s-282zba8mtxvxnm5). It answers:
 * - `/` with the page, and `/model.json` with the model that the page is drawn from;
 * - `/events` with the events that tell each open page to redraw;
 * - `/health` with the project's root and the identifier of the build of the SpecSheriff tools.
 * It reads the specification again after each change to a file that it reads. Where it cannot, it keeps the model that it last
 * built successfully and sends the error to the open pages. It takes the port given in `port`, or else the first free port from `first` to `last`.
 *
 * Given the folder of the records, it names itself in the file `server` there and runs only as long as a recorded process runs
 * (s-wyy7j3cmte47wag). It checks the records every `interval` milliseconds, 30 seconds unless the tests set another interval.
 */
export async function serve(rootGiven: string, opts: { port?: number; first?: number; last?: number; records?: string; interval?: number } = {}): Promise<Viewer> {
  const root = resolve(rootGiven);
  const build = buildId();
  // The first reading of the specification throws where the project has chosen neither the Views nor the Domains extension.
  let model = viewModel(root);
  let modelJson = JSON.stringify(model);
  let modelBody = JSON.stringify({ ...model, built: null });
  let error: string | null = null;
  const clients = new Set<http.ServerResponse>();
  const send = (event: string, data: unknown) => {
    const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of clients) res.write(frame);
  };

  const rebuild = () => {
    try {
      const next = viewModel(root);
      const body = JSON.stringify({ ...next, built: null });
      const hadError = error !== null;
      error = null;
      if (body === modelBody && !hadError) return;
      model = next;
      modelBody = body;
      modelJson = JSON.stringify(next);
    } catch (failure) {
      const message = String((failure as Error)?.message ?? failure);
      if (message === error) return;
      error = message;
    }
    send("model", { built: model.built, error });
  };

  let timer: NodeJS.Timeout | undefined;
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(rebuild, 300);
  };
  const watchers: FSWatcher[] = [watch(join(root, "specs"), { recursive: true }, schedule), watch(root, (_event, name) => name === "sheriff.config.json" && schedule())];
  if (existsSync(CARRIED) && resolve(CARRIED) !== join(root, "specs")) watchers.push(watch(CARRIED, { recursive: true }, schedule));
  if (existsSync(dirname(PAGE))) watchers.push(watch(dirname(PAGE), (_event, name) => name === "index.html" && send("page", {})));

  let stop: () => Promise<void> = async () => {};
  const server = http.createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
    const reply = (status: number, type: string, body: string | Buffer) => {
      res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
      res.end(body);
    };
    // Only a request addressed to this machine is answered, so that a web page on another site whose domain name was set up to
    // resolve to 127.0.0.1 cannot read the specification.
    const own = [`127.0.0.1:${port}`, `localhost:${port}`];
    if (!own.includes(req.headers.host ?? "")) {
      return reply(403, "text/plain", "forbidden");
    }
    try {
      if (path === "/health") return reply(200, "application/json", JSON.stringify({ root, build }));
      if (path === "/model.json") return reply(200, "application/json", modelJson);
      if (path === "/status") return reply(200, "application/json", JSON.stringify({ built: model.built, error }));
      if (path === "/") return reply(200, "text/html; charset=utf-8", readFileSync(PAGE));
      if (path === "/events") {
        res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive" });
        res.write("retry: 2000\n\n");
        clients.add(res);
        req.on("close", () => clients.delete(res));
        return undefined;
      }
      return reply(404, "text/plain", "not found");
    } catch (failure) {
      if (!res.headersSent) reply(500, "text/plain", String((failure as Error)?.message ?? failure));
      return undefined;
    }
  });

  let port = 0;
  const first = opts.port ?? opts.first ?? DEFAULT_PORT;
  const last = opts.port ?? opts.last ?? LAST_PORT;
  for (let p = first; p <= last && !port; p++) if (await listen(server, p)) port = p;
  if (!port) {
    clearTimeout(timer);
    for (const w of watchers) w.close();
    throw new Error(opts.port !== undefined ? `port ${opts.port} is already in use` : `no port from ${first} to ${last} is free`);
  }

  const ping = setInterval(() => { for (const res of clients) res.write(": ping\n\n"); }, 25000);
  ping.unref();
  let finish: () => void = () => {};
  const closed = new Promise<void>((done) => { finish = done; });
  let stopping: Promise<void> | null = null;
  let check: NodeJS.Timeout | undefined;
  stop = () => {
    stopping ??= new Promise<void>((done) => {
      clearTimeout(timer);
      clearInterval(ping);
      clearInterval(check);
      for (const w of watchers) w.close();
      for (const res of clients) res.end();
      clients.clear();
      server.close(() => {
        finish();
        done();
      });
      server.closeAllConnections();
    });
    return stopping;
  };

  const dir = opts.records;
  if (dir !== undefined) {
    const table = processTable();
    const self: ServerFile = { port, pid: process.pid, started: table.get(process.pid)?.started ?? "" };
    writeFileSync(serverPath(dir), JSON.stringify(self) + "\n");
    let busy = false;
    check = setInterval(() => {
      if (busy) return;
      busy = true;
      void lifetime(dir, self).catch(() => {}).finally(() => (busy = false));
    }, opts.interval ?? 30000);
  }

  /** One check of the records: the files of processes that no longer run are removed, and the process stops or hands over. */
  async function lifetime(dir: string, self: ServerFile): Promise<void> {
    const table = processTable();
    // A process table that could not be read says nothing about the recorded processes, so this check is left to the next one.
    if (!table.has(process.pid)) return;
    const alive = records(dir).filter((r) => {
      if (running(table, r.pid, r.started)) return true;
      rmSync(join(dir, String(r.pid)), { force: true });
      return false;
    });
    const own = release();
    const later = alive.filter((r) => compareReleases(r.release, own) > 0).sort((a, b) => compareReleases(b.release, a.release));
    // Only the latest of the later releases takes over. Where its dist/cli.js no longer exists, no hand-over takes place.
    const latest = later.find((r) => compareReleases(r.release, later[0]!.release) === 0 && existsSync(r.cli));
    if (alive.length && !latest) return;
    await stop();
    if (!latest) {
      const named = readServer(dir);
      if (named?.pid === self.pid) rmSync(serverPath(dir), { force: true });
      return;
    }
    const pid = spawnServing(root, latest.cli, self.port);
    const next = processTable();
    writeFileSync(serverPath(dir), JSON.stringify({ port: self.port, pid, started: next.get(pid)?.started ?? "" } satisfies ServerFile) + "\n");
  }

  return { url: `http://127.0.0.1:${port}/`, port, close: stop, closed };
}
