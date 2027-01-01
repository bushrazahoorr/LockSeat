import { NextResponse } from "next/server";
import { lockSeatStore } from "@/lib/seat-store";

export const dynamic = "force-dynamic";

export async function POST() {
  await lockSeatStore.resetDemo();
  return NextResponse.json({ ok: true });
}
