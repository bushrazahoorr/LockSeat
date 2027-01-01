import crypto from "node:crypto";
import {
  BookingTicket,
  ConcurrencyTestResult,
  HOLD_DURATION_SECONDS,
  LogSeverity,
  OsLogEntry,
  PaymentInitiateResponse,
  PaymentOutcome,
  PaymentStatusResponse,
  SEAT_COLS,
  SEAT_ROWS,
  SeatDTO,
  SeatState,
  SHOW_META,
  ShowStats,
  TICKET_PRICE_PAISA,
  TICKET_PRICE_PKR,
} from "./types";

/**
 * Async mutex mirroring std::mutex + std::lock_guard in 04-Cpp-Project/SeatManager.hpp.
 * Ensures check-and-update transitions execute atomically in a single critical section.
 */
class AsyncMutex {
  private locked = false;
  private waiters: Array<() => void> = [];

  async acquire(): Promise<() => void> {
    if (!this.locked) {
      this.locked = true;
      return this.releaseFn();
    }
    await new Promise<void>((resolve) => this.waiters.push(resolve));
    this.locked = true;
    return this.releaseFn();
  }

  private releaseFn(): () => void {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const next = this.waiters.shift();
      if (next) {
        next();
      } else {
        this.locked = false;
      }
    };
  }

  async runExclusive<T>(fn: () => T | Promise<T>): Promise<T> {
    const release = await this.acquire();
    try {
      return await fn();
    } finally {
      release();
    }
  }
}

interface InternalSeat {
  id: string;
  row: string;
  col: number;
  state: SeatState;
  owner: string | null;
  reservationId: string | null;
  transactionRef: string | null;
  bookingId: string | null;
  expiresAtMs: number | null;
}

interface InternalPayment {
  transactionRef: string;
  reservationId: string;
  seatId: string;
  owner: string;
  amountPaisa: number;
  currency: "PKR";
  status: "PENDING" | "VERIFIED_SUCCESS" | "VERIFIED_FAILURE";
  terminalOutcome: "SUCCESS" | "FAILURE" | null;
  bookingId: string | null;
  createdAt: string;
  verifiedAt: string | null;
  merchantRef: string;
}

interface InternalBooking extends BookingTicket {
  owner: string;
}

const DEMO_MERCHANT_ID = "MC-SANDBOX-LOCKSEAT";
const MAX_LOGS = 80;

class LockSeatStore {
  private mutex = new AsyncMutex();
  private seats = new Map<string, InternalSeat>();
  private payments = new Map<string, InternalPayment>();
  private bookings = new Map<string, InternalBooking>();
  private logs: OsLogEntry[] = [];
  private seq = 1;
  private txSeq = 1;
  private bookingSeq = 1;
  private threadSeq = 101;
  private conflicts = 0;
  private totalRequests = 0;
  private activeThreads = 0;

  constructor() {
    this.seedInitialState();
  }

  private nextThreadId(): number {
    const id = this.threadSeq++;
    if (this.threadSeq > 999) this.threadSeq = 101;
    return id;
  }

  private pushLog(
    threadId: number,
    message: string,
    severity: LogSeverity,
    extra?: { seatId?: string; httpStatus?: number }
  ): void {
    const entry: OsLogEntry = {
      id: `log-${crypto.randomBytes(4).toString("hex")}`,
      timestamp: new Date().toISOString(),
      threadId,
      message,
      severity,
      seatId: extra?.seatId,
      httpStatus: extra?.httpStatus,
    };
    this.logs.unshift(entry);
    if (this.logs.length > MAX_LOGS) {
      this.logs.length = MAX_LOGS;
    }
  }

