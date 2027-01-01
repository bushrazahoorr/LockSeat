import { NextRequest, NextResponse } from "next/server";
import { lockSeatStore } from "@/lib/seat-store";
import type { PaymentOutcome } from "@/lib/types";
import {
  attachSessionCookie,
  resolveOrCreateSession,
} from "@/lib/route-session";

export const dynamic = "force-dynamic";

const ALLOWED_OUTCOMES = new Set<PaymentOutcome>(["SUCCESS", "FAILURE", "UNKNOWN"]);

export async function POST(req: NextRequest) {
  const { sessionId, isNew } = await resolveOrCreateSession();
  let body: {
    transactionRef?: string;
    outcome?: PaymentOutcome;
    amountPaisa?: number;
    currency?: string;
    merchantRef?: string;
  };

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

  if (typeof body?.transactionRef!=="string" || !body.transactionRef || !body.outcome || !ALLOWED_OUTCOMES.has(body.outcome)) {
    return attachSessionCookie(
      NextResponse.json(
        { ok: false, error: "transactionRef and valid outcome (SUCCESS|FAILURE|UNKNOWN) are required." },
        { status: 400 }
      ),
      sessionId,
      isNew,
      req
    );
  }

  const result = await lockSeatStore.applyPaymentReturn({
    transactionRef: body.transactionRef,
    outcome: body.outcome,
    amountPaisa: body.amountPaisa,
    currency: body.currency,
    merchantRef: body.merchantRef,
    sessionId,
  });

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
