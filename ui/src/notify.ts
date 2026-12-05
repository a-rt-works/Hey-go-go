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
