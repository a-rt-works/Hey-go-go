// One function for every backend call. It picks the transport:
//  1. A household server URL in "direct" mode (Settings → Sync) → HTTP to that server.
//  2. Inside the Tauri app → the Rust core in-process.
//  3. A plain browser → same-origin /api (hgg-server or the Vite dev proxy).
// In "sync" mode the app keeps its own data (2 or 3) and exchanges changes with the server.

type TauriInvoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
let tauriInvoke: TauriInvoke | null | undefined;

export const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export function serverUrl(): string {
  return localStorage.getItem("hgg.serverUrl")?.trim().replace(/\/+$/, "") ?? "";
}

/** "direct": every call goes to the server. "sync": this device keeps a copy and exchanges changes. */
export type ServerMode = "direct" | "sync";
export const serverMode = (): ServerMode => (localStorage.getItem("hgg.serverMode") === "sync" ? "sync" : "direct");

export function setServerUrl(url: string, mode: ServerMode = "direct") {
  if (url.trim()) {
    localStorage.setItem("hgg.serverUrl", url.trim());
    localStorage.setItem("hgg.serverMode", mode);
  } else {
    localStorage.removeItem("hgg.serverUrl");
    localStorage.removeItem("hgg.serverMode");
  }
}

// The password of a household server. Each server address keeps its own.
const passwordKey = (base: string) => `hgg.password.${base || location.origin}`;
export const serverPassword = (base = serverUrl()) => localStorage.getItem(passwordKey(base)) ?? "";
export function setServerPassword(password: string, base = serverUrl()) {
  if (password) localStorage.setItem(passwordKey(base), password);
  else localStorage.removeItem(passwordKey(base));
}

export function transportLabel(): string {
  if (serverUrl()) return serverMode() === "sync" ? `This device, in sync with ${serverUrl()}` : `Household server · ${serverUrl()}`;
  return isTauri() ? "This device" : "Web (local server)";
}

/** The server refused the call because the password is missing or wrong. */
export class PasswordNeeded extends Error {}

export async function viaHttp<T>(base: string, cmd: string, args: unknown): Promise<T> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  const password = serverPassword(base);
  if (password) headers.authorization = `Bearer ${password}`;
  const res = await fetch(`${base}/api/${cmd}`, { method: "POST", headers, body: JSON.stringify(args ?? {}) });
  const body = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (res.status === 401) throw new PasswordNeeded(body?.error ?? "This household server needs its password.");
  if (!res.ok) throw new Error(body?.error ?? `HTTP ${res.status}`);
  return body as T;
}

// Commands that change the plan, schedule, logs or settings, so phone reminders need rescheduling.
const CHANGES_REMINDERS = /^(plan|schedule|food|logs|settings|members|household|data|maintenance|appliances|chores|points|papers|bills|events|todos|vehicles|petEvents|pantry)\.(save|delete|generate|copyWeek|logPlanned|logRecipe|setup|import|complete|undo|pay|unpay|clearDone)$/;
// Commands that only read. Every other command changes data, so a sync follows it.
const READS = /\.(list|get|board|upcoming|summary|export|bootstrap|history|photo|checkPin|checkRecalls|readReceipt|checkClaudeCode|parseIngredients|changes|ics|matched|lookupBarcode|suggest|tap)$/;

export async function call<T = unknown>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  const result = await callInner<T>(cmd, args);
  if (CHANGES_REMINDERS.test(cmd)) import("./notify").then((m) => m.rescheduleSoon());
  if (!READS.test(cmd) && !cmd.startsWith("sync.") && serverUrl() && serverMode() === "sync") import("./sync").then((m) => m.syncSoon());
  return result;
}

/** A call to this device's own data, whatever the server setting. */
export async function callLocal<T>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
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

// The parent PIN, once an adult has entered it. It lasts until the app closes.
export const sessionPin = () => sessionStorage.getItem("hgg.pin") ?? "";
export const setSessionPin = (pin: string) => (pin ? sessionStorage.setItem("hgg.pin", pin) : sessionStorage.removeItem("hgg.pin"));

async function callInner<T>(cmd: string, args: Record<string, unknown>): Promise<T> {
  // Adult-only commands check the PIN in the core. Other commands ignore it.
  const pin = sessionPin();
  if (pin && /^(chores|rewards|points|settings|jobs|reading)\./.test(cmd)) args = { pin, ...args };
  const base = serverUrl();
  if (base && serverMode() === "direct") return viaHttp<T>(base, cmd, args);
  return callLocal<T>(cmd, args);
}

/** Whether a server answers at this address, and whether it asks for a password. */
export async function testServer(url: string): Promise<{ ok: boolean; needsPassword: boolean; syncOnly?: boolean }> {
  try {
    const res = await fetch(`${url.replace(/\/+$/, "")}/health`);
    const text = res.ok ? await res.text() : "";
    return { ok: res.ok, needsPassword: text.includes("password"), syncOnly: text.includes("sync-only") };
  } catch {
    return { ok: false, needsPassword: false };
  }
}
