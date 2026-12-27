// Sync mode: this device keeps its own data and exchanges changes with the household server.
// The core on each side logs its changes in order. This file moves the changes both ways
// and remembers, for each server, the last position it sent and the last position it received.
import { callLocal, serverMode, serverUrl, viaHttp } from "./api";

interface Change { tbl: string; id: string; op: "U" | "D"; at: string; row?: Record<string, unknown> }
interface Page { databaseId: string; seq: number; more: boolean; changes: Change[] }
interface Cursor { server: string; local: string; sent: number; received: number }

export interface SyncStatus { state: "off" | "idle" | "running" | "error"; at?: string; error?: string; sent?: number; received?: number }
let status: SyncStatus = { state: "off" };
const listeners = new Set<(s: SyncStatus) => void>();
export const syncStatus = () => status;
export function onSyncStatus(fn: (s: SyncStatus) => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
const set = (s: SyncStatus) => { status = s; listeners.forEach((fn) => fn(s)); };

const key = (base: string) => `hgg.sync.${base}`;
const readCursor = (base: string): Cursor | null => {
  try { return JSON.parse(localStorage.getItem(key(base)) ?? "null"); } catch { return null; }
};
/** Forget the positions, so the next sync compares everything again. */
export const resetSync = (base = serverUrl()) => localStorage.removeItem(key(base));

const PAGE = 200;

/** Copy changes one way, page by page. Returns the new position and how many rows changed. */
async function copy(read: (after: number) => Promise<Page>, write: (changes: Change[]) => Promise<{ changed: number }>, after: number) {
  let changed = 0;
  for (let i = 0; i < 500; i++) {
    const page = await read(after);
    if (page.changes.length) changed += (await write(page.changes)).changed;
    after = page.seq;
    if (!page.more) break;
  }
  return { after, changed };
}

let running: Promise<SyncStatus> | null = null;

/** Send this device's changes to the server, then fetch the server's changes. */
export function syncNow(): Promise<SyncStatus> {
  const base = serverUrl();
  if (!base || serverMode() !== "sync") {
    set({ state: "off" });
    return Promise.resolve(status);
  }
  running ??= (async () => {
    set({ ...status, state: "running" });
    try {
      const remote = (cmd: string, args: Record<string, unknown>) => viaHttp<never>(base, cmd, args);
      const [here, there] = await Promise.all([
        callLocal<Page>("sync.changes", { after: 0, limit: 0 }),
        remote("sync.changes", { after: 0, limit: 0 }) as Promise<Page>,
      ]);
      let cur = readCursor(base);
      // A different database on either side means the positions no longer apply.
      if (!cur || cur.server !== there.databaseId || cur.local !== here.databaseId) cur = { server: there.databaseId, local: here.databaseId, sent: 0, received: 0 };

      const up = await copy((after) => callLocal<Page>("sync.changes", { after, limit: PAGE }), (changes) => remote("sync.apply", { changes }), cur.sent);
      cur.sent = up.after;
      localStorage.setItem(key(base), JSON.stringify(cur));
      const down = await copy((after) => remote("sync.changes", { after, limit: PAGE }) as Promise<Page>, (changes) => callLocal("sync.apply", { changes }), cur.received);
      cur.received = down.after;
      localStorage.setItem(key(base), JSON.stringify(cur));

      set({ state: "idle", at: new Date().toISOString(), sent: up.changed, received: down.changed });
      // Screens read their data again when something arrived.
      if (down.changed > 0) window.dispatchEvent(new Event("hgg:synced"));
    } catch (e) {
      set({ state: "error", error: (e as Error).message, at: new Date().toISOString() });
    }
    running = null;
    return status;
  })();
  return running;
}

let timer: ReturnType<typeof setTimeout> | null = null;
/** Sync a moment after a change, so several changes travel together. */
export function syncSoon(ms = 2500) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(syncNow, ms);
}

/** Sync when the app opens, when it comes back to the front, and every few minutes. */
export function startSync() {
  if (!serverUrl() || serverMode() !== "sync") return;
  syncNow();
  setInterval(syncNow, 3 * 60 * 1000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) syncSoon(300); });
}