  private seedInitialState(): void {
    this.seats.clear();
    this.payments.clear();
    this.bookings.clear();
    this.logs = [];
    this.seq = 1;
    this.txSeq = 1;
    this.bookingSeq = 1;
    this.threadSeq = 101;
    this.conflicts = 0;
    this.totalRequests = 0;
    this.activeThreads = 0;

    for (const row of SEAT_ROWS) {
      for (const col of SEAT_COLS) {
        const id = `${row}${col}`;
        this.seats.set(id, {
          id,
          row,
          col,
          state: "AVAILABLE",
          owner: null,
          reservationId: null,
          transactionRef: null,
          bookingId: null,
          expiresAtMs: null,
        });
      }
    }

    // Match Figma screens 02-04 initial showcase state:
    // B4 is pending. Four demo tickets populate the 3D screening.
    const b4 = this.seats.get("B4")!;
    b4.state = "PAYMENT_PENDING";
    b4.owner = "demo_owner_b4";
    b4.reservationId = "R-000";
    b4.transactionRef = "T-000";
    this.payments.set("T-000", {
      transactionRef: "T-000",
      reservationId: "R-000",
      seatId: "B4",
      owner: "demo_owner_b4",
      amountPaisa: TICKET_PRICE_PAISA,
      currency: "PKR",
      status: "PENDING",
      terminalOutcome: null,
      bookingId: null,
      createdAt: new Date(Date.now() - 25_000).toISOString(),
      verifiedAt: null,
      merchantRef: DEMO_MERCHANT_ID,
    });

    const c2 = this.seats.get("C2")!;
    c2.state = "BOOKED";
    c2.owner = "demo_owner_c2";
    c2.reservationId = "R-DEMO";
    c2.transactionRef = "T-DEMO";
    c2.bookingId = "LS-000";
    this.bookings.set("LS-000", {
      bookingId: "LS-000",
      seatId: "C2",
      owner: "demo_owner_c2",
      reservationId: "R-DEMO",
      transactionRef: "T-DEMO",
      amountPkr: TICKET_PRICE_PKR,
      currency: "PKR",
      method: "JazzCash",
      cinema: SHOW_META.cinema,
      showName: SHOW_META.showName,
      confirmedAt: new Date(Date.now() - 180_000).toISOString(),
    });

    for (const id of ["A4","B1","D5"]) {
      const seat = this.seats.get(id)!
      const bookingId = "LS-DEMO-"+id
      const ticket = { ...this.bookings.get("LS-000")!, seatId:id, bookingId,
        owner:"demo_owner_"+id, reservationId:"R-DEMO-"+id, transactionRef:"T-DEMO-"+id }
      this.bookings.set(bookingId,ticket)
      Object.assign(seat,{state:"BOOKED",owner:ticket.owner,bookingId,
        reservationId:ticket.reservationId,transactionRef:ticket.transactionRef})
    }

    for(const seat of this.seats.values()){
      if(seat.state==="BOOKED"||seat.state==="PAYMENT_PENDING"){
        const booked=seat.state==="BOOKED"
        this.pushLog(0,"Demo inventory / "+seat.id+(booked?" booked":" payment pending"),booked?"verified":"pending",{seatId:seat.id})
      }
    }
  }

  private expireSeat(seat: InternalSeat, nowMs: number): boolean {
    if (
      seat.state === "LOCKED" &&
      seat.expiresAtMs !== null &&
      nowMs >= seat.expiresAtMs
    ) {
      const expiredId = seat.id;
      const expiredRes = seat.reservationId;
      seat.state = "AVAILABLE";
      seat.owner = null;
      seat.reservationId = null;
      seat.transactionRef = null;
      seat.bookingId = null;
      seat.expiresAtMs = null;
      this.pushLog(
        0,
        `Expiry worker  hold ${expiredRes ?? ""} expired / ${expiredId} released`,
        "released",
        { seatId: expiredId }
      );
      return true;
    }
    return false;
  }

  private sweepExpiredUnlocked(nowMs: number): void {
    for (const seat of this.seats.values()) {
      this.expireSeat(seat, nowMs);
    }
  }

