// Shared lists and helpers for the home screens: maintenance, appliances and chores.
import type { Appliance, Chore, ChoreBoard, DocKind, EveryUnit, Fuel, MaintenanceTask, PointEntry } from "../types";
import { daysBetween, fullDate, today } from "../util";

// ---------------- maintenance ----------------

export const TASK_CATEGORIES: Record<string, string> = {
  General: "🏠", Water: "🚰", "Heating & cooling": "🌡️", Safety: "🚨", Kitchen: "🍳", Laundry: "🧺", Outdoor: "🍂", Garden: "🌿", Car: "🚗",
};
export const taskEmoji = (category: string) => TASK_CATEGORIES[category] ?? "🏠";

export interface TaskTemplate { name: string; category: string; everyN: number; everyUnit: EveryUnit; notes?: string }
export const TASK_TEMPLATES: TaskTemplate[] = [
  { name: "Change the water filter", category: "Water", everyN: 6, everyUnit: "months" },
  { name: "Clean the gutters", category: "Outdoor", everyN: 6, everyUnit: "months" },
  { name: "Test smoke and CO alarms", category: "Safety", everyN: 1, everyUnit: "months" },
  { name: "Replace alarm batteries", category: "Safety", everyN: 1, everyUnit: "years" },
  { name: "Replace the heating and cooling air filter", category: "Heating & cooling", everyN: 3, everyUnit: "months" },
  { name: "Service the heating system", category: "Heating & cooling", everyN: 1, everyUnit: "years" },
  { name: "Flush the water heater", category: "Water", everyN: 1, everyUnit: "years" },
  { name: "Clean the dryer vent", category: "Laundry", everyN: 1, everyUnit: "years", notes: "Lint in the vent is a fire risk." },
  { name: "Run a hot cleaning cycle in the washing machine", category: "Laundry", everyN: 2, everyUnit: "months" },
  { name: "Clean the dishwasher filter", category: "Kitchen", everyN: 1, everyUnit: "months" },
  { name: "Clean the range hood filter", category: "Kitchen", everyN: 3, everyUnit: "months" },
  { name: "Vacuum the fridge coils", category: "Kitchen", everyN: 1, everyUnit: "years" },
  { name: "Descale the kettle and coffee machine", category: "Kitchen", everyN: 3, everyUnit: "months" },
  { name: "Check the fire extinguisher", category: "Safety", everyN: 1, everyUnit: "years" },
  { name: "Check the roof, windows and door seals", category: "Outdoor", everyN: 1, everyUnit: "years" },
  { name: "Sweep the chimney", category: "Heating & cooling", everyN: 1, everyUnit: "years" },
];

export function everyLabel(n: number, unit: EveryUnit): string {
  if (n <= 0) return "One time";
  const one = unit.slice(0, -1);
  if (n === 1) return unit === "days" ? "Every day" : `Every ${one}`;
  return `Every ${n} ${unit}`;
}

/** How a task's due date reads, and how urgent it is. */
export function dueInfo(t: MaintenanceTask): { label: string; color: string; group: "late" | "soon" | "later" | "done" } {
  if (!t.nextDue) return { label: t.lastDone ? `Done ${fullDate(t.lastDone)}` : "Done", color: "gray", group: "done" };
  const d = daysBetween(today(), t.nextDue);
  if (d < 0) return { label: d === -1 ? "1 day late" : `${-d} days late`, color: "red", group: "late" };
  if (d === 0) return { label: "Due today", color: "orange", group: "soon" };
  if (d === 1) return { label: "Due tomorrow", color: "orange", group: "soon" };
  if (d <= 30) return { label: `Due in ${d} days`, color: d <= 7 ? "orange" : "yellow", group: "soon" };
  return { label: fullDate(t.nextDue), color: "gray", group: "later" };
}

// ---------------- appliances ----------------

