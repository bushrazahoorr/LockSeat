import { NextResponse } from "next/server";
import { lockSeatStore } from "@/lib/seat-store";

export const dynamic = "force-dynamic";

export async function GET() {
  const logs = await lockSeatStore.getLogs();
  return NextResponse.json({ logs });
}
