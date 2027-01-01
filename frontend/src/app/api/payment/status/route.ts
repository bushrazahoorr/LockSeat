import { NextRequest, NextResponse } from "next/server";
import { lockSeatStore } from "@/lib/seat-store";
import {
  attachSessionCookie,
  resolveOrCreateSession,
} from "@/lib/route-session";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { sessionId, isNew } = await resolveOrCreateSession();
  const tx = req.nextUrl.searchParams.get("tx");
  if (!tx) {
    return attachSessionCookie(
      NextResponse.json({ ok: false, error: "tx query parameter required." }, { status: 400 }),
      sessionId,
      isNew,
      req
    );
  }
  const result = await lockSeatStore.getPaymentStatus(tx, sessionId, req.nextUrl.origin);
  if (!result.ok) {
    return attachSessionCookie(
      NextResponse.json({ ok: false, error: result.error }, { status: result.status }),
      sessionId,
      isNew,
      req
    );
  }
  return attachSessionCookie(NextResponse.json(result.data), sessionId, isNew, req);
}
