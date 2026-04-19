import { NextRequest, NextResponse } from "next/server";
import { getWorkout, loadSessions, upsertSession } from "@/lib/server/storage";
import type { PerformedExercise, Session } from "@/lib/types";
import { uid } from "@/lib/utils";

export const runtime = "nodejs";

export async function GET(_req: NextRequest, ctx: { params: Promise<{ userId: string }> }) {
  const { userId } = await ctx.params;
  const sessions = await loadSessions(userId);
  sessions.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  return NextResponse.json({ sessions });
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ userId: string }> }) {
  const { userId } = await ctx.params;
  const body = (await req.json()) as { workoutId: string };
  const workout = await getWorkout(userId, body.workoutId);
  if (!workout) return NextResponse.json({ error: "workout_not_found" }, { status: 404 });
  const now = new Date().toISOString();
  const performed: PerformedExercise[] = workout.exercises.map((we) => ({
    workoutExerciseId: we.id,
    exerciseId: we.exerciseId,
    startedAt: now,
    sets: [],
  }));
  const session: Session = {
    id: uid("ses"),
    userId,
    workoutId: workout.id,
    workoutName: workout.name,
    startedAt: now,
    performed,
  };
  await upsertSession(userId, session);
  return NextResponse.json({ session });
}
