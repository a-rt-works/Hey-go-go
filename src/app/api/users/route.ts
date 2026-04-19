import { NextResponse } from "next/server";
import { loadUsers } from "@/lib/server/storage";

export const runtime = "nodejs";

export async function GET() {
  const users = await loadUsers();
  return NextResponse.json({ users });
}
