import { NextRequest, NextResponse } from "next/server";
import { lockSeatStore } from "@/lib/seat-store";
import { getPublicSessionTag } from "@/lib/session";
import {
  attachSessionCookie,
  resolveOrCreateSession,
} from "@/lib/route-session";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { sessionId, isNew } = await resolveOrCreateSession();
  const snapshot = await lockSeatStore.getSeatsSnapshot(sessionId);
  const res = NextResponse.json({
    ...snapshot,
    sessionId: getPublicSessionTag(sessionId),
  });
  res.headers.set("Cache-Control", "private, no-store");
  return attachSessionCookie(res, sessionId, isNew, req);
}
