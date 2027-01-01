import type {
  BookingTicket,
  ConcurrencyTestResult,
  LockResponse,
  OsLogEntry,
  PaymentInitiateResponse,
  PaymentOutcome,
  PaymentStatusResponse,
  SeatsResponse,
  ShowStats,
} from "./types";

const BASE = (process.env.NEXT_PUBLIC_API_BASE_URL ?? "").trim().replace(/\/+$/, "");

function apiUrl(path: string): string {
  return `${BASE}${path}`;
}

export async function fetchSeats(signal?:AbortSignal): Promise<SeatsResponse> {
  const controller=new AbortController()
  const cancel=()=>controller.abort()
  const timer=setTimeout(cancel,45000)
  signal?.addEventListener("abort",cancel,{once:true})
  try{
    const res=await fetch(apiUrl("/api/seats"),{
      cache:"no-store", credentials:"include",signal:controller.signal
    })
    if(!res.ok)throw new Error("Seat API returned HTTP "+res.status+".")
    const data=await res.json() as SeatsResponse
    if(!data || !Number.isFinite(Date.parse(data.serverTime)) ||
      !Array.isArray(data.seats) || data.seats.length!==20 ||
      !data.seats.every(seat=>seat && typeof seat.id==="string" && /^[A-D][1-5]$/.test(seat.id) &&
        seat.row===seat.id[0] && seat.col===Number(seat.id[1]) &&
        typeof seat.ownedByMe==="boolean" && Number.isFinite(seat.pricePkr) &&
        ["AVAILABLE","LOCKED","PAYMENT_PENDING","BOOKED"].includes(seat.state)) ||
      new Set(data.seats.map(seat=>seat.id)).size!==data.seats.length){
      throw new Error("Seat API returned invalid inventory.")
    }
    return data
  }catch(error){
    if(controller.signal.aborted)throw new Error("Seat update timed out.")
    if(error instanceof SyntaxError)throw new Error("Seat API returned invalid JSON.")
    if(error instanceof TypeError)throw new Error("Cannot reach the seat API.")
    throw error
  }finally{
    clearTimeout(timer)
    signal?.removeEventListener("abort",cancel)
  }
}

export async function requestSeatLock(seatId: string): Promise<{
  status: number;
  data: LockResponse;
}> {
  const res = await fetch(apiUrl("/api/lock"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ seatId }),
  });
  const data = (await res.json()) as LockResponse;
  return { status: res.status, data };
}

export async function requestSeatRelease(
  seatId: string,
  reservationId?: string
): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch(apiUrl("/api/release"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ seatId, reservationId }),
  });
  return res.json();
}

export async function initiatePayment(
  seatId: string,
  reservationId?: string
): Promise<
  | { ok: true; data: PaymentInitiateResponse }
  | { ok: false; error: string; status: number }
> {
  const res = await fetch(apiUrl("/api/payment/initiate"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ seatId, reservationId }),
  });
  const json = await res.json();
  if (!res.ok) {
    return { ok: false, error: json.error ?? "Failed to initiate payment", status: res.status };
  }
  return { ok: true, data: json as PaymentInitiateResponse };
}

export async function submitPaymentReturn(params: {
  transactionRef: string;
  outcome: PaymentOutcome;
  amountPaisa?: number;
  currency?: string;
  merchantRef?: string;
}): Promise<
  | { ok: true; data: PaymentStatusResponse }
  | { ok: false; error: string; status: number }
> {
  const res = await fetch(apiUrl("/api/payment/return"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(params),
  });
  const json = await res.json();
  if (!res.ok) {
    return { ok: false, error: json.error ?? "Gateway verification error", status: res.status };
  }
  return { ok: true, data: json as PaymentStatusResponse };
}

export async function fetchPaymentStatus(transactionRef: string): Promise<{
  ok: boolean;
  data?: PaymentStatusResponse;
  error?: string;
}> {
  const res = await fetch(
    apiUrl(`/api/payment/status?tx=${encodeURIComponent(transactionRef)}`),
    { cache: "no-store", credentials: "include" }
  );
  const json = await res.json();
  if (!res.ok) return { ok: false, error: json.error ?? "Status unavailable" };
  return { ok: true, data: json as PaymentStatusResponse };
}

export async function fetchBooking(bookingId?: string): Promise<{
  ok: boolean;
  booking?: BookingTicket;
  error?: string;
}> {
  const qs = bookingId ? `?id=${encodeURIComponent(bookingId)}` : "";
  const res = await fetch(apiUrl(`/api/booking${qs}`), {
    cache: "no-store",
    credentials: "include",
  });
  const json = await res.json();
  if (!res.ok) return { ok: false, error: json.error ?? "Booking not found" };
  return { ok: true, booking: json.booking as BookingTicket };
}

export async function fetchMonitorData(): Promise<{
  stats: ShowStats;
  logs: OsLogEntry[];
}> {
  const [statsRes, logsRes] = await Promise.all([
    fetch(apiUrl("/api/stats"), { cache: "no-store", credentials: "include" }),
    fetch(apiUrl("/api/logs"), { cache: "no-store", credentials: "include" }),
  ]);
  if (!statsRes.ok || !logsRes.ok) {
    throw new Error("Failed to fetch OS monitor data");
  }
  const stats = (await statsRes.json()) as ShowStats;
  const { logs } = (await logsRes.json()) as { logs: OsLogEntry[] };
  return { stats, logs };
}

export async function runConcurrencyStressTest(
  seatId?: string,
  releaseAfterTest = true
): Promise<ConcurrencyTestResult> {
  const res = await fetch(apiUrl("/api/test/concurrency"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ seatId, releaseAfterTest }),
  });
  if (!res.ok) throw new Error("Concurrency test failed");
  return res.json();
}

export async function simulateConflict(seatId: string): Promise<{
  ok: boolean;
  seatId: string;
  message: string;
}> {
  const res = await fetch(apiUrl("/api/test/conflict"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ seatId }),
  });
  return res.json();
}

export async function resetDemoState(): Promise<void> {
  await fetch(apiUrl("/api/test/reset"), {
    method: "POST",
    credentials: "include",
  });
}
