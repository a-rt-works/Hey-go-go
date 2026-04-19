import { NextResponse } from "next/server";
import { loadCatalog } from "@/lib/server/storage";

export const runtime = "nodejs";

export async function GET() {
  const catalog = await loadCatalog();
  return NextResponse.json(catalog);
}
