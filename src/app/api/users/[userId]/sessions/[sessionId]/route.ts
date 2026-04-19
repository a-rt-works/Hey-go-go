import { NextRequest, NextResponse } from "next/server";
import { getSession, upsertSession } from "@/lib/server/storage";
import type { Session } from "@/lib/types";

export const runtime = "nodejs";

export async function GET(_req: NextRequest, ctx: { params: Promise<{ userId: string; sessionId: string }> }) {
  const { userId, sessionId } = await ctx.params;
  const session = await getSession(userId, sessionId);
  if (!session) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json({ session });
}

export async function PUT(req: NextRequest, ctx: { params: Promise<{ userId: string; sessionId: string }> }) {
  const { userId, sessionId } = await ctx.params;
  const existing = await getSession(userId, sessionId);
  if (!existing) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const body = (await req.json()) as Partial<Session>;
  const updated: Session = {
    ...existing,
    ...body,
    id: existing.id,
    userId: existing.userId,
    workoutId: existing.workoutId,
    startedAt: existing.startedAt,
  };
  await upsertSession(userId, updated);
  return NextResponse.json({ session: updated });
}
