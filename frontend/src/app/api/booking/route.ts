import { NextRequest, NextResponse } from "next/server";
import { lockSeatStore } from "@/lib/seat-store";
import {
  attachSessionCookie,
  resolveOrCreateSession,
} from "@/lib/route-session";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { sessionId, isNew } = await resolveOrCreateSession();
  const id = req.nextUrl.searchParams.get("id");

  if (id) {
    const result = await lockSeatStore.getBooking(id, sessionId);
    if (!result.ok) {
      return attachSessionCookie(
        NextResponse.json({ ok: false, error: result.error }, { status: result.status }),
        sessionId,
        isNew
      );
    }
    return attachSessionCookie(
      NextResponse.json({ ok: true, booking: result.booking }),
      sessionId,
      isNew,
      req
    );
  }

  const latest = await lockSeatStore.getMyLatestBooking(sessionId);
  if (!latest) {
    return attachSessionCookie(
      NextResponse.json({ ok: false, error: "No confirmed bookings for this session." }, { status: 404 }),
      sessionId,
      isNew,
      req
    );
  }
  return attachSessionCookie(
    NextResponse.json({ ok: true, booking: latest }),
    sessionId,
    isNew,
    req
  );
}
