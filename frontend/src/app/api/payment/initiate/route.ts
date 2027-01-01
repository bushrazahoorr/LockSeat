import { NextRequest, NextResponse } from "next/server";
import { lockSeatStore } from "@/lib/seat-store";
import {
  attachSessionCookie,
  resolveOrCreateSession,
} from "@/lib/route-session";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const { sessionId, isNew } = await resolveOrCreateSession();
  let body: { seatId?: string; reservationId?: string };
  try {
    body = await req.json();
  } catch {
    return attachSessionCookie(
      NextResponse.json({ ok: false, error: "Invalid JSON body." }, { status: 400 }),
      sessionId,
      isNew,
      req
    );
  }

  if (typeof body?.seatId !== "string" || !body.seatId.trim()) {
    return attachSessionCookie(
      NextResponse.json({ ok: false, error: "seatId is required." }, { status: 400 }),
      sessionId,
      isNew,
      req
    );
  }

  const origin = req.nextUrl.origin;
  const result = await lockSeatStore.initiatePayment(
    body.seatId,
    sessionId,
    body.reservationId,
    origin
  );

  if (!result.ok) {
    return attachSessionCookie(
      NextResponse.json({ ok: false, error: result.error }, { status: result.status }),
      sessionId,
      isNew,
      req
    );
  }

  return attachSessionCookie(
    NextResponse.json(result.payload),
    sessionId,
    isNew,
    req
  );
}
