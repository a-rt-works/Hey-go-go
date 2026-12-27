// Run the cloud worker on your own computer, for a test. It needs Node 22.13 or newer.
//   PASSWORD="your words" node cloud/local.mjs [port] [database file]
// A small adapter gives the worker the parts of Cloudflare D1 that it uses, on top of Node's own SQLite.
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import worker from "./worker.js";

const port = Number(process.argv[2] ?? 8790);
const sqlite = new DatabaseSync(process.argv[3] ?? ":memory:");

const statement = (sql, values = []) => ({
  bind: (...v) => statement(sql, v.map((x) => (x === undefined ? null : x))),
  first: async () => sqlite.prepare(sql).get(...values) ?? null,
  all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
  run: async () => sqlite.prepare(sql).run(...values),
  _run: () => sqlite.prepare(sql).run(...values),
});
const DB = {
  prepare: (sql) => statement(sql),
  batch: async (list) => {
    sqlite.exec("BEGIN");
    try {
      for (const s of list) s._run();
      sqlite.exec("COMMIT");
    } catch (e) {
      sqlite.exec("ROLLBACK");
      throw e;
    }
  },
};

createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const request = new Request(`http://localhost:${port}${req.url}`, { method: req.method, headers: req.headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks) });
  const response = await worker.fetch(request, { DB, PASSWORD: process.env.PASSWORD });
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}).listen(port, () => console.log(`Cloud sync worker on http://localhost:${port}`));
