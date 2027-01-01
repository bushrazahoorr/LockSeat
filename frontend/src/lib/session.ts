import { cookies } from "next/headers";
import crypto from "node:crypto";

export const SESSION_COOKIE_NAME = "lockseat_session";

function safeHash(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex").slice(0, 12);
}

/**
 * Reads an existing server-issued session identifier or returns null.
 * Does not mutate cookies (safe inside Route Handler reads if paired with attachSession).
 */
export async function getSessionId(): Promise<string | null> {
  const store = await cookies();
  const value = store.get(SESSION_COOKIE_NAME)?.value;
  if (!value || !/^ls_[a-f0-9]{24}$/.test(value)) {
    return null;
  }
  return value;
}

export function createSessionId(): string {
  return `ls_${crypto.randomBytes(12).toString("hex")}`;
}

export function getPublicSessionTag(sessionId: string): string {
  return `U-${safeHash(sessionId).slice(0, 6).toUpperCase()}`;
}

export function sessionCookieOptions(isHttps = false) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    maxAge: 60 * 60 * 24, // 24 hours
    secure: isHttps,
  };
}
