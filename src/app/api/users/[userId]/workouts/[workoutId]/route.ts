import { NextRequest, NextResponse } from "next/server";
import { deleteWorkout, getWorkout, upsertWorkout } from "@/lib/server/storage";
import type { Workout } from "@/lib/types";

export const runtime = "nodejs";

export async function GET(_req: NextRequest, ctx: { params: Promise<{ userId: string; workoutId: string }> }) {
  const { userId, workoutId } = await ctx.params;
  const workout = await getWorkout(userId, workoutId);
  if (!workout) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json({ workout });
}

export async function PUT(req: NextRequest, ctx: { params: Promise<{ userId: string; workoutId: string }> }) {
  const { userId, workoutId } = await ctx.params;
  const existing = await getWorkout(userId, workoutId);
  if (!existing) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const body = (await req.json()) as Partial<Workout>;
  const updated: Workout = {
    ...existing,
    ...body,
    id: existing.id,
    userId: existing.userId,
    createdAt: existing.createdAt,
    updatedAt: new Date().toISOString(),
    exercises: body.exercises ?? existing.exercises,
  };
  await upsertWorkout(userId, updated);
  return NextResponse.json({ workout: updated });
}

export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ userId: string; workoutId: string }> }) {
  const { userId, workoutId } = await ctx.params;
  await deleteWorkout(userId, workoutId);
  return NextResponse.json({ ok: true });
}