interface CategoryInfo {
  emoji: string;
  /** Typical working life in years. */
  life?: [number, number];
  /** What to choose when a gas or oil model is replaced. */
  electric?: string;
}
export const APPLIANCE_CATEGORIES: Record<string, CategoryInfo> = {
  "Water heater": { emoji: "🚿", life: [10, 15], electric: "a heat pump water heater" },
  "Furnace or boiler": { emoji: "🔥", life: [15, 20], electric: "a heat pump" },
  "Heat pump or air conditioner": { emoji: "❄️", life: [12, 17] },
  "Stove, oven or cooktop": { emoji: "🍳", life: [13, 15], electric: "an induction cooktop and an electric oven" },
  "Clothes dryer": { emoji: "🧺", life: [10, 13], electric: "a heat pump dryer" },
  "Washing machine": { emoji: "🫧", life: [10, 13] },
  Dishwasher: { emoji: "🍽️", life: [9, 12] },
  "Fridge or freezer": { emoji: "🧊", life: [10, 15] },
  Microwave: { emoji: "📟", life: [7, 10] },
  Fireplace: { emoji: "🪵", life: [15, 25], electric: "a heat pump, or an electric fireplace" },
  "Outdoor grill or heater": { emoji: "♨️", life: [5, 15], electric: "an electric grill or heater" },
  "Garden tools": { emoji: "🌿", life: [8, 10], electric: "battery tools" },
  "Small kitchen appliance": { emoji: "☕", life: [5, 10] },
  "TV, audio and computers": { emoji: "📺", life: [5, 10] },
  "Solar, battery or car charger": { emoji: "🔋", life: [10, 25] },
  Other: { emoji: "📦" },
};
export const applianceInfo = (category: string) => APPLIANCE_CATEGORIES[category] ?? APPLIANCE_CATEGORIES.Other;

export const FUELS: { value: Fuel; label: string }[] = [
  { value: "electric", label: "Electric" }, { value: "gas", label: "Gas" }, { value: "oil", label: "Oil" },
  { value: "wood", label: "Wood" }, { value: "none", label: "No power" },
];
export const burnsFuel = (a: Appliance) => a.fuel === "gas" || a.fuel === "oil";

export const DOC_KINDS: { value: DocKind; label: string; emoji: string }[] = [
  { value: "receipt", label: "Receipt", emoji: "🧾" }, { value: "warranty", label: "Warranty", emoji: "🛡️" },
  { value: "manual", label: "Manual", emoji: "📖" }, { value: "other", label: "Other", emoji: "📎" },
];
export const docKind = (k: string) => DOC_KINDS.find((d) => d.value === k) ?? DOC_KINDS[3];

export function warrantyInfo(a: Appliance): { label: string; color: string; active: boolean } | null {
  if (!a.warrantyUntil) return null;
  const d = daysBetween(today(), a.warrantyUntil);
  if (d < 0) return { label: `Warranty ended ${fullDate(a.warrantyUntil)}`, color: "gray", active: false };
  if (d <= 60) return { label: d === 0 ? "Warranty ends today" : `Warranty ends in ${d} day${d === 1 ? "" : "s"}`, color: "orange", active: true };
  return { label: `Warranty until ${fullDate(a.warrantyUntil)}`, color: "teal", active: true };
}

/** Age in years with one decimal, or null when the purchase date is unknown. */
export function ageYears(a: Appliance): number | null {
  if (!a.purchaseDate) return null;
  return Math.max(0, Math.round((daysBetween(a.purchaseDate, today()) / 365.25) * 10) / 10);
}

/** Advice on when to plan a replacement. Null when there is nothing useful to say. */
export function replacementNote(a: Appliance): { text: string; urgent: boolean } | null {
  const info = applianceInfo(a.category);
  const age = ageYears(a);
  const old = info.life && age != null ? age >= info.life[0] - 2 : false;
  const life = info.life ? `Most last ${info.life[0]} to ${info.life[1]} years.` : "";
  if (burnsFuel(a) && info.electric) {
    const lead = age == null ? `This one burns ${a.fuel}.` : `This one burns ${a.fuel} and is ${age} years old.`;
    return { text: `${lead} ${life} When you replace it, consider ${info.electric}. Choose before it fails, so you are not rushed.`, urgent: old };
  }
  if (old && age != null) return { text: `It is ${age} years old. ${life} Start to plan for a replacement.`, urgent: true };
  return null;
}