  private toDTO(seat: InternalSeat, sessionId: string, nowMs: number): SeatDTO {
    const ownedByMe = seat.owner !== null && seat.owner === sessionId;
    const remainingSeconds =
      seat.state === "LOCKED" && seat.expiresAtMs !== null
        ? Math.max(0, Math.ceil((seat.expiresAtMs - nowMs) / 1000))
        : null;

    return {
      id: seat.id,
      row: seat.row,
      col: seat.col,
      state: seat.state,
      pricePkr: TICKET_PRICE_PKR,
      ownedByMe,
      reservationId: ownedByMe ? (seat.reservationId ?? undefined) : undefined,
      transactionRef: ownedByMe ? (seat.transactionRef ?? undefined) : undefined,
      bookingId: ownedByMe ? (seat.bookingId ?? undefined) : undefined,
      expiresAt:
        seat.state === "LOCKED" && seat.expiresAtMs !== null
          ? new Date(seat.expiresAtMs).toISOString()
          : null,
      remainingSeconds,
    };
  }

  private computeStatsUnlocked(): ShowStats {
    let available = 0;
    let held = 0;
    let pending = 0;
    let booked = 0;
    for (const s of this.seats.values()) {
      if (s.state === "AVAILABLE") available++;
      else if (s.state === "LOCKED") held++;
      else if (s.state === "PAYMENT_PENDING") pending++;
      else if (s.state === "BOOKED") booked++;
    }
    return {
      ...SHOW_META,
      total: this.seats.size,
      available,
      held,
      pending,
      booked,
      conflicts: this.conflicts,
      totalRequests: this.totalRequests,
      activeThreads: this.activeThreads,
    };
  }

  async getSeatsSnapshot(sessionId: string): Promise<{
    serverTime: string;
    sessionId: string;
    stats: ShowStats;
    seats: SeatDTO[];
  }> {
    return this.mutex.runExclusive(() => {
      const nowMs = Date.now();
      this.sweepExpiredUnlocked(nowMs);
      const seats = Array.from(this.seats.values()).map((s) =>
        this.toDTO(s, sessionId, nowMs)
      );
      return {
        serverTime: new Date(nowMs).toISOString(),
        sessionId,
        stats: this.computeStatsUnlocked(),
        seats,
      };
    });
  }

  async lockSeat(
    seatIdRaw: string,
    sessionId: string,
    options?: { threadId?: number; silentWaiting?: boolean }
  ): Promise<
    | { ok: true; seat: SeatDTO; reservationId: string; expiresAt: string }
    | { ok: false; status: number; code: "INVALID_SEAT" | "CONFLICT"; error: string }
  > {
    const seatId = seatIdRaw.trim().toUpperCase();
    const threadId = options?.threadId ?? this.nextThreadId();
    this.totalRequests++;
    this.activeThreads++;

    if (!options?.silentWaiting) {
      this.pushLog(threadId, `Thread ${threadId}  mutex waiting`, "waiting", {
        seatId,
      });
    }

    try {
      return await this.mutex.runExclusive(() => {
        const nowMs = Date.now();
        this.sweepExpiredUnlocked(nowMs);
        const seat = this.seats.get(seatId);
        if (!seat) {
          this.pushLog(
            threadId,
            `Thread ${threadId}  mutex acquired / invalid seat ${seatId}`,
            "conflict",
            { seatId, httpStatus: 400 }
          );
          return {
            ok: false as const,
            status: 400,
            code: "INVALID_SEAT" as const,
            error: `Seat ${seatId} does not exist.`,
          };
        }

        if (seat.state !== "AVAILABLE") {
          const reason =
            seat.state === "BOOKED"
              ? `Seat ${seatId} is already booked.`
              : seat.state === "PAYMENT_PENDING"
                ? `Seat ${seatId} has a payment pending verification.`
                : seat.owner === sessionId
                  ? `You already hold seat ${seatId}.`
                  : `Another user reserved ${seatId}.`;

          this.pushLog(
            threadId,
            `Thread ${threadId}  mutex acquired / HTTP 409 conflict (${seatId})`,
            "conflict",
            { seatId, httpStatus: 409 }
          );
          this.pushLog(threadId, `Thread ${threadId}  mutex released`, "released");

          this.conflicts++;
          return {
            ok: false as const,
            status: 409,
            code: "CONFLICT" as const,
            error: reason,
          };
        }

        const reservationId = `R-${String(this.seq++).padStart(3, "0")}`;
        seat.state = "LOCKED";
        seat.owner = sessionId;
        seat.reservationId = reservationId;
        seat.transactionRef = null;
        seat.bookingId = null;
        seat.expiresAtMs = nowMs + HOLD_DURATION_SECONDS * 1000;

        this.pushLog(
          threadId,
          `Thread ${threadId}  mutex acquired / ${seatId} held`,
          "acquired",
          { seatId, httpStatus: 200 }
        );
        this.pushLog(threadId, `Thread ${threadId}  mutex released`, "released");

        return {
          ok: true as const,
          seat: this.toDTO(seat, sessionId, nowMs),
          reservationId,
          expiresAt: new Date(seat.expiresAtMs).toISOString(),
        };
      });
    } finally {
      this.activeThreads = Math.max(0, this.activeThreads - 1);
    }
  }

