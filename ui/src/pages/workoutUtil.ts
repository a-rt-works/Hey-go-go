import type { Block, BlockItem, BlockKind, Exercise, Member, Settings, Workout } from "../types";
import { kgLabel, loadKg } from "../util";

export const KIND_LABEL: Record<BlockKind, string> = {
  sets: "Sets",
  circuit: "Circuit",
  emom: "EMOM",
  amrap: "AMRAP",
  intervals: "Intervals",
  ladder: "Ladder",
};

export const FOCUS_COLOR: Record<string, string> = {
  strength: "orange",
  conditioning: "red",
  mobility: "cyan",
  skill: "violet",
  kids: "teal",
  mixed: "yellow",
  hiit: "red",
  endurance: "blue",
  threshold: "grape",
  recovery: "green",
  rest: "gray",
};

export const FOCUS_LABEL: Record<string, string> = {
  hiit: "HIIT",
  endurance: "Endurance",
  threshold: "Threshold",
  recovery: "Recovery",
  rest: "Rest day",
};

export const focusLabel = (f: string) => FOCUS_LABEL[f] ?? f;
export const sportIcon = (s?: string) => (s === "cycling" ? "🚴" : s === "pilates" ? "🧘" : "🔔");

export const SPORT_FOCUSES: Record<string, string[]> = {
  kettlebell: ["strength", "conditioning", "mobility", "skill", "kids", "mixed"],
  cycling: ["hiit", "endurance", "threshold", "strength", "skill", "recovery", "kids", "rest"],
  pilates: ["mobility", "strength", "recovery"],
};

export function blockSummary(b: Block): string {
  switch (b.kind) {
    case "emom": return `Every minute for ${b.minutes ?? b.rounds} min`;
    case "amrap": return `As many rounds as possible in ${b.minutes ?? 10} min`;
    case "intervals": return `${b.rounds} rounds · ${b.workSec ?? 30}s on / ${b.restSec ?? 15}s off`;
    case "ladder": return `${b.rounds} rungs, reps climb each rung${b.restSec ? ` · rest ${b.restSec}s` : ""}`;
    case "circuit": return `${b.rounds} round${b.rounds === 1 ? "" : "s"}${b.restSec ? ` · rest ${b.restSec}s between rounds` : ""}`;
    default: return `${b.rounds} set${b.rounds === 1 ? "" : "s"}${b.restSec ? ` · rest ${b.restSec}s` : ""}`;
  }
}

export function itemDose(it: BlockItem, round = 1, kind?: BlockKind): string {
  const reps = it.reps != null ? (kind === "ladder" ? it.reps * round : it.reps) : null;
  const parts = [];
  if (reps != null) parts.push(`${reps} reps`);
  if (it.seconds != null) parts.push(`${it.seconds}s`);
  if (it.perSide) parts.push("each side");
  return parts.join(" · ");
}

export function itemLoad(it: BlockItem, m: Member | undefined, s: Settings): string | null {
  const kg = loadKg(it.load, m);
  return kg == null ? null : `${kgLabel(kg, s)} · ${it.load}`;
}

export type Step =
  | { type: "work"; blockIndex: number; block: Block; item: BlockItem; round: number; totalRounds: number; reps: number | null; seconds: number | null }
  | { type: "rest"; seconds: number; label: string }
  | { type: "emom"; blockIndex: number; block: Block; minute: number; totalMinutes: number }
  | { type: "amrap"; blockIndex: number; block: Block; seconds: number };

/** Turn a workout into a linear list of steps for the runner. */
export function flatten(w: Workout): Step[] {
  const steps: Step[] = [];
  w.blocks.forEach((b, bi) => {
    const rounds = Math.max(1, b.rounds || 1);
    if (b.kind === "emom") {
      const mins = b.minutes ?? rounds;
      for (let m = 1; m <= mins; m++) steps.push({ type: "emom", blockIndex: bi, block: b, minute: m, totalMinutes: mins });
    } else if (b.kind === "amrap") {
      steps.push({ type: "amrap", blockIndex: bi, block: b, seconds: (b.minutes ?? 10) * 60 });
    } else if (b.kind === "intervals") {
      for (let r = 1; r <= rounds; r++) {
        b.items.forEach((it) => {
          steps.push({ type: "work", blockIndex: bi, block: b, item: it, round: r, totalRounds: rounds, reps: null, seconds: b.workSec ?? it.seconds ?? 30 });
          if (b.restSec) steps.push({ type: "rest", seconds: b.restSec, label: "Rest" });
        });
      }
    } else {
      for (let r = 1; r <= rounds; r++) {
        b.items.forEach((it, ii) => {
          const reps = it.reps != null ? (b.kind === "ladder" ? it.reps * r : it.reps) : null;
          steps.push({ type: "work", blockIndex: bi, block: b, item: it, round: r, totalRounds: rounds, reps, seconds: reps == null ? it.seconds ?? 30 : null });
          // Per-side moves get a quick switch.
          if (it.perSide && reps != null) {
            steps.push({ type: "work", blockIndex: bi, block: b, item: { ...it, notes: "Other side" }, round: r, totalRounds: rounds, reps, seconds: null });
          }
          const lastItem = ii === b.items.length - 1;
          const lastRound = r === rounds;
          if (lastItem && !lastRound && b.restSec) steps.push({ type: "rest", seconds: b.restSec, label: `Rest · round ${r + 1} next` });
          if (!lastItem && b.kind === "sets" && b.restSec && b.items.length > 1) steps.push({ type: "rest", seconds: Math.round(b.restSec / 2), label: "Quick rest" });
        });
      }
    }
    if (bi < w.blocks.length - 1) steps.push({ type: "rest", seconds: 60, label: `Next: ${w.blocks[bi + 1].name}` });
  });
  return steps;
}

export function exName(ex: Map<string, Exercise>, id: string) {
  return ex.get(id)?.name ?? id;
}
