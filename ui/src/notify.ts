// System notifications from the user interface (the scheduled ones come from Rust).
import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";

const inApp = () => "__TAURI_INTERNALS__" in window;

export async function ensurePermission(): Promise<boolean> {
  if (!inApp()) return false;
  try {
    if (await isPermissionGranted()) return true;
    return (await requestPermission()) === "granted";
  } catch {
    return false;
  }
}

export async function notify(title: string, body: string): Promise<boolean> {
  if (!(await ensurePermission())) return false;
  sendNotification({ title, body });
  return true;
}

export const notificationsAvailable = inApp;

// ---------------- phone reminders ----------------
// On iOS and Android the system shows scheduled reminders even when the app is closed.
// Each time the app opens or the plan changes, the next 7 days are scheduled again.
import { Schedule, cancelAll } from "@tauri-apps/plugin-notification";
import { call } from "./api";

export const isMobileApp = () => inApp() && /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);

interface Reminder { id: string; at: string; title: string; body: string }

const fmtLocal = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};

/** A stable 31-bit number for a reminder id string. */
const numId = (s: string) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return Math.abs(h) % 2147483647;
};

let timer: ReturnType<typeof setTimeout> | null = null;

/** Replace the phone's scheduled reminders with the next 7 days from the plan. */
export function rescheduleSoon() {
  if (!isMobileApp()) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(reschedule, 1500);
}

async function reschedule() {
  try {
    if (!(await ensurePermission())) return;
    const now = new Date();
    const to = new Date(now.getTime() + 7 * 86400000);
    const list = await call<Reminder[]>("reminders.upcoming", { from: fmtLocal(now), to: fmtLocal(to) });
    await cancelAll();
    for (const r of list.slice(0, 60)) {
      // "YYYY-MM-DDTHH:MM:SS" with no zone is read as local time.
      sendNotification({ id: numId(r.id), title: r.title, body: r.body, schedule: Schedule.at(new Date(r.at)) });
    }
  } catch (e) {
    console.warn("Could not schedule reminders", e);
  }
}