  async releaseSeat(
    seatIdRaw: string,
    sessionId: string,
    reservationId?: string
  ): Promise<
    | { ok: true; seat: SeatDTO }
    | { ok: false; status: number; error: string }
  > {
    const seatId = seatIdRaw.trim().toUpperCase();
    const threadId = this.nextThreadId();
    this.totalRequests++;

    return this.mutex.runExclusive(() => {
      const nowMs = Date.now();
      this.sweepExpiredUnlocked(nowMs);
      const seat = this.seats.get(seatId);
      if (!seat) {
        return { ok: false as const, status: 404, error: `Seat ${seatId} not found.` };
      }
      if (seat.state !== "LOCKED") {
        this.conflicts++;
        return {
          ok: false as const,
          status: 409,
          error:
            seat.state === "PAYMENT_PENDING"
              ? "Cannot release seat while payment is pending verification."
              : `Seat ${seatId} is not currently held.`,
        };
      }
      if (seat.owner !== sessionId) {
        this.pushLog(
          threadId,
          `Thread ${threadId}  release denied / ownership mismatch (${seatId})`,
          "conflict",
          { seatId, httpStatus: 403 }
        );
        return {
          ok: false as const,
          status: 403,
          error: "Only the reservation owner can release this hold.",
        };
      }
      if (reservationId && seat.reservationId !== reservationId) {
        this.conflicts++;
        return {
          ok: false as const,
          status: 409,
          error: "Reservation reference does not match active hold.",
        };
      }

      seat.state = "AVAILABLE";
      seat.owner = null;
      seat.reservationId = null;
      seat.transactionRef = null;
      seat.bookingId = null;
      seat.expiresAtMs = null;

      this.pushLog(
        threadId,
        `Thread ${threadId}  mutex acquired / ${seatId} released by owner`,
        "released",
        { seatId, httpStatus: 200 }
      );
      return { ok: true as const, seat: this.toDTO(seat, sessionId, nowMs) };
    });
  }