export const fileSize = (bytes: number) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/** The largest file the app stores. The core checks the same limit. */
export const MAX_FILE_BYTES = 12 * 1024 * 1024;

const readDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("The file could not be read"));
    r.readAsDataURL(blob);
  });

/** Make a large photo smaller, so the database and backups stay small. */
async function shrinkImage(file: File, maxSide = 2000): Promise<Blob> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 700 * 1024) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const out = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.85));
    return out && out.size < file.size ? out : file;
  } catch {
    return file;
  }
}

export interface PickedFile { name: string; mime: string; size: number; data: string }

/** Read a chosen file as base64, ready for "documents.save". */
export async function readFile(file: File): Promise<PickedFile> {
  const blob = await shrinkImage(file);
  if (blob.size > MAX_FILE_BYTES) throw new Error(`${file.name} is too large. The limit is ${MAX_FILE_BYTES / 1048576} MB.`);
  const url = await readDataUrl(blob);
  return { name: file.name, mime: blob.type || file.type, size: blob.size, data: url.slice(url.indexOf(",") + 1) };
}

export function base64ToBlob(data: string, mime: string): Blob {
  const bin = atob(data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime || "application/octet-stream" });
}

// ---------------- chores ----------------

export const CHORE_EMOJI = ["🛏️", "🧹", "🍽️", "🐶", "🐱", "🗑️", "📚", "🧺", "🪥", "🌱", "🧸", "🎒", "🚿", "🎹", "🛒", "⭐"];
export const REWARD_EMOJI = ["🎬", "🍦", "🎮", "📱", "🍕", "💰", "🎁", "🏊", "🛹", "🎨", "🌙", "🧁", "🎟️", "🏕️", "📖", "⭐"];

export const STARTER_CHORES: Pick<Chore, "name" | "emoji" | "points" | "frequency">[] = [
  { name: "Make your bed", emoji: "🛏️", points: 5, frequency: "daily" },
  { name: "Brush your teeth, morning and night", emoji: "🪥", points: 5, frequency: "daily" },
  { name: "Set or clear the table", emoji: "🍽️", points: 5, frequency: "daily" },
  { name: "Do your homework or reading", emoji: "📚", points: 10, frequency: "daily" },
  { name: "Tidy your room", emoji: "🧹", points: 20, frequency: "weekly" },
  { name: "Put your laundry away", emoji: "🧺", points: 15, frequency: "weekly" },
  { name: "Take out the bins", emoji: "🗑️", points: 10, frequency: "weekly" },
  { name: "Help with a job around the house", emoji: "⭐", points: 10, frequency: "anytime" },
];
export const STARTER_REWARDS = [
  { name: "30 minutes of screen time", emoji: "📱", cost: 40 },
  { name: "Choose tonight's dinner", emoji: "🍕", cost: 60 },
  { name: "Ice cream trip", emoji: "🍦", cost: 100 },
  { name: "Family movie night, your choice", emoji: "🎬", cost: 150 },
  { name: "Stay up 30 minutes late", emoji: "🌙", cost: 80 },
];

export const FREQUENCY_LABEL = { daily: "Every day", weekly: "Once a week", anytime: "Any time" } as const;

export interface ChoreState {
  chore: Chore;
  /** The row that makes the chore done for today or this week. */
  entry?: PointEntry;
  /** How many times an "any time" chore was done today. */
  count: number;
  done: boolean;
}

/** The active chores of one person, with what is done. */
export function choresFor(board: ChoreBoard, memberId: string, isChild: boolean): ChoreState[] {
  return board.chores
    .filter((c) => c.active && (c.memberIds.length === 0 ? isChild : c.memberIds.includes(memberId)))
    .map((chore) => {
      const rows = board.done.filter((p) => p.refId === chore.id && p.memberId === memberId);
      const today = rows.filter((p) => p.date === board.date);
      if (chore.frequency === "anytime") return { chore, count: today.length, done: false, entry: today[today.length - 1] };
      const entry = chore.frequency === "weekly" ? rows[0] : today[0];
      return { chore, entry, count: entry ? 1 : 0, done: !!entry };
    });
}
