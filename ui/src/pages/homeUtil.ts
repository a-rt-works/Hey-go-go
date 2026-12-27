// Shared lists and helpers for the home screens: maintenance, appliances and chores.
import type { Appliance, Chore, ChoreBoard, DocKind, EnergySettings, EveryUnit, Fuel, MaintenanceTask, MemberPoints, PointEntry } from "../types";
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
  // Belongings for the home inventory. They are not appliances, so they have no working life.
  Furniture: { emoji: "🛋️" },
  "Phones and tablets": { emoji: "📱", life: [3, 6] },
  "Bikes and sports gear": { emoji: "🚲" },
  "Tools": { emoji: "🧰" },
  "Jewellery and valuables": { emoji: "💍" },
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
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || (file.size < 700 * 1024 && maxSide >= 2000)) return file;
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
export async function readFile(file: File, maxSide = 2000): Promise<PickedFile> {
  const blob = await shrinkImage(file, maxSide);
  if (blob.size > MAX_FILE_BYTES) throw new Error(`${file.name} is too large. The limit is ${MAX_FILE_BYTES / 1048576} MB.`);
  const url = await readDataUrl(blob);
  return { name: file.name, mime: blob.type || file.type, size: blob.size, data: url.slice(url.indexOf(",") + 1) };
}