  async initiatePayment(
    seatIdRaw: string,
    sessionId: string,
    reservationId?: string,
    origin = "http://localhost:3000"
  ): Promise<
    | { ok: true; payload: PaymentInitiateResponse }
    | { ok: false; status: number; error: string }
  > {
    const seatId = seatIdRaw.trim().toUpperCase();
    const threadId = this.nextThreadId();
    this.totalRequests++;

    return this.mutex.runExclusive(() => {
      const nowMs = Date.now();
      this.sweepExpiredUnlocked(nowMs);
      const seat = this.seats.get(seatId);
      if (!seat) {
        return { ok: false as const, status: 404, error: `Seat ${seatId} not found.` };
      }
      if (seat.owner !== sessionId) {
        this.pushLog(
          threadId,
          `Thread ${threadId}  payment denied / not seat owner (${seatId})`,
          "conflict",
          { seatId, httpStatus: 403 }
        );
        return {
          ok: false as const,
          status: 403,
          error: "You do not hold an active reservation for this seat.",
        };
      }
      if (reservationId && seat.reservationId !== reservationId) {
        this.conflicts++;
        return {
          ok: false as const,
          status: 409,
          error: "Reservation has expired or does not match.",
        };
      }

      // Idempotent if already PAYMENT_PENDING for same owner
      if (seat.state === "PAYMENT_PENDING" && seat.transactionRef) {
        const existing = this.payments.get(seat.transactionRef);
        if (existing) {
          return {
            ok: true as const,
            payload: this.buildInitiatePayload(existing, origin),
          };
        }
      }

      if (seat.state !== "LOCKED" || !seat.reservationId) {
        this.conflicts++;
        return {
          ok: false as const,
          status: 409,
          error: `Seat ${seatId} hold is no longer active. Please reserve again.`,
        };
      }

      const transactionRef = `T-${String(this.txSeq++).padStart(3, "0")}`;
      const payment: InternalPayment = {
        transactionRef,
        reservationId: seat.reservationId,
        seatId: seat.id,
        owner: sessionId,
        amountPaisa: TICKET_PRICE_PAISA,
        currency: "PKR",
        status: "PENDING",
        terminalOutcome: null,
        bookingId: null,
        createdAt: new Date(nowMs).toISOString(),
        verifiedAt: null,
        merchantRef: DEMO_MERCHANT_ID,
      };
      this.payments.set(transactionRef, payment);

      // Protect seat from unpaid hold expiry while payment is pending (FR-11)
      seat.state = "PAYMENT_PENDING";
      seat.transactionRef = transactionRef;
      seat.expiresAtMs = null;

      this.pushLog(
        threadId,
        `Payment  ${transactionRef} pending / mutex released`,
        "pending",
        { seatId: seat.id, httpStatus: 200 }
      );

      return {
        ok: true as const,
        payload: this.buildInitiatePayload(payment, origin),
      };
    });
  }

  private buildInitiatePayload(
    payment: InternalPayment,
    origin: string
  ): PaymentInitiateResponse {
    const dt = payment.createdAt.replace(/[-:TZ.]/g, "").slice(0, 14);
    const previewHash = crypto
      .createHash("sha256")
      .update(
        `${payment.merchantRef}|${payment.transactionRef}|${payment.amountPaisa}|${payment.currency}`
      )
      .digest("hex")
      .slice(0, 24)
      .toUpperCase();

    return {
      ok: true,
      transactionRef: payment.transactionRef,
      reservationId: payment.reservationId,
      seatId: payment.seatId,
      amountPkr: TICKET_PRICE_PKR,
      amountPaisa: payment.amountPaisa,
      currency: "PKR",
      merchantRef: payment.merchantRef,
      signedPayloadPreview: {
        pp_MerchantID: payment.merchantRef,
        pp_TxnRefNo: payment.transactionRef,
        pp_Amount: String(payment.amountPaisa),
        pp_TxnCurrency: payment.currency,
        pp_TxnDateTime: dt,
        pp_ReturnURL: `${origin}/payment/status?tx=${payment.transactionRef}`,
        pp_SecureHash: `${previewHash}...`,
      },
      gatewayNote:
        "Sandbox simulation payload. No merchant secrets or real JazzCash credentials are stored or transmitted.",
    };
  }

