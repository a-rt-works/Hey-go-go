export type Equipment = "bodyweight" | "kettlebell" | "functional-trainer";

export type MuscleGroup =
  | "chest"
  | "back"
  | "shoulders"
  | "arms"
  | "core"
  | "glutes"
  | "legs"
  | "full-body"
  | "posterior-chain";

export type Difficulty = "beginner" | "intermediate" | "advanced";

/** How a set is measured. */
export type SetType = "reps" | "time" | "reps-each-side" | "time-each-side";

export interface Exercise {
  id: string;
  name: string;
  equipment: Equipment;
  primary: MuscleGroup;
  secondary?: MuscleGroup[];
  difficulty: Difficulty;
  /** The default way this exercise is measured. */
  defaultSetType: SetType;
  /** Short coach-style description covering form cues. */
  description: string;
  /** Notes about suitability for adults in their early 40s. */
  notes?: string;
  /** Suggested default duration in seconds for time-based sets. */
  defaultDurationSec?: number;
  /** Suggested default rep target. */
  defaultReps?: number;
  /** Suggested rest between sets, in seconds. */
  defaultRestSec?: number;
  tags?: string[];
}

export interface WorkoutExercise {
  /** Unique id within the workout (so the same exercise can appear twice). */
  id: string;
  exerciseId: string;
  sets: number;
  reps?: number;
  durationSec?: number;
  restSec: number;
  /** Optional weight prescription (kettlebell kg, cable stack kg) - free text for simplicity. */
  load?: string;
  notes?: string;
  /** Override the set type for this plan entry. */
  setType?: SetType;
}

export interface Workout {
  id: string;
  userId: string;
  name: string;
  description?: string;
  /** ISO date (YYYY-MM-DD) when the user plans to do this. Optional. */
  scheduledFor?: string;
  createdAt: string;
  updatedAt: string;
  exercises: WorkoutExercise[];
}

export interface PerformedSet {
  setIndex: number; // 1-based
  completedAt: string; // ISO
  /** Reps performed (undefined for pure time sets). */
  reps?: number;
  /** Actual duration held in seconds. */
  durationSec?: number;
  /** Load used this set, if any. */
  load?: string;
  rpe?: number; // 1-10
  skipped?: boolean;
}

export interface PerformedExercise {
  workoutExerciseId: string;
  exerciseId: string;
  startedAt: string;
  completedAt?: string;
  sets: PerformedSet[];
}

export interface Session {
  id: string;
  userId: string;
  workoutId: string;
  workoutName: string;
  startedAt: string;
  completedAt?: string;
  performed: PerformedExercise[];
}

export interface User {
  id: string;
  name: string;
  color: string; // tailwind-safe hex
  avatar?: string; // emoji
}