/** Ask for one photo. On a phone, the camera opens. Resolves to null when the person cancels. */
export function pickPhoto(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.setAttribute("capture", "environment");
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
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

export interface Badge { emoji: string; name: string; earned: boolean }
/** Badges a member has earned, and the ones still to earn. */
export function badgesFor(m: MemberPoints): Badge[] {
  return [
    { emoji: "🌱", name: "First chore", earned: m.choresDone >= 1 },
    { emoji: "🔥", name: "7 days in a row", earned: m.streak >= 7 },
    { emoji: "🏆", name: "30 days in a row", earned: m.streak >= 30 },
    { emoji: "🧹", name: "50 chores done", earned: m.choresDone >= 50 },
    { emoji: "💯", name: "100 points earned", earned: m.earnedTotal >= 100 },
    { emoji: "🚀", name: "500 points earned", earned: m.earnedTotal >= 500 },
    { emoji: "👑", name: "1000 points earned", earned: m.earnedTotal >= 1000 },
    { emoji: "💪", name: "10 workouts", earned: m.workoutsDone >= 10 },
  ];
}

export const money = (amount: number, currency: string) => `${currency}${amount.toFixed(2)}`;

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
export function choresFor(board: ChoreBoard, memberId: string): ChoreState[] {
  const mine = board.assignments[memberId] ?? [];
  return board.chores
    .filter((c) => mine.includes(c.id))
    .map((chore) => {
      const rows = board.done.filter((p) => p.refId === chore.id && p.memberId === memberId);
      const today = rows.filter((p) => p.date === board.date);
      if (chore.frequency === "anytime") return { chore, count: today.length, done: false, entry: today[today.length - 1] };
      const entry = chore.frequency === "weekly" ? rows[0] : today[0];
      return { chore, entry, count: entry ? 1 : 0, done: !!entry };
    });
}

// ---------------- seasons ----------------

export type Season = "spring" | "summer" | "autumn" | "winter";
export const SEASON_LABEL: Record<Season, string> = { spring: "🌱 Spring", summer: "☀️ Summer", autumn: "🍂 Autumn", winter: "❄️ Winter" };

/** The season of a date. South of the equator, the seasons are the other way round. */
export function seasonOf(date: string, southern: boolean): Season {
  const month = Number(date.slice(5, 7));
  const north: Season = month >= 3 && month <= 5 ? "spring" : month >= 6 && month <= 8 ? "summer" : month >= 9 && month <= 11 ? "autumn" : "winter";
  if (!southern) return north;
  return ({ spring: "autumn", summer: "winter", autumn: "spring", winter: "summer" } as const)[north];
}

/** Jobs that belong to one season. Each repeats every year. */
export const SEASONAL: Record<Season, { name: string; category: string }[]> = {
  spring: [
    { name: "Clean the gutters after winter", category: "Outdoor" },
    { name: "Service the air conditioner", category: "Heating & cooling" },
    { name: "Check the roof for winter damage", category: "Outdoor" },
    { name: "Wash the windows and check the screens", category: "General" },
    { name: "Test the outdoor taps and hoses", category: "Water" },
  ],
  summer: [
    { name: "Clean the air conditioner filter", category: "Heating & cooling" },
    { name: "Check the deck, fence and outdoor paint", category: "Outdoor" },
    { name: "Clean the grill", category: "Outdoor" },
    { name: "Check for pests around the house", category: "General" },
  ],
  autumn: [
    { name: "Service the heating before winter", category: "Heating & cooling" },
    { name: "Clean the gutters after the leaves fall", category: "Outdoor" },
    { name: "Seal draughts around windows and doors", category: "General" },
    { name: "Drain and store the garden hoses", category: "Water" },
    { name: "Sweep the chimney before the first fire", category: "Heating & cooling" },
  ],
  winter: [
    { name: "Protect outdoor pipes from frost", category: "Water" },
    { name: "Check the heating air filter", category: "Heating & cooling" },
    { name: "Test smoke and CO alarms for winter", category: "Safety" },
    { name: "Check the attic for leaks and damp", category: "General" },
  ],
};

// ---------------- tasks for each type of appliance ----------------

export const APPLIANCE_TASKS: Record<string, TaskTemplate[]> = {
  "Water heater": [
    { name: "Flush the water heater", category: "Water", everyN: 1, everyUnit: "years" },
    { name: "Test the pressure relief valve", category: "Water", everyN: 1, everyUnit: "years" },
  ],
  "Furnace or boiler": [
    { name: "Service the heating system", category: "Heating & cooling", everyN: 1, everyUnit: "years" },
    { name: "Replace the air filter", category: "Heating & cooling", everyN: 3, everyUnit: "months" },
  ],
  "Heat pump or air conditioner": [
    { name: "Clean or replace the air filter", category: "Heating & cooling", everyN: 3, everyUnit: "months" },
    { name: "Clear leaves from the outdoor unit", category: "Heating & cooling", everyN: 6, everyUnit: "months" },
    { name: "Service the heat pump", category: "Heating & cooling", everyN: 1, everyUnit: "years" },
  ],
  "Stove, oven or cooktop": [
    { name: "Clean the oven", category: "Kitchen", everyN: 3, everyUnit: "months" },
    { name: "Clean the range hood filter", category: "Kitchen", everyN: 3, everyUnit: "months" },
  ],
  "Clothes dryer": [
    { name: "Clean the dryer vent", category: "Laundry", everyN: 1, everyUnit: "years", notes: "Lint in the vent is a fire risk." },
    { name: "Wash the lint filter", category: "Laundry", everyN: 3, everyUnit: "months" },
  ],
  "Washing machine": [
    { name: "Run a hot cleaning cycle", category: "Laundry", everyN: 2, everyUnit: "months" },
    { name: "Clean the drain pump filter", category: "Laundry", everyN: 6, everyUnit: "months" },
    { name: "Check the water hoses", category: "Laundry", everyN: 1, everyUnit: "years" },
  ],
  Dishwasher: [
    { name: "Clean the dishwasher filter", category: "Kitchen", everyN: 1, everyUnit: "months" },
    { name: "Run a dishwasher cleaning cycle", category: "Kitchen", everyN: 3, everyUnit: "months" },
  ],
  "Fridge or freezer": [
    { name: "Vacuum the fridge coils", category: "Kitchen", everyN: 1, everyUnit: "years" },
    { name: "Replace the fridge water filter", category: "Kitchen", everyN: 6, everyUnit: "months" },
    { name: "Clean the door seals", category: "Kitchen", everyN: 6, everyUnit: "months" },
  ],
  Fireplace: [{ name: "Sweep the chimney", category: "Heating & cooling", everyN: 1, everyUnit: "years" }],
  "Small kitchen appliance": [{ name: "Descale", category: "Kitchen", everyN: 3, everyUnit: "months" }],
  "Solar, battery or car charger": [{ name: "Clean the solar panels and check the output", category: "General", everyN: 1, everyUnit: "years" }],
  "Bikes and sports gear": [{ name: "Service the bike", category: "General", everyN: 1, everyUnit: "years" }],
};

// ---------------- providers and papers ----------------

export const TRADES = ["Plumber", "Electrician", "Heating and cooling", "Appliance repair", "Roofer", "Gardener", "Cleaner", "Chimney sweep", "Pest control", "Handyperson", "Shop", "Other"];
export const TRADE_EMOJI: Record<string, string> = {
  Plumber: "🚰", Electrician: "💡", "Heating and cooling": "🌡️", "Appliance repair": "🔧", Roofer: "🏠", Gardener: "🌿", Cleaner: "🧽", "Chimney sweep": "🧹",
  "Pest control": "🐜", Handyperson: "🛠️", Shop: "🏬", Other: "👷",
};
export const tradeEmoji = (trade: string) => TRADE_EMOJI[trade] ?? "👷";

export const PAPER_CATEGORIES: Record<string, string> = {
  Insurance: "🛡️", Inspection: "🔍", Paint: "🎨", Property: "🏡", Vehicle: "🚗", Tax: "🧮", "Home project": "🔨", Other: "📄",
};
export const paperEmoji = (category: string) => PAPER_CATEGORIES[category] ?? "📄";

/** How an end date reads, for papers. */
export function endsInfo(date: string | null): { label: string; color: string } | null {
  if (!date) return null;
  const d = daysBetween(today(), date);
  if (d < 0) return { label: `Ended ${fullDate(date)}`, color: "red" };
  if (d <= 60) return { label: d === 0 ? "Ends today" : `Ends in ${d} day${d === 1 ? "" : "s"}`, color: "orange" };
  return { label: `Until ${fullDate(date)}`, color: "teal" };
}

// ---------------- energy ----------------

export const REGIONS: { value: string; label: string; southern?: boolean }[] = [
  { value: "US", label: "United States" }, { value: "CA", label: "Canada" }, { value: "GB", label: "United Kingdom" }, { value: "IE", label: "Ireland" },
  { value: "AU", label: "Australia", southern: true }, { value: "NZ", label: "New Zealand", southern: true }, { value: "DE", label: "Germany" },
  { value: "FR", label: "France" }, { value: "NL", label: "Netherlands" }, { value: "other", label: "Another country" },
];

export interface Rebate { name: string; by: string; url: string; covers: string }
/**
 * Programmes that help pay for electric replacements. The app lists the official page and no amounts,
 * because amounts and rules change. Checked in December 2026.
 */
export const REBATES: Record<string, Rebate[]> = {
  US: [
    { name: "ENERGY STAR rebate finder", by: "US Environmental Protection Agency", url: "https://www.energystar.gov/rebate-finder", covers: "Rebates from your utility and your state, by postcode" },
    { name: "DSIRE incentive database", by: "NC Clean Energy Technology Center", url: "https://www.dsireusa.org/", covers: "Every state and utility programme" },
  ],
  CA: [
    { name: "Canada Greener Homes", by: "Natural Resources Canada", url: "https://natural-resources.canada.ca/energy-efficiency/homes/canada-greener-homes-initiative", covers: "Heat pumps, insulation and home energy checks" },
  ],
  GB: [
    { name: "Boiler Upgrade Scheme", by: "UK Government", url: "https://www.gov.uk/apply-boiler-upgrade-scheme", covers: "A grant to replace a fossil fuel boiler with a heat pump" },
    { name: "Home energy advice", by: "UK Government", url: "https://www.gov.uk/improve-energy-efficiency", covers: "Other grants and what suits your home" },
  ],
  IE: [{ name: "Home energy grants", by: "Sustainable Energy Authority of Ireland", url: "https://www.seai.ie/grants/home-energy-grants/", covers: "Heat pumps, insulation and solar" }],
  AU: [{ name: "Rebates and assistance", by: "Australian Government", url: "https://www.energy.gov.au/rebates", covers: "State and national programmes" }],
  NZ: [{ name: "Warmer Kiwi Homes", by: "EECA", url: "https://www.eeca.govt.nz/co-funding-and-support/products/warmer-kiwi-homes-programme/", covers: "Heaters and insulation for homes that qualify" }],
  DE: [{ name: "Förderung für effiziente Gebäude", by: "Bundesregierung", url: "https://www.energiewechsel.de/", covers: "Heat pumps and building improvements" }],
  FR: [{ name: "MaPrimeRénov'", by: "Gouvernement français", url: "https://www.maprimerenov.gouv.fr/", covers: "Heat pumps and home renovation" }],
  NL: [{ name: "ISDE", by: "RVO", url: "https://www.rvo.nl/subsidies-financiering/isde", covers: "Heat pumps, solar water heaters and insulation" }],
};

/** kWh in one unit of gas. */
const GAS_KWH: Record<string, number> = { kWh: 1, therm: 29.3, m3: 10.55 };
/** kWh in one litre of heating oil. */
const OIL_KWH = 10;
/** Heat a typical home needs in a year, in kWh. Used when the household did not enter its own number. */
export const TYPICAL_HEAT_KWH = 12000;

/** For each type that burns fuel: the useful energy in a year, how well the fuel model uses fuel, and how well the electric model uses electricity. */
const USE: Record<string, { useful: number | "heating"; fuelEff: number; electricEff: number }> = {
  "Water heater": { useful: 3000, fuelEff: 0.62, electricEff: 3.2 },
  "Furnace or boiler": { useful: "heating", fuelEff: 0.88, electricEff: 3 },
  "Stove, oven or cooktop": { useful: 280, fuelEff: 0.35, electricEff: 0.8 },
  "Clothes dryer": { useful: 700, fuelEff: 0.85, electricEff: 2.3 },
};

export interface RunningCost { now: number; electric: number; saving: number }
/** A rough yearly running cost for a gas or oil appliance and for its electric replacement. Null when prices are missing. */
export function runningCost(a: Appliance, e: EnergySettings): RunningCost | null {
  const use = USE[a.category];
  if (!use || !burnsFuel(a) || e.electricityPrice <= 0) return null;
  const perKwh = a.fuel === "gas" ? e.gasPrice / (GAS_KWH[e.gasUnit] ?? 1) : e.oilPrice / OIL_KWH;
  if (perKwh <= 0) return null;
  const useful = use.useful === "heating" ? e.heatingKwh || TYPICAL_HEAT_KWH : use.useful;
  const now = (useful / use.fuelEff) * perKwh;
  const electric = (useful / use.electricEff) * e.electricityPrice;
  return { now: Math.round(now), electric: Math.round(electric), saving: Math.round(now - electric) };
}

/** The year to plan a replacement for: the middle of the typical working life. Null when the age or the type is unknown. */
export function replaceYear(a: Appliance): number | null {
  const life = applianceInfo(a.category).life;
  if (!life || !a.purchaseDate) return null;
  const year = Number(a.purchaseDate.slice(0, 4)) + Math.round((life[0] + life[1]) / 2);
  return Math.max(year, Number(today().slice(0, 4)));
}

export const wholeMoney = (amount: number, currency: string) => `${currency}${Math.round(amount).toLocaleString()}`;

// ---------------- bills, family, cars and pets ----------------

export const BILL_CATEGORIES: Record<string, string> = {
  Housing: "🏠", Energy: "⚡", Water: "💧", Internet: "🌐", Phone: "📱", Insurance: "🛡️", Streaming: "📺", Subscription: "🔁", Tax: "🏛️", Car: "🚗", Other: "💳",
};
export const billEmoji = (category: string) => BILL_CATEGORIES[category] ?? "💳";

/** What a bill costs in a year, at its current amount. */
export function yearlyCost(b: { amount: number | null; everyN: number; everyUnit: EveryUnit }): number {
  if (!b.amount || b.everyN <= 0) return 0;
  const perYear = b.everyUnit === "days" ? 365 / b.everyN : b.everyUnit === "weeks" ? 52 / b.everyN : b.everyUnit === "years" ? 1 / b.everyN : 12 / b.everyN;
  return b.amount * perYear;
}

/** How far away a date is, in words, with a colour. `soonDays` is where orange starts. */
export function whenInfo(date: string | null, soonDays = 14): { label: string; color: string; days: number } | null {
  if (!date) return null;
  const days = Math.round((new Date(`${date}T00:00:00`).getTime() - new Date(new Date().toDateString()).getTime()) / 86400000);
  const nice = new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: days > 300 || days < -300 ? "numeric" : undefined });
  if (days < 0) return { label: `${-days} day${days === -1 ? "" : "s"} late`, color: "red", days };
  if (days === 0) return { label: "Today", color: "orange", days };
  if (days === 1) return { label: "Tomorrow", color: "orange", days };
  return { label: days <= soonDays ? `In ${days} days` : nice, color: days <= soonDays ? "orange" : "gray", days };
}

