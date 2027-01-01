import { NextResponse } from "next/server";
import { lockSeatStore } from "@/lib/seat-store";

export const dynamic = "force-dynamic";

export async function GET() {
  const stats = await lockSeatStore.getStats();
  return NextResponse.json(stats);
}
