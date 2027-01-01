import { NextRequest, NextResponse } from "next/server";
import { lockSeatStore } from "@/lib/seat-store";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  let body: { seatId?: string } = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Invalid JSON" }, { status: 400 });
  }
  if (typeof body?.seatId !== "string" || !body.seatId.trim()) {
    return NextResponse.json({ ok: false, message: "seatId required" }, { status: 400 });
  }
  const result = await lockSeatStore.simulateConflictOnSeat(body.seatId);
  return NextResponse.json(result);
}
