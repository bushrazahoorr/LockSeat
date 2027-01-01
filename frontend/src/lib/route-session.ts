import { NextRequest, NextResponse } from "next/server";
import {
  createSessionId,
  getSessionId,
  SESSION_COOKIE_NAME,
  sessionCookieOptions,
} from "./session";

export async function resolveOrCreateSession(): Promise<{
  sessionId: string;
  isNew: boolean;
}> {
  const existing = await getSessionId();
  if (existing) return { sessionId: existing, isNew: false };
  return { sessionId: createSessionId(), isNew: true };
}

export function attachSessionCookie<T>(
  response: NextResponse<T>,
  sessionId: string,
  isNew: boolean,
  req?: NextRequest
): NextResponse<T> {
  if (isNew) {
    const isHttps =
      req?.headers.get("x-forwarded-proto") === "https" ||
      req?.nextUrl.protocol === "https:";
    response.cookies.set(
      SESSION_COOKIE_NAME,
      sessionId,
      sessionCookieOptions(Boolean(isHttps))
    );
  }
  return response;
}