  async applyPaymentReturn(params: {
    transactionRef: string;
    outcome: PaymentOutcome;
    amountPaisa?: number;
    currency?: string;
    merchantRef?: string;
    sessionId: string;
  }): Promise<
    | { ok: true; data: PaymentStatusResponse }
    | { ok: false; status: number; error: string }
  > {
    const threadId = this.nextThreadId();
    this.totalRequests++;

    return this.mutex.runExclusive(() => {
      const payment = this.payments.get(params.transactionRef);
      if (!payment) {
        return {
          ok: false as const,
          status: 404,
          error: `Transaction ${params.transactionRef} not found.`,
        };
      }
      if (payment.owner !== params.sessionId) {
        return {
          ok: false as const,
          status: 403,
          error: "Transaction does not belong to your session.",
        };
      }

      const amount = params.amountPaisa ?? TICKET_PRICE_PAISA;
      const currency = params.currency ?? "PKR";
      const merchantRef = params.merchantRef ?? DEMO_MERCHANT_ID;

      // FR-13: Match merchant, amount, currency and transaction reference
      if (
        amount !== payment.amountPaisa ||
        currency !== payment.currency ||
        merchantRef !== payment.merchantRef
      ) {
        this.pushLog(
          threadId,
          `Payment  ${payment.transactionRef} rejected / mismatch (amount/currency/merchant)`,
          "conflict",
          { seatId: payment.seatId, httpStatus: 422 }
        );
        return {
          ok: false as const,
          status: 422,
          error: `Verification mismatch: expected ${payment.merchantRef}, PKR ${payment.amountPaisa / 100}. Seat ${payment.seatId} remains pending.`,
        };
      }

      const seat = this.seats.get(payment.seatId)!;

      // FR-16: Duplicate / contradictory terminal response handling
      if (payment.terminalOutcome !== null) {
        if (params.outcome === "UNKNOWN") {
          return {
            ok: true as const,
            data: this.toPaymentStatus(payment, seat, {
              idempotentReplay: true,
              message:
                payment.terminalOutcome === "SUCCESS"
                  ? "Booking already verified; late unknown status ignored."
                  : "Failure already verified; seat already released.",
            }),
          };
        }
        if (params.outcome === payment.terminalOutcome) {
          this.pushLog(
            threadId,
            `Payment  ${payment.transactionRef} duplicate callback ignored (idempotent)`,
            "pending",
            { seatId: payment.seatId }
          );
          return {
            ok: true as const,
            data: this.toPaymentStatus(payment, seat, {
              idempotentReplay: true,
              message: `Duplicate ${params.outcome.toLowerCase()} response processed idempotently.`,
            }),
          };
        } else {
          this.pushLog(
            threadId,
            `Payment  ${payment.transactionRef} contradictory terminal outcome flagged`,
            "conflict",
            { seatId: payment.seatId, httpStatus: 200 }
          );
          return {
            ok: true as const,
            data: this.toPaymentStatus(payment, seat, {
              contradictionDetected: true,
              message: `Contradictory callback (${params.outcome}) ignored. Original verified state (${payment.terminalOutcome}) preserved for reconciliation.`,
            }),
          };
        }
      }

      if (params.outcome === "UNKNOWN") {
        // FR-15: Timeout / unknown keeps seat protected in PAYMENT_PENDING
        this.pushLog(
          threadId,
          `Payment  ${payment.transactionRef} unknown / ${payment.seatId} remains pending`,
          "pending",
          { seatId: payment.seatId }
        );
        return {
          ok: true as const,
          data: this.toPaymentStatus(payment, seat, {
            message:
              "Gateway result unresolved. Seat remains protected in PAYMENT_PENDING until verified.",
          }),
        };
      }

      const nowIso = new Date().toISOString();
      payment.verifiedAt = nowIso;

      if (params.outcome === "SUCCESS") {
        const bookingId = `LS-${String(this.bookingSeq++).padStart(3, "0")}`;
        payment.status = "VERIFIED_SUCCESS";
        payment.terminalOutcome = "SUCCESS";
        payment.bookingId = bookingId;

        seat.state = "BOOKED";
        seat.bookingId = bookingId;
        seat.expiresAtMs = null;

        this.bookings.set(bookingId, {
          bookingId,
          seatId: seat.id,
          owner: sessionIdSafe(payment.owner),
          reservationId: payment.reservationId,
          transactionRef: payment.transactionRef,
          amountPkr: TICKET_PRICE_PKR,
          currency: "PKR",
          method: "JazzCash",
          cinema: SHOW_META.cinema,
          showName: SHOW_META.showName,
          confirmedAt: nowIso,
        });

        this.pushLog(
          threadId,
          `Verified success / ${seat.id} booked once (${bookingId})`,
          "verified",
          { seatId: seat.id, httpStatus: 200 }
        );

        return {
          ok: true as const,
          data: this.toPaymentStatus(payment, seat, {
            message: `Payment verified and booking ${bookingId} confirmed.`,
          }),
        };
      }

      // Definitive verified failure -> release seat atomically
      payment.status = "VERIFIED_FAILURE";
      payment.terminalOutcome = "FAILURE";

      seat.state = "AVAILABLE";
      seat.owner = null;
      seat.reservationId = null;
      seat.transactionRef = null;
      seat.bookingId = null;
      seat.expiresAtMs = null;

      this.pushLog(
        threadId,
        `Verified failure / ${seat.id} released`,
        "conflict",
        { seatId: seat.id, httpStatus: 200 }
      );

      return {
        ok: true as const,
        data: this.toPaymentStatus(payment, seat, {
          message: `Verified payment failure. Seat ${seat.id} has been released.`,
        }),
      };
    });
  }

