import type { Load, Member, Settings, Slot } from "./types";

export const SLOTS: Slot[] = ["breakfast", "lunch", "dinner", "snack"];
export const SLOT_LABEL: Record<Slot, string> = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner", snack: "Snack" };
export const SLOT_EMOJI: Record<Slot, string> = { breakfast: "🥣", lunch: "🥪", dinner: "🍲", snack: "🍎" };

const pad = (n: number) => String(n).padStart(2, "0");
export const fmtDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseDate = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
export const today = () => fmtDate(new Date());
export const addDays = (s: string, n: number) => {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return fmtDate(d);
};
export const weekStart = (s: string) => {
  const d = parseDate(s);
  const dow = (d.getDay() + 6) % 7; // Monday = 0
  d.setDate(d.getDate() - dow);
  return fmtDate(d);
};
export const weekDays = (start: string) => Array.from({ length: 7 }, (_, i) => addDays(start, i));
export const dayName = (s: string, style: "short" | "long" = "short") =>
  parseDate(s).toLocaleDateString(undefined, { weekday: style });
export const dayLabel = (s: string) => parseDate(s).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
export const longDate = (s: string) => parseDate(s).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
export const fullDate = (s: string) => parseDate(s).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
/** Whole days from `a` to `b`. Negative when `b` is earlier. */
export const daysBetween = (a: string, b: string) => Math.round((parseDate(b).getTime() - parseDate(a).getTime()) / 86400000);
export const relDay = (s: string) => {
  const t = today();
  if (s === t) return "Today";
  if (s === addDays(t, 1)) return "Tomorrow";
  if (s === addDays(t, -1)) return "Yesterday";
  return dayLabel(s);
};

export const round = (n: number | null | undefined, d = 0) => (n == null ? 0 : Math.round(n * 10 ** d) / 10 ** d);

export function kgLabel(kg: number, settings: Settings) {
  if (settings.units === "imperial") return `${Math.round(kg * 2.20462)} lb`;
  return `${round(kg, 1)} kg`;
}
export function weightLabel(kg: number, settings: Settings) {
  if (settings.units === "imperial") return `${round(kg * 2.20462, 1)} lb`;
  return `${round(kg, 1)} kg`;
}
export const toKg = (v: number, settings: Settings) => (settings.units === "imperial" ? v / 2.20462 : v);
export const fromKg = (kg: number, settings: Settings) => (settings.units === "imperial" ? round(kg * 2.20462, 1) : round(kg, 1));

export function loadKg(load: Load, m: Member | undefined): number | null {
  if (!m || load === "bodyweight") return null;
  return load === "light" ? m.kbLight : load === "medium" ? m.kbMedium : m.kbHeavy;
}

export function formatQty(q: number | null): string {
  if (q == null || q <= 0) return "";
  const whole = Math.trunc(q);
  const frac = q - whole;
  const fracs: [number, string][] = [[0.125, "⅛"], [0.25, "¼"], [1 / 3, "⅓"], [0.5, "½"], [2 / 3, "⅔"], [0.75, "¾"]];
  if (frac < 0.06) return String(whole);
  if (frac > 0.94) return String(whole + 1);
  if (q < 20) for (const [v, s] of fracs) if (Math.abs(frac - v) < 0.04) return whole ? `${whole}${s}` : s;
  return String(Math.round(q * 10) / 10);
}

export const mmss = (sec: number) => {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${pad(s % 60)}`;
};

export const cls = (...xs: (string | false | null | undefined)[]) => xs.filter(Boolean).join(" ");

export const AVATARS = ["🦊", "🐻", "🐯", "🦁", "🐼", "🐨", "🐸", "🦄", "🐙", "🦖", "🐬", "🦅", "🐝", "🌟", "⚡", "🔥"];
export const COLORS = ["#f97316", "#8b5cf6", "#06b6d4", "#22c55e", "#ec4899", "#eab308", "#3b82f6", "#ef4444"];
export const KB_SIZES = [4, 6, 8, 10, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 48];

export function defaultTargets(kind: "adult" | "child") {
  return kind === "adult"
    ? { calories: 2200, protein: 130, carbs: 240, fat: 75 }
    : { calories: 1700, protein: 45, carbs: 230, fat: 60 };
}

export function newId() {
  return crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2);
}

/** Simple Web Audio beeps for the workout timer. */
let audio: AudioContext | null = null;
export function beep(freq = 880, ms = 150, vol = 0.2) {
  try {
    audio ??= new AudioContext();
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.frequency.value = freq;
    o.type = "sine";
    g.gain.value = vol;
    o.connect(g).connect(audio.destination);
    o.start();
    g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + ms / 1000);
    o.stop(audio.currentTime + ms / 1000 + 0.05);
  } catch {
    /* audio unavailable */
  }
}
