import { NextRequest, NextResponse } from "next/server";
import { lockSeatStore } from "@/lib/seat-store";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  let body: { seatId?: string; releaseAfterTest?: boolean } = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({error:"Invalid JSON"},{status:400});
  }
  if (!body || typeof body!=="object" || Array.isArray(body) ||
    (body.seatId!==undefined && typeof body.seatId!=="string") ||
    (body.releaseAfterTest!==undefined && typeof body.releaseAfterTest!=="boolean")){
    return NextResponse.json({error:"Invalid test parameters"},{status:400});
  }
  const result = await lockSeatStore.runConcurrencyTest(
    body.seatId,
    body.releaseAfterTest ?? true
  );
  return NextResponse.json(result);
}