  private toPaymentStatus(
    payment: InternalPayment,
    seat: InternalSeat,
    extra: {
      message: string;
      idempotentReplay?: boolean;
      contradictionDetected?: boolean;
    }
  ): PaymentStatusResponse {
    const state: PaymentStatusResponse["state"] =
      payment.status === "VERIFIED_SUCCESS"
        ? "BOOKED"
        : payment.status === "VERIFIED_FAILURE"
          ? "AVAILABLE"
          : seat.state === "PAYMENT_PENDING"
            ? "PAYMENT_PENDING"
            : "AVAILABLE";

    return {
      ok: true,
      transactionRef: payment.transactionRef,
      seatId: payment.seatId,
      state,
      status: payment.status,
      bookingId: payment.bookingId ?? undefined,
      amountPkr: payment.amountPaisa / 100,
      currency: payment.currency,
      method: "JazzCash",
      verifiedAt: payment.verifiedAt,
      message: extra.message,
      idempotentReplay: extra.idempotentReplay,
      contradictionDetected: extra.contradictionDetected,
    };
  }

  async getPaymentStatus(
    transactionRef: string,
    sessionId: string,
    origin: string
  ): Promise<
    | { ok: true; data: PaymentStatusResponse }
    | { ok: false; status: number; error: string }
  > {
    return this.mutex.runExclusive(() => {
      const payment = this.payments.get(transactionRef);
      if (!payment) {
        return {
          ok: false as const,
          status: 404,
          error: `Transaction ${transactionRef} not found.`,
        };
      }
      if (payment.owner !== sessionId) {
        return {
          ok: false as const,
          status: 403,
          error: "Unauthorised access to transaction status.",
        };
      }
      const seat = this.seats.get(payment.seatId)!;
      const msg =
        payment.status === "VERIFIED_SUCCESS"
          ? `Payment verified. Booking ${payment.bookingId} confirmed.`
          : payment.status === "VERIFIED_FAILURE"
            ? `Verified payment failure. Seat ${payment.seatId} has been released.`
            : "Waiting for verified gateway status.";
      return {
        ok: true as const,
        data: {...this.toPaymentStatus(payment, seat, {message:msg}), signedPayloadPreview:this.buildInitiatePayload(payment, origin).signedPayloadPreview},
      };
    });
  }

  async getBooking(
    bookingId: string,
    sessionId: string
  ): Promise<
    | { ok: true; booking: BookingTicket }
    | { ok: false; status: number; error: string }
  > {
    return this.mutex.runExclusive(() => {
      const b = this.bookings.get(bookingId);
      if (!b) {
        return { ok: false as const, status: 404, error: "Booking not found." };
      }
      if (b.owner !== sessionId) {
        return {
          ok: false as const,
          status: 403,
          error: "Unauthorised access to booking ticket.",
        };
      }
      const { owner: _omit, ...publicTicket } = b;
      return { ok: true as const, booking: publicTicket };
    });
  }

