// Hosted sync for Our Homes: a Cloudflare Worker with a D1 database.
//
// A family runs this in its own free Cloudflare account, so no computer at home has to stay on.
// The worker stores the newest copy of every row and hands out changes in order. It answers the
// same two calls as the household server: sync.changes and sync.apply. It cannot show the app
// itself, so each device keeps its own copy of the data and syncs.
//
// Set a password before use:  npx wrangler secret put PASSWORD

/** D1 refuses a text value above 2 MB. Larger rows, such as big scanned files, stay on the devices. */
const MAX_ROW_BYTES = 1_900_000;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS sync_rows (tbl TEXT NOT NULL, id TEXT NOT NULL, op TEXT NOT NULL, at TEXT NOT NULL, updated_at TEXT NOT NULL, row TEXT, seq INTEGER NOT NULL, PRIMARY KEY (tbl, id))`,
  `CREATE INDEX IF NOT EXISTS sync_rows_seq ON sync_rows(seq)`,
  `CREATE TABLE IF NOT EXISTS sync_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
];

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type", "access-control-allow-methods": "GET, POST, OPTIONS" },
  });

/** Compare two texts in the same time whatever they hold. */
function same(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

let ready = false;
async function setup(db) {
  if (ready) return;
  for (const sql of SCHEMA) await db.prepare(sql).run();
  ready = true;
}

async function meta(db, key, make) {
  const found = await db.prepare("SELECT value FROM sync_meta WHERE key = ?1").bind(key).first();
  if (found) return found.value;
  const value = make();
  await db.prepare("INSERT OR IGNORE INTO sync_meta(key, value) VALUES(?1, ?2)").bind(key, value).run();
  return (await db.prepare("SELECT value FROM sync_meta WHERE key = ?1").bind(key).first()).value;
}

async function changes(db, after, limit) {
  const { results } = await db.prepare("SELECT tbl, id, op, at, row, seq FROM sync_rows WHERE seq > ?1 ORDER BY seq LIMIT ?2").bind(after, limit).all();
  const last = (await db.prepare("SELECT COALESCE(MAX(seq), 0) AS n FROM sync_rows").first()).n;
  const seq = results.length ? results[results.length - 1].seq : after;
  return {
    databaseId: await meta(db, "database_id", () => crypto.randomUUID()),
    seq,
    more: seq < last,
    changes: results.map((r) => (r.op === "D" ? { tbl: r.tbl, id: r.id, op: "D", at: r.at } : { tbl: r.tbl, id: r.id, op: "U", at: r.at, row: JSON.parse(r.row) })),
  };
}

/** Merge changes from a device. The newer change wins, and a delete is remembered. */
async function apply(db, list) {
  let seq = (await db.prepare("SELECT COALESCE(MAX(seq), 0) AS n FROM sync_rows").first()).n;
  let changed = 0;
  let skipped = 0;
  const writes = [];
  const put = db.prepare(
    "INSERT INTO sync_rows(tbl, id, op, at, updated_at, row, seq) VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7) ON CONFLICT(tbl, id) DO UPDATE SET op = excluded.op, at = excluded.at, updated_at = excluded.updated_at, row = excluded.row, seq = excluded.seq",
  );
  for (const ch of list) {
    if (typeof ch?.tbl !== "string" || typeof ch?.id !== "string" || typeof ch?.at !== "string" || !/^[a-z_]{1,40}$/.test(ch.tbl)) throw new Error("A change is missing its table, id or time");
    const mine = await db.prepare("SELECT op, at, updated_at FROM sync_rows WHERE tbl = ?1 AND id = ?2").bind(ch.tbl, ch.id).first();
    if (ch.op === "D") {
      // The row changed after the other side deleted it, so the row stays.
      if (mine && mine.op === "U" && mine.updated_at > ch.at) continue;
      if (mine && mine.op === "D") continue;
      writes.push(put.bind(ch.tbl, ch.id, "D", ch.at, ch.at, null, ++seq));
      if (mine) changed++;
      continue;
    }
    if (!ch.row || typeof ch.row !== "object") continue;
    const theirs = typeof ch.row.updated_at === "string" ? ch.row.updated_at : ch.at;
    if (mine && mine.op === "U" && mine.updated_at >= theirs) continue;
    if (mine && mine.op === "D" && mine.at >= theirs) continue;
    const text = JSON.stringify(ch.row);
    if (text.length > MAX_ROW_BYTES) {
      skipped++;
      continue;
    }
    writes.push(put.bind(ch.tbl, ch.id, "U", ch.at, theirs, text, ++seq));
    changed++;
  }
  // One batch is one transaction, so a failure leaves nothing half done.
  if (writes.length) await db.batch(writes);
  return { changed, skipped, databaseId: await meta(db, "database_id", () => crypto.randomUUID()) };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return json({});
    // "sync-only" tells the app that this server cannot be used directly.
    if (url.pathname === "/health") return new Response("ok password sync-only", { headers: { "access-control-allow-origin": "*" } });
    if (!env.PASSWORD) return json({ error: "Set a password first: npx wrangler secret put PASSWORD" }, 500);
    const sent = (request.headers.get("authorization") ?? "").replace(/^Bearer /, "");
    if (!same(sent, env.PASSWORD)) return json({ error: "This household server needs its password." }, 401);
    if (request.method !== "POST") return json({ error: "Not found" }, 404);
    try {
      await setup(env.DB);
      const args = await request.json().catch(() => ({}));
      if (url.pathname === "/api/sync.changes") return json(await changes(env.DB, Number(args.after) || 0, Math.max(0, Math.min(Number(args.limit ?? 200), 500))));
      if (url.pathname === "/api/sync.apply") return json(await apply(env.DB, Array.isArray(args.changes) ? args.changes : []));
      return json({ error: "This cloud server only syncs. Choose “Keep a copy on this device and sync” in Settings." }, 400);
    } catch (e) {
      return json({ error: String(e?.message ?? e) }, 400);
    }
  },
};
