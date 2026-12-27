// One function for every backend call. It picks the transport:
//  1. A household server URL (Settings → Sync) → HTTP to that server.
//  2. Inside the Tauri app → the Rust core in-process.
//  3. A plain browser → same-origin /api (hgg-server or the Vite dev proxy).

type TauriInvoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
let tauriInvoke: TauriInvoke | null | undefined;

const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export function serverUrl(): string {
  return localStorage.getItem("hgg.serverUrl")?.trim().replace(/\/+$/, "") ?? "";
}

export function setServerUrl(url: string) {
  if (url.trim()) localStorage.setItem("hgg.serverUrl", url.trim());
  else localStorage.removeItem("hgg.serverUrl");
}

export function transportLabel(): string {
  if (serverUrl()) return `Household server · ${serverUrl()}`;
  return isTauri() ? "This device" : "Web (local server)";
}

async function viaHttp<T>(base: string, cmd: string, args: unknown): Promise<T> {
  const res = await fetch(`${base}/api/${cmd}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(args ?? {}),
  });
  const body = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(body?.error ?? `HTTP ${res.status}`);
  return body as T;
}

// Commands that change the plan, schedule, logs or settings, so phone reminders need rescheduling.
const CHANGES_REMINDERS = /^(plan|schedule|food|logs|settings|members|household|data|maintenance|appliances|chores|points)\.(save|delete|generate|copyWeek|logPlanned|logRecipe|setup|import|complete|undo)$/;

export async function call<T = unknown>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  const result = await callInner<T>(cmd, args);
  if (CHANGES_REMINDERS.test(cmd)) import("./notify").then((m) => m.rescheduleSoon());
  return result;
}

async function callInner<T>(cmd: string, args: Record<string, unknown>): Promise<T> {
  const base = serverUrl();
  if (base) return viaHttp<T>(base, cmd, args);
  if (isTauri()) {
    if (tauriInvoke === undefined) {
      tauriInvoke = (await import("@tauri-apps/api/core")).invoke as TauriInvoke;
    }
    try {
      return (await tauriInvoke!("api", { cmd, args })) as T;
    } catch (e) {
      throw new Error(typeof e === "string" ? e : (e as Error)?.message ?? String(e));
    }
  }
  return viaHttp<T>("", cmd, args);
}

export async function testServer(url: string): Promise<boolean> {
  try {
    const res = await fetch(`${url.replace(/\/+$/, "")}/health`);
    return res.ok;
  } catch {
    return false;
  }
}
