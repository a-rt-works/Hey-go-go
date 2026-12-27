export interface Targets { calories: number; protein: number; carbs: number; fat: number }
export interface Member {
  id: string; name: string; kind: "adult" | "child"; avatar: string; color: string;
  birthYear?: number | null; targets: Targets; kbLight: number; kbMedium: number; kbHeavy: number;
  sortOrder: number; updatedAt?: string;
}
export interface Settings {
  householdName: string; units: "metric" | "imperial"; aiModel: string; anthropicApiKey: string;
  ownedBells: number[]; weekStartsMonday: boolean; hasApiKey?: boolean; hasAi?: boolean; aiProvider: "api" | "claudeCode"; claudeCodePath: string; claudeCodeFound?: string | null;
  convertImportUnits: boolean; notifications: NotificationSettings; rewards: RewardSettings;
}
export interface NotificationSettings {
  enabled: boolean; workout: boolean; workoutTime: string; cook: boolean; dinnerTime: string; cookLead: number;
  defrost: boolean; defrostTime: string; logMeals: boolean; logTime: string; planWeek: boolean; planDay: number; planTime: string; streak: boolean;
  home: boolean; homeTime: string; warranty: boolean; chores: boolean; choresTime: string;
}
export interface RewardSettings { approval: boolean; workoutPoints: number }
export interface Ingredient { qty: number | null; unit: string; item: string; note: string; raw: string; group: string }
export interface Nutrition { calories: number | null; protein: number | null; carbs: number | null; fat: number | null; fiber: number | null }
export interface Recipe {
  id: string; title: string; description: string; sourceUrl: string; imageUrl: string; servings: number;
  prepMinutes: number | null; cookMinutes: number | null; ingredients: Ingredient[]; steps: string[]; tags: string[];
  nutrition: Nutrition; kidFriendly: boolean; favorite: boolean; rating: number | null; notes: string;
  createdAt?: string; updatedAt?: string;
}
export type Slot = "breakfast" | "lunch" | "dinner" | "snack";
export interface MealPlanEntry {
  id: string; date: string; slot: Slot; recipeId: string | null; title: string; servings: number;
  memberIds: string[]; notes: string; recipeTitle?: string | null; recipeImage?: string | null;
}
export interface ShoppingItem { id: string; name: string; qty: string; category: string; checked: boolean; source: string }
export interface FoodEntry {
  id: string; memberId: string; date: string; slot: Slot; recipeId: string | null; name: string; servings: number;
  calories: number; protein: number; carbs: number; fat: number;
}
export interface BodyMetric { id: string; memberId: string; date: string; weightKg: number; notes: string }
export interface Exercise {
  id: string; name: string; equipment: string; primary: string; secondary: string[]; difficulty: string;
  setType: "reps" | "time"; description: string; notes: string; defaultReps: number | null;
  defaultSeconds: number | null; defaultRest: number | null; tags: string[]; kidFriendly: boolean; custom: boolean;
}
export type Load = "bodyweight" | "light" | "medium" | "heavy";
export interface BlockItem { exerciseId: string; reps: number | null; seconds: number | null; load: Load; perSide: boolean; notes: string }
export type BlockKind = "sets" | "circuit" | "emom" | "amrap" | "intervals" | "ladder";
export interface Block {
  name: string; kind: BlockKind; rounds: number; minutes: number | null; workSec: number | null; restSec: number | null;
  items: BlockItem[]; notes: string;
}
export interface Workout {
  id: string; name: string; description: string; sport: "kettlebell" | "cycling" | "pilates"; focus: string; level: string; estMinutes: number;
  kidFriendly: boolean; blocks: Block[]; builtin: boolean;
}
export interface ScheduleEntry {
  id: string; memberId: string; date: string; workoutId: string; status: "planned" | "done" | "skipped";
  notes: string; logId: string | null; workoutName?: string | null;
}
export interface LoggedSet { exerciseId: string; blockIndex: number; round: number; reps: number | null; seconds: number | null; kg: number | null }
export interface WorkoutLog {
  id: string; memberId: string; workoutId: string | null; scheduleId: string | null; workoutName: string; date: string;
  durationSec: number; rpe: number | null; notes: string; sets: LoggedSet[]; volumeKg: number;
}
export interface Summary {
  workouts7d: number; workouts30d: number; minutes30d: number; volume30d: number; swings30d: number;
  streakWeeks: number; adherence30d: number;
  weekly: { week: string; workouts: number; minutes: number }[];
  nutrition: { date: string; calories: number; protein: number; carbs: number; fat: number }[];
  weights: BodyMetric[]; recentLogs: WorkoutLog[];
}
export interface Bootstrap { version: string; members: Member[]; settings: Settings; today: string; dbPath: string | null }

// ---------------- home ----------------
export type Fuel = "electric" | "gas" | "oil" | "wood" | "none";
export type DocKind = "receipt" | "warranty" | "manual" | "other";
/** A stored file. Lists leave `data` empty; "documents.get" fills it with base64. */
export interface HomeDocument { id: string; applianceId: string; kind: DocKind; name: string; mime: string; size: number; data: string; createdAt?: string }
export interface Appliance {
  id: string; name: string; category: string; brand: string; model: string; serial: string; location: string; fuel: Fuel;
  purchaseDate: string | null; price: number | null; vendor: string; warrantyUntil: string | null; notes: string; documents: HomeDocument[];
}
export type EveryUnit = "days" | "weeks" | "months" | "years";
export interface MaintenanceTask {
  id: string; name: string; category: string; notes: string; everyN: number; everyUnit: EveryUnit;
  nextDue: string | null; lastDone: string | null; memberId: string | null; applianceId: string | null; applianceName?: string | null;
}
export interface MaintenanceLog { id: string; taskId: string; taskName?: string | null; date: string; memberId: string | null; notes: string; cost: number | null }

// ---------------- chores and points ----------------
export type ChoreFrequency = "daily" | "weekly" | "anytime";
export interface Chore { id: string; name: string; emoji: string; points: number; frequency: ChoreFrequency; memberIds: string[]; active: boolean; sortOrder: number }
export interface Reward { id: string; name: string; emoji: string; cost: number; active: boolean }
export interface PointEntry {
  id: string; memberId: string; date: string; kind: "chore" | "reward" | "bonus" | "workout"; refId: string | null;
  description: string; points: number; status: "approved" | "pending";
}
export interface MemberPoints { memberId: string; balance: number; pending: number; earnedWeek: number; earnedTotal: number }
export interface ChoreBoard {
  date: string; weekStart: string; members: MemberPoints[]; chores: Chore[]; done: PointEntry[]; pending: PointEntry[]; rewards: Reward[];
}
