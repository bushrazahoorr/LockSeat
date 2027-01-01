import { NextResponse } from "next/server";
import { lockSeatStore } from "@/lib/seat-store";

export const dynamic = "force-dynamic";

export async function POST() {
  if (process.env.LOCKSEAT_DISPOSABLE !== "yes" || !process.env.LOCKSEAT_DB_PATH?.endsWith(".test.sqlite")) {
    return NextResponse.json({ error: "Reset requires a disposable test database." }, { status: 403 });
  }
  await lockSeatStore.resetDemo();
  return NextResponse.json({ ok: true });
}
