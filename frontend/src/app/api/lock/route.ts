import { NextRequest, NextResponse } from "next/server";
import { lockSeatStore } from "@/lib/seat-store";
import {
  attachSessionCookie,
  resolveOrCreateSession,
} from "@/lib/route-session";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const { sessionId, isNew } = await resolveOrCreateSession();
  let body: { seatId?: string };
  try {
    body = await req.json();
  } catch {
    return attachSessionCookie(
      NextResponse.json(
        { ok: false, error: "Invalid JSON payload." },
        { status: 400 }
      ),
      sessionId,
      isNew,
      req
    );
  }

  if (typeof body?.seatId !== "string" || !body.seatId.trim()) {
    return attachSessionCookie(
      NextResponse.json(
        { ok: false, code: "INVALID_SEAT", error: "seatId is required." },
        { status: 400 }
      ),
      sessionId,
      isNew,
      req
    );
  }

  const result = await lockSeatStore.lockSeat(body.seatId, sessionId);
  if (!result.ok) {
    return attachSessionCookie(
      NextResponse.json(
        { ok: false, code: result.code, error: result.error },
        { status: result.status }
      ),
      sessionId,
      isNew,
      req
    );
  }

  return attachSessionCookie(
    NextResponse.json({
      ok: true,
      seat: result.seat,
      reservationId: result.reservationId,
      expiresAt: result.expiresAt,
    }),
    sessionId,
    isNew,
    req
  );
}