export const EVENT_KINDS: { value: string; label: string; emoji: string }[] = [
  { value: "birthday", label: "Birthday", emoji: "🎂" }, { value: "school", label: "School", emoji: "🏫" },
  { value: "appointment", label: "Appointment", emoji: "🩺" }, { value: "other", label: "Other", emoji: "📌" },
];
export const PET_EMOJI = ["🐶", "🐱", "🐰", "🐹", "🐦", "🐠", "🐢", "🐴", "🦎", "🐾"];
export const CAR_EMOJI = ["🚗", "🚙", "🚐", "🛻", "🏍️", "🛵", "🚲", "🚚"];
export const PET_EVENT_KINDS: { value: string; label: string; emoji: string }[] = [
  { value: "vet", label: "Vet visit", emoji: "🩺" }, { value: "vaccine", label: "Vaccine", emoji: "💉" },
  { value: "medicine", label: "Medicine", emoji: "💊" }, { value: "other", label: "Other", emoji: "🐾" },
];

/** Save text as a file on the device. */
export function saveTextFile(name: string, mime: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Read meter or usage rows from a CSV file. The app looks for a date column and a number column.
 * It adds up rows of the same month, because many energy companies export one row for each hour.
 */
export function parseUsageCsv(text: string): { rows: { date: string; usage: number }[]; skipped: number; column: string } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const split = (l: string) => {
    const sep = (l.match(/;/g)?.length ?? 0) > (l.match(/,/g)?.length ?? 0) ? ";" : l.includes("\t") ? "\t" : ",";
    return l.split(sep).map((c) => c.trim().replace(/^"|"$/g, ""));
  };
  const toDate = (v: string): string | null => {
    let m = v.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
    if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
    m = v.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
    if (!m) return null;
    // 13/01/2026 is day first. 01/13/2026 is month first. When both fit, the app takes day first.
    const [a, b] = [Number(m[1]), Number(m[2])];
    const [day, month] = b > 12 ? [b, a] : [a, b];
    return month >= 1 && month <= 12 && day >= 1 && day <= 31 ? `${m[3]}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}` : null;
  };
  const toNumber = (v: string): number | null => {
    const clean = v.replace(/\s/g, "");
    if (!/^-?[\d.,]+$/.test(clean)) return null;
    // "1.234,5" uses a decimal comma. "1,234.5" uses a decimal point.
    const n = Number(clean.lastIndexOf(",") > clean.lastIndexOf(".") ? clean.replace(/\./g, "").replace(",", ".") : clean.replace(/,/g, ""));
    return Number.isFinite(n) ? n : null;
  };
  const head = lines.length ? split(lines[0]) : [];
  const hasHead = head.every((c) => toDate(c) == null);
  const sample = lines.slice(hasHead ? 1 : 0, 30).map(split);
  const dateCol = head.findIndex((_, i) => sample.some((r) => toDate(r[i] ?? "") != null));
  // Prefer a column whose name says usage. Otherwise take the last number column.
  const numCols = head.map((_, i) => i).filter((i) => i !== dateCol && sample.some((r) => toNumber(r[i] ?? "") != null));
  const named = numCols.find((i) => /kwh|usage|consum|verbrauch|used|m3|m³|energy|generat|export|production/i.test(head[i]));
  const numCol = named ?? numCols[numCols.length - 1];
  if (dateCol < 0 || numCol == null) return { rows: [], skipped: lines.length, column: "" };
  const byMonth = new Map<string, number>();
  let skipped = 0;
  for (const line of lines.slice(hasHead ? 1 : 0)) {
    const cells = split(line);
    const date = toDate(cells[dateCol] ?? "");
    const n = toNumber(cells[numCol] ?? "");
    if (!date || n == null) { skipped++; continue; }
    const month = date.slice(0, 7);
    byMonth.set(month, (byMonth.get(month) ?? 0) + n);
  }
  const rows = [...byMonth.entries()].sort().map(([month, usage]) => {
    const [y, m] = month.split("-").map(Number);
    return { date: `${month}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}`, usage: Math.round(usage * 100) / 100 };
  });
  return { rows, skipped, column: hasHead ? head[numCol] : `column ${numCol + 1}` };
}