  async getMyLatestBooking(sessionId: string): Promise<BookingTicket | null> {
    return this.mutex.runExclusive(() => {
      const matches = Array.from(this.bookings.values()).filter(
        (b) => b.owner === sessionId
      );
      if (matches.length === 0) return null;
      const latest = matches[matches.length - 1];
      const { owner: _omit, ...publicTicket } = latest;
      return publicTicket;
    });
  }

  async getStats(): Promise<ShowStats> {
    return this.mutex.runExclusive(() => {
      this.sweepExpiredUnlocked(Date.now());
      return this.computeStatsUnlocked();
    });
  }

  async getLogs(): Promise<OsLogEntry[]> {
    return this.mutex.runExclusive(() => [...this.logs]);
  }

  async runConcurrencyTest(
    targetSeatId?: string,
    releaseAfterTest = true
  ): Promise<ConcurrencyTestResult> {
    // Pick an available seat if none supplied
    const chosenSeatId = await this.mutex.runExclusive(() => {
      this.sweepExpiredUnlocked(Date.now());
      if (targetSeatId) {
        const s = this.seats.get(targetSeatId.toUpperCase());
        if (s && s.state === "AVAILABLE") return s.id;
      }
      for (const s of this.seats.values()) {
        if (s.state === "AVAILABLE") return s.id;
      }
      return "D5";
    });

    const totalAttempts = 50;
    const start = performance.now();
    const baseThread = 201;

    const attempts = Array.from({ length: totalAttempts }, (_, idx) => {
      const threadId = baseThread + idx;
      const fakeOwner = `stress_worker_${threadId}`;
      return this.lockSeat(chosenSeatId, fakeOwner, {
        threadId,
        silentWaiting: true,
      }).then((res) => ({ res, threadId, fakeOwner }));
    });

    const results = await Promise.all(attempts);
    const elapsedMs = Math.round((performance.now() - start) * 100) / 100;

    let accepted = 0;
    let rejected = 0;
    let winnerThread: number | null = null;
    let winnerOwner: string | null = null;
    let winnerReservationId: string | null = null;

    for (const item of results) {
      if (item.res.ok) {
        accepted++;
        winnerThread = item.threadId;
        winnerOwner = item.fakeOwner;
        winnerReservationId = item.res.reservationId;
      } else {
        rejected++;
      }
    }

    if (releaseAfterTest && winnerOwner && winnerReservationId) {
      await this.releaseSeat(chosenSeatId, winnerOwner, winnerReservationId);
    }

    this.pushLog(
      0,
      `Stress test  50 threads on ${chosenSeatId} -> ${accepted} accepted, ${rejected} rejected (${elapsedMs} ms)`,
      accepted === 1 && rejected === 49 ? "verified" : "conflict",
      { seatId: chosenSeatId }
    );

    return {
      seatId: chosenSeatId,
      totalAttempts,
      accepted,
      rejected,
      winnerThread,
      winnerReservationId,
      elapsedMs,
      releasedAfterTest: releaseAfterTest,
    };
  }

  async simulateConflictOnSeat(seatIdRaw: string): Promise<{
    ok: boolean;
    seatId: string;
    message: string;
  }> {
    const seatId = seatIdRaw.trim().toUpperCase();
    const result = await this.lockSeat(seatId, `competitor_${Date.now()}`, {
      threadId: this.nextThreadId(),
    });
    if (result.ok) {
      return {
        ok: true,
        seatId,
        message: `Simulated competing session acquired ${seatId} (${result.reservationId}).`,
      };
    }
    return {
      ok: false,
      seatId,
      message: result.error,
    };
  }

  async resetDemo(): Promise<void> {
    await this.mutex.runExclusive(() => {
      this.seedInitialState();
    });
  }
}

function sessionIdSafe(owner: string): string {
  return owner;
}

const globalForStore = globalThis as unknown as {
  __lockSeatStore?: LockSeatStore;
};

export const lockSeatStore =
  globalForStore.__lockSeatStore ??
  (globalForStore.__lockSeatStore = new LockSeatStore());
