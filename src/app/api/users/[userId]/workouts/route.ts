import { NextRequest, NextResponse } from "next/server";
import { loadWorkouts, upsertWorkout } from "@/lib/server/storage";
import type { Workout } from "@/lib/types";
import { uid } from "@/lib/utils";

export const runtime = "nodejs";

export async function GET(_req: NextRequest, ctx: { params: Promise<{ userId: string }> }) {
  const { userId } = await ctx.params;
  const workouts = await loadWorkouts(userId);
  return NextResponse.json({ workouts });
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ userId: string }> }) {
  const { userId } = await ctx.params;
  const body = (await req.json()) as Partial<Workout>;
  const now = new Date().toISOString();
  const workout: Workout = {
    id: body.id ?? uid("wk"),
    userId,
    name: body.name?.trim() || "Untitled workout",
    description: body.description,
    scheduledFor: body.scheduledFor,
    createdAt: body.createdAt ?? now,
    updatedAt: now,
    exercises: body.exercises ?? [],
  };
  await upsertWorkout(userId, workout);
  return NextResponse.json({ workout });
}
